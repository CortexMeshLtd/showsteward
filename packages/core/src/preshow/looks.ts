/**
 * What the pre-show check looks at, one function for each kind (S-39), and the words of every line. Each asks the
 * module that knows: nothing here decides for a second time what the wizard, the overlay or the player has decided.
 */
import {
  donationConnected,
  DONATION_PROVIDER_WORDS,
  musicSourceProblem,
  overlaySourceProblem,
  PRESHOW_KINDS,
  PRESHOW_LISTEN_MS,
  sceneList,
  type DonationService,
  type MusicRouting,
  type ObsSourceCheck,
  type PreshowKind,
  type PreshowLine,
  type PreshowSettings,
  type PreshowTicked,
  type QueueLaneState,
  type Show,
  type SourceProblem,
  type TwitchAuthState,
  type TwitchConnectionState,
  type TwitchFeature,
} from "@showsteward/protocol";
import type { Obs } from "../obs/index.js";
import type { Schedule } from "../ports/index.js";
import { firstPart, fixedWords, hasVariable, stepsOf, type FirstPart, type RuleOf, type Step } from "../shows/index.js";
import type { ChannelSnapshot } from "../twitch-events/index.js";
import { createHearing } from "./hearing.js";
import type { Microphone, MicrophoneObs, Reading } from "./microphone.js";

/** What the check asks of the rest of ShowSteward.  */
export interface PreshowParts {
  /** Null: ShowSteward was started without OBS. */
  obs: (MicrophoneObs & Pick<Obs, "setInputMuted">) | null;
  /** A rule that a show runs. */
  rule: RuleOf;
  twitch: {
    state(): Pick<TwitchAuthState, "available" | "broadcaster">;
    /** Asks Twitch. Throws in plain words. */
    read(): Promise<ChannelSnapshot>;
    /** What the channel shows, as last seen. */
    shown(): ChannelSnapshot | null;
    titleLastTime(): string | null;
    /** The connection that follows, subs, raids and cheers come in by. */
    events(): Pick<TwitchConnectionState, "state" | "reason" | "skipped">;
  };
  panic: {
    on(): boolean;
    /** The scene its button switches to; null when it switches to none, or none has been chosen. */
    scene(): string | null;
  };
  overlay: {
    hiddenBy(): "panic" | "rule" | null;
    show(): void;
    /** `overlayLayout.notOnStream("alerts")`. */
    notOnStream(): string | null;
    /** Those of these scenes whose layout has alerts in it. */
    withAlerts(scenes: readonly string[]): string[];
    /** `fresh`: asks OBS now. */
    sources(fresh: boolean): Promise<ObsSourceCheck | null>;
    lastSources(): ObsSourceCheck | null;
    pageOpen(): boolean;
    /** Has OBS load the page again. */
    reload(): Promise<unknown>;
    /** Puts it in these scenes, and no others. Why it couldn't; null: done. */
    addTo(scenes: readonly string[]): Promise<string | null>;
  };
  alerts: {
    lane(): QueueLaneState | null;
    resume(): void;
    letPlay(): void;
    /** An alert or a rule that is on starts with this event. */
    startedBy(event: string): boolean;
    /** The "Alert sounds" volume, 0 to 100. */
    volume(): number;
    muted(): boolean;
    unmute(): Promise<unknown>;
  };
  music: {
    has(): boolean;
    sentToStream(): boolean;
    /** The web player has the sound. */
    fromWeb(): boolean;
    send(): void;
    /** Some of the library may be played on stream. */
    anyForStream(): boolean;
    /** What is wrong with a "Play a playlist or a track" step; null: nothing. */
    problemWith(params: Record<string, unknown>): Promise<string | null>;
    /** Another number each time what there is to play, or may be played on stream, has changed. */
    version(): number;
    routing(): MusicRouting;
    /** The scenes of `routing().missingScenes` that have it, with its eye off. */
    hiddenScenes(): readonly string[];
    /** The name of its source in OBS. */
    sourceName(): string;
    /** In these scenes and no others, or where it was before. Why it couldn't; null: done. */
    repair(scenes: "before" | readonly string[]): Promise<string | null>;
  };
  donations(): readonly DonationService[];
  /** The mixer (decision 81). Left out: there is none. */
  mixer?: {
    /** Viewers hear the streamer through it, and their microphone in OBS is muted for that. */
    carrying(): boolean;
    sound(kind: "mic" | "game"): MixedSound | null;
    /** Programs' sound in OBS is muted for it, and nothing in it but the game would bring that sound back. */
    programsReplaced(): boolean;
    unmute(id: "mic" | "game"): Promise<unknown>;
    /** How loud each sound is before its volume, mute and scene, by its id. */
    listen(listener: (inputs: Readonly<Record<string, number>>) => void): () => void;
    subscribe(listener: () => void): () => void;
  };
}

/** A sound of the mixer's, as far as the check asks. */
export interface MixedSound {
  muted: boolean;
  volume: number;
  silentIn: readonly string[];
  apps: readonly unknown[];
  device: unknown;
  status: { state: "ok" | "waiting" | "missing" | "failed"; from: string; why: string | null };
}

/** A line, and what its own button does when the Core does it. */
export interface Look extends PreshowLine {
  run?: () => unknown;
  /** It reads and changes every scene in OBS, which takes a while in a big one. */
  slow?: boolean;
  /** What isn't in some of the show's scenes: started with all the same, it isn't asked about again. */
  without?: PreshowTicked["leftOut"];
}

type LeftOutWhat = PreshowTicked["leftOut"][number]["what"];
/** The scenes the streamer left the overlay or the music out of, and started the show. */
export interface LeftOut {
  has(what: LeftOutWhat, scene: string): boolean;
  /** It is in these scenes: gone from one later, it is worth saying again. */
  backIn(what: LeftOutWhat, scenes: readonly string[]): void;
}

