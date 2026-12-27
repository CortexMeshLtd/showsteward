/**
 * Words and working-out for the mod view on the dashboard (decision record 64): D-49 "2 mods here", D-50 and D-51's
 * lines in Activity, D-51's clash question, D-52's raid suggestions, D-53's channels you mod for, MV-18's "Modding"
 * chip. Pure, so it is tested alone; times are the PC's own (clock.ts).
 */
import {
  MOD_LEVEL_LABELS,
  MODVIEW_LIMITS,
  type ActivityEntry,
  type ActivityWord,
  type ActivityModOpen,
  type ModClash,
  type ModHere,
  type ModRaidSuggestion,
  type ModUnmuteAsk,
  type ModViewState,
  type MvChannel,
} from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";
import { wheelRoute, WHEELS_ROUTE } from "../wheels/wheels-format.js";
import { dateLocale } from "../language.js";

/** A route another window may be asked for (bridge/api.ts WINDOW_ROUTE, which checks again). */
const WINDOW_ROUTE = /^#[a-z0-9](?:[a-z0-9/_-]|%[0-9A-F]{2}){0,95}$/;

const DAY_MS = 24 * 60 * 60_000;
const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const plural = (n: number, one: string, many: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- D-49: mods on the mod view now

/** Who is on the mod view now: nobody while it is off, or before the Core has said. */
export function modsHere(state: ModViewState | null): ModHere[] {
  if (!state?.on) return [];
  return state.here;
}

/** How many mods: one mod on a phone and a computer is one mod. */
export const modsHereCount = (here: readonly ModHere[]): number => new Set(here.map((h) => h.userId)).size;

/** D-49's chip: "2 mods here", and its title "2 mods on the mod view". */
export function modsHereWords(count: number): { label: string; title: string } {
  return { label: count === 1 ? "mod here" : "mods here", title: `${plural(count, "mod", "mods")} on the mod view` };
}

export const DEVICE_WORDS: Readonly<Record<ModHere["device"], string>> = { phone: "phone", computer: "computer", showsteward: "ShowSteward" };

/** "48 min", "1 h 12 min"; under a minute, "1 min". */
export function howLong(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** One row of D-49's list: "Trusted · phone · 48 min". */
export const hereLine = (h: ModHere, now: number): string => `${MOD_LEVEL_LABELS[h.level]} · ${DEVICE_WORDS[h.device]} · ${howLong(now - h.since)}`;

/** D-49's list: one row per mod and device, the longest here first. */
export const hereRows = (here: readonly ModHere[]): ModHere[] => [...here].sort((a, b) => a.since - b.since || a.name.localeCompare(b.name, "en-GB"));

// ---------------------------------------------------------------- D-50 and D-51: a mod's lines in Activity

/** The button a mod's line offers besides Undo, by what it opens (activity.ts ACTIVITY_MOD_OPENS). */
export const MOD_OPEN_LABELS: Readonly<Record<ActivityModOpen, string>> = {
  raid: "Open",
  note: "Open",
  wheel: "Open",
  "shield-off": "Turn off",
  clash: "Choose",
};

export type ModLineButton = { kind: "undo"; undoId: string } | { kind: "open"; open: ActivityModOpen; target: string | null; label: string };

export interface ModLineLook {
  /**
   * "line": a change from the mod view (D-50), the mod's name in the cyan of links before the Core's words and "· mod
   * view" after. "held": D-51's lines about changes held while ShowSteward was closed, whose words name the mod
   * themselves (the Core leaves `how` empty for them), with the clock in amber.
   */
  kind: "line" | "held";
  /** Drawn before the words: the mod's name. Null for a held line. */
  who: string | null;
  /** After the words: "mod view", "mod view, on Twitch as PixelWarden". */
  how: string | null;
  button: ModLineButton | null;
  /** "· undone" (D-50): the line goes grey. */
  undone: boolean;
}

/** How a mod's line is drawn; null for a line that isn't a mod's. */
export function modLineLook(entry: Pick<ActivityEntry, "mod">): ModLineLook | null {
  const mod = entry.mod;
  if (!mod) return null;
  const how = mod.how.trim();
  const held = how === "" || mod.items !== undefined;
  // Undo first, while it can be offered; then the line's own button (never once it is undone).
  const button: ModLineButton | null = mod.undone
    ? null
    : mod.undoId !== null
      ? { kind: "undo", undoId: mod.undoId }
      : mod.open !== null
        ? { kind: "open", open: mod.open, target: mod.target, label: MOD_OPEN_LABELS[mod.open] }
        : null;
  return { kind: held ? "held" : "line", who: held ? null : mod.by.name || mod.by.login, how: held ? null : how, button, undone: mod.undone };
}

/**
 * A mod line's words start with the mod's name in bold, so every reader of Activity has the whole sentence. The
 * dashboard draws that name itself, in the mod colour, so it takes the first one out rather than show it twice.
 */
export function wordsAfterName(words: readonly ActivityWord[], who: string | null): readonly ActivityWord[] {
  const [first, next, ...rest] = words;
  if (who === null || !first?.bold || first.text !== who) return words;
  if (!next) return [];
  const text = next.text.replace(/^ /, "");
  return text === "" ? rest : [{ ...next, text }, ...rest];
}

/** D-51's changes made at the start, each with its own Undo: "held 10:12". */
export const heldWords = (heldAt: number): string => `held ${timeOfDay(heldAt)}`;

/**
 * What Undo's refusal shows (D-50 "Undo can't put it back"): the Core's words, its first line as the title and the
 * rest under it (lesson 51: the Core's reason, never one worked out here).
 */
export function refusalWords(message: string | null): { title: string; text: string | null } {
  const words = (message ?? "").trim();
  if (!words) return { title: "That wasn't put back", text: null };
  const at = words.indexOf("\n");
  if (at < 0) return { title: words, text: null };
  const rest = words.slice(at + 1).trim();
  return { title: words.slice(0, at).trim(), text: rest || null };
}

/** S-55, the mod view's page in the Studio (D-49 "Mod view settings"). */
export const MOD_VIEW_SETTINGS_ROUTE = "#mod-view";

/** The Studio page a line's Open takes the streamer to, where it is a page there (a wheel, S-44); null otherwise. */
export function openRoute(open: ActivityModOpen, target: string | null): string | null {
  if (open !== "wheel") return null;
  const one = target ? wheelRoute(target) : null;
  return one && WINDOW_ROUTE.test(one) ? one : WHEELS_ROUTE;
}

// ---------------------------------------------------------------- D-51: the clash question

/** The clash asked now: the first not asked yet and not past its time. Null when there is none. */
export function clashToAsk(state: ModViewState | null, now: number): ModClash | null {
  if (!state) return null;
  return state.clashes.find((c) => !c.asked && c.until > now) ?? null;
}

/** "this morning", "this afternoon", "this evening", "yesterday", "on 20 December". */
export function whenWords(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY_MS);
  if (days <= 0) {
    const hour = new Date(at).getHours();
    return hour < 12 ? "this morning" : hour < 18 ? "this afternoon" : "this evening";
  }
  if (days === 1) return "yesterday";
  return `on ${new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "long" })}`;
}

/** "Today 09:40", "Yesterday 23:52", "20 Dec 23:52". */
export function dayAndTime(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY_MS);
  const day = days <= 0 ? "Today" : days === 1 ? "Yesterday" : new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" });
  return `${day} ${timeOfDay(at)}`;
}

