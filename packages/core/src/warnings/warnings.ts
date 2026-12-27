/**
 * Private warnings (D-45, S-42; decision record 58): what the streamer is told about while live, and how.
 *
 * - OBS's own warnings come from its health (obs/health-rules.ts). Two more are worked out here: the microphone
 *   S-39 chose has heard nothing for some minutes, and a waiting scene ("Be right back") has been up too long.
 * - Each problem is told once, when it starts: a Windows message with a sound and the voice, as S-42 chooses.
 *   The strip and the deck button stay until it is over. One that comes back within 5 minutes isn't said again.
 *   "Told" is about one stream (WARN4-4): a new stream, or a rehearsal starting or ending, starts it again.
 *   Warnings that say the same thing (the PC's three "Your PC can't keep up") are said and counted once.
 * - Nothing is said while offline, in a stream's first 2 minutes, during an ad break, or while panic is on. A
 *   problem that is still there when that is over is said then.
 * - The microphone isn't judged while the streamer is away: during an ad break, or with a waiting scene or the ads'
 *   scene on air. Its clock starts again when they are back.
 * - A waiting scene isn't judged while panic is on: the panic button may well have put it up.
 * - The microphone's level is asked of OBS only while it is listened to: live, with that warning on. Levels are
 *   looked at and let go of; none is kept.
 * - The voice is played only on a Listen sound device the streamer chose (WARN4-1). With none, it says nothing.
 *
 * While a rehearsal runs (D-47) it counts as live from when it started, and `pretend("mic-silent")` raises that
 * warning at once. The pretend lasts a minute, or until "I'm being quiet" or the rehearsal's end, whatever the
 * microphone hears (WARN4-5). Nothing here goes to Twitch or Discord, and nothing is kept but "I'm being quiet"
 * and the scene to go back to after the ads.
 */
import { randomUUID } from "node:crypto";
import {
  obsWarningsOff,
  waitingScenesIn,
  WARNING_AGAIN_MS,
  WARNING_CLEARED_MS,
  WARNING_DECK,
  WARNING_FIRST_MS,
  WARNING_MORE_MS,
  WARNING_ORDER,
  WARNING_PRETEND_MS,
  WARNING_QUIET_MS,
  warningIsOn,
  warningKey,
  type AdSwitch,
  type RemoteState,
  type WarningCode,
  type WarningItem,
  type WarningsPressResult,
  type WarningsSampleResult,
  type WarningsSettings,
  type WarningsState,
  type WarningVoice,
} from "@showsteward/protocol";
import type { Obs } from "../obs/index.js";
import type { PretendObs } from "../obs-actions/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import type { Rehearsal } from "../rehearsal/index.js";
import type { Settings } from "../settings/index.js";
import type { StreamStatusState } from "../stream-status/index.js";
import { createAdScene, type AdScene } from "./ad-scene.js";
import { carryNotificationsChoice, warningsArea, warningsNowArea } from "./area.js";
import { micSilentWords, mixerStoppedWords, SAMPLE, saidFor, waitingSceneWords, type Said } from "./words.js";

/** A reading this loud or louder is some sound at all (-60 dB, as the pre-show check's). */
export const SOUND = 0.001;
/** OBS sends a level about 20 times a second. With none for this long, the microphone isn't in the scene on air: no judging. */
export const NO_READINGS_MS = 3_000;
/** How often the clocks are looked at while live. */
export const TICK_MS = 1_000;
/** Two starts this close are the same stream: Twitch's time for it and OBS's differ by a few seconds. */
export const SAME_STREAM_MS = 60_000;

/** Why the voice said nothing: no device chosen for ShowSteward to play to. */
export const NO_LISTEN_DEVICE = "Choose a Listen sound device on Music, Audio routing first. The voice plays only there, so it is never on stream.";
/** REH4-10: rehearsal's "Mic silent" with that warning switched off. */
export const MIC_SILENT_OFF = "The microphone warning is switched off on the Warnings page.";

