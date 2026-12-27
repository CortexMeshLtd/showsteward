/** What each filter catches (S-35): pure, from a message's text and Twitch's own pieces of it. */
import { CHAT_FILTER_IDS, type ChatFilterId, type ChatFilterSettings, type ChatFragment } from "@showsteward/protocol";
import { coverWords, findWords, swearWords } from "../words/index.js";
import { findLinks, isAllowed, type FoundLink } from "./links.js";

export interface MessageParts {
  /** What was typed, with Twitch's emotes and names taken out (a space in their place). */
  typed: string;
  /** Twitch emotes and emoji together. */
  emotes: number;
}

const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\p{Regional_Indicator}|\u20E3/u;
const pieces = new Intl.Segmenter("en", { granularity: "grapheme" });
/** Emoji in the text: one with a skin tone, joined parts or two letters of a flag is one. */
const emojiIn = (text: string): number => (EMOJI.test(text) ? [...pieces.segment(text)].filter((p) => EMOJI.test(p.segment)).length : 0);

/** Splits a message as Twitch did; without its pieces (a message to try), the text as it is. */
export function partsOf(text: string, fragments: readonly ChatFragment[] = []): MessageParts {
  const typed = fragments.length === 0 ? text : fragments.map((f) => (f.type === "text" ? f.text : " ")).join("");
  return { typed, emotes: fragments.filter((f) => f.type === "emote").length + emojiIn(typed) };
}

/** The 7TV, BetterTTV and FrankerFaceZ emotes written in capitals. Twitch sends them as words, so they are known by name. */
const EMOTE_NAMES: ReadonlySet<string> = new Set(
  `KEKW KEKL KEKG KEKWAIT KEKLEO LULW LULE LUL OMEGALUL MEGALUL WHOMEGALUL ICANT POG POGU POGGERS POGGIES POGCHAMP EZ EZY GGEZ COPIUM HOPIUM COPE
  SADGE BASED CRINGE AINTNOWAY NOWAY NOWAYING GIGACHAD JIGACHAD GIGAMODS MODS WAYTOODANK DANKIES WICKED HUH DESPAIR YEP YEPPERS NOPE NOPERS NODDERS HYPERS
  HYPERCLAP PEPELAUGH PEPEGA PEPW MONKAS MONKAW MONKAGIGA FEELSGOODMAN FEELSBADMAN FEELSSTRONGMAN RIPBOZO LETSGO LETHIMCOOK CAUGHT CLASSIC SCHIZO STARE
  BOOBA DONOWALL PAUSECHAMP WIDEPEEPOHAPPY CATJAM AWARE CLUELESS BEDGE WOKEGE SUSSY BUSSIN ABSOLUTECINEMA LMAO LOL XD GG WP`.split(/\s+/),
);
/** Shouting is at least this many different words in capitals ("KEKW KEKW KEKW" and "HAPPY BIRTHDAY" are not)… */
const SHOUTED_WORDS = 3;
/** …or a key held down for a line or more. */
const SHOUTED_LETTERS = 40;

/** S-35 "Capitals", counted over letters that could be either: a script without capitals never counts as shouting. A word said again counts once. */
export function isShouted(typed: string, percent: number, shortest: number): boolean {
  let letters = 0;
  let capitals = 0;
  let longest = 0;
  let shouted = 0;
  const words = new Set<string>();
  // The letters of a link or of somebody's name are not words.
  for (const word of typed.split(/\s+/)) {
    if (word.startsWith("@") || /.[./]./u.test(word)) continue;
    const either = [...word].filter((char) => char.toUpperCase() !== char.toLowerCase());
    const written = either.join("").toUpperCase();
    if (written === "" || EMOTE_NAMES.has(written) || words.has(written)) continue;
    words.add(written);
    const upper = either.filter((char) => char === char.toUpperCase()).length;
    letters += either.length;
    capitals += upper;
    if (upper === either.length) shouted++;
    longest = Math.max(longest, upper);
  }
  if (letters < shortest || (shouted < SHOUTED_WORDS && longest < SHOUTED_LETTERS)) return false;
  return percent >= 100 ? capitals === letters : (capitals / letters) * 100 > percent;
}

export interface Catch {
  filter: ChatFilterId;
  /** The part that was caught, with a swear word covered; null when the whole message is why. */
  because: string | null;
  /** Links: the first one that is not allowed. */
  link: FoundLink | null;
}

/** The first of the filters to catch the message, whether that filter is switched on or not; null when none does. */
export function caughtBy(parts: MessageParts, settings: ChatFilterSettings, filters: readonly ChatFilterId[] = CHAT_FILTER_IDS): Catch | null {
  for (const filter of CHAT_FILTER_IDS) {
    if (!filters.includes(filter)) continue;
    switch (filter) {
      case "swearing": {
        const list = swearWords(settings.swearing.level, settings.swearing.never);
        const [first] = findWords(parts.typed, list);
        if (first) return { filter, because: coverWords(parts.typed.slice(...first), list).slice(0, 200), link: null };
        break;
      }
      case "links": {
        const link = findLinks(parts.typed, settings.links.disguised).find((l) => !isAllowed(l, settings.links.sites));
        if (link) return { filter, because: link.text.slice(0, 200), link };
        break;
      }
      case "capitals":
        if (isShouted(parts.typed, settings.capitals.percent, settings.capitals.shortest)) return { filter, because: null, link: null };
        break;
      case "emotes":
        if (parts.emotes > settings.emotes.most) return { filter, because: `${parts.emotes} emotes`, link: null };
        break;
    }
  }
  return null;
}
