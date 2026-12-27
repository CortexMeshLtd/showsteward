/** Wording, colours and the line list for the Chat view. Pure. */
import { CHAT_FILTER_LIMITS } from "@showsteward/protocol";
import type {
  ChatHeld,
  ChatHighlightState,
  ChatPanelEntry,
  ChatPanelLogChange,
  ChatPinned,
  ChatStateMessage,
  ObsSourceCheck,
  ObsWindowState,
  OverlayLayoutsState,
  SharedChannel,
  ShieldModeState,
  TwitchAuthState,
  ViewerRole,
} from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { timeOfDay } from "../clock.js";
import { noOverlayLook, type NoOverlayLook } from "../dashboard/overlay-scene-format.js";

/** Most lines the panel keeps on screen; older ones are dropped from the top. */
export const CHAT_PANEL_MAX_LINES = 300;
/** The contrast a name needs against the panel to be read comfortably (WCAG AA for text). */
export const NAME_CONTRAST = 4.5;

// ---------- name colours ----------

/** The colours Twitch gives viewers who never chose one. */
export const TWITCH_DEFAULT_COLOURS = [
  "#ff0000",
  "#0000ff",
  "#008000",
  "#b22222",
  "#ff7f50",
  "#9acd32",
  "#ff4500",
  "#2e8b57",
  "#daa520",
  "#d2691e",
  "#5f9ea0",
  "#1e90ff",
  "#ff69b4",
  "#8a2be2",
  "#00ff7f",
] as const;

type Rgb = [number, number, number];

