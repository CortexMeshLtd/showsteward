/**
 * The one action list (decision records 12, 36 and 40; roadmap 11.1 to 11.5): every action a hotkey
 * (S-20, S-28), a deck button (S-22, K-02 to K-04), the Stream Deck plugin or another Remote API
 * client can run. Hotkeys, decks and the Remote API all use this list and the Core's one runner, so
 * the same action does the same thing from everywhere.
 *
 * An action is an id plus an input:
 * - `target`: what it is for, where the action needs one: a command's, rule's or counter's id, an
 *   animation's id (an effect), an OBS scene's or input's name, a filter's name (with `source`, the
 *   OBS source it is on), a playlist's id, one of the mixer's sounds by its id.
 * - `value`: a slider's level, an ad's length, slow mode's seconds, a counter's new value.
 * - `poll` / `prediction`: "Start a saved poll" and "Start a saved prediction" keep theirs in the
 *   button itself (S-22's note).
 *
 * Each action needs one Remote API scope ("control" or "moderate"); "look" reads the state feed
 * and this list. Actions that cost something (an ad) are `askFirst`: a deck asks on the device
 * before it sends them, and the Remote API refuses them unless the request says it was confirmed.
 * Window actions (show or hide the dashboard, compact mode) are hotkeys only: the window process
 * runs them itself.
 */
import { z } from "zod";
import { MIXER_LIMITS, mixerChannelIdSchema, type MixerChannelKind } from "./mixer.js";
import { GAME_LAYOUT_LIMITS, OVERLAY_LAYOUT_LIMITS, overlayLayoutIdSchema } from "./overlay-player.js";
import { panicIsSetOff, remotePanicSchema } from "./panic.js";
import { pollDraftSchema, predictionDraftSchema } from "./polls.js";
import { STREAM_INFO_LIMITS } from "./stream-info.js";

// ---------------------------------------------------------------- groups

/** The groups, in S-20's and S-22's order. */
export const REMOTE_ACTION_GROUPS = [
  "panic",
  "shows",
  "warnings",
  "alerts",
  "music",
  "mixer",
  "commands",
  "overlay",
  "obs",
  "twitch",
  "chat",
  "polls",
  "counters",
  "wheels",
  "giveaways",
  "windows",
] as const;
export type RemoteActionGroup = (typeof REMOTE_ACTION_GROUPS)[number];

export const REMOTE_ACTION_GROUP_LABELS: Readonly<Record<RemoteActionGroup, string>> = {
  panic: "Panic button",
  shows: "Running order",
  warnings: "Warnings",
  alerts: "Alerts",
  music: "Music",
  mixer: "Mixer",
  commands: "Commands and effects",
  overlay: "Overlay",
  obs: "OBS",
  twitch: "Twitch",
  chat: "Chat",
  polls: "Polls, predictions and shield",
  counters: "Counters",
  wheels: "Wheels",
  giveaways: "Giveaways",
  windows: "Windows",
};

// ---------------------------------------------------------------- scopes

/**
 * What a Remote API client may do. "look": the state feed and the action list. "control": run
 * the stream (alerts, music, effects, commands, rules, scenes, counters, polls, Read aloud).
 * "moderate": chat modes, shield mode and ads. The same words as the AI assistants' groups
 * (decision record 19), so the MCP server (11.6) can share the checks.
 */
export const REMOTE_SCOPES = ["look", "control", "moderate"] as const;
export const remoteScopeSchema = z.enum(REMOTE_SCOPES);
export type RemoteScope = z.output<typeof remoteScopeSchema>;

export const REMOTE_SCOPE_LABELS: Readonly<Record<RemoteScope, string>> = {
  look: "See what is happening",
  control: "Control the stream",
  moderate: "Moderate: chat modes, shield mode and ads",
};

// ---------------------------------------------------------------- the list

/** How a button or key behaves. press: does it once. toggle: on and off, lit while on. slider: sets a level. hold: while held. */
export const REMOTE_ACTION_KINDS = ["press", "toggle", "slider", "hold"] as const;
export type RemoteActionKind = (typeof REMOTE_ACTION_KINDS)[number];

/** What an action needs chosen for it. */
export const REMOTE_TARGET_KINDS = [
  "command",
  "rule",
  "animation",
  "scene",
  "input",
  "filter",
  "counter",
  "playlist",
  "poll",
  "prediction",
  "wheel",
  "widget",
  "giveaway",
  // Decision 77: a game's layouts and theme, or Default ("default").
  "game-layout",
  // Decision 81: one of the mixer's sounds, chosen by name and kept by id.
  "mixer-channel",
] as const;
export type RemoteTargetKind = (typeof REMOTE_TARGET_KINDS)[number];

/** Where an action is offered: hotkeys (S-20) and deck buttons (S-22, the Stream Deck plugin, the API). */
export type RemoteSurface = "hotkey" | "deck";

export interface RemoteActionInfo {
  readonly id: string;
  readonly group: RemoteActionGroup;
  /** S-20's and S-22's words: "Pause or resume alerts". */
  readonly label: string;
  /** A deck key's words: "Pause alerts". */
  readonly short: string;
  /** One of the design system's icon names. */
  readonly icon: string;
  readonly kind: RemoteActionKind;
  readonly scope: Exclude<RemoteScope, "look">;
  readonly target?: RemoteTargetKind;
  /** The target may be left out (the mic: OBS's first microphone). */
  readonly targetOptional?: boolean;
  /** `value`: what it means, its range and what is used when it is left out. */
  readonly value?: {
    readonly label: string;
    readonly min: number;
    readonly max: number;
    readonly default: number | null;
    /** What leaving it empty does, where that is not `default`: "It stays as it is left." */
    readonly blank?: string;
  };
  /** Costs something or can't be taken back: a deck asks first, and the API wants `confirmed`. */
  readonly askFirst?: boolean;
  /** Set off by holding it for PANIC_HOLD_MS (the panic button), or with one press when the state feed's `panic.press` says "click". A deck that can't tell a hold asks first instead. */
  readonly holdFirst?: boolean;
  readonly surfaces: readonly RemoteSurface[];
}

const both = ["hotkey", "deck"] as const;
const deckOnly = ["deck"] as const;
const hotkeyOnly = ["hotkey"] as const;

