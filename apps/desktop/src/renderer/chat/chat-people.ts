/** Wording for the chat modes (D-05 chip, D-07), the chatters list (D-10) and a viewer's card (D-09). Pure. */
import type { ChatModes, ChatPanelEntry, ChatUserDetails, Chatter, RegularsTalked, ViewerRole } from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

// ---------- chat modes ----------

const UNITS: readonly (readonly [number, string])[] = [
  [365 * 86_400, "year"],
  [30 * 86_400, "month"],
  [7 * 86_400, "week"],
  [86_400, "day"],
  [3_600, "hour"],
  [60, "minute"],
  [1, "second"],
];
const amount = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** A setting's length, exactly: "90 seconds", "10 minutes", "10 days", "3 months". */
export function lengthWords(seconds: number): string {
  const [size, name] = UNITS.find(([s]) => seconds >= s && seconds % s === 0) ?? [1, "second"];
  return amount(Math.round(seconds / size), name);
}

/**
 * How long ago something was, in one unit. The bigger unit only from two of it (or just past one),
 * so 90 seconds is not "1 minute" and 10 days not "1 week": "90 seconds", "10 days", "18 months".
 */
export function elapsedWords(seconds: number): string {
  for (const [i, [size, name]] of UNITS.entries()) {
    const n = Math.floor(seconds / size);
    const below = UNITS[i + 1]?.[0] ?? 1;
    if (n >= 2 || (n === 1 && seconds - size < below)) return amount(n, name);
  }
  return "0 seconds";
}

/** The chips in the chat panel's header: one per mode that is on. */
export function modeChips(modes: ChatModes | null): { label: string; title: string }[] {
  if (!modes) return [];
  const chips: { label: string; title: string }[] = [];
  if (modes.slowSeconds !== null) chips.push({ label: `Slow ${modes.slowSeconds}s`, title: "Slow mode is on" });
  if (modes.followersMinutes !== null) chips.push({ label: "Followers only", title: "Followers-only chat is on" });
  if (modes.subscribersOnly) chips.push({ label: "Subs only", title: "Subscribers-only chat is on" });
  if (modes.emotesOnly) chips.push({ label: "Emotes only", title: "Emote-only chat is on" });
  if (modes.uniqueChat) chips.push({ label: "Unique", title: "Unique chat is on: repeated messages are blocked" });
  return chips;
}

/**
 * UX-012: the Chat modes button carries the modes that are on, where the header had a chip for each:
 * "Chat modes: Slow 10s, Followers", and "Modes: 2 on" where the header is short of room. `title`: each in full.
 */
export function modesButton(modes: ChatModes | null): { full: string; short: string; title: string } {
  const on = modeChips(modes);
  if (on.length === 0) return { full: "Chat modes", short: "Modes", title: "Chat modes: none on" };
  const word = (label: string): string => (label === "Followers only" ? "Followers" : label);
  return {
    full: `Chat modes: ${on.map((c) => word(c.label)).join(", ")}`,
    short: `Modes: ${on.length} on`,
    title: on.map((c) => c.title).join(". ") + ".",
  };
}

/** A count of people, with a thousands separator, as the top bar writes it (UX-106): "1,482". */
export const peopleCount = (n: number): string => n.toLocaleString("en-GB");

/** D-07's slow-mode waits to pick from (gap fixes 2026-12-22): Twitch takes 3 to 120 seconds. */
export const SLOW_WAITS: readonly number[] = [3, 5, 10, 20, 30, 60, 120];

/** The waits to offer, with the one Twitch says is set added in order when it is not one of them. */
export function slowWaitOptions(current: number | null): { seconds: number; label: string }[] {
  const list = current === null || SLOW_WAITS.includes(current) ? SLOW_WAITS : [...SLOW_WAITS, current].sort((a, b) => a - b);
  return list.map((seconds) => ({ seconds, label: lengthWords(seconds) }));
}

/** The line under each mode in the chat modes menu. */
export function modeDetail(mode: "slow" | "followers" | "unique", modes: ChatModes | null, slowWhenOn: number): string {
  if (mode === "unique") return "Blocks repeated messages";
  if (mode === "slow") return `${lengthWords(modes?.slowSeconds ?? slowWhenOn)} between messages`;
  const minutes = modes?.followersMinutes ?? 0;
  return minutes === 0 ? "Any follow age" : `Followed for ${lengthWords(minutes * 60)}`;
}