function parseHex(colour: string): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(colour.trim());
  if (!m) return null;
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (rgb: Rgb): string => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string): number {
  const x = parseHex(a);
  const y = parseHex(b);
  if (!x || !y) return 1;
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** A colour Twitch would pick for a viewer with none, always the same one for the same name. */
export function defaultNameColour(name: string): string {
  let sum = 0;
  for (const ch of name.toLowerCase()) sum = (sum + ch.codePointAt(0)!) % 1_000_003;
  return TWITCH_DEFAULT_COLOURS[sum % TWITCH_DEFAULT_COLOURS.length]!;
}

/**
 * The colour itself when it reads well on `background`, otherwise the same hue made lighter (on a
 * dark panel) or darker (on a light one) until it does. Twitch does the same in its own chat.
 */
export function readableColour(colour: string, background: string, min = NAME_CONTRAST): string {
  const rgb = parseHex(colour);
  const bg = parseHex(background) ?? [29, 26, 34];
  if (!rgb) return colour;
  const hex = toHex(rgb);
  if (contrast(hex, toHex(bg)) >= min) return hex;
  const target: Rgb = luminance(bg) < 0.5 ? [255, 255, 255] : [0, 0, 0];
  for (let step = 1; step <= 20; step++) {
    const t = step / 20;
    const mixed = toHex(rgb.map((c, i) => c + (target[i]! - c) * t) as Rgb);
    if (contrast(mixed, toHex(bg)) >= min) return mixed;
  }
  return toHex(target);
}

/**
 * What a name has to be read on in a tinted row (held by AutoMod, a first message, an announcement): the panel's colour
 * moved further towards the words' than any of the tints moves it.
 */
export function tintedRow(background: string): string {
  const bg = parseHex(background) ?? [29, 26, 34];
  const words = luminance(bg) < 0.5 ? 255 : 0;
  return toHex(bg.map((c) => Math.round(c + (words - c) * 0.12)) as Rgb);
}

/** The name's colour as it should be drawn on `background`. */
export function nameColour(entry: Pick<ChatPanelEntry, "display" | "user">, background: string): string {
  const chosen = entry.display?.color;
  const base = chosen ? chosen : defaultNameColour(entry.user?.login || entry.user?.displayName || "");
  return readableColour(base, background);
}

/** The name as Twitch shows it: the display name, with the login after it when they differ beyond case. */
export function displayName(entry: Pick<ChatPanelEntry, "user" | "typedInApp">): string {
  const user = entry.user;
  if (!user) return entry.typedInApp ? "You" : "Someone";
  const shown = user.displayName || user.login;
  return user.login && shown.toLowerCase() !== user.login.toLowerCase() ? `${shown} (${user.login})` : shown;
}

// ---------- badges, parts and notes ----------

export type LineBadgeKind = "plain" | "host" | "mod" | "vip" | "sub" | "new";
export interface LineBadge {
  label: string;
  kind: LineBadgeKind;
  /** Read by screen readers and shown on hover. */
  title: string;
  /** The Twitch role this badge stands for; absent on ShowSteward's own marks (first message, test, ShowSteward). */
  role?: ViewerRole;
}

const ROLE_BADGES: readonly { role: ViewerRole; badge: LineBadge }[] = [
  { role: "broadcaster", badge: { label: "you", kind: "host", title: "You, the streamer", role: "broadcaster" } },
  { role: "moderator", badge: { label: "mod", kind: "mod", title: "Moderator", role: "moderator" } },
  { role: "vip", badge: { label: "vip", kind: "vip", title: "VIP", role: "vip" } },
  { role: "subscriber", badge: { label: "sub", kind: "sub", title: "Subscriber", role: "subscriber" } },
];

/** D-05: the mark on a viewer's first message in your chat, ever. */
export const FIRST_MESSAGE_BADGE: LineBadge = { label: "first message", kind: "new", title: "The first time this viewer has chatted in your channel" };

export function lineBadges(
  entry: Pick<ChatPanelEntry, "user" | "fromShowSteward" | "typedInApp" | "test"> & {
    source?: ChatPanelEntry["source"];
    firstTime?: ChatPanelEntry["firstTime"];
  },
): LineBadge[] {
  const badges: LineBadge[] = [];
  // D-35: another channel's streamer is "streamer", not "you".
  if (entry.source) {
    const roles = entry.user?.roles ?? [];
    for (const { role, badge } of ROLE_BADGES)
      if (roles.includes(role))
        badges.push(role === "broadcaster" ? { label: "streamer", kind: "host", title: `${entry.source.name}, the streamer`, role } : badge);
    return badges;
  }
  if (entry.firstTime === true) badges.push(FIRST_MESSAGE_BADGE);
  if (entry.fromShowSteward && !entry.typedInApp) badges.push({ label: "ShowSteward", kind: "new", title: "Sent automatically by ShowSteward" });
  if (entry.test) badges.push({ label: "test", kind: "plain", title: "From a test run, not your real chat" });
  const roles = entry.user?.roles ?? [];
  for (const { role, badge } of ROLE_BADGES) if (roles.includes(role)) badges.push(badge);
  return badges;
}

export type LinePart =
  | { kind: "text" | "mention"; text: string }
  /** `animated`: Twitch has a moving version. */
  | { kind: "emote"; text: string; id: string; animated: boolean }
  /** "Cheer100": drawn as Twitch's picture for the prefix and tier, then the amount. */
  | { kind: "cheermote"; text: string; prefix: string; bits: number; tier: number };

/** The message in pieces: Twitch's fragments when it sent them, otherwise the plain text. Every part's `text` joined is the message. */
export function lineParts(entry: Pick<ChatPanelEntry, "text" | "display">): LinePart[] {
  const fragments = entry.display?.fragments ?? [];
  if (fragments.length === 0) return [{ kind: "text", text: entry.text }];
  return fragments.map((f): LinePart => {
    switch (f.type) {
      case "emote":
        return { kind: "emote", text: f.text, id: f.id, animated: f.animated };
      case "cheermote":
        return { kind: "cheermote", text: f.text, prefix: f.prefix, bits: f.bits, tier: f.tier };
      case "mention":
        return { kind: "mention", text: f.text };
      case "text":
        return { kind: "text", text: f.text };
    }
  });
}

/**
 * D-05's marks on a whole line, as class names: a viewer's first message ("first"), an announcement or a message
 * highlighted with channel points ("hl"), and the lines for what happened that is not a message (a follow is a quiet
 * grey line, "sys"; a sub, gift or raid is highlighted, "hl").
 */
export function lineMarks(entry: Pick<ChatPanelEntry, "event" | "firstTime" | "display" | "source">): string[] {
  if (entry.event) return entry.event.kind === "follow" ? ["sys", "event"] : ["hl", "event"];
  const marks: string[] = [];
  if (entry.firstTime === true && !entry.source) marks.push("first");
  if (entry.display?.announcement || entry.display?.pointsHighlight) marks.push("hl");
  return marks;
}

/** What a line's name has to be read on: its own tint for a first message, an event or a highlight, else the panel. */
export const lineGround = (marks: readonly string[], background: string): string =>
  marks.includes("first") || marks.includes("hl") ? tintedRow(background) : background;

/** The chip before an announcement or a message highlighted with channel points; null on every other line. */
export function lineHighlight(entry: Pick<ChatPanelEntry, "display" | "event">): { label: string; title: string } | null {
  if (entry.event) return null;
  if (entry.display?.announcement) return { label: "Announcement", title: "An announcement, highlighted for everyone in chat" };
  if (entry.display?.pointsHighlight) return { label: "Highlighted", title: "Highlighted with channel points" };
  return null;
}

/** A short note after the message: removed, sending, or not sent and why. */
export function lineNote(entry: Pick<ChatPanelEntry, "deleted" | "typedInApp" | "status" | "failure">): { text: string; tone: "muted" | "bad" } | null {
  if (entry.deleted) return { text: "Removed by a moderator", tone: "muted" };
  if (entry.status === "failed") return { text: entry.failure ? `Not sent. ${entry.failure}` : "Not sent.", tone: "bad" };
  if (entry.typedInApp && entry.status === "pending") return { text: "Sending…", tone: "muted" };
  return null;
}

/**
 * D-06 on a viewer's test line (D-21) or a rehearsal's pretend viewer (D-47): the menu acts it out in ShowSteward only,
 * and nothing is sent to Twitch (the Core makes sure of it). Not ShowSteward's own pretend lines, which have no menu.
 */
export const pretendLine = (entry: Pick<ChatPanelEntry, "test" | "rehearsal" | "typedInApp" | "fromShowSteward">): boolean =>
  (entry.test || entry.rehearsal === true) && !entry.typedInApp && !entry.fromShowSteward;

/** D-47: a line of the streamer's while rehearsing, typed or sent automatically. It stayed on this PC. */
export const notSentInRehearsal = (entry: Pick<ChatPanelEntry, "rehearsal" | "typedInApp" | "fromShowSteward">): boolean =>
  entry.rehearsal === true && (entry.typedInApp || entry.fromShowSteward);

export function lineTime(at: number): string {
  return timeOfDay(at);
}

// ---------- AutoMod's held messages (D-29) ----------

/** A held line still waiting for Allow or Deny. */
export const waitingHeld = (entry: Pick<ChatPanelEntry, "held">): boolean => entry.held?.state === "held";

/** "Held by AutoMod · Bullying", or 'Held by your blocked term "the ending"'. */
export function heldWhy(held: Pick<ChatHeld, "reason">): string {
  const reason = held.reason;
  if (reason.kind === "automod") return `Held by AutoMod · ${reason.category}`;
  const whose = reason.own ? "your blocked term" : reason.owner ? `${reason.owner}'s blocked term` : "a blocked term";
  return reason.term ? `Held by ${whose} "${reason.term}"` : `Held by ${reason.own ? "one of your blocked terms" : whose}`;
}

const senderName = (entry: Pick<ChatPanelEntry, "user">): string => entry.user?.displayName || entry.user?.login || "someone";

/**
 * The grey line a held message becomes after Deny, or when Twitch had already let it go (D-29).
 * Null while it is waiting, and once it is allowed (then it is an ordinary line with heldNote).
 */
export function heldSystemLine(entry: Pick<ChatPanelEntry, "user" | "held">): string | null {
  const held = entry.held;
  if (!held) return null;
  const who = senderName(entry);
  if (held.state === "denied") {
    if (held.byYou) return `You denied a message from ${who}.`;
    return `${held.by ?? "A moderator"} denied a message from ${who}.`;
  }
  if (held.state === "expired") return `Twitch had already let ${who}'s message go, so it couldn't be ${held.tried === "deny" ? "denied" : "allowed"}.`;
  return null;
}

/** "allowed by you" after an allowed held line; null otherwise. */
export function heldNote(held: ChatHeld | null | undefined): string | null {
  if (held?.state !== "allowed") return null;
  return `allowed by ${held.byYou ? "you" : (held.by ?? "a moderator")}`;
}

/** "link allowed by PixelWarden", after !permit or "Let them post it" (D-40); null otherwise. */
export const linkAllowedNote = (entry: Pick<ChatPanelEntry, "linkAllowedBy">): string | null =>
  entry.linkAllowedBy ? `link allowed by ${entry.linkAllowedBy}` : null;

/** The "N held" chip: how many are waiting, oldest first. */
export function heldWaiting(lines: readonly ChatPanelEntry[]): ChatPanelEntry[] {
  return lines.filter(waitingHeld);
}

// ---------- the state bars as one strip (UX-012) ----------

export type StripKey = "shield" | "shared" | "pinned" | "onstream";

/** One chip of the strip: its words, and its short words for a narrow panel ("Shared · 2", "Pinned"). */
export interface StripChip {
  key: StripKey;
  full: string;
  short: string;
}

/**
 * UX-012: while two or more of shield mode, shared chat, a pinned message and a message on stream are on, their bars
 * fold into one strip with a chip for each, in the bars' order. Empty with one or none on: the bars show as they are.
 */
export function stripChips(on: {
  shield: boolean;
  shared: readonly Pick<SharedChannel, "name">[] | null;
  pinned: Pick<ChatPanelEntry, "user" | "text" | "typedInApp"> | null;
  onStream: { entry: Pick<ChatPanelEntry, "user" | "text">; test: boolean } | null;
}): StripChip[] {
  const chips: StripChip[] = [];
  if (on.shield) chips.push({ key: "shield", full: "Shield mode on", short: "Shield" });
  if (on.shared)
    chips.push({
      key: "shared",
      full: on.shared.length > 0 ? `Shared with ${channelNames(on.shared)}` : "Shared chat",
      short: on.shared.length > 0 ? `Shared · ${on.shared.length}` : "Shared",
    });
  if (on.pinned) chips.push({ key: "pinned", full: `Pinned: ${displayName(on.pinned)}: ${on.pinned.text}`, short: "Pinned" });
  if (on.onStream)
    chips.push({
      key: "onstream",
      full: `On stream${on.onStream.test ? " (test)" : ""}: ${senderName(on.onStream.entry)}`,
      short: "On stream",
    });
  return chips.length >= 2 ? chips : [];
}

// ---------- pinned message and chat highlight (D-30) ----------

/** "Pinned by you at 20:31 · everyone in chat sees it at the top". */
export function pinnedLine(pinned: Pick<ChatPinned, "by" | "rule" | "pinnedAt">): string {
  const by = pinned.by === "you" ? "you" : pinned.rule ? `your rule "${pinned.rule}"` : "a rule";
  return `Pinned by ${by} at ${timeOfDay(pinned.pinnedAt)} · everyone in chat sees it at the top`;
}

/** Whether a line is the one on stream now. */
export function isOnStream(entry: Pick<ChatPanelEntry, "messageIds" | "key">, highlight: ChatHighlightState | null): boolean {
  const current = highlight?.current;
  if (!current) return false;
  return current.entry.key === entry.key || current.entry.messageIds.some((id) => entry.messageIds.includes(id));
}

/** Whether a line is the one ShowSteward pinned. */
export function isPinned(entry: Pick<ChatPanelEntry, "messageIds">, pinned: ChatPinned | null | undefined): boolean {
  return !!pinned && pinned.entry.messageIds.some((id) => entry.messageIds.includes(id));
}

/** The on-stream bar's right side: "Stays until you hide it" or "Hides in 0:24". */
export function hidesIn(hideAt: number | null, now: number): string {
  if (hideAt === null) return "Stays until you hide it";
  const left = Math.max(0, Math.ceil((hideAt - now) / 1000));
  return `Hides in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

/** The on-stream bar's words: mossy_owl: "this is the cosiest stream". */
export function onStreamWords(entry: Pick<ChatPanelEntry, "user" | "text">): string {
  return `${senderName(entry)}: "${entry.text}"`;
}

/**
 * D-30 "Not on stream": OBS is connected and the scene on air has no overlay, so a highlight cannot be
 * seen. Null when it has, or when that is not known (`layouts` not read yet). Once each layout has its
 * own source (decision record 61) the layouts' state says it, and `look` carries the scene for "Give it
 * a layout" or "Put it back"; before the swap, the one shared source's check does, with Put it back.
 */
export function notOnStream(
  obs: ObsWindowState | null,
  sources: ObsSourceCheck | null,
  layouts: OverlayLayoutsState | null,
): { title: string; text: string; look: NoOverlayLook | null } | null {
  if (!layouts) return null;
  if (layouts.perLayout) {
    const look = noOverlayLook(layouts);
    return look ? { title: look.title, text: look.text, look } : null;
  }
  const scene = obs?.status === "connected" ? obs.currentScene : null;
  if (!scene || !sources?.connected || !sources.overlay) return null;
  if (sources.inScenes.some((s) => s.sceneUuid === scene.uuid)) return null;
  return {
    title: "Not on stream: your overlay isn't in OBS",
    text: `"${sources.overlay.name}" is missing from the current scene, so viewers can't see it.`,
    look: null,
  };
}

