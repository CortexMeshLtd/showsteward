/**
 * What each of the panic button's steps does, says and puts back (decision record 45; D-37 to D-39).
 * The order, the five seconds each has and what is kept for Undo are panic.ts's.
 *
 * A step first looks at how things are: already like that, and neither it nor Undo touches it.
 * Otherwise what it found is kept (`found`, plain values, so it survives a restart), then it acts.
 * Undo compares before it puts anything back: a scene, a volume or a chat mode that somebody has
 * changed since is left as it is now, and the result says so.
 */
import {
  panicScene,
  type ChatModerateParams,
  type ChatModerateResult,
  type ChatModes,
  type ChatSettingsState,
  type PanicFound,
  type PanicProblem,
  type PanicStep,
  type ShieldModeSetResult,
  type ShieldModeState,
} from "@showsteward/protocol";
import type { ChatSendResult } from "../chat/index.js";
import { playsNow } from "../music/index.js";
import { OBS_BUSY_REASON, ObsError, type Obs } from "../obs/index.js";
import { obsRequest, sourceFilters } from "../obs-actions/index.js";

/** The parts of the Core the steps use. */
export interface PanicParts {
  /** Stops what is playing and waiting, and holds what comes; and lets go again. */
  alerts: {
    stop(): { cancelled: number; dropped: number };
    /** Holds again after a restart. */
    hold(): void;
    letGo(drop: boolean): { held: number; stillHeld: boolean };
    held(): number | null;
  };
  /** Chat commands (decision record 69): held for as long as panic is on, then run or dropped. */
  commands: {
    hold(): void;
    letGo(drop: boolean): { held: number; pastLimit: number };
    held(): number;
  };
  overlay: { setHidden(hidden: boolean): void };
  music: {
    state(): { nowPlaying: { status: string }; playingFrom: "queue" | "web"; settings: { streamVolume: number } };
    setVolumeFraction(output: "stream", fraction: number): void;
    play(): Promise<void>;
    pause(): void;
  };
  /** Null when this copy runs without OBS. */
  obs: Pick<Obs, "state" | "switchScene" | "setInputMuted" | "isInputMuted" | "call"> | null;
  chatModes: {
    settings(): ChatSettingsState;
    subscribeSettings(listener: (state: ChatSettingsState) => void): () => void;
    moderate(params: ChatModerateParams): Promise<ChatModerateResult>;
  };
  shield: {
    state(): ShieldModeState;
    subscribe(listener: (state: ShieldModeState) => void): () => void;
    set(on: boolean): Promise<ShieldModeSetResult>;
  };
  timers: { setPaused(paused: boolean): void };
  chat: { send(request: { text: string; kind: "automatic"; typed: string }): Promise<ChatSendResult> };
  wait(ms: number): Promise<void>;
  /** The channel's account is signed in to Twitch. */
  twitchConnected(): boolean;
  /** Which channel that is. */
  channel(): { id: string; name: string } | null;
  /** "21:10", as the streamer has times shown. */
  time(at: number): string;
}

/** Why a step, or putting it back, wasn't done. */
export class PanicStepError extends Error {
  constructor(readonly problem: PanicProblem) {
    super(problem.reason);
  }
}
const cant = (reason: string, fix: PanicProblem["fix"] = "try-again", feature: PanicProblem["feature"] = null): PanicStepError =>
  new PanicStepError({ reason, fix, feature });

export const NO_TWITCH = "ShowSteward isn't connected to Twitch, so it can't change your chat. You or a mod can do it in Twitch's own chat.";
export const NO_OBS = "ShowSteward can't reach OBS.";

/** How a step is named before it has done anything. */
export interface StepWords {
  /** "Mute the music". */
  title: string;
  /** "Muting the music…" */
  doing: string;
}

export type Look =
  /** Already like that: "Music was already muted", and Undo "Leaves it muted". */
  { same: string; leaves: string; found?: PanicFound } | { found: PanicFound };

