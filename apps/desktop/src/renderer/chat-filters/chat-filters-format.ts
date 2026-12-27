/**
 * The words of the chat filters' pages (S-34 to S-36), their routes, and what a change does to the
 * settings on screen. Pure, so it is tested alone. What a filter catches is the Core's
 * (packages/core/src/chat-filters).
 */
import {
  type AutomodLevel,
  type BlockedWord,
  CHAT_FILTER_LIMITS,
  type ChatCaught,
  type ChatFilterId,
  type ChatFilterSave,
  type ChatFilterSettings,
  type ChatFiltersState,
  type FamilyPart,
  type FamilyPartId,
  type SwearLevel,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

// ---------------------------------------------------------------- routes

export const CHAT_FILTERS_ROUTE = "#chat-filters";
export const BLOCKED_WORDS_ROUTE = `${CHAT_FILTERS_ROUTE}/blocked-words`;
/** S-35's tabs, in the drawing's order. */
export const FILTER_TABS = ["links", "swearing", "capitals", "emotes"] as const satisfies readonly ChatFilterId[];
export const filterRoute = (id: ChatFilterId): string => `${CHAT_FILTERS_ROUTE}/${id}`;

/** The page a route opens: a filter's settings (S-35), the blocked words (S-36), or null for S-34. */
export function chatFiltersPageOf(hash: string): ChatFilterId | "blocked-words" | null {
  const page = hash.startsWith(`${CHAT_FILTERS_ROUTE}/`) ? hash.slice(CHAT_FILTERS_ROUTE.length + 1) : "";
  if (page === "blocked-words") return page;
  return FILTER_TABS.find((id) => id === page) ?? null;
}

// ---------------------------------------------------------------- the filters

export const FILTERS: Readonly<Record<ChatFilterId, { name: string; icon: IconName; about: string; caught: string }>> = {
  swearing: { name: "Swearing", icon: "chat", about: "Deletes messages with a swear word in them, however it is spelled.", caught: "swearing" },
  links: { name: "Links", icon: "link", about: "Deletes messages with a link in them, unless it goes to a site you allow.", caught: "a link" },
  capitals: { name: "Capitals", icon: "type", about: "Deletes messages that are shouted.", caught: "capitals" },
  emotes: { name: "Emote spam", icon: "sparkle", about: "Deletes messages that are a wall of emotes.", caught: "too many emotes" },
};

export const LEVELS: Readonly<Record<SwearLevel, { label: string; text: string; short: string }>> = {
  strong: { label: "Strong words", text: "The ones that are bleeped on television, and slurs", short: "Strong words and slurs" },
  everyday: { label: "Strong and everyday", text: "Also the ones you would not say at school", short: "Strong and everyday words" },
  everything: { label: 'Everything, "damn" too', text: 'Also the mild ones, such as "damn" and "crap"', short: 'Every swear word, "damn" too' },
};

const count = (n: number, one: string, many: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** S-34's line under a filter's name. `permit`: !permit works for mods. */
export function filterLine(id: ChatFilterId, s: ChatFilterSettings, permit: boolean): string {
  switch (id) {
    case "swearing":
      return `${LEVELS[s.swearing.level].short}, however they are spelled: d4rn, d.a.r.n, daaarn`;
    case "links": {
      const apart = [
        ...(s.links.sites.length > 0 ? [count(s.links.sites.length, "site", "sites")] : []),
        ...(permit ? ["anyone a mod types !permit for"] : []),
      ];
      return apart.length > 0 ? `Blocked, apart from ${apart.join(" and ")}` : "Blocked, every one";
    }
    case "capitals":
      return "MESSAGES THAT ARE MOSTLY LIKE THIS";
    case "emotes":
      return `More than ${count(s.emotes.most, "emote", "emotes")} in one message`;
  }
}

// ---------------------------------------------------------------- family friendly

/** The lines under the switch. `otherwise`: what is so once the streamer has changed that part since. */
export const FAMILY_LINES: Readonly<Record<FamilyPartId, { text: string; otherwise: string }>> = {
  filters: { text: "All four filters below are on", otherwise: "You have switched a filter off since" },
  cover: { text: "Swear words are covered on stream", otherwise: "You have stopped covering swear words since" },
  automod: { text: "Twitch's AutoMod is at level 3 or higher", otherwise: "Twitch's AutoMod has been made less strict since" },
  "blocked-words": {
    text: "The strongest words are on Twitch's blocked list",
    otherwise: "Some of the strongest words have come off Twitch's blocked list since",
  },
};

/** What a line says while the switch is being put back, or could not be. */
const PUTTING_BACK: Readonly<Record<FamilyPartId, string>> = {
  filters: "Your filters",
  cover: "Covering swear words",
  automod: "Putting Twitch's AutoMod back",
  "blocked-words": "Taking the strongest words off Twitch's blocked list",
};

export interface FamilyLineView {
  look: "done" | "working" | "changed" | "failed" | "off";
  text: string;
  reason: string | null;
  /** The button beside it: nothing, "Try again", "Put it back on" or "Allow on Twitch". */
  offer: "retry" | "put-back" | "allow" | null;
}

/** One line of the card. `on`: the switch as it is shown. */
export function familyLine(part: FamilyPart, on: boolean): FamilyLineView {
  const { text, otherwise } = FAMILY_LINES[part.id];
  switch (part.status) {
    case "done":
      return { look: on ? "done" : "off", text, reason: null, offer: null };
    case "working":
      return { look: "working", text: on ? text : PUTTING_BACK[part.id], reason: null, offer: null };
    case "changed":
      return on ? { look: "changed", text: otherwise, reason: null, offer: "put-back" } : { look: "off", text, reason: null, offer: null };
    case "failed":
      return { look: "failed", text: on ? text : PUTTING_BACK[part.id], reason: part.reason, offer: part.feature ? "allow" : "retry" };
    case "off":
      // Just switched on: the Core's answer is on its way.
      return { look: on ? "working" : "off", text, reason: null, offer: null };
  }
}

// ---------------------------------------------------------------- when a filter catches someone

export const minutes = (seconds: number): string => count(Math.round(seconds / 60), "minute", "minutes");

export const stepLabel = (timeout: number): string =>
  timeout === 0 ? "Delete the message" : `Delete it, and a ${minutes(timeout).replace("minutes", "minute")} time-out`;

export const STEP_TITLES = ["The first time", "The second time", "After that"] as const;

export const SAY_WHY_LABELS: Readonly<Record<ChatFilterSettings["sayWhy"], string>> = {
  sometimes: "At most every 30 seconds",
  always: "Every time",
  never: "Never",
};

// ---------------------------------------------------------------- AutoMod and blocked words

/** Twitch's 0 to 4, as S-34 lists them. */
export const AUTOMOD_LABELS = ["Off", "Level 1: a little", "Level 2: some", "Level 3: more", "Level 4: the most"] as const;

const wasLevel = (level: AutomodLevel): string => (level === "mix" ? "your own mix" : level === 0 ? "off" : `level ${level}`);

/** S-34's line under "AutoMod". */
export function automodLine({ level, before }: ChatFiltersState["automod"], familyOn: boolean): string {
  const what = "Holds back messages that look nasty until you or a mod allow them.";
  if (familyOn && before !== null) return `${what} Yours was ${wasLevel(before)} before family friendly.`;
  // Twitch keeps no copy of a mix, so this is said before one is replaced.
  return level === "mix" ? `${what} Yours is your own mix, set on Twitch; choosing a level here replaces it.` : what;
}

/** S-34's line under "Blocked words". */
export function blockedLine({ own, family }: ChatFiltersState["blockedWords"]): string {
  if (own === null) return "Words and phrases that never show in your chat";
  if (family === 0) return own === 0 ? "None yet" : `${count(own, "word or phrase", "words and phrases")} of your own`;
  return own === 0 ? `${family} from family friendly` : `${count(own, "word or phrase", "words and phrases")} of your own, ${family} from family friendly`;
}

// ---------------------------------------------------------------- this stream

/** "20:52 · a link · 10 minute time-out". */
export function caughtLine(c: ChatCaught): string {
  const parts = [timeOfDay(c.at), FILTERS[c.filter].caught];
  if (c.status === "deleting") parts.push("being deleted");
  else if (c.status === "failed") parts.push("not deleted");
  else if (c.timeoutSeconds > 0) parts.push(`${minutes(c.timeoutSeconds).replace("minutes", "minute")} time-out${c.timeoutUndone ? ", undone" : ""}`);
  else parts.push("deleted");
  if (c.letThrough) parts.push("let through since");
  return parts.join(" · ");
}

/** "Undo time-out" is offered while there is one left to undo. */
export const canUndoTimeout = (c: ChatCaught, now: number): boolean =>
  c.status === "deleted" && c.timeoutSeconds > 0 && !c.timeoutUndone && now < c.at + c.timeoutSeconds * 1000;

// ---------------------------------------------------------------- blocked words (S-36)

/** "s•••••": the first letter, and a dot for each of the others. */
export function coveredWord(text: string): string {
  const chars = [...text];
  const first = chars.findIndex((c) => /[\p{L}\p{N}]/u.test(c));
  return chars.map((c, i) => (i <= first || /\s/u.test(c) || c === "*" ? c : "•")).join("");
}

const day = (at: number, now: number): string => {
  const year = new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" as const };
  return new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "long", ...year });
};