export interface WarningsDeps {
  /** Open, with warningsArea, warningsNowArea and notificationsArea registered. */
  settings: Pick<Settings, "get" | "set" | "subscribe" | "status">;
  obs: Pick<Obs, "state" | "subscribe" | "switchScene"> | null;
  /** The pre-show check's microphone (S-39). */
  microphone: { name(): string | null; listen(onReading: (reading: { peakIn: number }) => void): () => void } | null;
  stream: { state(): StreamStatusState; subscribe(listener: () => void): () => void };
  adBreak: { playing(): { endsAt: number; pretend?: boolean } | null; onChange(listener: () => void): () => void };
  /** Told of the scene changes a rehearsal's pretend ad break makes (D-47). */
  pretendObs?: Pick<PretendObs, "expect">;
  /** The mixer (decision 81). Left out: there is none. */
  mixer?: { stopped(): boolean; subscribe(listener: () => void): () => void };
  panic: { on(): boolean; subscribe(listener: () => void): () => void };
  rehearsal: Rehearsal;
  /** The running order's part on now: the scene it switches to, and when its planned length is up. */
  show: { part(): { id: string; scene: string | null; endsAt: number | null } | null; subscribe(listener: () => void): () => void };
  /** Read aloud makes the words on this PC (S-31's usual voice), never on stream. */
  say(text: string): Promise<{ ok: true; asset: string | null } | { ok: false; reason: string }>;
  /** Read aloud's usual voice, by name; null with none. */
  voiceName(): string | null;
  /**
   * The Listen sound device ShowSteward plays to (S-M13), by name. Null when none is chosen, or the streamer listens
   * through OBS monitoring: then the voice says nothing, as the computer's default device is what OBS records.
   */
  listenDevice(): string | null;
  /** Told when Read aloud's voice or the music's Listen device may have changed, so S-42's voice line follows. */
  voiceChanged?: (listener: () => void) => () => void;
  /** The window that plays the voice: the dashboard if it is open, else the Studio; null with none open. */
  voiceWindow(): "dashboard" | "studio" | null;
  /** A Windows (or macOS) message with a sound, even while a window is on screen. `about`: the warning's key, to take it back by. */
  message(title: string, text: string, about: string): void;
  /** The voice, to the window that plays it. */
  onVoice(voice: WarningVoice): void;
  onChange(state: WarningsState): void;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
  newId?: () => string;
  /** How long a rehearsal's Mic silent stays. Default WARNING_PRETEND_MS; a test of the whole app may shorten it. */
  pretendMs?: () => number;
}

export interface Warnings {
  start(): void;
  stop(): void;
  state(): WarningsState;
  voice(): WarningVoice | null;
  saveSettings(settings: WarningsSettings): Promise<WarningsState>;
  /** "I'm being quiet". */
  quiet(): Promise<WarningsPressResult>;
  /** "5 more minutes". */
  moreTime(): WarningsPressResult;
  /** "Switch to Gameplay". */
  switchTo(scene: string): Promise<WarningsPressResult>;
  /** S-48 "Go back now". */
  adBack(): Promise<WarningsPressResult>;
  /** S-42 "Show me one". */
  showOne(): WarningsSampleResult;
  /** S-42 "Hear it". */
  hear(): Promise<WarningsSampleResult>;
  /**
   * Rehearsal's "Mic silent" button (D-47): the warning at once, as if the microphone had been silent all along.
   * Null when it is up; else why not, in words for the streamer.
   */
  pretend(kind: "mic-silent"): string | null;
  /** The deck button. */
  remote(): RemoteState["warnings"];
}

/** How the microphone is listened to while it is. */
interface Listening {
  name: string;
  /** When something was last heard, or listening started again (a gap, an ad break, a waiting scene). */
  heardAt: number;
  lastReadingAt: number;
}

/** A waiting scene on air. */
interface Waiting {
  scene: string;
  since: number;
  /** Time spent in ad breaks, which doesn't count. */
  adMs: number;
  adFrom: number | null;
  /** "5 more minutes", added up. */
  moreMs: number;
  /** The scene before it, for "Switch to …". */
  back: string | null;
}