// ---------- chatters ----------

/** Well-known chat bots, by login: marked "bot" in the list (the same list the Core uses). */
export { KNOWN_CHAT_BOTS as KNOWN_BOTS } from "@showsteward/protocol";

export interface Talker {
  id: string;
  login: string;
  name: string;
  roles: ViewerRole[];
  messages: number;
  lastAt: number;
  lastText: string;
  /** D-10's "new": one of their lines held is their first message in the channel ever. */
  firstTime: boolean;
}

/**
 * Who has talked in the lines the panel holds, newest first, with their message count and last line. Lines that are not
 * somebody talking are left out: tests, caught and held messages, ShowSteward's own, and what happened in chat ("mossy_owl
 * followed", `event`).
 */
export function talkers(lines: readonly ChatPanelEntry[]): Talker[] {
  const byId = new Map<string, Talker>();
  for (const line of lines) {
    const user = line.user;
    if (
      !user ||
      line.event ||
      line.test ||
      line.caught ||
      (line.held && line.held.state !== "allowed") ||
      (line.fromShowSteward && !line.typedInApp) ||
      user.roles.includes("broadcaster")
    )
      continue;
    const known = byId.get(user.id);
    if (known) {
      known.messages++;
      if (line.firstTime) known.firstTime = true;
      if (line.at >= known.lastAt) Object.assign(known, { lastAt: line.at, lastText: line.text, roles: user.roles });
    } else {
      byId.set(user.id, {
        id: user.id,
        login: user.login,
        name: user.displayName || user.login,
        roles: [...user.roles],
        messages: 1,
        lastAt: line.at,
        lastText: line.text,
        firstTime: line.firstTime === true,
      });
    }
  }
  return [...byId.values()].sort((a, b) => b.lastAt - a.lastAt);
}

/** One person under D-10's "Chatting". `lastAt` and `lastText` are null when the chat panel no longer holds a line of theirs. */
export interface ChattingRow {
  id: string;
  login: string;
  name: string;
  roles: ViewerRole[];
  messages: number;
  lastAt: number | null;
  lastText: string | null;
  firstTime: boolean;
}

export interface Chatting {
  /** The counts are ShowSteward's own for the stream live now (Viewers), not the chat panel's lines. */
  thisStream: boolean;
  /** Everyone who has talked, whatever is being searched for. */
  total: number;
  /** How many of them match the search ("Chatting · 31"); the first of them are in `rows`. */
  found: number;
  rows: ChattingRow[];
}

/**
 * D-10's "Chatting": while live, Viewers' count of who has talked this stream and how many messages each sent, with the
 * last line, roles and "new" from the chat panel's lines while it still holds them. Otherwise (`talked` null or not live:
 * offline, no channel, a rehearsal, no answer yet) the chat panel's own lines, as "talked recently".
 */
export function chatting(talked: RegularsTalked | null, talking: readonly Talker[], search: string): Chatting {
  if (talked?.live) {
    const held = new Map(talking.map((t) => [t.id, t]));
    // The answer may be for what was typed a moment ago: search again here.
    const rows = talked.people
      .filter((p) => matches(search, p.login, p.name))
      .map((p): ChattingRow => {
        const t = held.get(p.id);
        return {
          id: p.id,
          login: p.login,
          name: t?.name ?? p.name,
          roles: t?.roles ?? [],
          messages: p.messages,
          lastAt: t?.lastAt ?? null,
          lastText: t?.lastText ?? null,
          firstTime: t?.firstTime ?? false,
        };
      });
    // Searched again here and narrowed: the answer was for less typed, so its count is too.
    return { thisStream: true, total: talked.total, found: rows.length === talked.people.length ? talked.found : rows.length, rows };
  }
  const rows = talking.filter((t) => matches(search, t.login, t.name)).map((t): ChattingRow => ({ ...t }));
  return { thisStream: false, total: talking.length, found: rows.length, rows };
}

/**
 * D-10's line over the list: "143 people are in chat. 31 have talked this stream. Twitch's list includes lurkers and
 * bots and runs a few minutes behind." `inChat` null: Twitch's count is not known (`asking`: it is being asked for).
 */