export interface Done {
  /** "Music muted". */
  text: string;
  /** "Muted the music", and under it "Was at 45 on stream". */
  did: string;
  detail?: string;
  /** "Back to 45". */
  putsBack: string;
  /** What is now known, for Undo, besides what was found. */
  found?: PanicFound;
}

export interface PutBack {
  /** "Music back to 45", or why it was left alone. */
  text: string;
  left?: boolean;
}

export interface StepDriver {
  words: StepWords;
  look(): Look | Promise<Look>;
  /** Instead of `stillAsLeft` below, for a step that can tell more. */
  stillAsLeft?(carried: PanicFound, look: Look): PanicFound | null;
  act(found: PanicFound): Done | Promise<Done>;
  /** `drop`: what was held is dropped. */
  putBack(found: PanicFound, options: { drop: boolean }): PutBack | Promise<PutBack>;
}

/**
 * How things were before an earlier panic, when they are still as it left them and not put back;
 * null when they have been changed since, so that what was just found is what to go back to.
 */
export const stillAsLeft = (carried: PanicFound, look: Look): PanicFound | null => ("same" in look || look.found.unknown === true ? carried : null);

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const percent = (fraction: number): number => Math.max(0, Math.min(100, Math.round(fraction * 100)));
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** What a driver is made from: the step as it was when panic began, so a change on S-33 since doesn't change its Undo. */
export function stepDriver(step: PanicStep, parts: PanicParts): StepDriver {
  switch (step.kind) {
    case "stop-alerts":
      return stopAlerts(parts);
    case "hide-overlay":
      return {
        words: { title: "Hide the overlay", doing: "Hiding the overlay…" },
        look: () => ({ found: {} }),
        act: () => {
          parts.overlay.setHidden(true);
          return { text: "Overlay hidden", did: "Hid the overlay", putsBack: "Shows it again" };
        },
        putBack: () => {
          parts.overlay.setHidden(false);
          return { text: "Overlay showing" };
        },
      };
    case "music":
      return step.how === "mute" ? muteMusic(parts) : pauseMusic(parts);
    case "scene":
      return switchScene(step.scene, parts);
    case "followers-only":
      return chatMode(parts, {
        title: "Followers-only chat",
        mode: "followersMinutes",
        isOn: (value) => value !== null,
        on: step.minutes,
        off: null,
      });
    case "subs-only":
      return chatMode(parts, { title: "Subscribers-only chat", mode: "subscribersOnly", isOn: (value) => value === true, on: true, off: false });
    case "emotes-only":
      return chatMode(parts, { title: "Emote-only chat", mode: "emotesOnly", isOn: (value) => value === true, on: true, off: false });
    case "shield-mode":
      return shieldMode(parts);
    case "mute-source":
      return muteSource(step.source, parts);
    case "filter":
      return turnOnFilter(step.source, step.filter, parts);
    case "pause-timers":
      return {
        words: { title: "Pause timed messages", doing: "Pausing timed messages…" },
        look: () => ({ found: {} }),
        act: () => {
          parts.timers.setPaused(true);
          return { text: "Timed messages paused", did: "Paused timed messages", putsBack: "Posts them again" };
        },
        putBack: () => {
          parts.timers.setPaused(false);
          return { text: "Timed messages on again" };
        },
      };
    case "chat-message":
      return {
        words: { title: "Send a message in chat", doing: "Sending your message in chat…" },
        look: () => ({ found: {} }),
        act: async () => {
          if (!parts.twitchConnected()) throw cant(NO_TWITCH, "open-chat");
          const sent = await parts.chat.send({ text: step.text, kind: "automatic", typed: step.text });
          if (!sent.ok) throw cant(sent.reason);
          return { text: "Message sent in chat", did: "Sent your message in chat", detail: step.text.slice(0, 200), putsBack: "Can't be taken back" };
        },
        putBack: () => ({ text: "The message in chat stays", left: true }),
      };
  }
}