/** The silence on now. A pretend one (a rehearsal's) ends at `until`, not at the first sound. */
interface Silent {
  since: number;
  mic: string;
  pretend: boolean;
  until: number | null;
}

export function createWarnings(deps: WarningsDeps): Warnings {
  const log = deps.logger.child("warnings");
  const newId = deps.newId ?? randomUUID;
  const now = (): number => deps.clock.now().getTime();
  const settings = (): WarningsSettings => deps.settings.get(warningsArea);
  const cleanups: (() => void)[] = [];
  let started = false;
  let stopTick: (() => void) | null = null;

  let rehearsalSince: number | null = null;
  let listening: Listening | null = null;
  let stopListening: (() => void) | null = null;
  let silent: Silent | null = null;
  let cleared: WarningsState["cleared"] = null;
  let waiting: Waiting | null = null;
  let onAirScene: string | null = null;
  /** The last scene on air that wasn't a waiting scene. */
  let lastOther: string | null = null;
  let waitingUp = false;
  /** Since when the mixer has been stopped; null: it isn't. */
  let mixerStopped: number | null = null;
  /** Each warning on now or before, in this stream: whether it was said, and when it went. */
  const told = new Map<WarningCode, { on: boolean; said: boolean; endedAt: number | null }>();
  /** The start of the stream (or rehearsal) `told` is about; null while neither is on. */
  let toldFor: number | null = null;
  let voice: WarningVoice | null = null;
  let last = "";

  const keepAdSwitch = (adSwitch: AdSwitch | null): void =>
    void deps.settings
      .set(warningsNowArea, { ...deps.settings.get(warningsNowArea), adSwitch })
      .catch((err: unknown) => log.warn("couldn't keep the scene to go back to after the ads", { error: err }));

  const adScene: AdScene = createAdScene({
    settings: () => settings().ads,
    obs: deps.obs,
    adBreak: deps.adBreak,
    ...(deps.pretendObs ? { pretend: deps.pretendObs } : {}),
    panic: deps.panic,
    waitingScenes: () => waitingScenes(),
    part: () => deps.show.part()?.id ?? null,
    kept: () => deps.settings.get(warningsNowArea).adSwitch,
    keep: keepAdSwitch,
    onChange: () => publish(),
    now,
    schedule: deps.schedule,
    logger: log,
  });

  // ---------------------------------------------------------------- what is true now

  /** When the stream (or the rehearsal) started; null while neither is on. */
  function liveSince(): number | null {
    if (rehearsalSince !== null) return rehearsalSince;
    const stream = deps.stream.state();
    if (stream.state === "live") return stream.startedAt;
    // Twitch can't say (not signed in, or its connection is down): OBS streaming is the next best thing.
    if (stream.state === "unknown") {
      const obs = deps.obs?.state();
      if (obs?.status === "connected" && obs.readings?.streaming) return now() - obs.readings.streamDurationMs;
    }
    return null;
  }
  const obsConnected = (): boolean => deps.obs?.state().status === "connected";
  const quietUntil = (): number | null => {
    const until = deps.settings.get(warningsNowArea).quietUntil;
    return until !== null && until > now() ? until : null;
  };
  const waitingScenes = (): string[] => {
    const chosen = settings().waitingScene.scenes;
    if (chosen !== null) return chosen;
    return found();
  };
  const found = (): string[] => (obsConnected() ? waitingScenesIn(deps.obs!.state().scenes.map((s) => s.name)) : []);
  /** Whether a warning starting now may be said. */
  function maySay(): boolean {
    const since = liveSince();
    return since !== null && now() >= since + WARNING_FIRST_MS && deps.adBreak.playing() === null && !deps.panic.on();
  }
  /** The streamer is away: ads play, or a waiting scene or the ads' scene is on air. Their microphone isn't judged. */
  function away(): boolean {
    if (deps.adBreak.playing() !== null || waiting !== null) return true;
    const ads = settings().ads;
    return ads.switchScene && ads.scene !== null && onAirScene === ads.scene;
  }

  /** "Told once" is once per stream: a new stream, or a rehearsal starting or ending, starts it again. */
  function followStream(): void {
    const since = liveSince();
    const same = since === null ? toldFor === null : toldFor !== null && Math.abs(since - toldFor) <= SAME_STREAM_MS;
    if (same) return;
    toldFor = since;
    told.clear();
  }

  // ---------------------------------------------------------------- the microphone

  function followMicrophone(): void {
    const s = settings();
    const name = deps.microphone?.name() ?? null;
    const want = started && s.micSilent.on && liveSince() !== null && obsConnected() && name !== null && quietUntil() === null;
    if (want && !stopListening && deps.microphone) {
      listening = { name, heardAt: now(), lastReadingAt: now() };
      stopListening = deps.microphone.listen(heard);
    } else if (!want && stopListening) {
      stopListening();
      stopListening = null;
      listening = null;
    }
    // Not listened to: a real silence can't be known. A pretend one stays until it ends by itself.
    if (!stopListening && silent && !silent.pretend) silent = null;
    if (silent && !s.micSilent.on) endSilence(false);
  }

  /** The silence is over. A pretend one leaves no record, so a real one soon after is still said (WARN4-4). */
  function endSilence(heardAgain: boolean): void {
    if (!silent) return;
    const { pretend } = silent;
    silent = null;
    if (heardAgain) cleared = { code: "mic-silent", title: "We can hear you again", until: now() + WARNING_CLEARED_MS };
    if (pretend) told.delete("mic-silent");
  }

  function heard({ peakIn }: { peakIn: number }): void {
    if (!listening) return;
    const at = now();
    const name = deps.microphone?.name() ?? null;
    if (name !== listening.name) {
      // Another microphone was chosen: start again with it.
      listening = name === null ? null : { name, heardAt: at, lastReadingAt: at };
      if (silent && !silent.pretend) silent = null;
      return update();
    }
    if (at - listening.lastReadingAt > NO_READINGS_MS) listening.heardAt = at;
    listening.lastReadingAt = at;
    // A rehearsal's pretend silence isn't ended by the room's noise: it is practice at being told.
    if (silent?.pretend) {
      listening.heardAt = at;
      return;
    }
    // Away (ads, a waiting scene, the ads' scene): the streamer may well be quiet. The clock starts when they are back.
    if (away()) {
      listening.heardAt = at;
      if (silent) {
        silent = null;
        update();
      }
      return;
    }
    if (peakIn >= SOUND) {
      listening.heardAt = at;
      if (silent) {
        endSilence(true);
        update();
      }
      return;
    }
    if (!silent) judgeMicrophone(at);
  }

  function judgeMicrophone(at: number): void {
    if (!listening || silent || away()) return;
    if (at - listening.lastReadingAt > NO_READINGS_MS) return;
    const since = Math.max(listening.heardAt, liveSince() ?? at);
    if (at - since < settings().micSilent.minutes * 60_000) return;
    silent = { since, mic: listening.name, pretend: false, until: null };
    update();
  }

  // ---------------------------------------------------------------- waiting scenes

  function followScene(): void {
    const scene = obsConnected() ? (deps.obs!.state().currentScene?.name ?? null) : null;
    const isWaiting = scene !== null && waitingScenes().includes(scene);
    if (scene === onAirScene && isWaiting === (waiting !== null)) return;
    const was = onAirScene;
    onAirScene = scene;
    if (was !== null && !waitingScenes().includes(was)) lastOther = was;
    if (scene !== null && !isWaiting) lastOther = scene;
    if (isWaiting && waiting?.scene !== scene) {
      const at = now();
      waiting = { scene, since: at, adMs: 0, adFrom: deps.adBreak.playing() ? at : null, moreMs: 0, back: lastOther };
    } else if (!isWaiting) waiting = null;
  }

  function followAds(): void {
    if (!waiting) return;
    const at = now();
    if (deps.adBreak.playing() && waiting.adFrom === null) waiting.adFrom = at;
    if (!deps.adBreak.playing() && waiting.adFrom !== null) {
      waiting.adMs += at - waiting.adFrom;
      waiting.adFrom = null;
    }
  }

  /** How long the waiting scene has counted as up. */
  function upMs(w: Waiting, at: number): number {
    const from = Math.max(w.since, liveSince() ?? at);
    return Math.max(0, at - from - w.adMs - (w.adFrom !== null ? at - w.adFrom : 0));
  }

  function judgeWaiting(at: number): boolean {
    const w = waiting;
    // While panic is on, the scene may be the panic button's: "Switch to Gameplay" would undo what it hides.
    if (!w || !settings().waitingScene.on || liveSince() === null || deps.panic.on()) return false;
    // A part of the running order that puts this scene up, with a planned length, warns when that is over.
    const part = deps.show.part();
    if (part && part.scene === w.scene && part.endsAt !== null) return at >= part.endsAt + w.moreMs + w.adMs;
    return upMs(w, at) >= settings().waitingScene.minutes * 60_000 + w.moreMs;
  }

  // ---------------------------------------------------------------- the state

  function items(at: number): { items: WarningItem[]; said: Map<WarningCode, Said> } {
    const out: WarningItem[] = [];
    const said = new Map<WarningCode, Said>();
    if (silent && settings().micSilent.on) {
      const words = micSilentWords(silent.mic, Math.max(1, Math.floor((at - silent.since) / 60_000)));
      out.push({ code: "mic-silent", title: words.title, text: words.text, since: silent.since, mic: silent.mic });
      said.set("mic-silent", words.said);
    }
    if (waiting && waitingUp) {
      const words = waitingSceneWords(waiting.scene, Math.max(1, Math.floor(upMs(waiting, at) / 60_000)));
      const scenes = obsConnected() ? deps.obs!.state().scenes.map((s) => s.name) : [];
      const back = waiting.back !== null && scenes.includes(waiting.back) ? waiting.back : null;
      out.push({ code: "waiting-scene", title: words.title, text: words.text, since: waiting.since, scene: waiting.scene, back });
      said.set("waiting-scene", words.said);
    }
    if (mixerStopped !== null) {
      const words = mixerStoppedWords();
      out.push({ code: "mixer-stopped", title: words.title, text: words.text, since: mixerStopped });
      said.set("mixer-stopped", words.said);
    }
    return { items: out, said };
  }

  /** Every warning on now that S-42 has switched on, in D-18's order. */
  function activeCodes(own: readonly WarningItem[]): WarningCode[] {
    const s = settings();
    const obs = deps.obs?.state();
    const fromObs = obs?.status === "connected" ? obs.warnings.map((w) => w.code).filter((code) => warningIsOn(s, code)) : [];
    const all = new Set<WarningCode>([...fromObs, ...own.map((i) => i.code)]);
    return WARNING_ORDER.filter((code) => all.has(code));
  }

  /** Problems, counted once for each thing the streamer is told ("PC behind" once for three causes). */
  const countOf = (codes: readonly WarningCode[]): number => new Set(codes.map(warningKey)).size;

  function state(): WarningsState {
    const at = now();
    const s = settings();
    const own = items(at).items;
    const codes = activeCodes(own);
    return {
      settings: s,
      items: own,
      off: obsWarningsOff(s),
      cleared: cleared && cleared.until > at ? cleared : null,
      quietUntil: quietUntil(),
      on: codes,
      found: found(),
      voice: { name: deps.voiceName(), device: deps.listenDevice() },
      count: countOf(codes),
      ads: adScene.state(),
    };
  }

  function publish(): void {
    const next = state();
    const text = JSON.stringify(next);
    if (text === last) return;
    last = text;
    deps.onChange(next);
  }

  /**
   * Each warning that started is said once; one that went is noted, so it isn't said again if it is soon back. One
   * whose key was said already for another warning on now ("Your PC can't keep up") isn't said again.
   */
  function tell(codes: readonly WarningCode[], said: ReadonlyMap<WarningCode, Said>, at: number): void {
    const on = new Set(codes);
    for (const [code, record] of told) {
      if (record.on && !on.has(code)) told.set(code, { on: false, said: record.said, endedAt: at });
    }
    for (const code of codes) {
      const record = told.get(code);
      if (record?.on) continue;
      const recent = record?.endedAt != null && at - record.endedAt < WARNING_AGAIN_MS;
      told.set(code, { on: true, said: recent, endedAt: null });
    }
    if (!maySay()) return;
    for (const code of codes) {
      const record = told.get(code)!;
      if (record.said) continue;
      const key = warningKey(code);
      const sameSaid = codes.some((other) => other !== code && warningKey(other) === key && told.get(other)?.said === true);
      record.said = true;
      const words = saidFor(code, said);
      if (words && !sameSaid) sayIt(code, words);
    }
  }

  function sayIt(code: WarningCode, words: Said): void {
    const s = settings();
    if (s.windows) {
      try {
        deps.message(words.title, words.text, warningKey(code));
      } catch (err) {
        log.warn("the warning's Windows message was not sent", { error: err });
      }
    }
    if (s.voice) void speak(words.voice);
  }

  async function speak(text: string): Promise<void> {
    const window = deps.voiceWindow();
    if (!window) return log.info("a warning wasn't said aloud: no ShowSteward window is open to play it");
    // Never the computer's default device: OBS's Desktop Audio records it.
    if (deps.listenDevice() === null) return log.info("a warning wasn't said aloud: no Listen sound device is chosen");
    try {
      const made = await deps.say(text);
      if (!made.ok || !made.asset) return log.info("a warning wasn't said aloud", { reason: made.ok ? "nothing to say" : made.reason });
      // The window and the device as they are now, after the wait.
      const to = deps.voiceWindow();
      const device = deps.listenDevice();
      if (!to || device === null) return;
      voice = { id: newId(), asset: made.asset, window: to, device, at: now() };
      deps.onVoice(voice);
    } catch (err) {
      log.warn("a warning wasn't said aloud", { error: err });
    }
  }

  /** Looks at everything again, says what started, and tells the windows. */
  function update(): void {
    if (!started) return;
    const at = now();
    followStream();
    followMicrophone();
    followScene();
    followAds();
    if (silent?.pretend && silent.until !== null && at >= silent.until) endSilence(true);
    judgeMicrophone(at);
    mixerStopped = deps.mixer?.stopped() ? (mixerStopped ?? at) : null;
    waitingUp = judgeWaiting(at);
    if (cleared && cleared.until <= at) cleared = null;
    const { items: own, said } = items(at);
    tell(activeCodes(own), said, at);
    publish();
    followTick();
  }

  /** The clocks are looked at once a second while there is something to time. */
  function followTick(): void {
    const want = started && (liveSince() !== null || cleared !== null || silent !== null);
    if (want && !stopTick) {
      const tick = (): void => {
        stopTick = deps.schedule(tick, TICK_MS);
        update();
      };
      stopTick = deps.schedule(tick, TICK_MS);
    } else if (!want && stopTick) {
      stopTick();
      stopTick = null;
    }
  }

  const pressed = (ok: true | string): WarningsPressResult => (ok === true ? { ok: true, state: state() } : { ok: false, reason: ok, state: state() });

  return {
    start() {
      if (started) return;
      started = true;
      const carried = carryNotificationsChoice(deps.settings);
      if (carried) void carried.catch((err: unknown) => log.warn("couldn't carry over the Stream problems choice from Notifications", { error: err }));
      const again = (): void => update();
      cleanups.push(
        deps.settings.subscribe(warningsArea, again),
        deps.settings.subscribe(warningsNowArea, again),
        deps.stream.subscribe(again),
        deps.adBreak.onChange(again),
        deps.panic.subscribe(again),
        deps.show.subscribe(again),
        deps.rehearsal.subscribe((active) => {
          rehearsalSince = active ? now() : null;
          // A rehearsal starting or ending starts "told" again, and ends its pretend silence.
          if (!active && silent?.pretend) endSilence(false);
          told.clear();
          update();
        }),
      );
      if (deps.obs) cleanups.push(deps.obs.subscribe(again));
      if (deps.mixer) cleanups.push(deps.mixer.subscribe(again));
      if (deps.voiceChanged) cleanups.push(deps.voiceChanged(() => publish()));
      if (deps.rehearsal.active()) rehearsalSince = now();
      cleanups.push(adScene.start());
      update();
    },

    stop() {
      if (!started) return;
      started = false;
      for (const stop of cleanups.splice(0)) stop();
      stopListening?.();
      stopListening = null;
      listening = null;
      stopTick?.();
      stopTick = null;
    },

    state,
    voice: () => voice,

    async saveSettings(next) {
      await deps.settings.set(warningsArea, next);
      update();
      return state();
    },

    async quiet() {
      const until = now() + WARNING_QUIET_MS;
      await deps.settings.set(warningsNowArea, { ...deps.settings.get(warningsNowArea), quietUntil: until });
      endSilence(false);
      cleared = null;
      update();
      return pressed(true);
    },

    moreTime() {
      if (!waiting || !waitingUp) return pressed("No waiting scene has been up too long now.");
      // The warning comes back 5 minutes after this press, and is said again then.
      const at = now();
      const part = deps.show.part();
      const over =
        part && part.scene === waiting.scene && part.endsAt !== null
          ? at - part.endsAt - waiting.adMs
          : upMs(waiting, at) - settings().waitingScene.minutes * 60_000;
      waiting.moreMs = Math.max(0, over) + WARNING_MORE_MS;
      update();
      told.delete("waiting-scene");
      return pressed(true);
    },

    async switchTo(scene) {
      if (!deps.obs || !obsConnected()) return pressed("OBS isn't connected.");
      if (!deps.obs.state().scenes.some((s) => s.name === scene)) return pressed(`There is no "${scene}" in OBS now.`);
      try {
        await deps.obs.switchScene({ sceneName: scene });
      } catch (err) {
        return pressed(err instanceof Error ? err.message : "OBS didn't switch scene.");
      }
      update();
      return pressed(true);
    },

    async adBack() {
      const problem = await adScene.back();
      update();
      return pressed(problem ?? true);
    },

    showOne() {
      try {
        deps.message(SAMPLE.title, SAMPLE.text, "sample");
      } catch (err) {
        return { ok: false, reason: err instanceof Error ? err.message : "The message couldn't be sent." };
      }
      return { ok: true, asset: null, device: null };
    },

    async hear() {
      const device = deps.listenDevice();
      if (device === null) return { ok: false, reason: NO_LISTEN_DEVICE };
      const made = await deps.say(SAMPLE.voice);
      if (!made.ok) return { ok: false, reason: made.reason };
      if (!made.asset) return { ok: false, reason: "Read aloud couldn't say it." };
      return { ok: true, asset: made.asset, device };
    },

    pretend(kind) {
      if (kind !== "mic-silent" || !started) return "The warnings aren't running.";
      if (!settings().micSilent.on) return MIC_SILENT_OFF;
      const at = now();
      cleared = null;
      told.delete("mic-silent");
      silent = {
        since: at - settings().micSilent.minutes * 60_000,
        mic: deps.microphone?.name() ?? "your microphone",
        pretend: true,
        until: at + (deps.pretendMs?.() ?? WARNING_PRETEND_MS),
      };
      const { items: own, said } = items(at);
      const codes = activeCodes(own);
      tell(codes, said, at);
      // A rehearsal practises being told, so it is said whatever the clock says.
      const record = told.get("mic-silent");
      if (record && !record.said) {
        record.said = true;
        const words = said.get("mic-silent");
        if (words) sayIt("mic-silent", words);
      }
      update();
      return null;
    },

    remote() {
      const at = now();
      const codes = activeCodes(items(at).items);
      const first = codes[0];
      return { count: countOf(codes), first: first ? { code: first, ...WARNING_DECK[first] } : null };
    },
  };
}