export interface ClashWords {
  title: string;
  /** Before and after `what`, which is drawn bold between them. */
  before: string;
  what: string;
  after: string;
  yours: { head: string; when: string; words: string };
  theirs: { head: string; when: string; words: string };
  use: string;
  footer: string;
}

/** D-51's question, from what the Core says on each side. */
export function clashWords(clash: ModClash, now: number): ClashWords {
  const name = clash.mod.name || clash.mod.login;
  const theirsWhen = dayAndTime(clash.theirs.at, now);
  return {
    title: `${name} changed something you changed too`,
    before: `While ShowSteward was closed, ${name} changed `,
    what: clash.what,
    after: `. You had changed it ${whenWords(clash.yours.at, now)}, after their copy was made. Which do you want?`,
    yours: { head: "Yours, now", when: dayAndTime(clash.yours.at, now), words: clash.yours.words },
    theirs: { head: `${name}'s`, when: `Held ${theirsWhen.charAt(0).toLowerCase()}${theirsWhen.slice(1)}`, words: clash.theirs.words },
    use: `Use ${name}'s`,
    footer: `${name} sees which you chose, on their page.`,
  };
}

// ---------------------------------------------------------------- D-52: raid suggestions

/** The cards above the middle column: newest first, at most MODVIEW_LIMITS.raidCards. The rest are in the Raid drawer. */
export function raidCards(state: ModViewState | null): ModRaidSuggestion[] {
  return raidSuggestions(state).slice(0, MODVIEW_LIMITS.raidCards);
}