export const REMOTE_ACTIONS = [
  // ---- The panic button (decision record 45; S-20's first group, S-22). Hotkeys press it twice (S-33); a deck holds it.
  {
    id: "panic.press",
    group: "panic",
    label: "Set off the panic button",
    short: "Panic",
    icon: "siren",
    kind: "press",
    scope: "moderate",
    askFirst: true,
    holdFirst: true,
    surfaces: both,
  },
  {
    id: "panic.undo",
    group: "panic",
    label: "Undo the panic button",
    short: "Undo panic",
    icon: "history",
    kind: "press",
    scope: "moderate",
    surfaces: both,
  },
  // ---- The running order (S-37 "Hotkeys"; decision record 55). What it has to ask, it asks in ShowSteward's own window (D-43).
  { id: "shows.next", group: "shows", label: "Next part", short: "Next part", icon: "right", kind: "press", scope: "control", surfaces: both },
  { id: "shows.back", group: "shows", label: "Back to the part before", short: "Part before", icon: "left", kind: "press", scope: "control", surfaces: both },
  {
    id: "shows.start-end",
    group: "shows",
    label: "Start or end the show",
    short: "Show",
    icon: "flag",
    kind: "toggle",
    scope: "control",
    surfaces: both,
  },
  // ---- Private warnings (D-45, S-42; decision record 58). The key lights up while something is wrong; pressing it brings the dashboard forward.
  { id: "warnings.show", group: "warnings", label: "Warnings", short: "Warnings", icon: "check", kind: "press", scope: "control", surfaces: deckOnly },
  {
    id: "warnings.quiet",
    group: "warnings",
    label: "I'm being quiet (no microphone warning for 30 minutes)",
    short: "Being quiet",
    icon: "micoff",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  // ---- Alerts (S-20, S-22, K-02; decision records 33 and 36)
  {
    id: "alerts.pause",
    group: "alerts",
    label: "Pause or resume alerts",
    short: "Pause alerts",
    icon: "pause",
    kind: "toggle",
    scope: "control",
    surfaces: both,
  },
  { id: "alerts.skip", group: "alerts", label: "Skip this alert", short: "Skip alert", icon: "skip", kind: "press", scope: "control", surfaces: both },
  {
    id: "alerts.replay",
    group: "alerts",
    label: "Replay the last alert",
    short: "Replay alert",
    icon: "repeat",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  {
    id: "alerts.mute-sounds",
    group: "alerts",
    label: "Mute alert sounds",
    short: "Mute alert sounds",
    icon: "volumeoff",
    kind: "toggle",
    scope: "control",
    surfaces: both,
  },
  {
    id: "alerts.hold",
    group: "alerts",
    label: "Hold alerts, or catch up",
    short: "Hold alerts",
    icon: "clock",
    kind: "toggle",
    scope: "control",
    surfaces: both,
  },
  // ---- Music (S-20, S-22, K-04)
  { id: "music.play-pause", group: "music", label: "Play or pause", short: "Music", icon: "play", kind: "toggle", scope: "control", surfaces: both },
  { id: "music.next", group: "music", label: "Next track", short: "Next track", icon: "next", kind: "press", scope: "control", surfaces: both },
  { id: "music.previous", group: "music", label: "Previous track", short: "Previous track", icon: "prev", kind: "press", scope: "control", surfaces: both },
  {
    id: "music.exclude",
    group: "music",
    label: "Exclude this track and skip",
    short: "Exclude track",
    icon: "ban",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  { id: "music.volume-up", group: "music", label: "Stream volume up", short: "Volume up", icon: "volume", kind: "press", scope: "control", surfaces: both },
  {
    id: "music.volume-down",
    group: "music",
    label: "Stream volume down",
    short: "Volume down",
    icon: "volume",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  {
    id: "music.stream-volume",
    group: "music",
    label: "Stream volume slider",
    short: "Stream",
    icon: "volume",
    kind: "slider",
    scope: "control",
    value: { label: "Volume", min: 0, max: 100, default: null },
    surfaces: deckOnly,
  },
  {
    id: "music.listen-volume",
    group: "music",
    label: "Listen volume slider",
    short: "Listen",
    icon: "headphones",
    kind: "slider",
    scope: "control",
    value: { label: "Volume", min: 0, max: 100, default: null },
    surfaces: deckOnly,
  },
  { id: "music.mute", group: "music", label: "Mute music", short: "Mute music", icon: "volumeoff", kind: "toggle", scope: "control", surfaces: both },
  { id: "music.lower", group: "music", label: "Hold to lower music", short: "Lower music", icon: "mic", kind: "hold", scope: "control", surfaces: deckOnly },
  {
    id: "music.playlist",
    group: "music",
    label: "Play a playlist",
    short: "Playlist",
    icon: "music",
    kind: "press",
    scope: "control",
    target: "playlist",
    surfaces: both,
  },
  // ---- The mixer (K-07; decision 81). A dial or a slider sets a sound's volume; elsewhere Louder and Quieter step it.
  {
    id: "mixer.volume",
    group: "mixer",
    label: "Sound's volume slider",
    short: "Volume",
    icon: "sliders",
    kind: "slider",
    scope: "control",
    target: "mixer-channel",
    value: { label: "Volume", min: 0, max: 100, default: null },
    surfaces: deckOnly,
  },
  {
    id: "mixer.louder",
    group: "mixer",
    label: "Louder",
    short: "Louder",
    icon: "volume",
    kind: "press",
    scope: "control",
    target: "mixer-channel",
    surfaces: both,
  },
  {
    id: "mixer.quieter",
    group: "mixer",
    label: "Quieter",
    short: "Quieter",
    icon: "volume",
    kind: "press",
    scope: "control",
    target: "mixer-channel",
    surfaces: both,
  },
  {
    id: "mixer.mute",
    group: "mixer",
    label: "Mute a sound",
    short: "Mute",
    icon: "volumeoff",
    kind: "toggle",
    scope: "control",
    target: "mixer-channel",
    surfaces: both,
  },
  // The same four for "Your headphones": what the streamer hears, never what viewers hear.
  {
    id: "mixer.ears-volume",
    group: "mixer",
    label: "Sound's volume slider in your headphones",
    short: "For me",
    icon: "headphones",
    kind: "slider",
    scope: "control",
    target: "mixer-channel",
    value: { label: "Volume", min: 0, max: 100, default: null },
    surfaces: deckOnly,
  },
  {
    id: "mixer.ears-louder",
    group: "mixer",
    label: "Louder in your headphones",
    short: "Louder for me",
    icon: "headphones",
    kind: "press",
    scope: "control",
    target: "mixer-channel",
    surfaces: both,
  },
  {
    id: "mixer.ears-quieter",
    group: "mixer",
    label: "Quieter in your headphones",
    short: "Quieter for me",
    icon: "headphones",
    kind: "press",
    scope: "control",
    target: "mixer-channel",
    surfaces: both,
  },
  {
    id: "mixer.ears-mute",
    group: "mixer",
    label: "Mute a sound in your headphones",
    short: "Mute for me",
    icon: "headphones",
    kind: "toggle",
    scope: "control",
    target: "mixer-channel",
    surfaces: both,
  },
  // ---- Commands and effects (S-20, S-22)
  {
    id: "commands.run",
    group: "commands",
    label: "Run a command",
    short: "Command",
    icon: "command",
    kind: "press",
    scope: "control",
    target: "command",
    surfaces: both,
  },
  {
    id: "effects.play",
    group: "commands",
    label: "Play an effect",
    short: "Effect",
    icon: "sparkle",
    kind: "press",
    scope: "control",
    target: "animation",
    surfaces: both,
  },
  {
    id: "rules.run",
    group: "commands",
    label: "Run one of my rules",
    short: "Rule",
    icon: "zap",
    kind: "press",
    scope: "control",
    target: "rule",
    surfaces: both,
  },
  // ---- The overlay (decision record 48): what the rule step "Show or hide a widget" does. `show` fixes which
  // way (left out, it switches), `layout` keeps it to one layout, and `value` puts it back after that many seconds.
  {
    id: "overlay.whole",
    group: "overlay",
    label: "Hide or show the whole overlay",
    short: "Hide overlay",
    icon: "eyeoff",
    kind: "toggle",
    scope: "control",
    value: { label: "Then put it back after (seconds)", min: 1, max: 3600, default: null, blank: "It stays as it is left." },
    surfaces: both,
  },
  {
    id: "overlay.widget",
    group: "overlay",
    label: "Show or hide a widget",
    short: "Widget",
    icon: "eye",
    kind: "toggle",
    scope: "control",
    target: "widget",
    value: { label: "Then put it back after (seconds)", min: 1, max: 3600, default: null, blank: "It stays as it is left." },
    surfaces: both,
  },
  // Decision 77: a game's layouts and theme go on stream together, at once.
  {
    id: "overlay.game",
    group: "overlay",
    label: "Game layout",
    short: "Game layout",
    icon: "gamepad",
    kind: "press",
    scope: "control",
    target: "game-layout",
    surfaces: both,
  },
  // ---- OBS (S-22, K-02, K-03; decision record 38)
  { id: "obs.scene", group: "obs", label: "Switch scene", short: "Scene", icon: "obs", kind: "press", scope: "control", target: "scene", surfaces: both },
  {
    id: "obs.mic",
    group: "obs",
    label: "Mute or unmute mic",
    short: "Mute mic",
    icon: "micoff",
    kind: "toggle",
    scope: "control",
    target: "input",
    targetOptional: true,
    surfaces: both,
  },
  {
    id: "obs.filter",
    group: "obs",
    label: "Turn a filter on or off",
    short: "Filter",
    icon: "filter",
    kind: "toggle",
    scope: "control",
    target: "filter",
    surfaces: both,
  },
  { id: "obs.record", group: "obs", label: "Start or stop recording", short: "Record", icon: "disc", kind: "toggle", scope: "control", surfaces: both },
  { id: "obs.chapter", group: "obs", label: "Add a recording chapter", short: "Chapter", icon: "flag", kind: "press", scope: "control", surfaces: both },
  { id: "obs.replay", group: "obs", label: "Instant replay", short: "Replay", icon: "video", kind: "press", scope: "control", surfaces: both },
  // ---- Twitch (S-22, K-02)
  {
    id: "twitch.ad",
    group: "twitch",
    label: "Run an ad",
    short: "Run ad",
    icon: "megaphone",
    kind: "press",
    scope: "moderate",
    value: { label: "Seconds", min: 30, max: 180, default: 90 },
    askFirst: true,
    surfaces: both,
  },
  { id: "twitch.snooze-ad", group: "twitch", label: "Snooze the next ad", short: "Snooze ad", icon: "clock", kind: "press", scope: "moderate", surfaces: both },
  { id: "twitch.clip", group: "twitch", label: "Make a clip", short: "Clip", icon: "film", kind: "press", scope: "control", surfaces: both },
  { id: "twitch.marker", group: "twitch", label: "Add a stream marker", short: "Marker", icon: "pin", kind: "press", scope: "control", surfaces: both },
  {
    id: "twitch.shoutout-raider",
    group: "twitch",
    label: "Shout out the last raider",
    short: "Shout out raider",
    icon: "megaphone",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  // D-46 (decision record 58): what Welcome them does, on the newest raid still offered. It can switch chat modes off, so "moderate".
  {
    id: "twitch.welcome-raid",
    group: "twitch",
    label: "Welcome the last raid",
    short: "Welcome raid",
    icon: "users",
    kind: "press",
    scope: "moderate",
    surfaces: both,
  },
  // ---- Chat modes (K-02 Mod page, K-03)
  {
    id: "chat.slow",
    group: "chat",
    label: "Slow mode on or off",
    short: "Slow mode",
    icon: "clock",
    kind: "toggle",
    scope: "moderate",
    value: { label: "Seconds", min: 3, max: 120, default: 10 },
    surfaces: both,
  },
  {
    id: "chat.followers-only",
    group: "chat",
    label: "Followers-only chat on or off",
    short: "Followers only",
    icon: "users",
    kind: "toggle",
    scope: "moderate",
    surfaces: both,
  },
  {
    id: "chat.subs-only",
    group: "chat",
    label: "Subscriber-only chat on or off",
    short: "Subs only",
    icon: "star",
    kind: "toggle",
    scope: "moderate",
    surfaces: both,
  },
  {
    id: "chat.emotes-only",
    group: "chat",
    label: "Emote-only chat on or off",
    short: "Emotes only",
    icon: "smile",
    kind: "toggle",
    scope: "moderate",
    surfaces: both,
  },
  { id: "chat.unique", group: "chat", label: "Unique chat on or off", short: "Unique chat", icon: "chat", kind: "toggle", scope: "moderate", surfaces: both },
  // S-O13: "Hide chat highlight" is an action for deck buttons, hotkeys and rules.
  {
    id: "chat.hide-highlight",
    group: "chat",
    label: "Hide the chat highlight",
    short: "Hide highlight",
    icon: "eyeoff",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  // ---- Polls, predictions and shield (S-22's dashed group; decision record 40)
  {
    id: "polls.start",
    group: "polls",
    label: "Start a saved poll",
    short: "Poll",
    icon: "sort",
    kind: "press",
    scope: "control",
    target: "poll",
    surfaces: both,
  },
  { id: "polls.end", group: "polls", label: "End the poll", short: "End poll", icon: "stop", kind: "press", scope: "control", surfaces: both },
  {
    id: "predictions.start",
    group: "polls",
    label: "Start a saved prediction",
    short: "Prediction",
    icon: "award",
    kind: "press",
    scope: "control",
    target: "prediction",
    surfaces: both,
  },
  {
    id: "predictions.lock",
    group: "polls",
    label: "Lock the prediction",
    short: "Lock prediction",
    icon: "lock",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  {
    id: "shield.toggle",
    group: "polls",
    label: "Shield mode on or off",
    short: "Shield mode",
    icon: "shield",
    kind: "toggle",
    scope: "moderate",
    surfaces: both,
  },
  {
    id: "read-aloud.skip",
    group: "polls",
    label: "Skip what is being read aloud",
    short: "Skip reading",
    icon: "volumeoff",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  // Stage 9A: paused, nothing is read; the reading cut off is read again from the start once resumed.
  {
    id: "read-aloud.pause",
    group: "polls",
    label: "Pause or resume Read aloud",
    short: "Pause reading",
    icon: "pause",
    kind: "toggle",
    scope: "control",
    surfaces: both,
  },
  // ---- Counters (S-28; decision record 36). Hotkeys and deck buttons never wait.
  {
    id: "counters.add",
    group: "counters",
    label: "Add to a counter",
    short: "Add",
    icon: "plus",
    kind: "press",
    scope: "control",
    target: "counter",
    surfaces: both,
  },
  {
    id: "counters.subtract",
    group: "counters",
    label: "Take away from a counter",
    short: "Take away",
    icon: "min",
    kind: "press",
    scope: "control",
    target: "counter",
    surfaces: both,
  },
  {
    id: "counters.set",
    group: "counters",
    label: "Set a counter",
    short: "Set",
    icon: "hash",
    kind: "press",
    scope: "control",
    target: "counter",
    value: { label: "Count", min: -999_999_999, max: 999_999_999, default: 0 },
    surfaces: deckOnly,
  },
  {
    id: "counters.reset",
    group: "counters",
    label: "Reset a counter",
    short: "Reset",
    icon: "refresh",
    kind: "press",
    scope: "control",
    target: "counter",
    surfaces: both,
  },
  // ---- Wheels (S-44; decision record 58). A spin waits its turn, like an alert.
  {
    id: "wheels.spin",
    group: "wheels",
    label: "Spin a wheel",
    short: "Spin",
    icon: "repeat",
    kind: "press",
    scope: "control",
    target: "wheel",
    surfaces: both,
  },
  // ---- Giveaways (S-22, S-20; decision 68). The draw is made in the Core; a Run for one that is open does nothing.
  {
    id: "giveaways.run",
    group: "giveaways",
    label: "Run a giveaway",
    short: "Run",
    icon: "gift",
    kind: "press",
    scope: "control",
    target: "giveaway",
    surfaces: both,
  },
  {
    id: "giveaways.close",
    group: "giveaways",
    label: "Close entries",
    short: "Close entries",
    icon: "lock",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  {
    id: "giveaways.draw",
    group: "giveaways",
    label: "Draw a winner",
    short: "Draw",
    icon: "star",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  {
    id: "giveaways.accept",
    group: "giveaways",
    label: "Accept the winner",
    short: "Accept",
    icon: "check",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  {
    id: "giveaways.redraw",
    group: "giveaways",
    label: "Draw again",
    short: "Draw again",
    icon: "refresh",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  {
    id: "giveaways.pick",
    group: "giveaways",
    label: "Pick someone in chat now",
    short: "Pick from chat",
    icon: "users",
    kind: "press",
    scope: "control",
    surfaces: both,
  },
  {
    id: "giveaways.raffle",
    group: "giveaways",
    label: "Start a Coins raffle",
    short: "Coins raffle",
    icon: "coin",
    kind: "press",
    scope: "control",
    value: { label: "The pot", min: 1, max: 1_000_000_000, default: null, blank: "The raffle's own pot." },
    surfaces: both,
  },
  // ---- Windows (S-20): the window process runs these itself.
  {
    id: "windows.dashboard",
    group: "windows",
    label: "Show or hide the dashboard",
    short: "Dashboard",
    icon: "monitor",
    kind: "press",
    scope: "control",
    surfaces: hotkeyOnly,
  },
  {
    id: "windows.compact",
    group: "windows",
    label: "Switch to compact mode",
    short: "Compact mode",
    icon: "min",
    kind: "toggle",
    scope: "control",
    surfaces: hotkeyOnly,
  },
] as const satisfies readonly RemoteActionInfo[];

export type RemoteActionId = (typeof REMOTE_ACTIONS)[number]["id"];
export const REMOTE_ACTION_IDS = REMOTE_ACTIONS.map((a) => a.id) as [RemoteActionId, ...RemoteActionId[]];
export const remoteActionIdSchema = z.enum(REMOTE_ACTION_IDS);

const byId: ReadonlyMap<string, RemoteActionInfo> = new Map(REMOTE_ACTIONS.map((a) => [a.id, a]));

/** The action's entry, or undefined for an id that is not in the list. */
export function remoteAction(id: string): RemoteActionInfo | undefined {
  return byId.get(id);
}

/** The actions offered on one surface, in the list's order. */
export function remoteActionsFor(surface: RemoteSurface): readonly RemoteActionInfo[] {
  return REMOTE_ACTIONS.filter((a) => (a.surfaces as readonly RemoteSurface[]).includes(surface));
}

/** Window actions are run by the window process, not the Core. */
export const isWindowAction = (id: string): boolean => id.startsWith("windows.");

// ---------------------------------------------------------------- input and outcome

/** The most widgets the state feed and the choices list (each widget once, whatever layouts it is in). */
export const REMOTE_OVERLAY_WIDGETS = 1000;

/** The most of OBS's filters the state feed tells of. */
export const REMOTE_FILTERS = 500;

export const REMOTE_LIMITS = {
  /** The longest scene, source, microphone or filter name (and any target). One limit everywhere: the lists, the feed, a deck press and a saved button. */
  target: 256,
  /** How many Remote API clients (apps and devices) may be kept. */
  maxClients: 50,
  clientName: 60,
  /** How big one request body may be. */
  maxBodyBytes: 64 * 1024,
} as const;

export const remoteActionInputSchema = z
  .object({
    target: z.string().min(1).max(REMOTE_LIMITS.target).optional(),
    /** "Turn a filter on or off": the OBS source the filter (target) is on. */
    source: z.string().min(1).max(REMOTE_LIMITS.target).optional(),
    value: z.number().finite().min(-1e9).max(1e9).optional(),
    /** "Show or hide a widget": only in this layout (its id); left out, in every layout that has it. */
    layout: overlayLayoutIdSchema.optional(),
    /** "Show or hide a widget" and "Hide or show the whole overlay": true always shows it, false always hides it; left out, it switches. */
    show: z.boolean().optional(),
    poll: pollDraftSchema.optional(),
    prediction: predictionDraftSchema.optional(),
    /** "Add a stream marker": the marker's description, sent to Twitch as it is (no {placeholders}). Left out, the marker has none. */
    note: z.string().max(STREAM_INFO_LIMITS.maxMarkerNote).optional(),
  })
  .strict();
export type RemoteActionInput = z.output<typeof remoteActionInputSchema>;

/** One run: which action, its input, and (for askFirst actions) that the person confirmed it. */
export const remoteActionCallSchema = z
  .object({
    action: remoteActionIdSchema,
    input: remoteActionInputSchema.default({}),
    confirmed: z.boolean().optional(),
    /** A hold action: true when pressed, false when let go. Ignored by the others. */
    down: z.boolean().optional(),
    /**
     * A toggle: what it should be after, in remoteActionLit's sense (the mic: true is muted). Already so,
     * it does nothing. Left out, it flips. A press sends what its button showed, so a late one never turns it back.
     */
    on: z.boolean().optional(),
  })
  .strict();
export type RemoteActionCall = z.output<typeof remoteActionCallSchema>;
export type RemoteActionCallInput = z.input<typeof remoteActionCallSchema>;

/** Who ran it, for the log and the rule engine's "from". */
export const REMOTE_ORIGINS = ["hotkey", "deck", "api"] as const;
export type RemoteOrigin = (typeof REMOTE_ORIGINS)[number];

/** Never fails as a call: a refusal says why in plain words. */
export const remoteActionResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), /** What was done: "Alerts paused". */ done: z.string().max(300) }),
  z.object({
    ok: z.literal(false),
    reason: z.string().max(500),
    /** The action costs something and was not confirmed: ask, then send it again with `confirmed`. */
    needsConfirm: z.boolean().optional(),
  }),
]);
export type RemoteActionResult = z.output<typeof remoteActionResultSchema>;

/** Whether something has to be chosen for it. A poll or prediction is saved in the button itself, so it has nothing to choose. */
export const needsTarget = (info: RemoteActionInfo): boolean =>
  info.target !== undefined && !info.targetOptional && info.target !== "poll" && info.target !== "prediction";

/** Checks that an action got what it needs; null when it did, else the reason in plain words. */
export function remoteInputProblem(info: RemoteActionInfo, input: RemoteActionInput): string | null {
  if (info.target && needsTarget(info) && !input.target) return `"${info.label}" needs a ${TARGET_WORDS[info.target]} chosen.`;
  if (info.target === "filter" && input.target && !input.source) return "Choose which OBS source the filter is on.";
  if (info.target === "poll" && !input.poll) return "This button has no poll saved in it yet.";
  if (info.target === "prediction" && !input.prediction) return "This button has no prediction saved in it yet.";
  if (input.value !== undefined && info.value) {
    if (input.value < info.value.min || input.value > info.value.max) return `${info.value.label} must be from ${info.value.min} to ${info.value.max}.`;
  }
  if (info.kind === "slider" && input.value === undefined) return "A slider needs a level from 0 to 100.";
  return null;
}

export const TARGET_WORDS: Readonly<Record<RemoteTargetKind, string>> = {
  command: "command",
  rule: "rule",
  animation: "effect",
  scene: "scene",
  input: "microphone",
  filter: "filter",
  counter: "counter",
  playlist: "playlist",
  poll: "poll",
  prediction: "prediction",
  wheel: "wheel",
  widget: "widget",
  giveaway: "giveaway",
  "game-layout": "game layout",
  "mixer-channel": "sound",
};

// ---------------------------------------------------------------- the state feed

/**
 * What decks and plugins show (button lights, the top strip, sliders). Each part is null while
 * it is not known (OBS not connected, not signed in to Twitch).
 */
export const remoteStateSchema = z.object({
  /** Milliseconds since the Unix epoch, when this was put together. */
  at: z.number().int().nonnegative(),
  stream: z.object({
    live: z.boolean().nullable(),
    startedAt: z.number().int().nonnegative().nullable(),
    /** Twitch's viewer count while live; null offline or not known. */
    viewers: z.number().int().nonnegative().nullable(),
    /** When Twitch runs the next ad; null when none is scheduled or it is not known. */
    nextAdAt: z.number().int().nonnegative().nullable(),
  }),
  alerts: z.object({ paused: z.boolean(), held: z.boolean(), heldCount: z.number().int().nonnegative(), soundsMuted: z.boolean() }),
  music: z.object({
    playing: z.boolean(),
    title: z.string().max(300).nullable(),
    artist: z.string().max(300).nullable(),
    streamVolume: z.number().min(0).max(100),
    listenVolume: z.number().min(0).max(100),
    lowered: z.boolean(),
    /** Where the track is, in seconds, at `at`, and how long it is (0 when not known). */
    positionSec: z.number().nonnegative(),
    durationSec: z.number().nonnegative(),
    /** Whether the track may be heard on stream (K-04 "Play on stream", else "Do not stream"). */
    onStream: z.boolean(),
    /** The saved playlist being played; null when none. */
    playlist: z.string().max(64).nullable(),
  }),
  obs: z
    .object({
      scene: z.string().max(REMOTE_LIMITS.target).nullable(),
      scenes: z.array(z.string().max(REMOTE_LIMITS.target)).max(200),
      mics: z.array(z.object({ name: z.string().max(REMOTE_LIMITS.target), muted: z.boolean() })).max(32),
      recording: z.boolean(),
      /** The filters on OBS's sources and scenes, and whether each is on. Empty from a ShowSteward before 0.1.0-beta.6. */
      filters: z
        .array(z.object({ source: z.string().max(REMOTE_LIMITS.target), name: z.string().max(REMOTE_LIMITS.target), on: z.boolean() }))
        .max(REMOTE_FILTERS)
        .default([]),
    })
    .nullable(),
  chat: z
    .object({
      slowSeconds: z.number().int().nullable(),
      followersOnly: z.boolean(),
      subsOnly: z.boolean(),
      emotesOnly: z.boolean(),
      unique: z.boolean(),
    })
    .nullable(),
  shield: z.boolean().nullable(),
  poll: z.object({ running: z.boolean(), question: z.string().max(200) }).nullable(),
  prediction: z.object({ status: z.enum(["open", "locked", "paid", "cancelled"]), question: z.string().max(200) }).nullable(),
  readingAloud: z.boolean(),
  /** Read aloud is paused (the "read-aloud.pause" key is lit). Older ShowStewards send none. */
  readAloudPaused: z.boolean(),
  /** The panic button (K-06). */
  panic: remotePanicSchema,
  /** The show that is running (D-42); null when none is. */
  show: z
    .object({
      name: z.string().max(60),
      part: z.string().max(60),
      /** Which part it is, from 1, and how many there are. */
      number: z.number().int().min(1),
      parts: z.number().int().min(1),
      startedAt: z.number().int().nonnegative(),
      partStartedAt: z.number().int().nonnegative(),
      /** When the part's planned length is up; earlier than now means it is running over. Null without a length. */
      partEndsAt: z.number().int().nonnegative().nullable(),
      /** It moves on by itself then. */
      movesOn: z.boolean(),
    })
    .nullable(),
  counters: z.array(z.object({ id: z.string().max(24), name: z.string().max(40), value: z.number().int() })).max(50),
  /**
   * What is shown on the overlay (decision record 48), for "Show or hide a widget" and "Hide or show the whole overlay"
   * keys. `hiddenBy`: what hides the whole overlay now (the panic button, or a rule, hotkey or deck button), null when
   * nothing does. `order`: the layouts, the one that decides which way "switch" goes first (the one on air, then the
   * default). Each widget lists the layouts it is showing in (`on`) and hidden in (`off`), as it is now with
   * what is hidden only for a while. Older ShowStewards send none.
   */
  overlay: z
    .object({
      hiddenBy: z.enum(["panic", "rule"]).nullable(),
      order: z.array(overlayLayoutIdSchema).max(OVERLAY_LAYOUT_LIMITS.layouts),
      widgets: z
        .array(
          z.object({
            id: z.string().max(64),
            on: z.array(overlayLayoutIdSchema).max(OVERLAY_LAYOUT_LIMITS.layouts),
            off: z.array(overlayLayoutIdSchema).max(OVERLAY_LAYOUT_LIMITS.layouts),
          }),
        )
        .max(REMOTE_OVERLAY_WIDGETS),
    })
    .nullable(),
  /**
   * Decision 68: the giveaway running now, for the Giveaways buttons (S-22 "What the buttons show"): the saved giveaway it
   * is a run of (null for Pick someone in chat now), its phase, how many are in, when entries close, and the latest
   * winner's claim countdown. Null when none runs. Older ShowStewards send none.
   */
  giveaway: z
    .object({
      giveaway: z.string().max(40).nullable(),
      phase: z.enum(["open", "closed", "drawing", "winner", "done"]),
      count: z.number().int().nonnegative(),
      endsAt: z.number().int().nonnegative().nullable(),
      claimUntil: z.number().int().nonnegative().nullable(),
    })
    .nullable(),
  /**
   * Decision 81: the mixer's sounds, in its order, for its dials, sliders and Mute keys. While `on` is false they can still
   * be put on a deck, and a press says that the mixer is off. No meters: they change too often for the feed. Null where the
   * mixer can't run. Older ShowStewards send none.
   */
  mixer: z
    .object({
      on: z.boolean(),
      channels: z
        .array(
          z.object({
            id: mixerChannelIdSchema,
            name: z.string().max(MIXER_LIMITS.name),
            /** One of the design system's icon names (MIXER_CHANNEL_ICONS). */
            icon: z.string().max(20),
            volume: z.number().min(0).max(100),
            muted: z.boolean(),
            /** "Your headphones": how the streamer hears it. */
            ears: z.object({ volume: z.number().min(0).max(100), muted: z.boolean() }),
          }),
        )
        .max(MIXER_LIMITS.channels),
    })
    .nullable(),
  /** D-45's deck button: how many warnings are on, and the first one's short name ("Mic silent") and icon. */
  warnings: z.object({
    count: z.number().int().nonnegative(),
    first: z.object({ code: z.string().max(40), short: z.string().max(40), icon: z.enum(["micoff", "clock", "alert"]) }).nullable(),
  }),
});
export type RemoteState = z.output<typeof remoteStateSchema>;
export type RemoteFilter = NonNullable<RemoteState["obs"]>["filters"][number];

/**
 * The state as a client on another version reads it: a part it could not read is null, and the rest
 * still works. A `RemoteState` is one too.
 */
export type RemoteStateView = { at: number } & { [Part in Exclude<keyof RemoteState, "at">]: RemoteState[Part] | null };

const STATE_PARTS = remoteStateSchema.shape;

/**
 * Reads the state part by part, so one part this client doesn't understand (a newer or older
 * ShowSteward) never hides the others. Counters are read one by one. Null when nothing in it can be read.
 */
export function readRemoteState(value: unknown): RemoteStateView | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const part = <T>(schema: z.ZodType<T>, name: string): T | null => {
    const parsed = schema.safeParse(raw[name]);
    return parsed.success ? parsed.data : null;
  };
  const view: RemoteStateView = {
    at: part(STATE_PARTS.at, "at") ?? 0,
    stream: part(STATE_PARTS.stream, "stream"),
    alerts: part(STATE_PARTS.alerts, "alerts"),
    music: part(STATE_PARTS.music, "music"),
    obs: part(STATE_PARTS.obs, "obs"),
    chat: part(STATE_PARTS.chat, "chat"),
    shield: part(STATE_PARTS.shield, "shield"),
    poll: part(STATE_PARTS.poll, "poll"),
    prediction: part(STATE_PARTS.prediction, "prediction"),
    readingAloud: part(STATE_PARTS.readingAloud, "readingAloud"),
    readAloudPaused: part(STATE_PARTS.readAloudPaused, "readAloudPaused"),
    panic: part(STATE_PARTS.panic, "panic"),
    show: part(STATE_PARTS.show, "show"),
    counters: readItems(STATE_PARTS.counters.element, raw.counters),
    overlay: part(STATE_PARTS.overlay, "overlay"),
    warnings: part(STATE_PARTS.warnings, "warnings"),
    giveaway: part(STATE_PARTS.giveaway, "giveaway"),
    mixer: part(STATE_PARTS.mixer, "mixer"),
  };
  return Object.keys(STATE_PARTS).some((name) => name !== "at" && view[name as keyof RemoteStateView] !== null) ? view : null;
}

/** The items of a list this client understands; null when it is not a list. */
function readItems<T>(schema: z.ZodType<T>, value: unknown): T[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** How long the part of the show that is on still has, in whole minutes: "7m left", "Time's up", "2m over". Null when it has no length. */
export function showTimeLeft(show: NonNullable<RemoteState["show"]>, now: number): string | null {
  if (show.partEndsAt === null) return null;
  const left = show.partEndsAt - now;
  if (left > 0) return `${Math.ceil(left / 60_000)}m left`;
  const over = Math.floor(-left / 60_000);
  return over === 0 ? "Time's up" : `${over}m over`;
}

/**
 * Whether a toggle (or a scene button) is lit now, from the state feed; null when it can't be
 * known (or the action is not a toggle). The same for every deck, so the lights agree.
 */
export function remoteActionLit(id: string, input: RemoteActionInput, state: RemoteStateView): boolean | null {
  switch (id) {
    case "panic.press":
      return state.panic ? panicIsSetOff(state.panic) : null;
    case "shows.start-end":
      return state.show !== null;
    case "alerts.pause":
      return state.alerts?.paused ?? null;
    case "alerts.mute-sounds":
      return state.alerts?.soundsMuted ?? null;
    case "alerts.hold":
      return state.alerts?.held ?? null;
    case "read-aloud.pause":
      return state.readAloudPaused;
    case "music.play-pause":
      return state.music?.playing ?? null;
    case "music.mute":
      return state.music ? state.music.streamVolume === 0 : null;
    case "music.lower":
      return state.music?.lowered ?? null;
    case "obs.scene":
      return state.obs && input.target ? state.obs.scene === input.target : null;
    case "obs.mic": {
      if (!state.obs) return null;
      const mic = input.target ? state.obs.mics.find((m) => m.name === input.target) : state.obs.mics[0];
      return mic ? mic.muted : null;
    }
    case "obs.filter":
      return state.obs?.filters.find((f) => f.source === input.source && f.name === input.target)?.on ?? null;
    case "obs.record":
      return state.obs ? state.obs.recording : null;
    case "chat.slow":
      return state.chat ? state.chat.slowSeconds !== null : null;
    case "chat.followers-only":
      return state.chat?.followersOnly ?? null;
    case "chat.subs-only":
      return state.chat?.subsOnly ?? null;
    case "chat.emotes-only":
      return state.chat?.emotesOnly ?? null;
    case "chat.unique":
      return state.chat?.unique ?? null;
    case "shield.toggle":
      return state.shield;
    case "warnings.show":
      return state.warnings ? state.warnings.count > 0 : null;
    case "overlay.whole":
      return state.overlay ? state.overlay.hiddenBy !== null : null;
    case "overlay.widget":
      return state.overlay && input.target ? widgetShown(state.overlay, input.target, input.layout) : null;
    case "mixer.mute":
    case "mixer.ears-mute": {
      // While the mixer is off it mutes nothing, so the key is dark.
      if (state.mixer?.on === false) return false;
      const sound = mixerSound(state, input.target);
      return sound ? mixerHeard(sound, id === "mixer.ears-mute").muted : null;
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------- the mixer (decision 81)

export type RemoteMixerSound = NonNullable<RemoteState["mixer"]>["channels"][number];

/** What each kind of sound is drawn with on a deck (K-07), by the design system's names. */
export const MIXER_CHANNEL_ICONS: Readonly<Record<MixerChannelKind, string>> = {
  mic: "mic",
  game: "monitor",
  app: "grid",
  device: "plug",
  rest: "layers",
  alerts: "bell",
  music: "music",
};
/** Programs people talk in, and web browsers, by their file: told apart at a glance from any other program. */
const TALKING = new Set([
  "discord.exe",
  "discordptb.exe",
  "discordcanary.exe",
  "ts3client_win64.exe",
  "teamspeak.exe",
  "mumble.exe",
  "guilded.exe",
  "zoom.exe",
  "ms-teams.exe",
  "skype.exe",
  "slack.exe",
]);
const BROWSERS = new Set(["chrome.exe", "msedge.exe", "firefox.exe", "opera.exe", "brave.exe", "vivaldi.exe"]);
export function mixerChannelIcon({ kind, apps }: { readonly kind: MixerChannelKind; readonly apps: readonly { readonly exe: string }[] }): string {
  const exe = kind === "app" ? (apps[0]?.exe ?? "") : "";
  return TALKING.has(exe) ? "users" : BROWSERS.has(exe) ? "globe" : MIXER_CHANNEL_ICONS[kind];
}

/** The sound a mixer action is for; undefined once it has been taken out, or while the mixer isn't known. */
export function mixerSound(state: RemoteStateView, id: string | undefined): RemoteMixerSound | undefined {
  return id === undefined ? undefined : state.mixer?.channels.find((c) => c.id === id);
}

/** A sound's volume and mute as viewers have it, or (`ears`) as the streamer does in the headphones. */
export const mixerHeard = (sound: RemoteMixerSound, ears: boolean): { volume: number; muted: boolean } => (ears ? sound.ears : sound);

/** What one of the mixer's actions does, and whether to the stream or the headphones; null for any other action. */
export function mixerActionParts(id: string): { does: "volume" | "louder" | "quieter" | "mute"; ears: boolean } | null {
  const parts = /^mixer\.(ears-)?(volume|louder|quieter|mute)$/.exec(id);
  return parts ? { does: parts[2] as "volume" | "louder" | "quieter" | "mute", ears: parts[1] !== undefined } : null;
}

/** The icon of a sound that is muted, by the sound's own: viewers not hearing a microphone has one to itself. */
export const mixerMuteIcon = (soundIcon: string): "micoff" | "volumeoff" => (soundIcon === "mic" ? "micoff" : "volumeoff");

/**
 * Whether a widget is showing, in this layout or (without one) in the first in `order` that has it, as the
 * switch goes by; null when it is in none of them. "Showing" is the widget's own: the whole overlay can still be hidden.
 */
export function widgetShown(overlay: NonNullable<RemoteState["overlay"]>, widget: string, layout?: string): boolean | null {
  const w = overlay.widgets.find((x) => x.id === widget);
  if (!w) return null;
  const where = layout ?? overlay.order.find((l) => w.on.includes(l) || w.off.includes(l));
  if (where === undefined) return null;
  return w.on.includes(where) ? true : w.off.includes(where) ? false : null;
}

// ---------------------------------------------------------------- choices

/** What a button or hotkey can be pointed at (the deck editor's and S-20's pickers). */
export const remoteChoicesSchema = z.object({
  commands: z.array(z.object({ id: z.string().max(64), name: z.string().max(60) })).max(1000),
  rules: z.array(z.object({ id: z.string().max(64), name: z.string().max(200) })).max(1000),
  animations: z.array(z.object({ id: z.string().max(200), name: z.string().max(200) })).max(2000),
  scenes: z.array(z.string().max(REMOTE_LIMITS.target)).max(200),
  inputs: z.array(z.string().max(REMOTE_LIMITS.target)).max(200),
  counters: z
    .array(
      z.object({
        id: z.string().max(24),
        name: z.string().max(40),
        step: z.number().int(),
        /** The lowest it goes; null when it has no floor (or an older ShowSteward doesn't say). */
        min: z.number().int().nullable().default(null),
      }),
    )
    .max(50),
  playlists: z.array(z.object({ id: z.string().max(64), name: z.string().max(200) })).max(500),
  /** S-44: the wheels that are switched on. An older ShowSteward has none. */
  wheels: z
    .array(z.object({ id: z.string().max(40), name: z.string().max(40) }))
    .max(30)
    .default([]),
  /** Decision 68: the saved giveaways, for "Run a giveaway". An older ShowSteward has none. */
  giveaways: z
    .array(z.object({ id: z.string().max(40), name: z.string().max(60) }))
    .max(50)
    .default([]),
  /** Decision 77: the games, for "Game layout", with Default ("default") first. None before a game has been added. */
  gameLayouts: z
    .array(z.object({ id: z.string().max(32), name: z.string().max(GAME_LAYOUT_LIMITS.name) }))
    .max(GAME_LAYOUT_LIMITS.games + 1)
    .default([]),
  /** Decision 81: the mixer's sounds, in its order, whether or not it is on. None where it can't run, or from an older ShowSteward. */
  mixerChannels: z
    .array(z.object({ id: mixerChannelIdSchema, name: z.string().max(MIXER_LIMITS.name) }))
    .max(MIXER_LIMITS.channels)
    .default([]),
  /** Decision record 48: the overlay's layouts, in tab order. An older ShowSteward has none. */
  layouts: z
    .array(z.object({ id: overlayLayoutIdSchema, name: z.string().max(OVERLAY_LAYOUT_LIMITS.name) }))
    .max(OVERLAY_LAYOUT_LIMITS.layouts)
    .default([]),
  /** What "Show or hide a widget" can point at: each widget once, named as the rule editor names it, with the layouts it is in. */
  widgets: z
    .array(z.object({ id: z.string().max(64), name: z.string().max(200), layouts: z.array(overlayLayoutIdSchema).max(OVERLAY_LAYOUT_LIMITS.layouts) }))
    .max(REMOTE_OVERLAY_WIDGETS)
    .default([]),
});
export type RemoteChoices = z.output<typeof remoteChoicesSchema>;

/** Reads the choices list by list and item by item, as readRemoteState does. Null when it is not a set of choices at all. */
export function readRemoteChoices(value: unknown): RemoteChoices | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const lists = remoteChoicesSchema.shape;
  return {
    commands: readItems(lists.commands.element, raw.commands) ?? [],
    rules: readItems(lists.rules.element, raw.rules) ?? [],
    animations: readItems(lists.animations.element, raw.animations) ?? [],
    scenes: readItems(lists.scenes.element, raw.scenes) ?? [],
    inputs: readItems(lists.inputs.element, raw.inputs) ?? [],
    counters: readItems(lists.counters.element, raw.counters) ?? [],
    playlists: readItems(lists.playlists.element, raw.playlists) ?? [],
    wheels: readItems(lists.wheels.unwrap().element, raw.wheels) ?? [],
    giveaways: readItems(lists.giveaways.unwrap().element, raw.giveaways) ?? [],
    gameLayouts: readItems(lists.gameLayouts.unwrap().element, raw.gameLayouts) ?? [],
    mixerChannels: readItems(lists.mixerChannels.unwrap().element, raw.mixerChannels) ?? [],
    layouts: readItems(lists.layouts.unwrap().element, raw.layouts) ?? [],
    widgets: readItems(lists.widgets.unwrap().element, raw.widgets) ?? [],
  };
}