// ---------------------------------------------------------------- ShowSteward's own

function stopAlerts({ alerts }: PanicParts): StepDriver {
  return {
    words: { title: "Stop alerts and effects", doing: "Stopping alerts and effects…" },
    look: () => ({ found: {} }),
    act: () => {
      const { cancelled, dropped } = alerts.stop();
      const did =
        cancelled + dropped === 0
          ? "Nothing was playing"
          : [cancelled > 0 ? `Stopped ${plural(cancelled, "alert")}` : "", dropped > 0 ? `${cancelled > 0 ? "dropped" : "Dropped"} ${dropped} waiting` : ""]
              .filter(Boolean)
              .join(" and ");
      return { text: "Alerts and effects stopped; new ones held", did, putsBack: "Alerts on" };
    },
    putBack: (_found, { drop }) => {
      const { held, stillHeld } = alerts.letGo(drop);
      const on = stillHeld ? "Alerts held, as they were before" : "Alerts on";
      if (held === 0) return { text: on };
      return { text: drop ? `${on}; ${plural(held, "held one")} dropped` : `${on}; ${held} held for you below` };
    },
  };
}

function muteMusic({ music }: PanicParts): StepDriver {
  const level = (): number => music.state().settings.streamVolume;
  return {
    words: { title: "Mute the music", doing: "Muting the music…" },
    look: () => (percent(level()) === 0 ? { same: "The music was already muted", leaves: "Leaves it muted" } : { found: { volume: level() } }),
    act: (found) => {
      music.setVolumeFraction("stream", 0);
      const was = percent(Number(found.volume));
      return { text: "Music muted", did: "Muted the music", detail: `Was at ${was} on stream`, putsBack: `Back to ${was}` };
    },
    putBack: (found) => {
      const now = percent(level());
      if (now !== 0) return { text: `Music: left at ${now}, as it was changed since`, left: true };
      music.setVolumeFraction("stream", Number(found.volume));
      return { text: `Music back to ${percent(Number(found.volume))}` };
    },
  };
}

function pauseMusic({ music }: PanicParts): StepDriver {
  const status = (): string => music.state().nowPlaying.status;
  return {
    words: { title: "Pause the music", doing: "Pausing the music…" },
    look: () => (status() === "playing" || status() === "loading" ? { found: {} } : { same: "No music was playing", leaves: "Leaves it stopped" }),
    act: () => {
      music.pause();
      return { text: "Music paused", did: "Paused the music", putsBack: "Plays on from where it stopped" };
    },
    putBack: async () => {
      if (status() !== "paused") return { text: "Music: left as it is, as it was changed since", left: true };
      await music.play();
      if (!playsNow(status(), music.state().playingFrom)) return { text: "Music: there was nothing to play", left: true };
      return { text: "Music playing again" };
    },
  };
}

// ---------------------------------------------------------------- OBS

type LiveObs = NonNullable<PanicParts["obs"]>;

function needObs(parts: PanicParts, then: string): LiveObs {
  if (!parts.obs || parts.obs.state().status !== "connected") throw cant(`${NO_OBS} ${then}`);
  return parts.obs;
}

/** OBS's refusal in this step's words. */
async function inObs<T>(then: string, gone: string | null, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof PanicStepError) throw err;
    if (err instanceof ObsError && err.code === "not-connected") throw cant(`${NO_OBS} ${then}`);
    if (err instanceof ObsError && err.code === "busy") throw cant(`${OBS_BUSY_REASON} ${then}`);
    if (err instanceof ObsError && err.code === "not-found" && gone) throw cant(gone, "choose-step");
    throw cant(`OBS didn't do it. ${then}`);
  }
}