/** "Added by PixelWarden, 12 November"; "From AutoMod, until 21:40 today". */
export function wordSource(word: BlockedWord, now: number): string {
  if (word.from === "automod") {
    if (word.until === null) return "From AutoMod";
    const today = new Date(word.until).toDateString() === new Date(now).toDateString();
    return `From AutoMod, until ${timeOfDay(word.until)} ${today ? "today" : `on ${day(word.until, now)}`}`;
  }
  const by = { you: "Added by you", mod: `Added by ${word.by ?? "a mod"}`, family: "From family friendly" }[word.from];
  return word.at === null ? by : `${by}, ${day(word.at, now)}`;
}

// ---------------------------------------------------------------- changes

/** The settings with a save's changes made, as the Core will make them. */
export function withChange(s: ChatFilterSettings, change: ChatFilterSave): ChatFilterSettings {
  return {
    ...s,
    ...change,
    swearing: { ...s.swearing, ...change.swearing },
    links: { ...s.links, ...change.links },
    capitals: { ...s.capitals, ...change.capitals },
    emotes: { ...s.emotes, ...change.emotes },
    leaveAlone: { ...s.leaveAlone, ...change.leaveAlone },
  };
}

/** A filter switched on or off. */
export const switchFilter = (id: ChatFilterId, on: boolean): ChatFilterSave => {
  switch (id) {
    case "swearing":
      return { swearing: { on } };
    case "links":
      return { links: { on } };
    case "capitals":
      return { capitals: { on } };
    case "emotes":
      return { emotes: { on } };
  }
};

/** "What ShowSteward says" for one filter. */
export const changeSays = (id: ChatFilterId, says: string): ChatFilterSave => {
  switch (id) {
    case "swearing":
      return { swearing: { says } };
    case "links":
      return { links: { says } };
    case "capitals":
      return { capitals: { says } };
    case "emotes":
      return { emotes: { says } };
  }
};

/** "Most emotes in one message" as typed, or why it can't be used. */
export function readMost(text: string): number | string {
  const n = Number(text.trim());
  const { minEmotes, maxEmotes } = CHAT_FILTER_LIMITS;
  return /^\d{1,4}$/.test(text.trim()) && n >= minEmotes && n <= maxEmotes ? n : `Give a whole number from ${minEmotes} to ${maxEmotes}.`;
}