// ---------- the message box ----------

export interface ComposerLook {
  canSend: boolean;
  /** Why a message cannot be sent now, in plain words; null when it can. */
  reason: string | null;
}

const STATUS_SCREEN = "on the Twitch page in the Studio";

export function composerLook(connection: ConnectionState, state: ChatStateMessage | null, auth: TwitchAuthState | null, rehearsing = false): ComposerLook {
  if (connection !== "connected")
    return { canSend: false, reason: "You can send messages again once this window reconnects to ShowSteward's background service." };
  // D-47: what is typed while rehearsing stays on this PC, so Twitch need not be there.
  if (rehearsing) return { canSend: true, reason: null };
  if (!state) return { canSend: false, reason: "Checking whether ShowSteward can send chat messages…" };
  if (state.canSendTyped) return { canSend: true, reason: null };
  if (auth && !auth.available) return { canSend: false, reason: auth.unavailableReason ?? "Twitch is not available in this copy of ShowSteward." };
  const channel = auth?.broadcaster;
  if (channel?.status === "needs-sign-in")
    return { canSend: false, reason: `Your Twitch sign-in has ended. Connect Twitch again ${STATUS_SCREEN} to send messages.` };
  if (channel && channel.status !== "signed-in") return { canSend: false, reason: `Connect your Twitch account ${STATUS_SCREEN} to send chat messages.` };
  if (channel?.missing.includes("chat-send")) {
    return {
      canSend: false,
      reason: `ShowSteward does not have Twitch's permission to send chat messages yet. Connect Twitch again ${STATUS_SCREEN} and allow it.`,
    };
  }
  return { canSend: false, reason: state.reason ?? "Chat is not running." };
}