function switchScene(chosen: string | null, parts: PanicParts): StepDriver {
  const scenes = (): string[] => parts.obs?.state().scenes.map((s) => s.name) ?? [];
  const target = (): string | null => panicScene(chosen, scenes());
  const name = target();
  const to = name ? `"${name}"` : "another scene";
  const yourself = "Switch the scene in OBS yourself.";
  return {
    words: { title: `Switch to ${to}`, doing: `Switching to ${to}…` },
    look: (): Look => {
      const obs = needObs(parts, yourself);
      const scene = target();
      if (scene === null) throw cant("No scene has been chosen for this step yet. Choose one in the Studio.", "choose-scene");
      if (!scenes().includes(scene)) throw cant(`There's no scene called "${scene}" in OBS any more. Choose another in the Studio.`, "choose-scene");
      const current = obs.state().currentScene?.name ?? null;
      if (current === scene) return { same: `"${scene}" was already on`, leaves: "Stays on it", found: { to: scene } };
      return { found: { from: current, to: scene } };
    },
    stillAsLeft: (carried, look) => {
      const now = "same" in look ? look.found?.to : look.found.from;
      return now === carried.to ? { ...look.found, from: carried.from ?? null } : null;
    },
    act: async (found) => {
      const scene = text(found.to);
      const obs = needObs(parts, yourself);
      await inObs(yourself, null, () => obs.switchScene({ sceneName: scene }));
      const from = text(found.from);
      return {
        text: `Switched to "${scene}"`,
        did: `Switched to "${scene}"`,
        ...(from ? { detail: `From "${from}"` } : {}),
        putsBack: from ? `Back to "${from}"` : "Stays: it isn't known which scene was on",
      };
    },
    putBack: async (found) => {
      const [from, scene] = [text(found.from), text(found.to)];
      const again = `so you are still on "${scene}". Switch in OBS, or try again when it's back.`;
      if (!parts.obs || parts.obs.state().status !== "connected") throw cant(`ShowSteward can't reach OBS, ${again}`);
      const now = parts.obs.state().currentScene?.name ?? "";
      if (now && now !== scene) return { text: `Scene: left on "${now}", as you switched since`, left: true };
      if (!from) return { text: `Scene: left on "${scene}", as the one before isn't known`, left: true };
      if (!scenes().includes(from)) return { text: `Scene: left on "${scene}", as "${from}" isn't in OBS any more`, left: true };
      const obs = parts.obs;
      await inObs(`You are still on "${scene}". Switch in OBS yourself.`, null, () => obs.switchScene({ sceneName: from }));
      return { text: `Back on "${from}"` };
    },
  };
}

function muteSource(source: string, parts: PanicParts): StepDriver {
  const yourself = `Mute "${source}" in OBS yourself.`;
  const gone = `There's no sound source called "${source}" in OBS any more. Choose another in the Studio.`;
  const isMuted = async (obs: LiveObs): Promise<boolean> =>
    // Not from OBS itself: with the mixer on, OBS's own is muted while viewers hear the streamer (decision 81).
    await inObs(yourself, gone, () => obs.isInputMuted({ inputName: source }));
  return {
    words: { title: `Mute "${source}"`, doing: `Muting "${source}"…` },
    look: async () => ((await isMuted(needObs(parts, yourself))) ? { same: `"${source}" was already muted`, leaves: "Leaves it muted" } : { found: {} }),
    act: async () => {
      const obs = needObs(parts, yourself);
      await inObs(yourself, gone, () => obs.setInputMuted({ inputName: source }, true));
      return { text: `"${source}" muted`, did: `Muted "${source}"`, putsBack: "Turns its sound back on" };
    },
    putBack: async () => {
      const obs = needObs(parts, `"${source}" is still muted. Unmute it in OBS, or try again when it's back.`);
      if (!(await isMuted(obs))) return { text: `"${source}": left on, as it was turned back on since`, left: true };
      await inObs(`Unmute "${source}" in OBS yourself.`, gone, () => obs.setInputMuted({ inputName: source }, false));
      return { text: `"${source}" on again` };
    },
  };
}

