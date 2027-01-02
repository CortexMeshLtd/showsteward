/**
 * Where the music goes (S-M13): to the stream through OBS (obs-source.ts), and to the streamer by the way
 * they chose. Says so on `music.routing`, plays the test tone, and keeps the app's own Listen player
 * running while it is needed.
 *
 * The Listen player is a hidden page in the window process (decision record 1: the window part runs while
 * in-app listening needs it). It is wanted while "Listen in ShowSteward" is chosen and music plays, and for
 * LISTEN_STAYS_MS after, so a pause does not close it. With no window process running, the Core starts one
 * with no window, as at login for the hotkeys.
 */
import { MUSIC_LISTEN_PARAM, type MusicOutcome, type MusicRouting, type MusicSettingsView } from "@showsteward/protocol";
import type { Music } from "../music/index.js";
import type { Obs } from "../obs/index.js";
import { systemSchedule, type Logger, type Schedule } from "../ports/index.js";
import type { MusicChannel } from "./channel.js";
import { notInObs, PRESS_REPAIR, type MusicObsSource, type MusicObsState } from "./obs-source.js";

/** How long the Listen player stays after the music stops. */
export const LISTEN_STAYS_MS = 5 * 60_000;
/** How long the window process gets to open it before it is started (again). */
export const LISTEN_START_MS = 10_000;
const LISTEN_TRIES = 3;
/** A test tone waits this long for the Listen player to open. */
const TONE_WAITS_MS = 20_000;
const TONE_WAITS_STEP_MS = 100;
export const TONE_MS = 2_000;
/** Quieter than this (-60 dB) is nothing: the tone is far louder. */
const METER_MOVED = 0.001;
/** The music fades out under the tone (the page's own pause fade, and OBS's next meter reading). */
const PAUSE_FADE_MS = 500;

const MAX_SCENES = 200;

export interface MusicOutputsDeps {
  /** Null without an OBS module (SHOWSTEWARD_OBS=off). */
  source: MusicObsSource | null;
  obs: Pick<Obs, "call" | "state" | "watchMeters"> | null;
  channel: Pick<MusicChannel, "connected" | "tone" | "setOutput" | "output">;
  player: Pick<Music, "state" | "subscribe" | "pause" | "play">;
  settings: () => Pick<MusicSettingsView, "listenBy" | "listenDevice">;
  /** The music page's address; null while the overlay server is not running. */
  pageUrl: () => string | null;
  /** This run's key for the Listen player's page (channel.ts). */
  listenKey: string;
  /** A window process is running, so it has heard that the Listen player is wanted. */
  windowProcess: () => boolean;
  /** Starts the window program with no window. */
  startWindowProcess: () => void;
  publish: (routing: MusicRouting) => void;
  /** The address the window process's Listen player should have open; null: none. */
  publishListen: (page: string | null) => void;
  /** "Exclude music from VODs" is about to be switched on: the mixer gives the music a source of its own first (decision 81). */
  beforeExclude?: () => Promise<void>;
  /** The mixer (decision 81) while it is on: the source is in every scene then, and the mixer keeps it silent in some (decision 108). */
  mixer?: () => { musicLeftOut(): string[]; musicScenes(scenes: "all" | readonly string[], heard: boolean): Promise<void> };
  logger: Logger;
  schedule?: Schedule;
}

export interface MusicOutputs {
  start(): void;
  stop(): void;
  routing(): MusicRouting;
  listenPage(): string | null;
  /** The music page came or went, OBS changed, or the window process reported. */
  changed(): void;
  /** How the streamer listens, or the device, changed. */
  settingsChanged(): void;
  repair(scenes: "all" | "before" | readonly string[]): Promise<MusicOutcome>;
  remove(): Promise<MusicOutcome>;
  /** Reads OBS now, then says where the music goes. */
  check(): Promise<MusicRouting>;
  leaveOut(scene: string): Promise<MusicOutcome>;
  setTracks(tracks: readonly boolean[]): Promise<MusicOutcome>;
  excludeFromVods(on: boolean): Promise<MusicOutcome>;
  putInVods(source: string): Promise<MusicOutcome>;
  /** `seconds`: how long it plays; TONE_MS when left out. */
  testTone(output: "stream" | "listen", seconds?: number): Promise<MusicOutcome>;
}