/** The line under the message box: which account ShowSteward's automatic messages come from. */
export function automaticLine(state: ChatStateMessage | null, auth: TwitchAuthState | null): string | null {
  if (!state) return null;
  const what = "Automatic messages (command replies, timed messages and rule messages)";
  if (state.automaticFrom === "bot") {
    const bot = auth?.bot.account?.displayName;
    return `${what} are sent from your bot account${bot ? `, ${bot}` : ""}.`;
  }
  if (state.automaticFrom === "broadcaster") {
    const own = auth?.broadcaster.account?.displayName;
    return `${what} are sent from your own account${own ? `, ${own}` : ""}. You can connect a bot account ${STATUS_SCREEN}.`;
  }
  return `${what} cannot be sent until Twitch is connected.`;
}

/**
 * UX-103: the one line under the message box, "Sent as ComedyMonkey. Automatic replies too, until you connect a bot
 * account.", with the whole of automaticLine in its tip. `bot`: a bot account sends the automatic ones, so there is
 * nothing to connect. Null before Twitch is connected: the panel says that once, elsewhere.
 */
export function sentAsNote(state: ChatStateMessage | null, auth: TwitchAuthState | null): { text: string; full: string; bot: boolean } | null {
  const full = automaticLine(state, auth);
  if (!state || !full || (state.automaticFrom !== "bot" && state.automaticFrom !== "broadcaster")) return null;
  const own = auth?.broadcaster.account?.displayName;
  const sent = own ? `Sent as ${own}.` : "Sent from your own account.";
  if (state.automaticFrom === "bot") {
    const bot = auth?.bot.account?.displayName;
    return { text: `${sent} Automatic replies come from ${bot ?? "your bot account"}.`, full, bot: true };
  }
  return { text: `${sent} Automatic replies too, until you connect a bot account.`, full, bot: false };
}