export interface LooksDeps {
  parts: PreshowParts;
  microphone: Microphone;
  settings: () => PreshowSettings;
  leftOut: LeftOut;
  /** The show it is made for. */
  show: () => Show | null;
  schedule: Schedule;
  now: () => number;
  /** The microphone's level while it is listened to. */
  onReading: (reading: Reading, heard: boolean) => void;
}

export interface LookHow {
  /** Ask everything now, and wait to hear the microphone. Otherwise: what has changed since, without listening. */
  fully: boolean;
  /** The show is being started: a microphone heard within HEARD_MS needn't be heard again. */
  starting: boolean;
  /** Puts lines in place meanwhile. */
  say: (lines: Look[]) => void;
  signal: AbortSignal;
}

export interface Looks {
  /** What is looked at for this show: switched on, and something the streamer uses. */
  kinds(): PreshowKind[];
  look(kind: PreshowKind, how: LookHow): Promise<Look[]>;
  /** All that a kind's lines go by that is known without asking anyone. Another answer: look again. */
  glance(kind: PreshowKind): string;
}

/** OBS and Twitch are given this long to connect when ShowSteward has only just started. */
const CONNECTING_MS = 3_000;
/** A page OBS has loaded again answers within this. */
const RELOAD_MS = 5_000;
/** A slider in OBS at or below this, -40 dB, leaves nothing that viewers can hear. */
const TURNED_DOWN = 0.01;
/** Less than this, -100 dB, is nothing at all. */
const NOTHING = 0.00001;
/** How long what was heard counts when a show is started. */
const HEARD_MS = 5 * 60_000;

const KIND_WORDS: Readonly<Record<PreshowKind, string>> = {
  obs: "OBS and your scenes",
  microphone: "Microphone",
  "stream-info": "Title and category",
  alerts: "Alerts and overlay",
  music: "Music",
  donations: "Donations",
};
/** Their titles, by what the shared judge found (obs-source-words.ts); its words are the detail. */
const OVERLAY_TITLES: Readonly<Record<SourceProblem["code"], string>> = {
  "not-connected": "The overlay in OBS couldn't be checked",
  "not-read": "The overlay in OBS couldn't be checked",
  missing: "The overlay isn't in OBS",
  "in-no-scene": "The overlay isn't in any scene",
  "needs-fixing": "The overlay in OBS needs putting right",
  hidden: "The overlay is hidden in OBS",
  "not-answering": "The overlay isn't answering",
};
const MUSIC_TITLES: Readonly<Record<SourceProblem["code"], string>> = {
  "not-connected": "Your music in OBS couldn't be checked",
  "not-read": "Your music in OBS couldn't be checked",
  missing: "Your music isn't in OBS",
  "in-no-scene": "Your music isn't in any scene",
  "needs-fixing": "Your music in OBS needs putting right",
  hidden: "Your music is hidden in OBS",
  "not-answering": "Your music isn't reaching OBS",
};

/** What alerts are made from: the event a rule starts with, what Twitch calls it, and its words. */
const TWITCH_EVENTS: readonly { event: string; type: string; words: string }[] = [
  { event: "twitch.follow", type: "channel.follow", words: "follows" },
  { event: "twitch.sub", type: "channel.subscribe", words: "subs" },
  { event: "twitch.resub", type: "channel.subscription.message", words: "resubs" },
  { event: "twitch.gift.single", type: "channel.subscription.gift", words: "gifted subs" },
  { event: "twitch.gift.batch", type: "channel.subscription.gift", words: "gifted subs" },
  { event: "twitch.cheer", type: "channel.bits.use", words: "cheers" },
  { event: "twitch.raid", type: "channel.raid", words: "raids" },
  { event: "twitch.hype_train.begin", type: "channel.hype_train.begin", words: "Hype Trains" },
  { event: "twitch.reward.redeemed", type: "channel.channel_points_custom_reward_redemption.add", words: "channel rewards" },
  { event: "twitch.reward.builtin", type: "channel.channel_points_automatic_reward_redemption.add", words: "Twitch's own rewards" },
  { event: "twitch.power_up", type: "channel.bits.use", words: "Power-ups" },
];

const quote = (name: string): string => `"${name}"`;
const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

type Fix = { label: string } & ({ run: () => unknown; slow?: boolean } | { studio: string } | { allow: TwitchFeature } | { do: "stream-info" | "open-obs" });
function line(kind: PreshowKind, id: string, level: PreshowLine["level"], title: string, detail: string | null = null, fix?: Fix): Look {
  const button = (f: Fix): PreshowLine["fix"] => ({
    label: f.label,
    do: "run" in f ? "core" : "studio" in f ? "studio" : "allow" in f ? "allow" : f.do,
    feature: "allow" in f ? f.allow : null,
    route: "studio" in f ? f.studio : null,
  });
  return {
    id,
    kind,
    level,
    title: clip(title, 200),
    detail: detail === null ? null : clip(detail, 300),
    fix: fix ? button(fix) : null,
    ...(fix && "run" in fix ? { run: fix.run, slow: fix.slow === true } : {}),
  };
}

/** Does nothing: a line is looked at again after its button, and that is all "Try again" is for. */
const AGAIN = (): void => undefined;

export const waitingLook = (kind: PreshowKind): Look => line(kind, kind, "waiting", KIND_WORDS[kind]);
/** A look that gave no answer: "late", stopped by the streamer, or the words of what went wrong. */
export function unfinishedLook(kind: PreshowKind, why: "late" | "stopped" | { reason: string }): Look {
  const title = `${KIND_WORDS[kind]}: ${why === "stopped" ? "not checked" : why === "late" ? "no answer" : "couldn't be checked"}`;
  const detail = why === "stopped" ? "You stopped the check" : why === "late" ? "It took too long to answer" : why.reason;
  return line(kind, kind, "look", title, detail, { label: why === "stopped" ? "Check it" : "Try again", run: AGAIN });
}