function turnOnFilter(source: string, filter: string, parts: PanicParts): StepDriver {
  const what = `"${filter}" on "${source}"`;
  const yourself = `Turn on ${what} in OBS yourself.`;
  const gone = `There's no filter called "${filter}" on "${source}" in OBS any more. Choose another in the Studio.`;
  const isOn = async (obs: LiveObs): Promise<boolean> => {
    const found = (await inObs(yourself, gone, () => sourceFilters(obs as Obs, source))).find((f) => f.name === filter);
    if (!found) throw cant(gone, "choose-step");
    return found.enabled;
  };
  const set = (obs: LiveObs, on: boolean, then: string): Promise<unknown> =>
    inObs(then, gone, () => obsRequest(obs as Obs, `switch ${what}`, "SetSourceFilterEnabled", { sourceName: source, filterName: filter, filterEnabled: on }));
  return {
    words: { title: `Turn on ${what}`, doing: `Turning on ${what}…` },
    look: async () => ((await isOn(needObs(parts, yourself))) ? { same: `${what} was already on`, leaves: "Leaves it on" } : { found: {} }),
    act: async () => {
      await set(needObs(parts, yourself), true, yourself);
      return { text: `${what} on`, did: `Turned on ${what}`, putsBack: "Turns it off" };
    },
    putBack: async () => {
      const obs = needObs(parts, `${what} is still on. Turn it off in OBS, or try again when it's back.`);
      if (!(await isOn(obs))) return { text: `${what}: left off, as it was turned off since`, left: true };
      await set(obs, false, `Turn off ${what} in OBS yourself.`);
      return { text: `${what} off again` };
    },
  };
}

// ---------------------------------------------------------------- Twitch

/**
 * Twitch is given this long to say how things are. Turning it on matters more than knowing whether
 * it was on already, so after that the step acts all the same, and Undo leaves it as it is.
 */
const ASK_MS = 1_500;

/** The first state that says something, or null when none has in ASK_MS. */
function known<S, T>(
  parts: PanicParts,
  state: () => S,
  subscribe: (listener: (state: S) => void) => () => void,
  read: (state: S) => T | null,
): Promise<T | null> {
  const now = read(state());
  if (now !== null) return Promise.resolve(now);
  return new Promise((resolve) => {
    const stop = subscribe((next) => {
      const value = read(next);
      if (value === null) return;
      stop();
      resolve(value);
    });
    void parts.wait(ASK_MS).then(() => {
      stop();
      resolve(null);
    });
  });
}
const NOT_KNOWN_BEFORE = "it isn't known whether it was on before";

function needTwitch(parts: PanicParts): void {
  if (!parts.twitchConnected()) throw cant(NO_TWITCH, "open-chat");
}

interface ModeStep<K extends keyof ChatModes> {
  title: string;
  mode: K;
  isOn(value: ChatModes[K]): boolean;
  on: ChatModes[K];
  off: ChatModes[K];
}