/** What to tell the streamer when a send did not go through. */
export function sendFailureText(result: { ok: true } | { ok: false; reason: string }): string | null {
  return result.ok ? null : `Your message was not sent. ${result.reason}`;
}

// ---------- the line list ----------

export interface ChatLines {
  /** Keys, oldest first. */
  order: string[];
  byKey: Map<string, ChatPanelEntry>;
}

export interface ChatLinesUpdate {
  /** Everything was replaced: draw `order` afresh. */
  replaced: boolean;
  /** New keys, oldest first (appended at the bottom). */
  added: string[];
  /** Keys already shown whose line changed. */
  updated: string[];
  /** Keys dropped from the top to stay within the cap. */
  removed: string[];
}

export const emptyChatLines = (): ChatLines => ({ order: [], byKey: new Map() });

/** Applies one `chat.log` message to the list, keeping at most `cap` lines. Changes `lines`. */
export function applyChatLog(lines: ChatLines, change: ChatPanelLogChange, cap = CHAT_PANEL_MAX_LINES): ChatLinesUpdate {
  const update: ChatLinesUpdate = { replaced: change.replace, added: [], updated: [], removed: [] };
  if (change.replace) {
    lines.order = [];
    lines.byKey.clear();
  }
  for (const entry of change.entries) {
    const known = lines.byKey.has(entry.key);
    lines.byKey.set(entry.key, entry);
    if (known) {
      if (!update.updated.includes(entry.key)) update.updated.push(entry.key);
    } else {
      lines.order.push(entry.key);
      update.added.push(entry.key);
    }
  }
  const takenOut = (key: string | undefined): boolean => key !== undefined && !!lines.byKey.get(key)?.caught;
  const drop = (at: number): void => {
    const [key] = lines.order.splice(at, 1);
    lines.byKey.delete(key!);
    update.removed.push(key!);
  };
  // What the chat filters took out (D-40) is counted apart, so a flood of it never pushes chat itself out.
  let taken = lines.order.filter(takenOut).length;
  // A held line stays until someone answers it (D-29): the oldest other lines go first.
  const full = lines.order.length - taken > cap;
  while (lines.order.length - taken > cap) {
    const at = lines.order.findIndex((k) => !takenOut(k) && !waitingHeld(lines.byKey.get(k)!));
    drop(at < 0 ? lines.order.findIndex((k) => !takenOut(k)) : at);
  }
  // It goes with the chat around it.
  while (taken > CHAT_FILTER_LIMITS.maxCaught || (full && takenOut(lines.order[0]))) {
    drop(lines.order.findIndex(takenOut));
    taken--;
  }
  if (update.removed.length > 0) {
    const gone = new Set(update.removed);
    update.added = update.added.filter((k) => !gone.has(k));
    update.updated = update.updated.filter((k) => !gone.has(k));
  }
  if (change.replace) update.added = [];
  return update;
}