/** The scenes a show switches to. One that comes from a variable is only known when its part starts. */
function scenesOf(steps: readonly Step[]): string[] {
  const names = steps
    .filter((step) => step.action === "obs.switch-scene")
    .map((step) => step.params.scene)
    .filter((scene): scene is string => typeof scene === "string" && scene !== "" && !hasVariable(scene));
  return [...new Set(names)];
}

/** Why viewers hear nothing of an input in OBS, however loud it comes in. */
type Unheard = "muted" | "monitor-only" | "turned-down";
const MONITOR_ONLY = 'is on "Monitor Only" in OBS, so viewers don\'t hear it. Change that in Advanced Audio Properties.';
const SLIDER_UP = "In OBS's Audio Mixer, move its slider up.";

export function createLooks(deps: LooksDeps): Looks {
  const { parts, microphone } = deps;
  const { obs, music, overlay, alerts } = parts;

  const obsStatus = (): string => obs?.state().status ?? "off";
  const connected = (): boolean => obsStatus() === "connected";
  const steps = (): Step[] => stepsOf(deps.show(), parts.rule);
  const starts = (): FirstPart | null => firstPart(deps.show(), parts.rule);
  const openShow = (): Fix => {
    const show = deps.show();
    return { label: "Open the show", studio: show ? `running-order/${show.id}` : "running-order" };
  };
  const musicSteps = (): Step[] => steps().filter((step) => step.action.startsWith("music."));
  const musicUsed = (): boolean => musicSteps().length > 0 || (music.sentToStream() && (music.has() || music.fromWeb()));
  const services = (): DonationService[] => parts.donations().filter(donationConnected);

  const used = (kind: PreshowKind): boolean => (kind === "music" ? musicUsed() : kind === "donations" ? services().length > 0 : true);
  const kinds = (): PreshowKind[] => PRESHOW_KINDS.filter((kind) => deps.settings().looksAt[kind] && used(kind));

  /** Until `done`, the look is over, or `ms` have passed. */
  function waitFor(done: () => boolean, ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const step = (left: number): void => {
        if (left <= 0 || signal?.aborted || done()) return resolve();
        deps.schedule(() => step(left - 100), 100);
      };
      step(ms);
    });
  }

  interface ScenesUsed {
    names: string[];
    ofShow: boolean;
  }
  /** The scenes viewers will see: those of the show that are in OBS, or the one on now. */
  function scenesUsed(): ScenesUsed {
    const ofShow = scenesOf(steps());
    const state = obs?.state();
    const inObs = new Set(state?.scenes.map((scene) => scene.name));
    return ofShow.length > 0
      ? { names: ofShow.filter((scene) => inObs.has(scene)), ofShow: true }
      : { names: state?.currentScene ? [state.currentScene.name] : [], ofShow: false };
  }
  /** "The overlay isn't in ...". */
  const whichScenes = (missing: readonly string[], used: ScenesUsed): string =>
    !used.ofShow ? "the scene that is on now" : missing.length < used.names.length ? "every scene of this show" : "any scene of this show";

  /** `work`: why it couldn't; null: done. */
  const orThrow = (work: () => Promise<string | null>) => async (): Promise<void> => {
    const why = await work();
    if (why !== null) throw new Error(why);
  };
  const putIn = (scenes: readonly string[], put: () => Promise<string | null>): Fix => ({
    label: scenes.length === 1 ? "Put it there" : "Put it in them",
    run: orThrow(put),
    slow: true,
  });

  /** By what OBS last said, and what the show's first part will have set by then. */
  function unheard(input: string): Unheard | null {
    const { muted, volume, monitorOnly } = microphone.sound(input);
    const first = starts();
    const mutes = first?.leaves(({ action, params }) => (action === "obs.set-muted" && params.input === input ? params.muted !== false : undefined));
    if (muted && (mutes ?? [true]).some(Boolean)) return "muted";
    if (monitorOnly) return "monitor-only";
    const volumes = first?.leaves(({ action, params }) => (action === "obs.set-volume" && params.source === input ? Number(params.percent) / 100 : undefined));
    return Math.min(...(volumes ?? [volume ?? 1])) <= TURNED_DOWN ? "turned-down" : null;
  }

  // ---------------------------------------------------------------- OBS away

  /** All that can't be checked without OBS is one line: each kind that needs OBS gives the same one, and it is shown once. */
  function obsAway(kind: PreshowKind): Look {
    const needing: Partial<Record<PreshowKind, string>> = { obs: "scenes", microphone: "microphone", alerts: "overlay", music: "music" };
    const what = `The ${sceneList(kinds().flatMap((k) => needing[k] ?? []))} can't be checked`;
    const bad = (title: string, detail: string, fix: Fix): Look => line(kind, "obs-away", "bad", title, detail, fix);
    const state = obs?.state();
    if (!state || state.status === "off")
      return bad("ShowSteward isn't using OBS", `${what} while the connection is off`, { label: "OBS settings", studio: "obs" });
    if (state.problem && state.problem.code !== "not-running")
      return bad("OBS isn't connected", state.problem.message, { label: "OBS settings", studio: "obs" });
    if (state.problem) return bad("OBS isn't open", `${what} until it is`, { label: "Open OBS", do: "open-obs" });
    return bad("OBS isn't connected yet", `${what} until it is`, { label: "Try again", run: AGAIN });
  }

  // ---------------------------------------------------------------- OBS and the scenes

  async function lookAtObs(): Promise<Look[]> {
    if (!obs || !connected()) return [obsAway("obs")];
    const { scenes: list } = await obs.call("GetSceneList");
    const inObs = new Set((Array.isArray(list) ? list : []).map((scene: unknown) => (scene as { sceneName?: unknown } | null)?.sceneName));
    const lines = [line("obs", "obs", "ok", "OBS is connected")];
    const scenes = scenesOf(steps());
    const gone = scenes.filter((scene) => !inObs.has(scene));
    const open = openShow();
    if (gone.length === 1) lines.push(line("obs", "scenes", "bad", `The scene ${quote(gone[0]!)} isn't in OBS`, "This show switches to it", open));
    else if (gone.length > 1)
      lines.push(line("obs", "scenes", "bad", `${gone.length} scenes in this show aren't in OBS`, sceneList(gone.map((scene) => quote(scene))), open));
    else if (scenes.length > 0)
      lines.push(line("obs", "scenes", "ok", scenes.length === 1 ? "The scene in this show is in OBS" : `All ${scenes.length} scenes in this show are in OBS`));
    const panicScene = parts.panic.scene();
    if (panicScene !== null && !inObs.has(panicScene))
      lines.push(
        line("obs", "panic-scene", "look", "The panic button's scene isn't in OBS", `It switches to ${quote(panicScene)}`, {
          label: "Choose another",
          studio: "panic-button",
        }),
      );
    return lines;
  }

  // ---------------------------------------------------------------- the microphone

  /** What listening to it came to. It stands until OBS is connected again, or another microphone is used. */
  let listened: { name: string; session: number; at: number; lines: Look[] } | null = null;

  /** The same for each sound of the mixer's. */
  const mixedHeard = new Map<"mic" | "game", { from: string; at: number; line: Look }>();
  /** Less than this, -50 dB, is a game that is open and silent. */
  const GAME_HEARD = 0.003;

  /**
   * With the mixer on, the microphone and the game are listened to together. It hears them before their volumes, mutes and scenes, so
   * they can be tested in any scene: nobody has to put the game's scene on air to know that it will be heard.
   */
  async function lookAtMixed(mixer: NonNullable<PreshowParts["mixer"]>, { fully, starting, say, signal }: LookHow): Promise<Look[]> {
    const open: Fix = { label: "Open the mixer", studio: "mixer" };
    const again: Fix = { label: "Listen again", run: AGAIN };
    const id = { mic: "microphone", game: "game-sound" } as const;
    const one = (of: "mic" | "game", level: PreshowLine["level"], title: string, detail: string | null, fix?: Fix): Look =>
      line("microphone", id[of], level, title, detail, fix);
    /** What is wrong without listening; null: nothing. */
    const wrong = (of: "mic" | "game"): Look | null => {
      const { muted, volume, status } = mixer.sound(of)!;
      const { state, from, why } = status;
      const your = of === "mic" ? "Your microphone" : "Your game";
      if (muted)
        return one(of, of === "mic" ? "bad" : "look", `${your} is muted in the mixer`, `${from}. Viewers won't hear ${of === "mic" ? "you" : "it"}.`, {
          label: "Unmute",
          run: () => mixer.unmute(of),
        });
      if (of === "game" && state === "waiting")
        return one(of, "look", "Your game isn't open", `${from}. Start it, then check again.`, { label: "Check again", run: AGAIN });
      if (state !== "ok")
        return one(of, "bad", state === "missing" ? `${your} isn't plugged in` : `The mixer can't hear ${your.toLowerCase()}`, why ?? from, open);
      if (volume === 0) return one(of, of === "mic" ? "bad" : "look", `${your} is turned right down in the mixer`, from, open);
      return null;
    };
    const game = mixer.sound("game");
    const chosen = game !== null && (game.apps.length > 0 || game.device !== null);
    const lines = new Map<"mic" | "game", Look>();
    const listenTo = new Map<"mic" | "game", { from: string; hearing: ReturnType<typeof createHearing>; loudest: number }>();
    for (const of of chosen ? (["mic", "game"] as const) : (["mic"] as const)) {
      const { from } = mixer.sound(of)!.status;
      const last = mixedHeard.get(of);
      const known = last?.from === from ? last : null;
      const now = wrong(of);
      // Started on a Starting Soon scene, the game is often opened later.
      if (now && starting && of === "game" && mixer.sound(of)!.status.state === "waiting") continue;
      if (now) lines.set(of, now);
      else if (!fully)
        lines.set(
          of,
          known?.line ?? one(of, "look", `Your ${of === "mic" ? "microphone" : "game"} hasn't been listened to yet`, from, { label: "Listen", run: AGAIN }),
        );
      else if (starting && known?.line.level === "ok" && Math.abs(deps.now() - known.at) < HEARD_MS) lines.set(of, known.line);
      else listenTo.set(of, { from, hearing: createHearing(), loudest: 0 });
    }
    // The sound of programs in OBS is muted for the mixer, and there is no game in its place.
    if (!chosen && mixer.programsReplaced())
      lines.set("game", one("game", "look", "No game is chosen in the mixer", "Viewers won't hear one. Choose yours on the Mixer page.", open));
    const inOrder = (): Look[] => [...lines].sort(([a], [b]) => Number(a === "game") - Number(b === "game")).map(([, look]) => look);
    if (listenTo.size === 0) return inOrder();

    const scene = obs!.state().currentScene;
    /** So nobody wonders at its meter: it is heard, and not in the scene that is on now. */
    const elsewhere = (of: "mic" | "game"): string =>
      scene && mixer.sound(of)?.silentIn.includes(scene.uuid) ? ` It stays silent in ${scene.name}, as you set it.` : "";
    const show = (): void => say(inOrder());
    for (const of of listenTo.keys())
      lines.set(of, of === "mic" ? one(of, "listening", KIND_WORDS.microphone, null) : one(of, "waiting", "Your game", "Listening for its sound"));
    show();
    const heard = new Set<"mic" | "game">();
    const found = (of: "mic" | "game"): void => {
      heard.add(of);
      lines.set(
        of,
        of === "mic"
          ? one(of, "ok", "Your microphone works", `${listenTo.get(of)!.from}. The mixer hears you.${elsewhere(of)}`)
          : one(of, "ok", "Your game is heard", `${listenTo.get(of)!.from}, through the mixer.${elsewhere(of)}`),
      );
      show();
    };
    const stop = mixer.listen((inputs) => {
      for (const [of, ear] of listenTo) {
        const peak = inputs[of] ?? 0;
        ear.loudest = Math.max(ear.loudest, peak);
        const voice = ear.hearing.add(peak);
        if (of === "mic") deps.onReading({ peak, peakIn: peak }, voice);
        if (!heard.has(of) && (of === "mic" ? voice : ear.loudest >= GAME_HEARD)) found(of);
      }
    });
    signal.addEventListener("abort", stop, { once: true });
    const same = (): boolean => mixer.carrying() && [...listenTo].every(([of, { from }]) => mixer.sound(of)?.status.from === from && wrong(of) === null);
    try {
      await waitFor(() => heard.size === listenTo.size || !connected() || !same(), PRESHOW_LISTEN_MS, signal);
    } finally {
      stop();
    }
    if (!connected()) return [obsAway("microphone")];
    // Switched off, or another one chosen, meanwhile: nothing of this is about now.
    if (!mixer.carrying()) return lookAtMicrophone({ fully: false, starting, say, signal });
    for (const [of, { from, hearing }] of listenTo) {
      const now = wrong(of);
      if (now) lines.set(of, now);
      else if (mixer.sound(of)?.status.from !== from)
        lines.set(
          of,
          one(of, "look", `Your ${of === "mic" ? "microphone" : "game"} hasn't been listened to yet`, mixer.sound(of)!.status.from, {
            label: "Listen",
            run: AGAIN,
          }),
        );
      else {
        if (!heard.has(of))
          lines.set(
            of,
            of === "game"
              ? one(of, "look", "Your game is open, but it makes no sound", `${from}. Make a sound in it, then listen again.`, again)
              : hearing.sound() === "noise"
                ? one(of, "look", "We only heard background noise", `${from}. Say something a little louder, or closer to it.`, again)
                : one(of, "look", "We heard nothing", `${from}. If you did say something, look at its plug and its own mute button.`, again),
          );
        if (!signal.aborted) mixedHeard.set(of, { from, at: deps.now(), line: lines.get(of)! });
      }
    }
    return inOrder();
  }

  async function lookAtMicrophone(how: LookHow): Promise<Look[]> {
    const { fully, starting, say, signal } = how;
    if (!obs || !connected()) return [obsAway("microphone")];
    // The mixer has it: OBS's own is muted on purpose, and unmuting it would have viewers hear it twice.
    if (parts.mixer?.carrying() && parts.mixer.sound("mic")) return lookAtMixed(parts.mixer, how);
    const one = (level: PreshowLine["level"], title: string, detail: string | null, fix?: Fix): Look[] => [
      line("microphone", "microphone", level, title, detail, fix),
    ];
    const choose: Fix = { label: "Choose", studio: "running-order/check" };
    await microphone.read();
    const name = microphone.name();
    if (name === null)
      return microphone.list().length === 0
        ? one("bad", "OBS has no microphone", "In OBS, open Settings, then Audio, and choose one for Mic/Auxiliary Audio.")
        : one("look", "Which microphone is yours?", "OBS has more than one. Choose the one you talk into.", choose);
    if (!microphone.list().includes(name)) return one("bad", "Your microphone isn't in OBS", `${quote(name)} has gone. Choose the one you talk into.`, choose);

    await microphone.readSound(name);
    const again: Fix = { label: "Listen again", run: AGAIN };
    const unheardLine = (why: Unheard): Look[] => {
      switch (why) {
        case "muted":
          return one("bad", "Your microphone is muted in OBS", `${name}. Viewers won't hear you.`, {
            label: "Unmute",
            run: () => obs.setInputMuted({ inputName: name }, false),
          });
        case "monitor-only":
          return one("bad", "Only you hear your microphone", `${name} ${MONITOR_ONLY}`, again);
        case "turned-down":
          return one("bad", "Your microphone is turned right down in OBS", `${name}. ${SLIDER_UP}`, again);
      }
    };
    const before = unheard(name);
    if (before !== null) return unheardLine(before);
    if ((await obs.call("GetSourceActive", { sourceName: name })).videoActive !== true)
      return one("look", "Your microphone isn't in the scene that is on now", `${name}. Switch to a scene that has it, and it can be listened to.`, {
        label: "Try again",
        run: AGAIN,
      });
    const notListened = (): Look[] => one("look", "Your microphone hasn't been listened to yet", microphone.name(), { label: "Listen", run: AGAIN });
    const last = listened?.name === name && listened.session === microphone.session() ? listened : null;
    if (!fully) return last?.lines ?? notListened();
    if (starting && last?.lines[0]?.level === "ok" && Math.abs(deps.now() - last.at) < HEARD_MS) return last.lines;

    say([line("microphone", "microphone", "listening", KIND_WORDS.microphone)]);
    const hearing = createHearing();
    let heard = false;
    let loudest = 0;
    // One that is muted now, for the first part to unmute, has nothing to send on yet.
    const sentOn = (): boolean => loudest > NOTHING || microphone.sound(name).muted === true;
    const stop = microphone.listen((reading) => {
      loudest = Math.max(loudest, reading.peak);
      heard = hearing.add(reading.peakIn);
      deps.onReading(reading, heard);
    });
    signal.addEventListener("abort", stop, { once: true });
    try {
      await waitFor(() => (heard && sentOn()) || !connected() || microphone.name() !== name || unheard(name) !== null, PRESHOW_LISTEN_MS, signal);
    } finally {
      stop();
    }
    if (!connected()) return [obsAway("microphone")];
    if (microphone.name() !== name) return notListened();
    const after = unheard(name);
    if (after !== null) return unheardLine(after);
    const heardLine = (): Look[] => {
      if (hearing.sound() === "noise") return one("look", "We only heard background noise", `${name}. Say something a little louder, or closer to it.`, again);
      if (!heard)
        return one("look", "We heard nothing", `${name}. If you did say something, look at its plug, its own mute button and its filters in OBS.`, again);
      return sentOn()
        ? one("ok", "Your microphone works", `${name}. OBS hears you.`)
        : // With push to talk, OBS measures what comes in and sends nothing on until the key is held.
          one("look", "We heard nothing", `${name}. OBS hears you, but sends nothing on. If you use push to talk, hold its key and listen again.`, again);
    };
    const lines = heardLine();
    if (!signal.aborted) listened = { name, session: microphone.session(), at: deps.now(), lines };
    return lines;
  }

  // ---------------------------------------------------------------- the title and category

  async function lookAtStreamInfo(fresh: boolean): Promise<Look[]> {
    const one = (level: PreshowLine["level"], title: string, detail: string | null, fix: Fix | undefined): Look[] => [
      line("stream-info", "stream-info", level, title, detail, fix),
    ];
    const { available, broadcaster } = parts.twitch.state();
    if (!available || broadcaster.status !== "signed-in")
      return one(
        "bad",
        broadcaster.status === "needs-sign-in" ? "Twitch needs you to sign in again" : "Twitch isn't connected",
        "Your title and category can't be checked until it is",
        { label: "Connect Twitch", studio: "twitch" },
      );
    const now = (fresh ? null : parts.twitch.shown()) ?? (await parts.twitch.read());
    // What the show's first part sets is what viewers will see, whatever is there now.
    const first = starts();
    const titles = first?.titles ?? [now.title.trim()];
    const categories = first?.categories ?? [now.category?.name ?? ""];
    const title = fixedWords(titles);
    const words = [title && quote(title), fixedWords(categories)].filter(Boolean).join(" · ");
    const sets = [first?.titles && "title", first?.categories && "category"].filter(Boolean).join(" and ");
    const both = [words, sets && `${quote(first!.name)} sets the ${sets}`].filter(Boolean).join(". ") || null;
    const missing = [titles.includes("") && "title", categories.includes("") && "category"].filter(Boolean).join(" or ");
    if (missing !== "") return one("bad", `Your stream has no ${missing}`, both, { label: "Add", do: "stream-info" });
    return title !== null && parts.twitch.titleLastTime()?.trim() === title
      ? one("look", "The title is the same as last time", both, first?.titles ? openShow() : { label: "Change", do: "stream-info" })
      : one("ok", "Title and category are set", both, undefined);
  }

  // ---------------------------------------------------------------- alerts and the overlay

  function alertProblems(): Look[] {
    const lines: Look[] = [];
    const say = (id: string, level: PreshowLine["level"], title: string, detail: string, fix?: Fix): void =>
      void lines.push(line("alerts", id, level, title, detail, fix));
    // It holds the alerts, hides the overlay and mutes the sounds until Undo: one line says it all.
    if (parts.panic.on()) return [line("alerts", "panic", "bad", "Panic is on", "Alerts wait and the overlay is hidden until you press Undo at the top")];
    const first = starts();
    const used = scenesUsed();
    const layouts: Fix = { label: "Open layouts", studio: "overlay-layout" };
    const shown = first?.leaves(({ action, params }) => (action === "overlay.widget.show" && params.widget === "*" ? params.to === "on" : undefined));
    if (overlay.hiddenBy() !== null && !shown?.every(Boolean))
      say("overlay-hidden", "bad", "The overlay is hidden", "Nothing on it can be seen or heard", { label: "Show it", run: () => overlay.show() });
    else if (used.ofShow) {
      // The scene on now is only where the show starts from.
      if (used.names.length > 0 && overlay.withAlerts(used.names).length === 0)
        say("not-shown", "look", "Alerts don't show in any scene of this show", "None of their layouts has alerts", layouts);
    } else {
      const notShown = overlay.notOnStream();
      if (notShown !== null) say("not-shown", "look", "Alerts don't show in the scene that is on now", notShown.replace(/, then try again\.$/, "."), layouts);
    }
    const lane = alerts.lane();
    if (lane?.paused) say("paused", "bad", "Alerts are paused", "None play until you resume them", { label: "Resume", run: () => alerts.resume() });
    if (lane?.held && lane.heldBy === "after-panic")
      say("held", "look", "Alerts from while panic was on are waiting", "Choose what to do with them in the Alerts panel");
    else if (lane?.held)
      say("held", "look", "Alerts are held", "New ones wait until you let them play", { label: "Let them play", run: () => alerts.letPlay() });
    const mutes = first?.leaves(({ action, params }) => (action === "alerts.mute-sounds" ? params.to !== "unmute" : undefined));
    const volumes = first?.leaves(({ action, params }) =>
      action === "alerts.sound-volume" && params.category === "alerts" ? Number(params.volume) : undefined,
    );
    if (alerts.muted() && (mutes ?? [true]).some(Boolean))
      say("muted", "look", "Alert sounds are muted", "Alerts will show without a sound", { label: "Turn on", run: () => alerts.unmute() });
    else if ((volumes ?? [alerts.volume()]).includes(0))
      say("muted", "look", "Alert sounds are turned all the way down", "Alerts will show without a sound. Turn them up in the Alerts panel.");
    return [...lines, ...eventProblems()];
  }

  /** Whether Twitch sends the follows, subs, raids and other events that the streamer's alerts are made from. */
  function eventProblems(): Look[] {
    const wanted = TWITCH_EVENTS.filter(({ event }) => alerts.startedBy(event));
    const { available, broadcaster } = parts.twitch.state();
    // Never signed in: nothing is expected from Twitch, and the title's line says so when that is looked at.
    if (wanted.length === 0 || !available || (broadcaster.status !== "signed-in" && broadcaster.status !== "needs-sign-in")) return [];
    const { state, reason, skipped } = parts.twitch.events();
    const no = (which: typeof wanted): string => `No alerts for ${sceneList([...new Set(which.map((e) => e.words))])}`;
    const one = (title: string, detail: string, fix: Fix): Look[] => [line("alerts", "twitch-events", "look", title, detail, fix)];
    const AWAY = "Twitch isn't sending events";
    const open: Fix = { label: "Open Twitch", studio: "twitch" };
    if (broadcaster.status === "needs-sign-in") return one(AWAY, `${no(wanted)} until you sign in again`, open);
    if (state === "idle") return one(AWAY, `${no(wanted)} until you allow it on Twitch`, { label: "Allow", allow: "alerts" });
    if (state !== "connected")
      return one(AWAY, [`${no(wanted)} until it is connected`, reason].filter(Boolean).join(". "), { label: "Look again", run: AGAIN });
    const refused = wanted.flatMap((e) => skipped.filter((kind) => kind.type === e.type).map(({ feature, reason: why }) => ({ ...e, feature, why })));
    const [first] = refused;
    if (!first) return [];
    return one("Twitch doesn't send every event", `${no(refused)}. ${first.why}`, first.feature === null ? open : { label: "Allow", allow: first.feature });
  }

  /** One line for the scenes viewers will see without it. Those the streamer has started with before are only named. */
  function notInScenes(
    what: LeftOutWhat,
    missing: readonly string[],
    used: ScenesUsed,
    say: (scenes: string) => string,
    put: (scenes: readonly string[]) => Fix,
  ): Look[] {
    const kind = what === "overlay" ? "alerts" : "music";
    const it = what === "overlay" ? "The overlay" : "Your music";
    deps.leftOut.backIn(
      what,
      used.names.filter((name) => !missing.includes(name)),
    );
    const some = used.ofShow && missing.length < used.names.length;
    const known = some ? missing.filter((name) => deps.leftOut.has(what, name)) : [];
    const rest = missing.filter((name) => !known.includes(name));
    if (rest.length > 0)
      return [
        {
          ...line(kind, `${what}-scenes`, "look", `${it} isn't in ${whichScenes(rest, used)}`, say(sceneList(rest)), put(rest)),
          ...(some ? { without: rest.map((scene) => ({ what, scene })) } : {}),
        },
      ];
    return known.length > 0 ? [line(kind, `${what}-scenes`, "ok", `${it} isn't in ${sceneList(known)}`, "As when you started the show before")] : [];
  }

  /** The shared judge for its source, then each scene viewers will see. One hidden, or left out, anywhere else is as the streamer wants it. */
  function overlayProblems(sources: ObsSourceCheck): Look[] {
    const used = scenesUsed();
    const matter = { ...used, names: overlay.withAlerts(used.names) };
    const hidden = (sources.hidden ?? []).filter((scene) => matter.names.includes(scene.sceneName));
    const problem = overlaySourceProblem({ ...sources, hidden }, overlay.pageOpen());
    const lines = problem ? [overlayProblem(problem)] : [];
    if (problem && problem.code !== "hidden" && problem.code !== "not-answering") return lines;
    const missing = matter.names.filter((name) => !sources.inScenes.some((scene) => scene.sceneName === name));
    const put = (scenes: readonly string[]): Fix => putIn(scenes, () => overlay.addTo(scenes));
    return [...lines, ...notInScenes("overlay", missing, matter, (scenes) => `Alerts don't show in ${scenes}`, put)];
  }

  function overlayProblem(problem: SourceProblem): Look {
    const reload = async (): Promise<void> => {
      await overlay.reload();
      await waitFor(() => overlay.pageOpen(), RELOAD_MS);
    };
    const fix: Fix =
      problem.code === "not-answering"
        ? { label: "Load it again", run: reload }
        : problem.code === "hidden"
          ? { label: "Look again", run: AGAIN }
          : { label: "Put it right", studio: "obs" };
    return line("alerts", "overlay-source", "bad", OVERLAY_TITLES[problem.code], problem.text, fix);
  }

  /** Amber, as "Alert sounds are muted" is: the alerts are still seen. */
  function overlaySound(name: string): Look | null {
    const why = unheard(name);
    if (why === null || parts.panic.on()) return null;
    const look = (title: string, detail: string, fix: Fix = { label: "Look again", run: AGAIN }): Look =>
      line("alerts", `overlay-${why}`, "look", title, detail, fix);
    switch (why) {
      case "muted":
        return look("The overlay is muted in OBS", `${name}. Alerts will show without a sound.`, {
          label: "Unmute",
          run: () => obs?.setInputMuted({ inputName: name }, false),
        });
      case "monitor-only":
        return look("Only you hear the overlay", `${name} ${MONITOR_ONLY}`);
      case "turned-down":
        return look("The overlay is turned right down in OBS", `${name}. ${SLIDER_UP}`);
    }
  }

  async function overlayInObs(fresh: boolean): Promise<Look[]> {
    const sources = connected() ? await overlay.sources(fresh) : null;
    if (!sources?.connected) return [obsAway("alerts")];
    const lines = overlayProblems(sources);
    if (sources.overlay?.status !== "ok") return lines;
    await microphone.readSound(sources.overlay.name);
    const sound = overlaySound(sources.overlay.name);
    return sound ? [...lines, sound] : lines;
  }

  async function lookAtAlerts(fresh: boolean): Promise<Look[]> {
    const inObs = await overlayInObs(fresh);
    const lines = [...alertProblems(), ...inObs];
    return lines.some((l) => l.level !== "ok") ? lines : [line("alerts", "alerts", "ok", "Alerts and the overlay are ready"), ...lines];
  }

  // ---------------------------------------------------------------- music

  async function somethingToPlay(): Promise<Look | null> {
    const bad = (title: string, detail: string, fix: Fix): Look => line("music", "music", "bad", title, detail, fix);
    const web = music.fromWeb();
    if (!web && !music.has()) return bad("There is no music to play", "ShowSteward has no music yet", { label: "Add music", studio: "music/sources" });
    if (!web && !music.anyForStream())
      return bad("None of your music is allowed on stream", 'It is all marked "Do not stream", so viewers hear nothing', {
        label: "Open Music",
        studio: "music/sources",
      });
    const problems = new Set<string>();
    for (const step of musicSteps().filter((s) => s.action === "music.play")) {
      const problem = await music.problemWith(step.params);
      if (problem !== null) problems.add(problem);
    }
    if (problems.size === 0) return null;
    const title = problems.size === 1 ? "Music in this show can't be played" : `${problems.size} things to play in this show can't be played`;
    return bad(title, [...problems].join(" "), openShow());
  }

  /** The shared judge for its source, then each scene viewers will see. */
  function musicProblems(): Look[] {
    const routing = music.routing();
    const used = scenesUsed();
    const bad = (code: SourceProblem["code"], text: string, scenes: "before" | readonly string[]): Look =>
      line("music", "music-source", "bad", MUSIC_TITLES[code], text, { label: "Repair", run: orThrow(() => music.repair(scenes)), slow: true });
    const problem = musicSourceProblem(routing);
    const hidden = used.names.filter((name) => music.hiddenScenes().includes(name));
    const lines: Look[] = [];
    if (hidden.length > 0) lines.push(bad("hidden", `${music.sourceName()} is hidden in ${sceneList(hidden)}. Viewers won't hear it there.`, hidden));
    else if (problem) {
      lines.push(bad(problem.code, problem.text, "before"));
      if (problem.code !== "not-answering") return lines;
    }
    const missing = used.names.filter((name) => routing.missingScenes.includes(name) && !hidden.includes(name));
    const put = (scenes: readonly string[]): Fix => putIn(scenes, () => music.repair(scenes));
    return [...lines, ...notInScenes("music", missing, used, (scenes) => `Viewers won't hear it in ${scenes}`, put)];
  }

  function musicSound(name: string): Look | null {
    const why = unheard(name);
    // Panic can mute it, and its Undo puts it back: that line is the overlay's and alerts' own.
    if (why === null || parts.panic.on()) return null;
    const bad = (title: string, detail: string, fix: Fix = { label: "Look again", run: AGAIN }): Look =>
      line("music", `music-${why}`, "bad", title, detail, fix);
    switch (why) {
      case "muted":
        return bad("Your music is muted in OBS", `${name}. Viewers won't hear it.`, {
          label: "Unmute",
          run: () => obs?.setInputMuted({ inputName: name }, false),
        });
      case "monitor-only":
        return bad("Only you hear your music", `${name} ${MONITOR_ONLY}`);
      case "turned-down":
        return bad("Your music is turned right down in OBS", `${name}. ${SLIDER_UP}`);
    }
  }

  async function musicInObs(): Promise<Look[]> {
    if (!connected()) return [obsAway("music")];
    const lines = musicProblems();
    const { source } = music.routing();
    if (source === "missing" || source === "unknown") return lines;
    await microphone.readSound(music.sourceName());
    const sound = musicSound(music.sourceName());
    return sound ? [...lines, sound] : lines;
  }

  async function lookAtMusic(): Promise<Look[]> {
    if (!musicUsed()) return [];
    const inObs = music.sentToStream()
      ? await musicInObs()
      : [line("music", "music-sent", "look", "Music isn't sent to your stream", "Only you hear it", { label: "Send it", run: () => music.send() })];
    const lines = [await somethingToPlay(), ...inObs].filter((l) => l !== null);
    return lines.some((l) => l.level !== "ok") ? lines : [line("music", "music", "ok", "Your music is ready"), ...lines];
  }

  // ---------------------------------------------------------------- donations

  function lookAtDonations(): Look[] {
    return services().map(({ provider, status, problem }) => {
      const name = DONATION_PROVIDER_WORDS[provider];
      if (status === "on") return line("donations", `donations-${provider}`, "ok", `${name} is connected`);
      const title = status === "needs-you" ? `${name} needs you` : status === "connecting" ? `${name} is still connecting` : `${name} isn't answering`;
      return line("donations", `donations-${provider}`, "look", title, problem, { label: "Open it", studio: `integrations/${provider}` });
    });
  }

  // ---------------------------------------------------------------- all of them

  return {
    kinds,
    async look(kind, how) {
      if (how.fully && kind !== "stream-info" && kind !== "donations" && obsStatus() === "connecting")
        await waitFor(() => obsStatus() !== "connecting", CONNECTING_MS, how.signal);
      if (how.fully && kind === "alerts") await waitFor(() => parts.twitch.events().state !== "connecting", CONNECTING_MS, how.signal);
      switch (kind) {
        case "obs":
          return lookAtObs();
        case "microphone":
          return lookAtMicrophone(how);
        case "stream-info":
          return lookAtStreamInfo(how.fully);
        case "alerts":
          return lookAtAlerts(how.fully);
        case "music":
          return lookAtMusic();
        case "donations":
          return lookAtDonations();
      }
    },
    glance(kind) {
      const state = obs?.state();
      const obsNow = [state?.status, state?.problem?.code];
      const seen = (): unknown[] => {
        switch (kind) {
          case "obs":
            return [obsNow, state?.scenes.map((scene) => scene.name), scenesOf(steps()), parts.panic.scene()];
          case "microphone": {
            const name = microphone.name();
            const mixed = (kind: "mic" | "game"): unknown[] | null => {
              const sound = parts.mixer?.carrying() ? parts.mixer.sound(kind) : null;
              return sound && [sound.muted, sound.volume === 0, sound.status.state, sound.status.from];
            };
            return [
              obsNow,
              state?.currentScene?.uuid,
              name,
              name !== null && unheard(name),
              name !== null && microphone.list().includes(name),
              mixed("mic"),
              mixed("game"),
            ];
          }
          case "stream-info": {
            const { available, broadcaster } = parts.twitch.state();
            return [available, broadcaster.status, parts.twitch.shown(), parts.twitch.titleLastTime(), starts()];
          }
          case "alerts": {
            const sources = overlay.lastSources();
            return [obsNow, alertProblems(), sources && overlayProblems(sources), sources?.overlay && overlaySound(sources.overlay.name)];
          }
          case "music":
            return [
              obsNow,
              parts.panic.on(),
              music.has(),
              music.fromWeb(),
              music.sentToStream(),
              music.version(),
              music.routing(),
              musicProblems(),
              musicSound(music.sourceName()),
              musicSteps(),
            ];
          case "donations":
            return services().map((service) => [service.provider, service.status, service.problem]);
        }
      };
      return JSON.stringify(seen());
    },
  };
}