export function chattersSummary(inChat: number | null, asking: boolean, list: Pick<Chatting, "thisStream" | "total">): string {
  const first =
    inChat === null ? (asking ? "Asking Twitch who is in chat… " : "") : `${peopleCount(inChat)} ${inChat === 1 ? "person is" : "people are"} in chat. `;
  const when = list.thisStream ? "this stream" : "recently";
  return `${first}${peopleCount(list.total)} ${list.total === 1 ? "has" : "have"} talked ${when}. Twitch's list includes lurkers and bots and runs a few minutes behind.`;
}

/** "1 msg", "42 msgs". */
export const messagesWords = (n: number): string => `${peopleCount(n)} ${n === 1 ? "msg" : "msgs"}`;

/** Those in Twitch's list who have not talked in the lines held, sorted by name. */
export function watchers(chatters: readonly Chatter[], talking: readonly { id: string }[], own: string | null): Chatter[] {
  const talked = new Set(talking.map((t) => t.id));
  return chatters.filter((c) => !talked.has(c.id) && c.id !== own).sort((a, b) => a.login.localeCompare(b.login));
}

export function matches(search: string, ...names: string[]): boolean {
  const q = search.trim().toLowerCase().replace(/^@/, "");
  return q === "" || names.some((n) => n.toLowerCase().includes(q));
}

/** "now", "2m ago", "1h ago". */
export function agoShort(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}

// ---------- a viewer's card ----------

export interface Tile {
  label: string;
  value: string;
  note: string | null;
}

const DAY = 86_400_000;

function dateWords(at: number): string {
  return new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric" });
}

/** The four tiles of D-09: account created, following, subscription, role. */
export function userTiles(user: ChatUserDetails, now: number): Tile[] {
  const created: Tile =
    user.createdAt === null
      ? { label: "Account created", value: "Not known", note: null }
      : { label: "Account created", value: `${elapsedWords(Math.max(0, now - user.createdAt) / 1000)} ago`, note: dateWords(user.createdAt) };
  let follow: Tile;
  switch (user.follow.state) {
    case "following": {
      const since = user.follow.since;
      const today = now - since < DAY && new Date(since).getDate() === new Date(now).getDate();
      follow = { label: "Following you", value: elapsedWords(Math.max(0, now - since) / 1000), note: today ? "followed today" : `since ${dateWords(since)}` };
      break;
    }
    case "not-following":
      follow = { label: "Following you", value: "Not following", note: null };
      break;
    default:
      follow = { label: "Following you", value: user.role === "broadcaster" ? "Your channel" : "Not known", note: null };
  }
  const tierName = { "1000": "Tier 1", "2000": "Tier 2", "3000": "Tier 3" } as const;
  const sub: Tile =
    user.subscription.state === "subscribed"
      ? { label: "Subscription", value: tierName[user.subscription.tier], note: user.subscription.gift ? "a gift" : null }
      : user.subscription.state === "not-subscribed"
        ? { label: "Subscription", value: "Not subscribed", note: null }
        : { label: "Subscription", value: user.role === "broadcaster" ? "Your channel" : "Not known", note: null };
  const roleName = { broadcaster: "You, the streamer", moderator: "Moderator", vip: "VIP", viewer: "Viewer" } as const;
  let banNote: string | null;
  switch (user.ban.state) {
    case "banned":
      banNote = "banned";
      break;
    case "timed-out":
      banNote = `timed out until ${timeOfDay(user.ban.until)}`;
      break;
    case "not-banned":
      banNote = "not banned";
      break;
    default:
      banNote = null;
  }
  const role: Tile = { label: "Role", value: user.role ? roleName[user.role] : "Not known", note: banNote };
  return [created, follow, sub, role];
}

/** Why some tiles say "Not known": the permission that would tell. */
export function unknownNote(user: ChatUserDetails): string | null {
  if (user.role === "broadcaster") return null;
  const parts: string[] = [];
  if (user.follow.state === "unknown" || user.subscription.state === "unknown") parts.push("follows and subs (the alerts permission)");
  if (user.role === null || user.ban.state === "unknown") parts.push("roles and bans (the moderation permission)");
  return parts.length === 0 ? null : `Twitch did not share ${parts.join(" or ")}.`;
}

/** The first letter for the round picture (the window loads no pictures from the internet). */
export function initial(name: string): string {
  return (name.trim()[0] ?? "?").toUpperCase();
}