/** Every suggestion still standing, newest first (the Raid drawer's "From your mods"). */
export function raidSuggestions(state: ModViewState | null): ModRaidSuggestion[] {
  if (!state?.on) return [];
  return [...state.raidSuggestions].sort((a, b) => b.at - a.at);
}

/** "Minecraft · 212 watching · raided you in May". */
export function raidLine(s: ModRaidSuggestion): string {
  const parts = [s.channel.game, `${s.channel.viewers.toLocaleString("en-GB")} watching`, s.channel.raidedYou ?? ""];
  return parts.filter((p) => p.trim() !== "").join(" · ");
}

/** "PixelWarden suggests a raid". */
export const suggestsWords = (s: ModRaidSuggestion): string => `${s.by.name || s.by.login} suggests a raid`;

/** The suggestions a raid on this channel answers ("raided"). */
export const answeredByRaid = (suggestions: readonly ModRaidSuggestion[], login: string): ModRaidSuggestion[] =>
  suggestions.filter((s) => s.channel.login === login.toLowerCase());

// ---------------------------------------------------------------- MV-20: a microphone a mod asks to unmute

/** The questions waiting, newest first; none while the mod view is off. */
export const unmuteAsks = (state: ModViewState | null): ModUnmuteAsk[] => (state?.on ? [...(state.unmuteAsks ?? [])].sort((a, b) => b.at - a.at) : []);

/** "PixelWarden asks to unmute your microphone"; anything else that can have a microphone in it goes by its name. */
export function unmuteWords({ by, sound }: ModUnmuteAsk): { title: string; text: string } {
  return {
    title: `${by.name || by.login} asks to unmute ${sound.mic ? "your microphone" : sound.name}`,
    text: `Viewers will hear ${sound.mic ? "you" : "it"} as soon as you say yes.`,
  };
}

// ---------------------------------------------------------------- D-53: channels you mod for, and MV-18's chip

/** The shield is in the rail only when a channel has given this streamer the mod view, or one says so and Twitch hasn't been asked. */
export const showShield = (state: ModViewState | null): boolean => (state?.channels.channels.length ?? 0) > 0 || state?.channels.unchecked === true;

/** Its dot is green while one of them is live. */
export const anyLive = (state: ModViewState | null): boolean => state?.channels.channels.some((c) => c.live) ?? false;

/** Live ones first, then by name. */
export const channelRows = (channels: readonly MvChannel[]): MvChannel[] =>
  [...channels].sort((a, b) => Number(b.live) - Number(a.live) || a.name.localeCompare(b.name, "en-GB"));

/** "Live", "Offline · their ShowSteward is closed", with this streamer's changes waiting there. */
export function channelLine(c: MvChannel): string {
  const parts = [c.live ? "Live" : "Offline"];
  if (!c.appOn) parts.push("their ShowSteward is closed");
  if (c.held > 0) parts.push(`${plural(c.held, "change", "changes")} of yours waiting`);
  return parts.join(" · ");
}

/** Open while their ShowSteward is on; Prepare (the held changes of MV-09) while it is closed. */
export const channelAction = (c: MvChannel): "Open" | "Prepare" => (c.appOn ? "Open" : "Prepare");

/** MV-18's chip in your own top bar: "Modding comedymonkey", or "Modding 2 channels". Null with none open. */
export function moddingWords(open: readonly string[], channels: readonly MvChannel[]): string | null {
  if (open.length === 0) return null;
  if (open.length > 1) return `Modding ${open.length} channels`;
  const login = open[0]!;
  return `Modding ${channels.find((c) => c.login === login)?.name ?? login}`;
}

/** The name a channel shows, by its login. */
export const channelName = (login: string, channels: readonly MvChannel[]): string => channels.find((c) => c.login === login)?.name ?? login;

/**
 * A channel's own colour for MV-18's window, so it can't be mistaken for your own: Twitch gives none for a channel, so
 * one of six from its login, as the raid drawer's avatars have.
 */
export function channelTone(login: string): number {
  let sum = 0;
  for (const ch of login.toLowerCase()) sum += ch.codePointAt(0)!;
  return sum % 6;
}

/** MV-18's top line: "You're Trusted here." and, while you're live yourself, that your stream carries on. */
export function windowTopWords(level: MvChannel["level"] | null, liveYourself: boolean): string {
  const here = level ? `You're ${MOD_LEVEL_LABELS[level]} here.` : "";
  const live = liveYourself ? "You're live yourself: your own stream carries on in your dashboard." : "";
  return [here, live].filter(Boolean).join(" ") || "Chat sent here goes to their chat as you.";
}