function chatMode<K extends keyof ChatModes>(parts: PanicParts, step: ModeStep<K>): StepDriver {
  const { chatModes } = parts;
  const current = async (): Promise<ChatModes | null> => {
    needTwitch(parts);
    return known(
      parts,
      () => chatModes.settings(),
      (listener) => chatModes.subscribeSettings(listener),
      (state) => state.modes,
    );
  };
  const change = async (value: ChatModes[K]): Promise<void> => {
    needTwitch(parts);
    const result = await chatModes.moderate({ action: "modes", modes: { [step.mode]: value } });
    if (result.ok) return;
    if (result.feature) throw cant("Twitch said no: ShowSteward hasn't been allowed to change chat modes yet.", "allow", result.feature);
    throw cant(result.reason);
  };
  const lower = step.title.charAt(0).toLowerCase() + step.title.slice(1);
  return {
    words: { title: step.title, doing: `Turning on ${lower}…` },
    look: async (): Promise<Look> => {
      const modes = await current();
      if (modes === null) return { found: { unknown: true } };
      return step.isOn(modes[step.mode]) ? { same: `${step.title} was already on`, leaves: "Leaves it on" } : { found: {} };
    },
    stillAsLeft: (carried, look) => {
      const now = chatModes.settings().modes?.[step.mode];
      return now !== undefined && carried.set !== undefined && now !== carried.set ? null : stillAsLeft(carried, look);
    },
    act: async (found) => {
      await change(step.on);
      return {
        text: `${step.title} on`,
        did: `Turned on ${lower}`,
        putsBack: found.unknown ? `Leaves it on: ${NOT_KNOWN_BEFORE}` : "Turns it off",
        found: { set: step.on as number | boolean },
      };
    },
    putBack: async (found) => {
      if (found.unknown) return { text: `${step.title}: left on, as ${NOT_KNOWN_BEFORE}`, left: true };
      const modes = await current();
      if (modes === null) throw cant("Twitch didn't say which chat modes are on.");
      const now = modes[step.mode];
      if (!step.isOn(now)) return { text: `${step.title}: left off, as it was turned off since`, left: true };
      if (now !== step.on) return { text: `${step.title}: left on, as it was changed since`, left: true };
      await change(step.off);
      return { text: `${step.title} off again` };
    },
  };
}

/** Twitch's own time for when shield mode went on, and ShowSteward's, may differ by this much and still be the same press. */
const SAME_PRESS_MS = 10_000;

function shieldMode(parts: PanicParts): StepDriver {
  const { shield } = parts;
  const isOn = async (): Promise<boolean | null> => {
    needTwitch(parts);
    return known(
      parts,
      () => shield.state(),
      (listener) => shield.subscribe(listener),
      (state) => state.active,
    );
  };
  const change = async (on: boolean): Promise<void> => {
    needTwitch(parts);
    const result = await shield.set(on);
    if (result.ok) return;
    if (result.feature) throw cant("Twitch said no: ShowSteward hasn't been allowed to turn shield mode on and off yet.", "allow", result.feature);
    throw cant(result.reason);
  };
  return {
    words: { title: "Turn on shield mode", doing: "Turning on shield mode…" },
    look: async (): Promise<Look> => {
      const on = await isOn();
      if (on === null) return { found: { unknown: true } };
      return on ? { same: "Shield mode was already on", leaves: "Leaves it on" } : { found: {} };
    },
    stillAsLeft: (carried, look) => {
      const { at } = shield.state();
      return typeof carried.at === "number" && at !== null && Math.abs(at - carried.at) > SAME_PRESS_MS ? null : stillAsLeft(carried, look);
    },
    act: async (found) => {
      await change(true);
      return {
        text: "Shield mode on",
        did: "Turned on shield mode",
        putsBack: found.unknown ? `Leaves it on: ${NOT_KNOWN_BEFORE}` : "Turns it off",
        found: { at: shield.state().at },
      };
    },
    putBack: async (found) => {
      if (found.unknown) return { text: `Shield mode: left on, as ${NOT_KNOWN_BEFORE}`, left: true };
      const on = await isOn();
      if (on === null) throw cant("Twitch didn't say whether shield mode is on.");
      const now = shield.state();
      const who = now.byYou ? "you" : (now.by ?? "a mod");
      const when = now.at === null ? "since" : `at ${parts.time(now.at)}`;
      if (!on) return { text: `Shield mode: left off, as ${who} turned it off ${when}`, left: true };
      if (typeof found.at === "number" && now.at !== null && Math.abs(now.at - found.at) > SAME_PRESS_MS)
        return { text: `Shield mode: left on, as ${who} turned it on again ${when}`, left: true };
      await change(false);
      return { text: "Shield mode off again" };
    },
  };
}
