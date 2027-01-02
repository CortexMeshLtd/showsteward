/**
 * The mixer (decision 81; S-64, D-59, K-07): starts and watches the engine, keeps the settings, puts "ShowSteward Mix" in OBS,
 * mutes the streamer's own sources there while the mixer has their sound, and says how it all is.
 *
 * THE STREAMER IS NEVER SILENT. The whole of that is one question, `canCarry`: the mixer is on, its engine answers, OBS is
 * connected, and OBS has the mix's page open. Their own sources are muted only while the answer is yes, and are unmuted within two
 * seconds of it turning to no, whatever turned it: the engine killed or hung, its page or its source gone, OBS or the Core started
 * again. `settle` is the only place that mutes or unmutes. What is muted is written down before it is (their-sources.ts), so a
 * Core that starts after a crash knows what to put back.
 *
 * Switching on, and off, and what a press on the banner does, are the other half: each is a list of steps, one press at a time.
 * Nothing is muted until the last step of switching on; unmuting is the first step of switching off.
 *
 * One value has one writer. The Alerts row's volume and mute are the Alert sounds volume and mute (D-20); the Music row's are the
 * music's Stream volume, and for the headphones its Listen volume (muted is a volume of nothing, as the player's own mute has it).
 */
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  MIXER_DEFAULTS,
  MIXER_FIXED,
  MIXER_LIMITS,
  mixerIsInput,
  type EngineMessage,
  type MixerAddParams,
  type MixerAddResult,
  type MixerApp,
  type MixerChannel,
  type MixerChoices,
  type MixerDevice,
  type MixerLevels,
  type MixerOutcome,
  type MixerPageLink,
  type MixerSampleWhat,
  type MixerSettings,
  type MixerState,
  type MixerUpdateParams,
} from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { MusicEverywhere, MusicObsSource } from "../music-audio/index.js";
import type { Obs } from "../obs/index.js";
import { notConnectedWords, type SceneMemory, type SourceMemory } from "../obs-sources/index.js";
import type { Clock, Logger, Schedule, SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import type { HelperCommand } from "../tray/index.js";
import { mixerArea, mixerHereArea, type MixerHere } from "./area.js";
import { createEars } from "./ears.js";
import { createEngineLink, LINK_TIMES, type LinkState, type LinkTimes, type SpawnEngine, type SpawnRestore } from "./engine-link.js";
import { engineSet, NEVER_HEARD, type EngineSet } from "./engine-set.js";
import { changeGame, keepMix, tidyMixes, type GameMixFrom } from "./game-mix.js";
import { createMixSource } from "./obs-mix.js";
import { createTheirSources } from "./their-sources.js";
import type { Mixer } from "./types.js";

/** In milliseconds. Tests shorten them. */
export interface MixerTimes extends LinkTimes {
  /** The engine's socket gone this long: the streamer's own sources are unmuted. */
  socketGrace: number;
  /** The same for the mix's page in OBS. Reloading one takes less. */
  pageGrace: number;
  /** The page away this long: OBS is asked to load it again, once. */
  refresh: number;
  /** Away this long: "the mixer has stopped" is said. Their own sources were unmuted long before. */
  sayStopped: number;
  /** Switching on waits this long for OBS to load the page. */
  pageWait: number;
  /** An engine started for `choices` or `sample` with the mixer off stops this long after the last of them. */
  borrow: number;
  /** While a meter is on screen, or there is a recording to play again, it stays for longer, up to this. */
  borrowMost: number;
  /** Between two `set`s: a slider being moved. */
  send: number;
  /** Before something OBS refused is tried again. */
  retry: number;
  /** An engine taken over goes on as it was told for this long, until OBS has said which scene is on air. */
  hold: number;
}
const TIMES: Omit<MixerTimes, keyof LinkTimes> = {
  socketGrace: 800,
  pageGrace: 1_300,
  refresh: 3_000,
  sayStopped: 8_000,
  pageWait: 10_000,
  borrow: 60_000,
  borrowMost: 10 * 60_000,
  send: 20,
  retry: 700,
  hold: 3_000,
};
const CHOICES_WAIT_MS = 8_000;
const SAMPLE_WAIT_MS = 5_000;
/** Windows was asked to shut down, and didn't after all. */
const ENDING_MS = 60_000;

/** The music as the mixer uses it. */
export interface MixerMusic {
  /** Its Stream and Listen volumes, 0 to 100. */
  percent(output: "stream" | "listen"): number;
  setPercent(output: "stream" | "listen", percent: number): void;
  /** How loud viewers get it now (Music.streamGain01). */
  gain01(): number;
  /** "Lower music during alerts": by how much; 0: off. */
  dip01(): number;
  /** The apps followed on Music's Sources page: heard as music, beside those picked here (decision 84). */
  followed(): readonly MixerApp[];
  /** ShowSteward has music of its own. */
  has(): boolean;
  setListenDevice(device: MixerDevice | null): void;
  /** Any of the above may have changed. */
  subscribe(listener: () => void): () => void;
  /** Null: there is no OBS. */
  source: Pick<MusicObsSource, "state" | "check" | "everywhere" | "asBefore" | "quietScenes" | "repair"> | null;
  /** The source's state may have changed. */
  onSource(listener: () => void): () => void;
  vodExcluded(): boolean;
  endVodExclusion(): Promise<MixerOutcome>;
}
/** The Alert sounds volume and mute, and the Effect sounds volume, which is only kept here for each game (../alert-audio). */
export interface MixerAlerts {
  state(): { muted: boolean; alertVolume: number; effectVolume: number };
  set(change: { muted?: boolean; alertVolume?: number; effectVolume?: number }): Promise<unknown>;
  subscribe(listener: () => void): () => void;
}

/** The game layouts (decision 77), for a mix for each (decision 82). */
export interface MixerGames {
  /** `id`: the one in use, null for Default. `all`: every game there is; null while that can't be told. */
  now(): { id: string | null; name: string; all: readonly string[] | null };
  subscribe(listener: () => void): () => void;
}

export interface MixerDeps {
  /** The engine's program; null: this copy has none. */
  engine: HelperCommand | null;
  platform: NodeJS.Platform;
  settings: Pick<Settings, "get" | "update" | "subscribe">;
  secrets: Pick<SecretStore, "get" | "set">;
  registerSecret: (value: string) => void;
  /** Null: ShowSteward was started without OBS. */
  obs: Pick<Obs, "call" | "state" | "subscribe" | "onEvent"> | null;
  mixSource: { memory: SourceMemory; scenes: SceneMemory };
  music: MixerMusic;
  alerts: MixerAlerts;
  games: MixerGames;
  overlayPort: () => number | null;
  /** The folder the engine's log goes in. */
  logs: string;
  /** A line for Activity. `stopped`: with a button that opens the mixer. */
  note: (line: { text: string; stopped: boolean }) => void;
  spawn?: SpawnEngine;
  spawnRestore?: SpawnRestore;
  /** For tests: what the engine's program file is now. */
  engineBuild?: (command: string) => string | null;
  times?: Partial<MixerTimes>;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

/** What only the Core itself uses, besides what types.ts says. */
export interface MixerCore extends Mixer {
  /** Muted in OBS by the mixer, by UUID or name, so not a fault: the OBS module, the pre-show check and the VOD's sources ask. */
  isReplaced(input: string): boolean;
  /** Whether viewers can't hear what the mixer has in its place: the microphone, or for programs' sound every game, app and the rest. */
  replacedMuted(input: string): boolean;
  /** Whether all of that is kept out of this scene. */
  replacedSilentIn(input: string, scene: string): boolean;
  /** Mutes that in the mixer. Unmuting programs gives back only those it muted, if it was this that muted them. */
  muteReplaced(input: string, muted: boolean): Promise<void>;
  /** Has the streamer's sound now: viewers hear them through "ShowSteward Mix". */
  carrying(): boolean;
  /** Some of what it muted in OBS is the sound of programs, such as Desktop Audio, and not only a microphone. */
  programsReplaced(): boolean;
  /**
   * The microphones and capture cards in it, as this game's mix would set them (null: Default's). Nothing is changed: it is for
   * who asks the streamer first whether viewers may hear one.
   */
  inputsFor(game: string | null): MixerChannel[];
  /** "ShowSteward Mix" in OBS by UUID, whatever it is called there now. Null: it isn't in OBS, or OBS isn't open. */
  sourceUuid(): string | null;
  /** How loud each sound is before its volume, mute and scene (0 to 1), about 12 times a second and only while somebody listens. */
  onInputs(listener: (inputs: Readonly<Record<string, number>>) => void): () => void;
  /** Windows is signing out: the streamer's own sources are unmuted while OBS is still there. */
  sessionEnding(): Promise<void>;
  /** "Exclude music from VODs" was switched on: it needs the music split. */
  needsSplit(): Promise<void>;
  /** The scenes the music is left out of while the mixer is on, by name: the OBS page shows them as such (decision 108). */
  musicLeftOut(): string[];
  /** The OBS page put the music in these scenes, or left it out of them, by name: the same here, whichever game is in use. */
  musicScenes(scenes: "all" | readonly string[], heard: boolean): Promise<void>;
  health(): HealthStatus;
}

const ok = (message: string | null = null): MixerOutcome => ({ ok: true, message });
const no = (message: string): MixerOutcome => ({ ok: false, message: message.slice(0, 300) });
const bad = (message: string): IpcMethodError => new IpcMethodError("bad_request", message);

const NOT_WINDOWS = "The mixer is for Windows for now.";
const NO_ENGINE = "This copy of ShowSteward has no mixer in it. Install ShowSteward again to get it.";
const NO_OBS = "ShowSteward was started without OBS, so the mixer can't be used.";
const NO_PAGE = "OBS didn't load ShowSteward Mix, so nothing was changed. Try again, or start OBS again first.";
const STILL_MUTED = "OBS didn't unmute your own sources, so the mixer stays on. Try again.";
const MIC_STAYS_MUTED = "Your microphone was muted in OBS, so it's muted in the mixer too. Unmute it when you want to be heard.";
const DEFAULT_UNMUTE_PERCENT = 50;

const outcomeOf = (value: MixerChoices): MixerChoices => ({
  ...value,
  apps: value.apps.filter(({ exe }) => !NEVER_HEARD.includes(exe)),
});

export function createMixer(deps: MixerDeps): MixerCore {
  const { obs, settings, music, alerts, games } = deps;
  const log = deps.logger.child("mixer");
  const times: MixerTimes = { ...LINK_TIMES, ...TIMES, ...deps.times };
  const now = (): number => deps.clock.now().getTime();
  const wait = (ms: number): Promise<void> => new Promise((resolve) => void deps.schedule(resolve, ms));

  let started = false;
  let closing = false;
  /** Windows is ending the session: nothing is muted until it turns out that it isn't. */
  let ending = false;
  /** The steps of switching on, or off, are under way. */
  let going: "on" | "off" | null = null;
  /** The mixer has the streamer's sound: their own sources in OBS are muted, and the pages send theirs to the engine. */
  let has = false;
  /** OBS has another scene collection open, whose own sources haven't been muted yet: the mix's page can be back before it is missed. */
  let otherCollection = false;
  /** Since when it can't have it, while it should. */
  let badSince: number | null = null;
  let refreshed = false;
  let status: Extract<EngineMessage, { kind: "status" }> | null = null;
  let levelsNow: MixerLevels = { levels: {}, talking: false };
  /** With the mixer off, the engine is there for a question until then; `at`: when the last was asked. */
  let borrowed: { until: number; at: number } | null = null;
  let sample: MixerState["sample"] = { doing: null, kept: false };
  /** Asked for, and not begun yet. */
  let sampling = false;
  let onChoices: ((choices: MixerChoices | null) => void) | null = null;
  let choosing: Promise<MixerChoices> | null = null;
  let onSample: ((began: boolean) => void) | null = null;
  let lastState = "";
  let lastRunning: MixerState["running"] = "off";
  /** Activity says that it stopped, and not yet that it is back or was switched off. */
  let toldStopped = false;
  let lastLink = "";
  let lastSent = "";
  /** The scene on air, or the last there was: with OBS away nobody knows, and nothing is made to be heard for that. */
  let lastScene: string | null = null;
  /** The engine was taken over, and is told nothing new until the scene is known, so nothing changes for viewers. */
  let holding = false;
  /** The Music row's volumes before they were muted. */
  const before = { stream: DEFAULT_UNMUTE_PERCENT, listen: DEFAULT_UNMUTE_PERCENT };
  const listeners = new Set<(state: MixerState) => void>();
  const levelListeners = new Set<(levels: MixerLevels) => void>();
  const inputListeners = new Set<(inputs: Readonly<Record<string, number>>) => void>();
  const linkListeners = new Set<() => void>();
  const cleanups: (() => void)[] = [];
  const timers = new Map<string, () => void>();

  const kept = (): MixerSettings => settings.get(mixerArea);
  const here = (): MixerHere => settings.get(mixerHereArea);
  const save = (change: (value: MixerSettings) => MixerSettings): Promise<void> => settings.update(mixerArea, change);
  const saveHere = (change: Partial<MixerHere>): void =>
    void settings
      .update(mixerHereArea, (value) => ({ ...value, ...change }))
      .catch((err: unknown) => log.warn("What the mixer remembers was not saved", { error: err }));
  const said = (what: string) => (err: unknown) => log.warn(what, { error: err });

  const unsupported = deps.platform !== "win32" ? NOT_WINDOWS : deps.engine === null ? NO_ENGINE : null;
  const connected = (): boolean => obs?.state().status === "connected";
  const pageThere = (): boolean => (status?.pages.mix ?? 0) > 0;

  /** One timer of each name: the newest replaces the one before. */
  function arm(name: string, ms: number, run: () => void): void {
    timers.get(name)?.();
    const cancel = deps.schedule(
      () => {
        if (timers.get(name) !== cancel) return;
        timers.delete(name);
        run();
      },
      Math.max(0, ms),
    );
    timers.set(name, cancel);
  }
  function disarm(name: string): void {
    timers.get(name)?.();
    timers.delete(name);
  }

  // ---------------------------------------------------------------- the engine

  const link = createEngineLink({
    command: deps.engine ?? { command: "" },
    secrets: deps.secrets,
    registerSecret: deps.registerSecret,
    port: { get: () => here().port, set: (port) => saveHere({ port }) },
    notPort: deps.overlayPort,
    logs: path.resolve(deps.logs),
    onMessage,
    onState: onLink,
    ...(deps.spawn ? { spawn: deps.spawn } : {}),
    ...(deps.engineBuild ? { build: deps.engineBuild } : {}),
    ...(deps.spawnRestore ? { spawnRestore: deps.spawnRestore } : {}),
    times,
    clock: deps.clock,
    schedule: deps.schedule,
    logger: deps.logger,
  });

  const ears = createEars({
    clock: deps.clock,
    known: {
      get: () => here().earsKnown,
      add: (programs) => {
        const was = here().earsKnown;
        if (programs.some((exe) => !was.includes(exe))) saveHere({ earsKnown: [...new Set([...programs, ...was])].slice(0, 200) });
      },
    },
    adopt(channel, ears01) {
      const volume = Math.round(ears01 * 100);
      if (channel.kind === "music") music.setPercent("listen", volume);
      else
        void save((s) => withChannel(s, channel.id, (c) => ({ ...c, ears: { volume, muted: false } }))).catch(said("A volume moved in Windows was not saved"));
      changed();
    },
    resend: () => sendSoon(),
    later: (ms) => arm("ears", ms, hearEars),
  });
  const withChannel = (s: MixerSettings, id: string, change: (channel: MixerChannel) => MixerChannel): MixerSettings => ({
    ...s,
    channels: s.channels.map((c) => (c.id === id ? change(c) : c)),
  });

  /** Whether viewers hear the music in these scenes, in the mix of every game: it is the streamer's word on the scene, not on a game. */
  const withMusicIn = (s: MixerSettings, scenes: readonly string[], heard: boolean): MixerSettings => {
    const ids = new Set(s.channels.filter((c) => c.kind === "music").map((c) => c.id));
    const change = <T extends { silentIn: string[] }>(one: T): T => {
      const rest = one.silentIn.filter((uuid) => !scenes.includes(uuid));
      return { ...one, silentIn: heard ? rest : [...rest, ...scenes].slice(-MIXER_LIMITS.scenes) };
    };
    return {
      ...s,
      channels: s.channels.map((c) => (ids.has(c.id) ? change(c) : c)),
      mixes: Object.fromEntries(
        Object.entries(s.mixes).map(([game, mix]) => [game, Object.fromEntries(Object.entries(mix).map(([id, one]) => [id, ids.has(id) ? change(one) : one]))]),
      ),
    };
  };

  /** A channel with the volumes that belong to somebody else in their place. */
  function actual(channel: MixerChannel): MixerChannel {
    if (channel.kind === "alerts") {
      const { alertVolume, muted } = alerts.state();
      return { ...channel, volume: Math.round(alertVolume), muted };
    }
    if (channel.kind === "music") {
      const at = (output: "stream" | "listen"): { volume: number; muted: boolean } => {
        const percent = music.percent(output);
        return percent > 0 ? { volume: percent, muted: false } : { volume: before[output], muted: true };
      };
      // With the mixer off, OBS has the say of where it is heard.
      const quiet = mixing() ? [] : (music.source?.quietScenes() ?? []);
      const silentIn = quiet.length > 0 ? [...new Set([...channel.silentIn, ...quiet])].slice(0, MIXER_LIMITS.scenes) : channel.silentIn;
      return { ...channel, ...at("stream"), ears: at("listen"), silentIn };
    }
    return channel;
  }
  const channelsNow = (): MixerChannel[] => kept().channels.map(actual);
  /** The followed apps no sound has yet: one picked as a sound of its own, or as a game, stays there, or it would be heard twice. */
  function followedApps(): MixerApp[] {
    const taken = new Set([...NEVER_HEARD, ...kept().channels.flatMap((c) => c.apps.map((app) => app.exe))]);
    const mine = kept().channels.find((c) => c.kind === "music")?.apps.length ?? 0;
    return music
      .followed()
      .filter((app, i, all) => !taken.has(app.exe) && all.findIndex((other) => other.exe === app.exe) === i)
      .slice(0, Math.max(0, MIXER_LIMITS.picks - mine));
  }
  /** The channels as they are heard: the music with the followed apps in it. */
  function heardNow(): MixerChannel[] {
    const followed = followedApps();
    return channelsNow().map((c) => (c.kind === "music" && followed.length > 0 ? { ...c, apps: [...c.apps, ...followed] } : c));
  }
  const own01 = ({ ears: { volume, muted } }: MixerChannel): number => (muted ? 0 : volume / 100);

  /** The engine is there for the whole mix, and not only for a question with the mixer off. */
  const mixing = (): boolean => kept().on || going === "on";

  /** The game whose mix the volumes are that belong to the player and the alert sounds; undefined: the mixer has been off since. */
  let follows: string | null | undefined;
  const mixFrom = (): GameMixFrom => ({
    actual: channelsNow(),
    follows: follows === kept().game,
    held: new Set([...mutedFor.values()].flatMap((ids) => [...ids])),
    effects: alerts.state().effectVolume,
  });
  /** One after another, as each starts from what the one before it put there. */
  let gameWork: Promise<void> = Promise.resolve();
  /** The mix of the game in use, while the mixer is on. */
  function followGame(): Promise<void> {
    gameWork = gameWork
      .then(async () => {
        if (!mixing()) return void (follows = undefined);
        const to = games.now().id;
        if (kept().game === to) return void (follows = to);
        const { settings: next, elsewhere } = changeGame(kept(), to, mixFrom());
        const saving = save((s) => ({ ...s, game: next.game, mixes: next.mixes, channels: next.channels }));
        follows = to;
        const [song, alert] = [elsewhere.get("music"), elsewhere.get("alerts")];
        if (song) setMusic("stream", song, false);
        const effects = alert?.effects === undefined ? {} : { effectVolume: alert.effects };
        const setting = alert && alerts.set({ alertVolume: alert.volume, muted: alert.muted, ...effects });
        changed(); // heard at once
        await saving;
        await setting;
        log.info("The mix is another game's", { game: to });
      })
      .catch(said("The mix of the game picked could not be put in place"));
    return gameWork;
  }

  function setNow(): EngineSet {
    const { splitMusic, headphones, earsBefore } = kept();
    const all = heardNow();
    const wantLevels = levelListeners.size + inputListeners.size > 0;
    const rest = {
      splitMusic,
      dipMusic01: music.dip01(),
      musicGain01: music.gain01(),
      overlayPort: deps.overlayPort() ?? 8317,
      levels: wantLevels,
      headphones,
      earsBefore,
    };
    if (!mixing()) {
      // Off: the microphone alone, only while it is recorded or its meter is on screen, and never sent or played to anybody.
      const mic = wantLevels || sampling || sample.doing !== null ? all.filter((c) => c.kind === "mic") : [];
      return engineSet({ ...rest, mixing: false, channels: mic, onAir: null, ears01: () => 0 });
    }
    const set = engineSet({ ...rest, mixing: true, channels: all, onAir: lastScene, ears01: (channel) => ears.sent(channel, own01(channel)) });
    // Until the streamer's own sources are muted it would be heard twice: the page is loaded, and waits.
    return going === "on" && !has ? { ...set, channels: set.channels.map((c) => ({ ...c, heard: false })) } : set;
  }
  function send(): void {
    disarm("send");
    if (link.state() !== "up" || (holding && mixing())) return;
    const set = setNow();
    const text = JSON.stringify(set);
    if (text === lastSent) return;
    lastSent = text;
    link.send(set);
  }
  function endHold(): void {
    if (!holding) return;
    holding = false;
    disarm("hold");
    sendSoon();
  }
  /** At once for the first of several, then the newest every so often. */
  function sendSoon(): void {
    if (!timers.has("send")) arm("send", times.send, send);
  }

  function hearEars(): void {
    if (status && mixing()) ears.heard(channelsNow(), status.channels, own01);
  }

  function onMessage(message: EngineMessage): void {
    switch (message.kind) {
      case "hello":
        return;
      case "status": {
        const pages = status?.pages;
        status = message;
        if (kept().on && JSON.stringify(message.earsBefore) !== JSON.stringify(kept().earsBefore))
          void save((s) => ({ ...s, earsBefore: message.earsBefore })).catch(said("How Windows' sliders were was not saved"));
        hearEars();
        if (pages?.mix !== message.pages.mix) void settle();
        return publish();
      }
      case "levels": {
        const levels: MixerLevels["levels"] = {};
        for (const { id } of kept().channels) {
          const level = message.levels[id];
          if (level !== undefined) levels[id] = Math.max(0, Math.min(1, level));
        }
        levelsNow = { levels, talking: message.talking };
        for (const listener of [...levelListeners]) listener(levelsNow);
        for (const listener of [...inputListeners]) listener(message.inputs);
        return;
      }
      case "choices":
        return onChoices?.({ devices: message.devices, outputs: message.outputs, apps: message.apps });
      case "sample": {
        const { what, state, kept: keptNow } = message;
        sample = { doing: state === "recording" || state === "playing" ? `${state}-${what}` : null, kept: keptNow };
        onSample?.(state !== "failed");
        // The microphone is let go of once it has been recorded.
        return changed();
      }
    }
  }

  function onLink(state: LinkState): void {
    // Whatever was last heard was of another engine, or another connection to it.
    status = null;
    sample = { doing: null, kept: false };
    if (state === "up") {
      lastSent = "";
      ears.reset();
      holding = link.tookOver() && obs !== null && lastScene === null;
      if (holding) arm("hold", times.hold, endHold);
      send();
      // Its key is another one, and its port may have moved: so is the mix's address.
      if (mixing()) void mix?.readdress().catch(said("ShowSteward Mix's address in OBS could not be put right"));
    } else {
      onChoices?.(null);
      onSample?.(false);
      if (state === "stopped") putSlidersBack();
    }
    void settle();
    publish();
  }

  /**
   * Windows' sliders as they were, while no engine is there. One that is told to stop puts back what is open; Windows remembers a
   * closed program's slider too, so what is left waits until each is opened again.
   */
  function putSlidersBack(): void {
    const { earsBefore } = kept();
    if (Object.keys(earsBefore).length === 0 || unsupported !== null || closing) return;
    link.restore(earsBefore, (exe) => {
      if (!(exe in kept().earsBefore)) return;
      void save((s) => ({ ...s, earsBefore: Object.fromEntries(Object.entries(s.earsBefore).filter(([other]) => other !== exe)) })).catch(
        said("A slider put back in Windows was not noted"),
      );
    });
  }
  async function stopEngine(): Promise<void> {
    await link.stop();
    if (!mixing()) putSlidersBack();
  }

  // ---------------------------------------------------------------- OBS

  const mix = obs
    ? createMixSource({
        obs,
        pageUrl: () => {
          const [port, keys] = [link.port(), link.keys()];
          return port === null || keys === null ? null : `http://127.0.0.1:${port}/mix?key=${keys.mix}`;
        },
        wanted: () => !closing && going !== "off" && mixing(),
        memory: deps.mixSource.memory,
        scenes: deps.mixSource.scenes,
        sound: { get: () => here().sound, set: (sound) => saveHere({ sound }) },
        onChange: () => publish(),
        clock: deps.clock,
        schedule: deps.schedule,
        logger: deps.logger,
      })
    : null;
  const theirs = obs
    ? createTheirSources({
        obs,
        muted: { get: () => kept().mutedInObs, set: (mutedInObs) => save((s) => ({ ...s, mutedInObs })) },
        micMuted: () => kept().channels.some((c) => c.kind === "mic" && c.muted),
        // Off, so what is on air is OBS's own: switched on again, the mixer would otherwise mute somebody who is talking.
        micUnmuted() {
          if (kept().on) return;
          void save((s) => withChannel(s, "mic", (c) => ({ ...c, muted: false }))).catch(said("That the microphone was unmuted was not saved"));
          changed();
        },
        onChange: () => publish(),
        logger: deps.logger,
      })
    : null;

  /** The mixer's channels that carry what this OBS source did. */
  const standsFor = (input: string): MixerChannel[] => {
    const kind = theirs?.replaced(input) ?? null;
    if (kind === null) return [];
    return kept().channels.filter((c) => (kind === "input" ? c.kind === "mic" : ["game", "app", "rest"].includes(c.kind)));
  };
  /** What was muted through an OBS source, to unmute the same. */
  const mutedFor = new Map<string, ReadonlySet<string>>();

  const canCarry = (): boolean =>
    kept().on && going !== "off" && !closing && !ending && unsupported === null && link.state() === "up" && connected() && pageThere();

  function setHas(next: boolean): void {
    if (has === next) return;
    has = next;
    log.info(next ? "The mixer has the streamer's sound" : "OBS uses the streamer's own sources");
    tellPages();
    publish();
  }
  function tellPages(): void {
    const key = JSON.stringify([pageLink("alerts"), pageLink("music")]);
    if (key === lastLink) return;
    lastLink = key;
    for (const listener of [...linkListeners]) listener();
  }

  let settling: Promise<void> | null = null;
  let again = false;
  /** Looks at whether the mixer can have the streamer's sound, and mutes or unmutes their own sources to match. */
  function settle(): Promise<void> {
    again = true;
    if (settling) return settling;
    const run = (async () => {
      while (again) {
        again = false;
        try {
          await settleOnce();
        } catch (err) {
          log.warn("The streamer's own sources in OBS could not be changed yet", { error: err });
          arm("retry", times.retry, () => void settle());
        }
        await Promise.resolve();
      }
    })();
    settling = run;
    void run.finally(() => (settling = null));
    return run;
  }

  async function settleOnce(): Promise<void> {
    if (!theirs) return;
    if (canCarry()) {
      badSince = null;
      refreshed = false;
      disarm("bad");
      if (has && !otherCollection) return;
      otherCollection = false;
      let muted = false;
      try {
        await theirs.mute(canCarry);
        muted = canCarry();
      } finally {
        // Cut short: some may still be heard, so it is done again.
        if (!muted) otherCollection = has;
      }
      if (muted) setHas(true);
      else again = true;
      return;
    }
    if (!connected()) {
      // OBS has gone, and its pages with it. What is muted in it is seen to as it comes back.
      badSince = null;
      return setHas(false);
    }
    const on = kept().on && going !== "off" && !closing && !ending;
    if (on) badSince ??= now();
    // Off, or nothing there to wait for: at once.
    const grace = !on || link.gone() ? 0 : link.state() === "up" ? times.pageGrace : times.socketGrace;
    const away = badSince === null ? 0 : now() - badSince;
    const due: number[] = [];
    if (away >= grace) {
      setHas(false);
      if (theirs.any() && !(await theirs.unmute())) arm("retry", times.retry, () => void settle());
    } else due.push(grace);
    if (!on) return void (badSince = null);
    if (link.state() === "up" && going === null) {
      if (away < times.refresh) due.push(times.refresh);
      else if (!refreshed) {
        refreshed = true;
        await mix?.refresh().catch(said("OBS did not load ShowSteward Mix again"));
      }
      if (away < times.sayStopped) due.push(times.sayStopped);
      publish();
    }
    if (due.length > 0) arm("bad", Math.min(...due) - away, () => void settle());
  }

  /** The music's own source: in every scene while the mixer is on. */
  async function musicIn(): Promise<string | null> {
    if (!music.source) return null;
    const { ok: done, message } = await music.source.everywhere(async (change) => {
      const was = here().music;
      const join = (key: "added" | "leftOut" | "hidden" | "quiet"): string[] =>
        [...new Set([...change[key], ...(was?.[key] ?? [])])].slice(0, MIXER_LIMITS.scenes);
      const all: MusicEverywhere = {
        added: join("added"),
        leftOut: join("leftOut"),
        hidden: join("hidden"),
        quiet: join("quiet"),
        removed: was?.removed ?? change.removed,
        absent: was?.absent ?? change.absent,
      };
      await settings.update(mixerHereArea, (value) => ({ ...value, music: all }));
      // A scene the streamer had kept it out of goes on without it: the mixer keeps it silent there (decision 108).
      if (change.quiet.length > 0) await save((s) => withMusicIn(s, change.quiet, false));
    });
    return done ? null : (message ?? "The music's own source could not be added to OBS.");
  }
  async function musicOut(): Promise<void> {
    const change = here().music;
    if (!change || !music.source) return;
    // It wasn't in OBS before, and is needed now: they have music of their own.
    if (!(change.absent && music.has())) {
      await music.source.asBefore(change);
      // OBS has the say of these again: what is changed there meanwhile holds when the mixer goes on.
      if (change.quiet.length > 0) await save((s) => withMusicIn(s, change.quiet, true));
    }
    saveHere({ music: null });
  }

  /** The mixer is off, and OBS is here: anything of it that was left behind goes. */
  async function tidy(): Promise<void> {
    if (!mix || !connected() || mixing()) return;
    await settle();
    if (mixing()) return;
    if (deps.mixSource.memory.list().length > 0) {
      const { ok: gone, message } = await mix.remove();
      if (!gone) log.info("ShowSteward Mix could not be taken out of OBS yet", { message });
    }
    if (here().music && music.source) {
      await music.source.check();
      if (!mixing()) await musicOut();
    }
  }

  // ---------------------------------------------------------------- switching it on and off

  /** One press at a time. */
  let work: Promise<unknown> = Promise.resolve();
  function inTurn<T>(job: () => Promise<T>): Promise<T> {
    const next = work.then(job);
    work = next.catch(() => undefined);
    return next;
  }

  /** Waits for OBS to have the mix's page open, and has it loaded again half way. */
  async function pageComes(): Promise<boolean> {
    const from = now();
    let asked = false;
    while (!pageThere()) {
      if (closing || link.state() !== "up" || !connected() || now() - from >= times.pageWait) return false;
      if (!asked && now() - from >= times.refresh) {
        asked = true;
        await mix?.refresh().catch(said("OBS did not load ShowSteward Mix again"));
      }
      await wait(times.poll);
    }
    return true;
  }

  function cannot(): string | null {
    if (unsupported !== null) return unsupported;
    if (!obs || !mix) return NO_OBS;
    if (!connected()) return `The mixer goes through OBS. ${notConnectedWords(obs.state())}`;
    return null;
  }

  async function switchOn(): Promise<MixerOutcome> {
    if (kept().on) return running() === "stopped" ? startAgain() : ok();
    const why = cannot();
    if (why !== null || !mix) return no(why ?? NO_OBS);
    going = "on";
    borrowed = null;
    disarm("borrow");
    publish();
    const wasThere = mix.state()?.uuid != null;
    try {
      const undo = async (message: string): Promise<MixerOutcome> => {
        going = null;
        if (connected() && !wasThere) await mix.remove().catch(said("ShowSteward Mix could not be taken out of OBS again"));
        await musicOut().catch(said("The music's own source could not be put back as it was"));
        await stopEngine();
        return no(message);
      };
      const engine = await link.up();
      if (engine !== null) return await undo(engine);
      holding = false; // the streamer is here
      lastSent = "";
      send();
      if (music.vodExcluded() && !kept().splitMusic) await save((s) => ({ ...s, splitMusic: true }));
      const musicSaid = await musicIn();
      const put = await mix.everywhere();
      if (!put.ok) return await undo(put.message ?? "ShowSteward Mix could not be put in your OBS scenes.");
      if (!(await pageComes())) return await undo(link.why() ?? NO_PAGE);
      if (closing) return no(NO_PAGE);
      // Muted in OBS by their own hand: the mixer, which has another microphone switch, must not be what puts them on stream.
      const quiet = kept().channels.some((c) => c.kind === "mic" && !c.muted) && (await theirs?.micsMutedByHand()) === true;
      theirs?.forgetByHand();
      await followGame();
      await save((s) => ({ ...(quiet ? withChannel(s, "mic", (c) => ({ ...c, muted: true })) : s), on: true, setUp: true }));
      await settle();
      going = null;
      send();
      deps.note({ text: "The mixer is on", stopped: false });
      const notes = [
        ...(quiet ? [MIC_STAYS_MUTED] : []),
        ...(musicSaid === null ? [] : [`The mixer is on, but the music's own source isn't in every scene. ${musicSaid}`]),
      ];
      return ok(notes.length === 0 ? null : notes.join(" ").slice(0, 300));
    } finally {
      going = null;
      sendSoon();
      publish();
    }
  }

  async function switchOff(): Promise<MixerOutcome> {
    if (!kept().on) return ok();
    going = "off";
    publish();
    try {
      // First: nothing else may use up the time, or go wrong before it.
      await settle();
      let back = !connected() || !theirs?.any();
      for (let i = 0; i < 4 && !back; i++) {
        if (i > 0) await wait(times.retry);
        back = !connected() || (await theirs!.unmute());
      }
      if (!back) {
        going = null;
        void settle();
        return no(STILL_MUTED);
      }
      // The volumes there are now are kept for this game: until the mixer is on again they are nobody's.
      await gameWork;
      const from = mixFrom();
      await save((s) => ({ ...keepMix(s, from), on: false }));
      follows = undefined;
      going = null;
      await tidy().catch(said("What the mixer had put in OBS could not all be taken out yet"));
      await stopEngine();
      status = null;
      deps.note({ text: "The mixer is off, and OBS uses your own sources again", stopped: false });
      if (!theirs?.any()) return ok(null);
      return ok(
        connected()
          ? "The mixer is off. Your microphone stays muted in OBS, as you had muted it."
          : "The mixer is off. Your own sources are unmuted as soon as OBS is open again.",
      );
    } finally {
      going = null;
      publish();
    }
  }

  /** "Start it again". */
  async function startAgain(): Promise<MixerOutcome> {
    const why = cannot();
    if (why !== null || !mix) return no(why ?? NO_OBS);
    const engine = await link.up();
    if (engine !== null) return no(engine);
    send();
    const put = await mix.everywhere();
    if (!put.ok) return no(put.message ?? "ShowSteward Mix could not be put in your OBS scenes.");
    if (!pageThere()) await mix.refresh().catch(said("OBS did not load ShowSteward Mix again"));
    if (!(await pageComes())) return no("OBS didn't load ShowSteward Mix, so it still uses your own sources. Start OBS again, then try again.");
    await settle();
    return ok();
  }

  // ---------------------------------------------------------------- a question with the mixer off

  async function borrow(): Promise<void> {
    if (unsupported !== null) throw new IpcMethodError("unavailable", unsupported);
    const why = link.state() === "up" ? null : await link.up();
    if (why !== null) throw new IpcMethodError("unavailable", why);
    if (mixing()) return;
    borrowed = { until: now() + times.borrow, at: now() };
    arm("borrow", times.borrow, giveBack);
    send();
  }
  function giveBack(): void {
    if (!borrowed || mixing()) return void (borrowed = null);
    const left = borrowed.until - now();
    // A meter on screen (the first set-up) or a recording keeps it, but not for ever.
    const watched = (levelListeners.size > 0 || sample.kept) && now() - borrowed.at < times.borrowMost;
    if (left > 0 || watched || sampling || sample.doing !== null) return arm("borrow", Math.max(left, times.borrow / 4), giveBack);
    borrowed = null;
    void inTurn(async () => {
      if (!mixing() && !borrowed) await stopEngine();
    }).catch(said("The mixer's engine could not be stopped"));
  }

  // ---------------------------------------------------------------- what it says

  function running(): MixerState["running"] {
    if (unsupported !== null || !obs) return "off";
    if (going === "on") return "starting";
    if (!kept().on || going === "off") return "off";
    switch (link.state()) {
      case "stopped":
        return "stopped";
      case "off":
      case "starting":
      case "lost":
        return "starting";
      case "up":
        return connected() && !has && badSince !== null && now() - badSince >= times.sayStopped ? "stopped" : "running";
    }
  }

  function why(is: MixerState["running"]): string | null {
    if (unsupported !== null) return unsupported;
    const found = mix?.state() ?? null;
    if (is === "stopped") {
      if (link.state() === "stopped") return link.why();
      if (found && found.uuid === null) return "ShowSteward Mix isn't in OBS any more. Start the mixer again to put it back.";
      return "OBS doesn't have ShowSteward Mix open.";
    }
    if (is !== "running") return null;
    if (found?.problem) return found.problem;
    if (found?.muted) return `"${found.name}" is muted or turned right down in OBS, so viewers don't hear the mixer.`.slice(0, 300);
    return null;
  }

  function fromWords(channel: MixerChannel, open: readonly string[]): string {
    const { kind, apps, device } = channel;
    const names = (list: readonly MixerApp[]): string[] => list.map((app) => app.name);
    const openNow = names(apps.filter((app) => open.includes(app.exe)));
    switch (kind) {
      case "mic":
        return device?.name || "Your computer's default microphone";
      case "device":
        return device?.name || channel.name;
      case "game":
        return [...openNow, ...(device ? [device.name] : [])].join(", ") || (apps[0]?.name ?? "Choose your game");
      case "app":
        return apps[0]?.name ?? channel.name;
      case "rest":
        return "Everything else on this PC";
      case "alerts":
        return "ShowSteward";
      case "music":
        return ["ShowSteward", ...names(apps)].join(", ");
    }
  }

  function gameNow(): MixerState["game"] {
    const { id, name, all } = games.now();
    return id === null && !all?.length ? null : { id, name };
  }

  function state(): MixerState {
    const s = kept();
    const is = running();
    const obsNow = obs?.state();
    const scenes = connected() ? (obsNow?.scenes ?? []) : [];
    const followed = followedApps();
    return {
      supported: unsupported === null,
      on: unsupported === null && going !== "off" && (s.on || going === "on"),
      setUp: s.setUp,
      running: is,
      why: why(is)?.slice(0, 300) ?? null,
      channels: channelsNow().map((channel) => {
        const found = status?.channels[channel.id];
        const open = found?.open ?? [];
        const also = channel.kind === "music" && followed.length > 0 ? followed : null;
        const from = fromWords(also ? { ...channel, apps: [...channel.apps, ...also] } : channel, open).slice(0, 200);
        return { ...channel, status: { state: found?.state ?? "waiting", why: found?.why ?? null, open, from, ...(also ? { followed: also } : {}) } };
      }),
      game: gameNow(),
      splitMusic: s.splitMusic,
      headphones: s.headphones,
      headphonesMissing: status?.headphonesMissing ?? false,
      sample: { ...sample },
      scenes: scenes.slice(0, MIXER_LIMITS.scenes).map(({ uuid, name }) => ({ uuid, name: name.slice(0, 256) })),
      onAir: connected() ? (obsNow?.currentScene?.uuid ?? null) : null,
      replaces: (s.on && !has ? [] : (theirs?.names() ?? [])).slice(0, 50).map((name) => name.slice(0, 256)),
      missingScenes: (s.on ? (mix?.state()?.missing ?? []) : []).slice(0, MIXER_LIMITS.scenes).map((name) => name.slice(0, 256)),
      obs: connected(),
    };
  }

  function publish(): void {
    if (!started) return;
    const next = state();
    if (next.running !== lastRunning) {
      lastRunning = next.running;
      // Started again it is "starting" in between, whether that works or not.
      if (next.running === "stopped" && !toldStopped) deps.note({ text: "The mixer stopped, so OBS is using your own sources again", stopped: true });
      else if (next.running === "running" && toldStopped) deps.note({ text: "The mixer is running again", stopped: false });
      if (next.running !== "starting") toldStopped = next.running === "stopped";
    }
    const text = JSON.stringify(next);
    if (text === lastState) return;
    lastState = text;
    for (const listener of [...listeners]) listener(next);
  }
  /** Something the engine is told, and the screens show. */
  function changed(): void {
    sendSoon();
    publish();
  }

  function pageLink(page: "alerts" | "music"): MixerPageLink {
    const [port, keys] = [link.port(), link.keys()];
    if (!has || link.state() !== "up" || port === null || keys === null) return null;
    return { url: `ws://127.0.0.1:${port}/sound/in/${page}?key=${keys.input}` };
  }

  // ---------------------------------------------------------------- changes

  function channelOf(id: string): MixerChannel {
    const channel = kept().channels.find((c) => c.id === id);
    if (!channel) throw bad("That sound isn't in the mixer any more.");
    return channel;
  }
  /** The streamer wants the music in these scenes: it is there in OBS too, also when the mixer goes off. */
  async function musicStaysIn(scenes: readonly string[]): Promise<void> {
    // How OBS is now, which may not have been read since it opened.
    if (!mixing() && connected()) await music.source?.check();
    const quiet = mixing() ? [] : (music.source?.quietScenes() ?? []);
    const missing = (obs?.state().scenes ?? []).filter((s) => scenes.includes(s.uuid) && quiet.includes(s.uuid)).map((s) => s.name);
    if (missing.length > 0) {
      const { ok: done, message } = await music.source!.repair(missing);
      if (!done) throw bad(message ?? "ShowSteward could not put the music in that scene in OBS.");
    }
    const was = here().music;
    if (!was) return;
    const others = (uuids: string[]): string[] => uuids.filter((uuid) => !scenes.includes(uuid));
    saveHere({ music: { ...was, added: others(was.added), leftOut: others(was.leftOut), hidden: others(was.hidden), quiet: others(was.quiet) } });
  }
  const isFixed = (kind: string): boolean => (MIXER_FIXED as readonly string[]).includes(kind);

  /** A program is one sound's only, or it would be heard twice. */
  function checkApps(id: string | null, apps: readonly MixerApp[]): MixerApp[] {
    const unique = apps.filter((app, i) => apps.findIndex((other) => other.exe === app.exe) === i);
    for (const app of unique) {
      if (NEVER_HEARD.includes(app.exe)) throw bad(`${app.name} can't be a sound of its own.`);
      const holder = kept().channels.find((c) => c.id !== id && c.apps.some((other) => other.exe === app.exe));
      if (holder) throw bad(`${app.name} is in "${holder.name}" already.`);
    }
    return unique;
  }

  async function update({ id, change }: MixerUpdateParams): Promise<MixerChannel> {
    const channel = channelOf(id);
    const { kind } = channel;
    const refuse = (asked: boolean, what: string): void => {
      if (asked) throw bad(`"${channel.name}" has no ${what}.`);
    };
    refuse(change.name !== undefined && isFixed(kind), "name of its own");
    refuse(change.voice !== undefined && (kind !== "mic" || change.voice === null), "voice");
    refuse(change.duck !== undefined && change.duck > 0 && kind === "mic", '"Lower it while I talk"');
    refuse(change.apps !== undefined && !["game", "music", "app"].includes(kind), "programs");
    refuse(change.apps !== undefined && kind === "app" && change.apps.length !== 1, "more or fewer programs than one");
    refuse(change.device !== undefined && !["mic", "game", "device"].includes(kind), "microphone or capture card");
    refuse(change.device === null && kind === "device", "other sound than its capture card or microphone");
    const { volume, muted, ears: heard, ...rest } = change;
    const next: Partial<MixerChannel> = { ...rest };
    if (change.apps) next.apps = checkApps(id, change.apps);
    if (kind === "alerts") {
      if (volume !== undefined || muted !== undefined)
        await alerts.set({ ...(volume === undefined ? {} : { alertVolume: volume }), ...(muted === undefined ? {} : { muted }) });
    } else if (kind === "music") {
      if (volume !== undefined || muted !== undefined)
        setMusic("stream", { ...actual(channel), ...(volume === undefined ? {} : { volume }), ...(muted === undefined ? {} : { muted }) }, muted === undefined);
      if (heard !== undefined) setMusic("listen", heard, heard.muted === actual(channel).ears.muted);
    } else {
      if (volume !== undefined) next.volume = volume;
      if (muted !== undefined) next.muted = muted;
    }
    if (heard !== undefined && kind !== "music") next.ears = heard;
    if (Object.keys(next).length > 0) {
      endHold();
      const saving = save((s) => withChannel(s, id, (c) => ({ ...c, ...next })));
      changed(); // heard at once
      await saving;
    }
    changed();
    // OBS has the streamer's own microphone, kept muted because this one was.
    if (kind === "mic" && muted === false && !has) void settle();
    return actual(channelOf(id));
  }
  /** The player's own mute is a volume of nothing. `slid`: only the slider was moved, which ends a mute as it does in the player. */
  function setMusic(output: "stream" | "listen", to: { volume: number; muted: boolean }, slid: boolean): void {
    if (to.volume > 0) before[output] = to.volume;
    music.setPercent(output, to.muted && !slid ? 0 : to.volume);
  }

  function insert(channel: MixerChannel, at: number): Promise<void> {
    if (kept().channels.length >= MIXER_LIMITS.channels) throw bad(`The mixer has room for ${MIXER_LIMITS.channels} sounds. Take one out first.`);
    const saving = save((s) => ({ ...s, channels: [...s.channels.slice(0, at), channel, ...s.channels.slice(at)] }));
    changed();
    return saving;
  }

  async function add(params: MixerAddParams): Promise<MixerAddResult> {
    const id = params.kind === "rest" ? "rest" : `${params.kind}-${randomUUID().slice(0, 8)}`;
    const base: MixerChannel = { ...MIXER_DEFAULTS.channels[1]!, id, kind: params.kind, name: "Everything else", volume: 65, duck: 0 };
    let channel = base;
    if (params.kind === "app") channel = { ...base, name: params.app.name.slice(0, MIXER_LIMITS.name), apps: checkApps(null, [params.app]) };
    else if (params.kind === "device") {
      if (kept().channels.some((c) => c.device?.id === params.device.id)) throw bad(`${params.device.name || "That device"} is in the mixer already.`);
      // Not in the headphones to begin with: a microphone heard back would surprise.
      channel = { ...base, name: params.device.name.slice(0, MIXER_LIMITS.name) || "Capture card", device: params.device, ears: { volume: 60, muted: true } };
    } else if (kept().channels.some((c) => c.kind === "rest")) throw bad("Everything else on this PC is in the mixer already.");
    await insert(channel, kept().channels.length);
    return { id };
  }

  // ---------------------------------------------------------------- following what it depends on

  let wasConnected = false;
  function onObs(): void {
    const is = connected();
    const onAir = obs?.state().currentScene?.uuid ?? null;
    if (onAir !== null && onAir !== lastScene) {
      lastScene = onAir;
      endHold();
      send();
    }
    if (is !== wasConnected) {
      wasConnected = is;
      badSince = null;
      refreshed = false;
      if (is) onOpen();
      void settle();
    }
    publish();
  }
  /** OBS is here, or has another scene collection open. */
  function onOpen(): void {
    void theirs?.look().catch(said("OBS's sound sources could not be read"));
    if (mixing()) return;
    void inTurn(tidy).catch(said("What the mixer had put in OBS could not all be taken out yet"));
  }
  function onObsEvent(type: string): void {
    if (type === "InputCreated") arm("look", 300, () => void theirs?.look().catch(said("OBS's sound sources could not be read")));
    else if (type === "CurrentSceneCollectionChanged") {
      otherCollection = true;
      onOpen();
      if (kept().on) void inTurn(musicIn).catch(said("The music's own source could not be put in this scene collection"));
      void settle();
    }
  }

  const mixer: MixerCore = {
    start() {
      if (started) return Promise.resolve();
      started = true;
      for (const output of ["stream", "listen"] as const) before[output] = music.percent(output) || DEFAULT_UNMUTE_PERCENT;
      if (obs) {
        cleanups.push(obs.subscribe(onObs), obs.onEvent(onObsEvent), theirs!.start());
        mix!.start();
      }
      cleanups.push(
        // A set-up file, a profile or a backup in its place, or one of this module's own changes.
        settings.subscribe(mixerArea, () => {
          changed();
          void followGame();
        }),
        games.subscribe(() => {
          void followGame();
          publish();
        }),
        alerts.subscribe(changed),
        music.subscribe(() => {
          for (const output of ["stream", "listen"] as const) before[output] = music.percent(output) || before[output];
          changed();
        }),
        // A scene made while the mixer is on: the music goes in it without asking, as the mix does.
        music.onSource(() => {
          if (!kept().on || going !== null || (music.source?.state().newScenes.length ?? 0) === 0) return;
          arm("music", times.retry, () => {
            if (kept().on && (music.source?.state().newScenes.length ?? 0) > 0) void inTurn(musicIn).catch(said("The music could not be put in a new scene"));
          });
        }),
      );
      // Before OBS is looked at: an engine that is still mixing for a Core that crashed is found first, and nothing is unmuted.
      if (unsupported === null) {
        if (kept().on && obs) void link.up();
        else putSlidersBack();
      }
      const { all } = games.now();
      const there = kept();
      if (all && tidyMixes(there, all) !== there) void save((s) => tidyMixes(s, all)).catch(said("The mixes of games that have gone were not cleared"));
      void followGame();
      onObs();
      publish();
      return Promise.resolve();
    },
    async stop() {
      if (closing) return;
      closing = true;
      // Theirs first, and at once: this step may be cut short. Not after what `settle` is waiting for.
      setHas(false);
      if (connected() && theirs?.any()) await theirs.unmute();
      for (const cancel of timers.values()) cancel();
      timers.clear();
      for (const off of cleanups.splice(0)) off();
      mix?.stop();
      await stopEngine();
      started = false;
    },
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    levels: () => levelsNow,
    onLevels(listener) {
      levelListeners.add(listener);
      sendSoon();
      return () => {
        levelListeners.delete(listener);
        if (levelListeners.size === 0) levelsNow = { levels: {}, talking: false };
        sendSoon();
      };
    },
    switch: (on) => inTurn(on ? switchOn : switchOff),
    restart: () => inTurn(async () => (kept().on ? startAgain() : switchOn())),
    repair: () =>
      inTurn(async () => {
        const reason = cannot();
        if (reason !== null || !mix) return no(reason ?? NO_OBS);
        if (!kept().on) return no("The mixer is off.");
        const { ok: done, message } = await mix.everywhere();
        void settle();
        return done ? ok("ShowSteward Mix is in all your scenes.") : no(message ?? "ShowSteward Mix could not be put in all your scenes.");
      }),
    update,
    add,
    async remove(id) {
      const channel = channelOf(id);
      if (isFixed(channel.kind)) throw bad(`"${channel.name}" is always in the mixer.`);
      const at = kept().channels.findIndex((c) => c.id === id);
      const saving = save((s) => ({ ...s, channels: s.channels.filter((c) => c.id !== id) }));
      changed();
      await saving;
      return { channel, at };
    },
    async restore({ channel, at }) {
      if (isFixed(channel.kind) || kept().channels.some((c) => c.id === channel.id || (channel.kind === "rest" && c.kind === "rest")))
        throw bad(`"${channel.name}" is in the mixer already.`);
      await insert({ ...channel, apps: checkApps(null, channel.apps), voice: null }, Math.min(at, kept().channels.length));
      return { id: channel.id };
    },
    async setScene(id, scene, heard) {
      const channel = channelOf(id);
      if (!heard && connected() && !obs!.state().scenes.some((s) => s.uuid === scene)) throw bad("That scene isn't in OBS any more.");
      const silentIn = channel.silentIn.filter((uuid) => uuid !== scene);
      if (!heard) silentIn.push(scene);
      if (silentIn.length > MIXER_LIMITS.scenes) throw bad(`A sound can be left out of ${MIXER_LIMITS.scenes} scenes at most.`);
      if (heard && channel.kind === "music") await musicStaysIn([scene]);
      endHold();
      const saving = save((s) => withChannel(s, id, (c) => ({ ...c, silentIn })));
      changed();
      await saving;
      return actual(channelOf(id));
    },
    setSplit: (on) =>
      inTurn(async () => {
        if (kept().splitMusic === on) return ok();
        if (!on && music.vodExcluded()) {
          const ended = await music.endVodExclusion();
          if (!ended.ok) return ended;
        }
        const saving = save((s) => ({ ...s, splitMusic: on }));
        changed();
        await saving;
        return ok();
      }),
    async setHeadphones(headphones) {
      const saving = save((s) => ({ ...s, headphones }));
      music.setListenDevice(headphones);
      changed();
      await saving;
      return ok();
    },
    choices() {
      choosing ??= inTurn(async () => {
        await borrow();
        const found = await new Promise<MixerChoices | null>((resolve) => {
          const cancel = deps.schedule(() => resolve(null), CHOICES_WAIT_MS);
          onChoices = (choices) => {
            cancel();
            resolve(choices);
          };
          link.send({ kind: "choices" });
        });
        onChoices = null;
        if (!found) throw new IpcMethodError("unavailable", "The mixer didn't answer. Try again.");
        return outcomeOf(found);
      }).finally(() => (choosing = null));
      return choosing;
    },
    async sample(what: MixerSampleWhat) {
      if (what === "stop") {
        link.send({ kind: "sample", what });
        return ok();
      }
      if (what === "mix" && (!kept().on || link.state() !== "up")) return no(kept().on ? "The mixer isn't running." : "Switch the mixer on first.");
      if (what === "again" && !sample.kept) return no("Record yourself first.");
      return inTurn(async () => {
        try {
          await borrow();
        } catch (err) {
          return no(err instanceof Error ? err.message : NO_ENGINE);
        }
        sampling = true;
        try {
          send();
          const began = await new Promise<boolean>((resolve) => {
            const cancel = deps.schedule(() => resolve(false), SAMPLE_WAIT_MS);
            onSample = (did) => {
              cancel();
              resolve(did);
            };
            link.send({ kind: "sample", what });
          });
          return began ? ok() : no("Your microphone couldn't be recorded and played back. Check that it is plugged in, then try again.");
        } finally {
          onSample = null;
          sampling = false;
          sendSoon();
        }
      });
    },
    musicLeftOut() {
      if (!mixing() || !connected()) return [];
      const silentIn = new Set(kept().channels.find((c) => c.kind === "music")?.silentIn);
      return (obs?.state().scenes ?? []).filter((s) => silentIn.has(s.uuid)).map((s) => s.name);
    },
    async musicScenes(scenes, heard) {
      const these = (obs?.state().scenes ?? []).filter((s) => scenes === "all" || scenes.includes(s.name)).map((s) => s.uuid);
      if (these.length === 0) return;
      if (heard) await musicStaysIn(these);
      endHold();
      const saving = save((s) => withMusicIn(s, these, heard));
      changed();
      await saving;
    },
    pageLink,
    onPageLink(listener) {
      linkListeners.add(listener);
      return () => void linkListeners.delete(listener);
    },
    isReplaced: (input) => (theirs?.replaced(input) ?? null) !== null,
    replacedMuted(input) {
      const stands = standsFor(input);
      return stands.length > 0 && stands.every((c) => c.muted);
    },
    replacedSilentIn(input, scene) {
      const stands = standsFor(input);
      return stands.length > 0 && stands.every((c) => c.silentIn.includes(scene));
    },
    async muteReplaced(input, muted) {
      const stands = standsFor(input);
      const mine = mutedFor.get(input);
      mutedFor.delete(input);
      const change = stands.filter((c) => c.muted !== muted && (muted || !mine || mine.has(c.id)));
      if (muted) mutedFor.set(input, new Set(change.map((c) => c.id)));
      for (const { id } of change) await update({ id, change: { muted } });
    },
    carrying: () => has,
    inputsFor(game) {
      const channels = kept().game === game ? channelsNow() : changeGame(kept(), game, mixFrom()).settings.channels;
      return channels.filter(mixerIsInput);
    },
    sourceUuid: () => mix?.state()?.uuid ?? null,
    programsReplaced: () => has && (theirs?.names() ?? []).some((name) => theirs?.replaced(name) === "output"),
    onInputs(listener) {
      inputListeners.add(listener);
      sendSoon();
      return () => {
        inputListeners.delete(listener);
        sendSoon();
      };
    },
    async sessionEnding() {
      if (!kept().on || ending) return;
      ending = true;
      arm("ending", ENDING_MS, () => {
        ending = false;
        void settle();
      });
      await settle();
    },
    async needsSplit() {
      if (kept().splitMusic) return;
      await save((s) => ({ ...s, splitMusic: true }));
      changed();
    },
    health() {
      switch (running()) {
        case "off":
          return { state: "off", off: unsupported === null ? "switched-off" : "not-set-up", reason: unsupported ?? "The mixer is switched off." };
        case "stopped":
          return { state: "degraded", reason: `The mixer stopped, so OBS uses your own sources. ${why("stopped") ?? ""}`.trim() };
        case "starting":
          return { state: "ok", reason: "The mixer is starting." };
        case "running": {
          const reason = why("running");
          return reason === null
            ? { state: "ok", reason: connected() ? "The mixer is running." : "The mixer is ready for OBS." }
            : { state: "degraded", reason };
        }
      }
    },
  };
  return mixer;
}