// ---------- shield mode (D-34) ----------

/** The Shield button's look: off (or not known), turning on or off, or on. */
export function shieldButtonLook(state: Pick<ShieldModeState, "active" | "changing"> | null): "off" | "turning-on" | "turning-off" | "on" {
  if (state?.changing === "on") return "turning-on";
  if (state?.changing === "off") return "turning-off";
  return state?.active === true ? "on" : "off";
}

/** The red bar's second part: "turned on by you at 21:04", or by a mod. */
export function shieldBarWho(state: Pick<ShieldModeState, "by" | "byYou" | "at">): string {
  const who = state.byYou ? "you" : (state.by ?? "a moderator");
  return state.at === null ? `turned on by ${who}` : `turned on by ${who} at ${timeOfDay(state.at)}`;
}

// ---------- shared chat (D-35) ----------

/** A line from another channel in shared chat. */
export const isOtherChannel = (entry: Pick<ChatPanelEntry, "source">): boolean => !!entry.source;

/** One of ShowSteward's own grey lines (shared chat started, shield mode on…). */
export const noticeOf = (entry: Pick<ChatPanelEntry, "notice">): string | null => entry.notice ?? null;

/** "Kettle_Kat and Rookwood_live". */
export function channelNames(channels: readonly Pick<SharedChannel, "name">[]): string {
  const names = channels.map((c) => c.name);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** "14 messages from their chats hidden", for the bar while "Show other channels" is off. */
export function hiddenWords(lines: readonly Pick<ChatPanelEntry, "source">[]): string {
  const count = lines.filter(isOtherChannel).length;
  if (count === 0) return "Nothing from their chats is hidden yet";
  return `${count} ${count === 1 ? "message" : "messages"} from their chats hidden`;
}

/** The note on another channel's chat command: "commands only run for your own chat". Null for anything else. */
export function otherCommandNote(entry: Pick<ChatPanelEntry, "source" | "text">): string | null {
  return entry.source && /^![A-Za-z0-9_]/.test(entry.text.trim()) ? "commands only run for your own chat" : null;
}