const quote = (name: string): string => `"${name}"`;
const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 3)}...` : text);
const refused = (message: string): MusicOutcome => ({ ok: false, message: clip(message, 300) });
/** The same, naming a button of Audio routing's. */
const refusedThere = (message: string): MusicOutcome => ({ ...refused(message), onRouting: true });
const EARS = "ShowSteward can't check your ears for you.";
const SWITCHED_OFF = "ShowSteward was started without OBS, so it can't add the music to it.";

export function createMusicOutputs(deps: MusicOutputsDeps): MusicOutputs {
  const log = deps.logger.child("music-outputs");
  const schedule = deps.schedule ?? systemSchedule;
  let running = false;
  let lastRouting = "";
  let lastListen: string | null = null;
  /** The music played a moment ago, or a tone is for the Listen player. */
  let lingering = false;
  let cancelLinger: (() => void) | null = null;
  let tonesWaiting = 0;
  let wasPlaying = false;
  let tries = 0;
  let cancelTry: (() => void) | null = null;
  let gaveUp = false;
  const off: (() => void)[] = [];
  const tones = new Map<"stream" | "listen", Promise<MusicOutcome>>();

  /** The queue, or the web player, whose sound the same pages play. */
  const playing = (): boolean => {
    const { nowPlaying, outside } = deps.player.state();
    return ["playing", "loading"].includes(nowPlaying.status) || outside?.playing === true;
  };

  function listenPage(): string | null {
    if (!running || deps.settings().listenBy !== "app" || !(playing() || lingering || tonesWaiting > 0)) return null;
    const url = deps.pageUrl();
    if (url === null) return null;
    const page = new URL(url);
    page.searchParams.set(MUSIC_LISTEN_PARAM, deps.listenKey);
    return page.href;
  }

  /** A window process that does not open the Listen player (there is none, or it is closing) is started again, a few times. */
  function keepListening(): void {
    const wanted = listenPage() !== null;
    if (!wanted || deps.channel.connected("listen")) {
      cancelTry?.();
      cancelTry = null;
      tries = 0;
      gaveUp = false;
      return;
    }
    if (cancelTry || gaveUp) return;
    if (tries > 0 || !deps.windowProcess()) deps.startWindowProcess();
    tries++;
    cancelTry = schedule(() => {
      cancelTry = null;
      if (tries >= LISTEN_TRIES) {
        gaveUp = true;
        log.warn("The Listen player did not open", { tries });
        publish();
      } else keepListening();
    }, LISTEN_START_MS);
  }

  function problem(): string | null {
    const source = deps.source?.state() ?? null;
    if (source?.problem) return source.problem;
    const { listenBy, listenDevice } = deps.settings();
    if (listenBy === "app") {
      if (deps.channel.connected("listen") && deps.channel.output()?.fallback && listenDevice)
        return `${listenDevice.name} is not connected, so you hear the music on your computer's default device. It goes back when you plug it in.`;
      if (gaveUp) return "ShowSteward's own player did not open, so you don't hear the music. Open ShowSteward's window, or listen through OBS monitoring.";
    }
    if (listenBy === "obs" && source?.known && source.inObs && !source.monitoring)
      return `OBS did not switch monitoring on for ${quote(source.name)}. In OBS, open Advanced Audio Properties and choose "Monitor and Output" for it.`;
    return null;
  }

  /** The source in OBS, with the scenes the mixer keeps it silent in among those it is left out of. */
  function sourceNow(): MusicObsState | undefined {
    const source = deps.source?.state();
    const silent = source?.inObs ? new Set(deps.mixer?.().musicLeftOut()) : new Set<string>();
    if (!source || silent.size === 0) return source;
    const quiet = source.scenes.filter((name) => silent.has(name));
    return {
      ...source,
      scenes: source.scenes.filter((name) => !silent.has(name)),
      missingScenes: [...source.missingScenes, ...quiet],
      leftOut: [...source.leftOut, ...quiet],
    };
  }

  function routing(): MusicRouting {
    const source = sourceNow();
    const found = problem();
    const names = (scenes: readonly string[]): string[] => scenes.slice(0, MAX_SCENES).map((name) => clip(name, 256));
    return {
      source: !source?.known ? "unknown" : !source.inObs ? "missing" : deps.channel.connected("stream") ? "connected" : "in-obs",
      scenes: names(source?.scenes ?? []),
      missingScenes: names(source?.missingScenes ?? []),
      monitoring: source?.monitoring ?? false,
      listening: deps.channel.connected("listen"),
      problem: found === null ? null : clip(found, 300),
      hiddenScenes: names(source?.hiddenScenes ?? []),
      takenOut: names(source?.takenOut ?? []),
      newScenes: names(source?.newScenes ?? []),
      leftOut: names(source?.leftOut ?? []),
      removed: source?.removed ?? false,
      volumeDb: source?.volumeDb ?? null,
      tracks: source?.tracks ?? null,
      vodTrack: source?.vodTrack ?? null,
      vod: source?.vod ?? null,
      address: address(),
    };
  }

  /** The music page's address, with the page key and without this run's Listen key, for a browser source in another streaming app. */
  function address(): string | null {
    const url = deps.pageUrl();
    return url !== null && url.length <= 2048 ? url : null;
  }

  function publish(): void {
    if (!running) return;
    const next = routing();
    const key = JSON.stringify(next);
    if (key === lastRouting) return;
    lastRouting = key;
    deps.publish(next);
  }

  function changed(): void {
    if (!running) return;
    const page = listenPage();
    if (page !== lastListen) {
      lastListen = page;
      deps.publishListen(page);
    }
    keepListening();
    publish();
  }

  function onPlayer(): void {
    const is = playing();
    if (is === wasPlaying) return;
    wasPlaying = is;
    cancelLinger?.();
    cancelLinger = null;
    lingering = !is;
    if (!is)
      cancelLinger = schedule(() => {
        lingering = false;
        cancelLinger = null;
        changed();
      }, LISTEN_STAYS_MS);
    gaveUp = false;
    changed();
  }

  const wait = (ms: number): Promise<void> => new Promise((resolve) => void schedule(resolve, ms));

  /** What the tone did in OBS's mixer. Null: the meter moved. */
  async function streamTone(ms: number): Promise<MusicOutcome> {
    if (!deps.obs || !deps.source) return refused(SWITCHED_OFF);
    const state = deps.source.state();
    const { inObs, uuid } = state;
    const name = quote(state.name);
    if (!state.known) return refused(state.problem ?? "OBS is not connected. Open OBS, then try again.");
    const wrong = state.problem;
    if (wrong !== null && (!inObs || uuid === null || !deps.channel.connected("stream")))
      return wrong.endsWith(PRESS_REPAIR) ? refusedThere(wrong) : refused(wrong);
    if (!inObs || uuid === null) return refusedThere(notInObs(state.name));
    if (!deps.channel.connected("stream")) return refusedThere(`${name} is in OBS, but OBS has not loaded it. ${PRESS_REPAIR}`);
    const onAir = await deps.source.onAir();
    if (onAir.status === "not-in-scene") {
      // Audio routing has "Add it there too" while the music is heard somewhere, for scenes it was not left out of.
      const offered = state.scenes.length > 0 && !state.leftOut.includes(onAir.sceneName);
      const why = `${name} is not in the scene on air (${quote(onAir.sceneName)}), so viewers don't hear it.`;
      return offered ? refusedThere(`${why} Press "Add it there too" to add it.`) : refused(`${why} Add it from the OBS page if you want it there.`);
    }
    if (onAir.status === "hidden")
      return refusedThere(`${name} is hidden in the scene on air (${quote(onAir.sceneName)}), so viewers don't hear it. Press Repair to show it.`);
    if (onAir.status !== "on-air") return refused("message" in onAir ? onAir.message : "OBS could not be read. Try again.");
    if (deps.mixer?.().musicLeftOut().includes(onAir.sceneName))
      return refused(
        `Music is left out of the scene on air (${quote(onAir.sceneName)}), so viewers don't hear it. Put it in from the OBS page if you want it there.`,
      );
    let peak = 0;
    const stopWatching = deps.obs.watchMeters((levels) => {
      for (const level of levels) if (level.uuid === uuid) peak = Math.max(peak, level.peak);
    });
    try {
      const played = await deps.channel.tone("stream", ms);
      if (played !== "played") return refusedThere(`${name} could not play the tone. Press Repair, then try again.`);
    } finally {
      stopWatching();
    }
    if (peak > METER_MOVED) return { ok: true, message: clip(`The ${name} meter moved in OBS, so viewers would hear it.`, 300) };
    const muted = await deps.obs.call("GetInputMute", { inputUuid: uuid }).then(
      (data) => data.inputMuted === true,
      () => false,
    );
    return refused(
      muted
        ? `${name} is muted in the OBS mixer, so viewers don't hear it. Click its speaker in OBS.`
        : `The ${name} meter did not move in OBS. Check that its slider in the OBS mixer is up.`,
    );
  }

  async function listenTone(ms: number): Promise<MusicOutcome> {
    const { listenBy, listenDevice } = deps.settings();
    if (listenBy === "off") return refused(`"Don't play it to me" is chosen. Choose how you hear the music first.`);
    if (listenBy === "obs") {
      const state = deps.source?.state();
      if (!state?.known) return refused(deps.source ? "OBS is not connected. Open OBS, then try again." : SWITCHED_OFF);
      if (!state.inObs) return refused(notInObs(state.name));
      if (!state.monitoring) return refused(problem() ?? "OBS's monitoring is not on for the music.");
      if ((await deps.channel.tone("stream", ms)) !== "played") return refused(`${quote(state.name)} could not play the tone. Press Repair, then try again.`);
      return { ok: true, message: `It was sent to OBS's monitoring device. ${EARS}` };
    }
    tonesWaiting++;
    gaveUp = false;
    changed();
    try {
      for (let waited = 0; !deps.channel.connected("listen") && waited < TONE_WAITS_MS; waited += TONE_WAITS_STEP_MS) {
        if (!running || listenPage() === null) break;
        await wait(TONE_WAITS_STEP_MS);
      }
      // It says which device it has straight after it connects.
      for (let i = 0; deps.channel.connected("listen") && !deps.channel.output() && i < 20; i++) await wait(TONE_WAITS_STEP_MS);
      const played = await deps.channel.tone("listen", ms);
      if (played === "away") return refused("ShowSteward's own player did not open. Open ShowSteward's window, then try again.");
      if (played === "failed") return refused("Your computer could not play the tone. Check that it has a sound device, then try again.");
      const output = deps.channel.output();
      const to = output?.name ?? "your computer's default device";
      const instead = output?.fallback && listenDevice ? `${listenDevice.name} is not connected. ` : "";
      return { ok: true, message: clip(`${instead}It was sent to ${to}. ${EARS}`, 300) };
    } finally {
      tonesWaiting--;
      // Kept a while, as after music: the next tone is usually straight after.
      if (!playing()) {
        lingering = true;
        cancelLinger?.();
        cancelLinger = schedule(() => {
          lingering = false;
          cancelLinger = null;
          changed();
        }, LISTEN_STAYS_MS);
      }
      changed();
    }
  }

  /** The music waits for a tone (S-M13 says so), or OBS's meter would move for the music instead. One pause for tones on both paths. */
  let pausedFor = 0;
  async function overQuiet(tone: () => Promise<MusicOutcome>): Promise<MusicOutcome> {
    const mine = pausedFor > 0 || playing();
    if (mine && pausedFor++ === 0) {
      deps.player.pause();
    }
    try {
      if (mine) await wait(PAUSE_FADE_MS);
      return await tone();
    } finally {
      if (mine && --pausedFor === 0)
        await deps.player.play().catch((error: unknown) => log.info("The music did not start again after the test tone", { error }));
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      wasPlaying = playing();
      off.push(deps.player.subscribe(onPlayer));
      deps.channel.setOutput(deps.settings().listenDevice);
      changed();
    },
    stop() {
      running = false;
      cancelLinger?.();
      cancelTry?.();
      cancelLinger = cancelTry = null;
      for (const stop of off.splice(0)) stop();
    },
    routing,
    listenPage,
    changed,
    settingsChanged() {
      if (!running) return;
      deps.channel.setOutput(deps.settings().listenDevice);
      gaveUp = false;
      deps.source?.recheck(); // monitoring on or off
      changed();
    },
    async repair(scenes) {
      if (!deps.source) return refused(SWITCHED_OFF);
      const result = await deps.source.repair(scenes);
      if (result.ok && scenes !== "before" && scenes.length > 0) await deps.mixer?.().musicScenes(scenes, true);
      changed();
      return { ok: result.ok, message: result.message === null ? null : clip(result.message, 300) };
    },
    async check() {
      if (deps.source && deps.obs?.state().status === "connected") {
        try {
          await deps.source.check();
        } catch (err) {
          log.warn("The music source could not be checked", { error: err });
        }
      }
      changed();
      return routing();
    },
    async remove() {
      if (!deps.source) return refused(SWITCHED_OFF);
      const result = await deps.source.remove();
      changed();
      return { ok: result.ok, message: result.message === null ? null : clip(result.message, 300) };
    },
    async leaveOut(scene) {
      if (!deps.source) return refused(SWITCHED_OFF);
      const result = await deps.source.leaveOut(scene);
      if (result.ok) await deps.mixer?.().musicScenes([scene], false);
      changed();
      return { ok: result.ok, message: result.message === null ? null : clip(result.message, 300) };
    },
    async setTracks(tracks) {
      if (!deps.source) return refused(SWITCHED_OFF);
      const result = await deps.source.setTracks(tracks);
      changed();
      return { ok: result.ok, message: result.message === null ? null : clip(result.message, 300) };
    },
    async excludeFromVods(on) {
      if (!deps.source) return refused(SWITCHED_OFF);
      if (on) await deps.beforeExclude?.();
      const result = await deps.source.excludeFromVods(on);
      changed();
      return { ok: result.ok, message: result.message === null ? null : clip(result.message, 300) };
    },
    async putInVods(source) {
      if (!deps.source) return refused(SWITCHED_OFF);
      const result = await deps.source.putInVods(source);
      changed();
      return { ok: result.ok, message: result.message === null ? null : clip(result.message, 300) };
    },
    testTone(output, seconds) {
      // A second click while it plays waits for the same one.
      const now = tones.get(output);
      if (now) return now;
      const ms = seconds === undefined ? TONE_MS : seconds * 1000;
      const tone = overQuiet(() => (output === "stream" ? streamTone(ms) : listenTone(ms))).finally(() => tones.delete(output));
      tones.set(output, tone);
      return tone;
    },
  };
}
