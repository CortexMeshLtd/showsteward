/**
 * Words in text that are not to be said, shown or let through: Read aloud's blocked words (S-31), the
 * swearing filter (S-34, S-35) and "Cover swear words" (O-23).
 *
 * A viewer who wants such a word seen writes it so that a plain search misses it. The text is
 * folded to plain letters first (each kept with its place in the text), and a word is found there:
 *
 * - joined to other words the way the voice splits them: darn_it, DarnIt, xDarn, darn2;
 * - spelled with look-alikes: accents, full-width and other-alphabet letters, d4rn, d@rn;
 * - with its letters held (daaaarn), spaced out (d a r n, d.a.r.n) or split by punctuation (da-rn).
 *
 * A word that only contains a blocked one is left alone (Scunthorpe, classic), and so are the cases
 * that look like a trick and are not: he'll, "my pen is", the A55, therapist for "the rapist".
 */

import { follower, JOIN, startsIn, stepsOf, SYMBOLS, type WordSteps } from "./follow.js";

/** Text as it is checked, shown and said: full-width and fancy letters made plain, invisible characters gone. */
export function plainText(text: string): string {
  const visible = (s: string): string =>
    s.replace(/(?!\u200D)[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "").replace(/(?<!\p{Extended_Pictographic})\u200D/gu, "");
  return visible(visible(String(text)).normalize("NFKC"));
}

/** Letters of other alphabets, and small capitals, that look like a Latin letter. */
const LOOK_ALIKES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    a: "аαɑᴀ",
    b: "ьвβʙ",
    c: "сϲᴄ",
    d: "ԁđðᴅ",
    e: "еεєᴇ",
    f: "ꜰƒ",
    g: "ɡɢ",
    h: "һнħʜ",
    i: "іιıɪ",
    j: "јᴊ",
    k: "кκᴋ",
    l: "ӏłʟ",
    m: "мᴍ",
    n: "ոηɴ",
    o: "оοσøօᴏ",
    p: "рρᴘ",
    q: "ԛ",
    r: "гʀ",
    s: "ѕꜱ",
    t: "тτŧᴛ",
    u: "υսᴜ",
    v: "ѵνᴠ",
    w: "ԝωᴡ",
    x: "хχ",
    y: "уγʏ",
    z: "ᴢ",
  }).flatMap(([latin, others]) => [...others].map((other) => [other, latin] as const)),
);

/** Marks drawn over a letter. (Other scripts' vowel signs are part of the word and stay.) */
const DRAWN_OVER = /(?:[\u0300-\u036F]|[\u0483-\u0489]|[\u1AB0-\u1AFF]|[\u1DC0-\u1DFF]|[\u20D0-\u20FF]|[\uFE20-\uFE2F])/u;
/** Contractions that are another word without their apostrophe, and Spanish words that are another without the tilde. */
const INNOCENT = new Set("i'll he'll she'll we'll i'd he'd she'd we'd we're who're can't won't it's let's i'm año años".split(" "));

/** What each character of folded text is. */
type Kind = "gap" | "space" | "symbol" | "letter" | "digit" | "mark";

interface Folded {
  text: string;
  /** For each code unit of `text`: what it is, and where its character starts and ends in the text it came from. */
  kinds: Kind[];
  from: number[];
  to: number[];
  /** Where a word can start in `text`. */
  starts: number[];
}

/** One letter made plain: no case, no accent, its Latin look-alike. */
function plainLetter(char: string): string {
  const base = char.normalize("NFD")[0] ?? char;
  const letter = /[\p{Script=Latin}\p{Script=Greek}]/u.test(base) ? base.toLowerCase() : char.toLowerCase();
  return LOOK_ALIKES.get(letter) ?? letter;
}

interface Character {
  /** A mark over the letter before it. */
  over: boolean;
  /** How the voice splits words: at a new capital, and between letters and digits. */
  voice: "capital" | "small" | "letter" | "digit" | null;
  kind: Kind;
  /** As it is in folded text. */
  plain: string;
}

function read(char: string): Character {
  const letter = /\p{L}/u.test(char);
  const digit = /\p{N}/u.test(char);
  const kind = SYMBOLS.includes(char) ? "symbol" : /\s/u.test(char) ? "space" : letter ? "letter" : digit ? "digit" : /\p{M}/u.test(char) ? "mark" : "gap";
  return {
    over: DRAWN_OVER.test(char),
    voice: /\p{Lu}/u.test(char) ? "capital" : /\p{Ll}/u.test(char) ? "small" : letter ? "letter" : digit ? "digit" : null,
    kind,
    plain: kind === "symbol" || char === "_" ? char : kind === "space" ? " " : kind === "gap" ? "." : plainLetter(char),
  };
}

const characters = new Map<string, Character>();
function characterOf(char: string): Character {
  let known = characters.get(char);
  if (!known) {
    if (characters.size >= 5000) characters.clear();
    known = read(char);
    characters.set(char, known);
  }
  return known;
}

/** `symbols`: what @, $ and the like count as: letters in one look, gaps between letters in the other. */
function fold(text: string, symbols: "letters" | "gaps"): Folded {
  const out: Folded = { text: "", kinds: [], from: [], to: [], starts: [] };
  const add = (s: string, kind: Kind, from: number, to: number): void => {
    for (let i = 0; i < s.length; i++) {
      out.kinds.push(kind);
      out.from.push(from);
      out.to.push(to);
    }
    out.text += s;
  };
  const chars = [...text];
  let at = 0;
  let previous: Character["voice"] = null;
  for (const [i, char] of chars.entries()) {
    const end = at + char.length;
    const { over, voice, kind, plain } = characterOf(char);
    if (over) {
      // It belongs to the letter before it, and goes when that goes.
      if (out.to.length > 0) out.to[out.to.length - 1] = end;
      at = end;
      continue;
    }
    const splits =
      (voice === "capital" && (previous === "small" || (previous === "capital" && characterOf(chars[i + 1] ?? "").voice === "small"))) ||
      (voice === "digit" ? previous !== null && previous !== "digit" : voice !== null && previous === "digit");
    if (splits) add(JOIN, "gap", at, at);
    if (kind === "symbol" && symbols === "gaps") add(".", "gap", at, end);
    // A capital I inside a word in small letters may be an l (heIl).
    else if (symbols === "letters" && char === "I" && previous === "small") add("|", "symbol", at, end);
    else add(plain, kind, at, end);
    previous = voice;
    at = end;
  }
  out.starts = startsIn(out.text);
  return out;
}

interface BlockedWord {
  /** Null when there are no letters or digits in it (an emoji): `literal` is looked for as it is written. */
  steps: WordSteps | null;
  literal: string;
  hasDigits: boolean;
  hasApostrophe: boolean;
}

const NOT_TERM = new RegExp(`[^\\p{L}\\p{N}\\p{M}${SYMBOLS}]`, "gu");
/** A blocked word's own letters, digits and symbols (a$$), without its punctuation. */
const termLetters = (piece: string): string =>
  fold(piece.toLowerCase(), "letters")
    .text.replace(NOT_TERM, "")
    .replace(/^!+|!+$/g, "");

function compile(word: string): BlockedWord | null {
  const term = plainText(word).trim();
  const details = { hasDigits: /\p{N}/u.test(term), hasApostrophe: /['’]/.test(term) };
  if (!/[\p{L}\p{N}]/u.test(term)) {
    const literal = term.replace(/^\*+|\*+$/g, "");
    return literal ? { steps: null, literal, ...details } : null;
  }
  const steps = stepsOf(term.split(/\s+/).map((part) => part.split(/\*+/).map(termLetters)));
  return steps ? { steps, literal: "", ...details } : null;
}

const compiled = new Map<string, BlockedWord | null>();
function blockedWord(word: string): BlockedWord | null {
  let found = compiled.get(word);
  if (found === undefined) {
    if (compiled.size >= 5000) compiled.clear();
    found = compile(word);
    compiled.set(word, found);
  }
  return found;
}

/** Whether what was found, [start, end) of the folded text, is the word, and not innocent text that happens to have its letters. */
function isTheWord({ text, kinds }: Folded, start: number, end: number, blocked: BlockedWord): boolean {
  // "pen is": letters with spaces between them count only when they are spaced out one by one.
  let parts = 0;
  let longer = 0;
  let letter = "";
  let isLonger = false;
  let digits = 0;
  let all = 0;
  for (let at = start; at <= end; at++) {
    const kind = at === end ? "space" : kinds[at];
    if (kind === "gap") continue;
    if (kind === "space") {
      if (letter !== "") parts++;
      if (isLonger) longer++;
      if (longer > 1) return false;
      letter = "";
      isLonger = false;
      continue;
    }
    const char = String.fromCodePoint(text.codePointAt(at) ?? 0);
    if (letter === "") letter = char;
    else if (char !== letter) isLonger = true;
    if (kind === "digit") digits++;
    if (kind === "digit" || kind === "letter") all++;
    at += char.length - 1;
  }
  if (parts === 2 && longer > 0) return false;
  // "a55", "455": mostly digits is a number.
  return blocked.hasDigits || digits === 0 || (all >= 3 && digits * 2 <= all);
}

/** The text in each look. Made once for the whole list of blocked words. */
function looksOf(text: string): Folded[] {
  const letters = fold(text, "letters");
  return [...SYMBOLS].some((s) => text.includes(s)) ? [letters, fold(text, "gaps")] : [letters];
}

/** "that was mean. off to bed": a phrase does not run on from one sentence into the next. */
const SENTENCE_ENDS = /[\p{L}\p{N}]{2}[.!?…]+\s+[\p{L}\p{N}]{2}/u;

/** The places of a blocked word in the text, each [start, end). */
function find(text: string, looks: readonly Folded[], blocked: BlockedWord): [number, number][] {
  const { steps, literal } = blocked;
  const places: [number, number][] = [];
  if (!steps) {
    for (let at = text.indexOf(literal); at >= 0; at = text.indexOf(literal, at + literal.length)) places.push([at, at + literal.length]);
    return places;
  }
  for (const folded of looks) {
    let follow: ReturnType<typeof follower> | null = null;
    let past = 0;
    for (const at of folded.starts) {
      if (at < past || (steps.first !== null && !steps.first.includes(folded.text[at] ?? ""))) continue;
      follow ??= follower(steps, folded.text);
      const words = follow(at);
      if (!words) continue;
      const last = words.at(-1)?.[1] ?? at;
      const start = folded.from[at] ?? 0;
      const end = folded.to[last - 1] ?? text.length;
      const innocent = !blocked.hasApostrophe && INNOCENT.has(wordAround(text, start, end));
      const acrossSentences = words.length > 1 && SENTENCE_ENDS.test(text.slice(start, end));
      if (innocent || acrossSentences || !words.every(([a, b]) => isTheWord(folded, a, b, blocked))) continue;
      places.push([start, end]);
      past = last;
    }
  }
  return places;
}

/** What to look for: a list of words, and the words and phrases that are fine even though one of them is in it ("Never catch"). */
export interface WordList {
  words: readonly string[];
  except?: readonly string[];
  /** Words that are ordinary ones as well. They count only beside one of `words`, in a phrase of `beside`, or said of somebody ("you …"). */
  unsure?: { words: readonly string[]; beside: readonly string[] };
  /** Words that are found with a `*` for one of the letters inside them too. */
  starred?: readonly string[];
}

/** One place in the text, [start, end) in code units. */
export type WordPlace = readonly [start: number, end: number];

/** A word said of somebody: "you …", "what a …", "he's such a little …". */
const SAID_OF_SOMEBODY =
  /(?:^|[^\p{L}\p{N}'’])(?:you|u|ur|your|you['’]?re|yer|(?:stupid|dumb|ugly|dirty|filthy|fat|gay|little|lil|bloody|damn|silly|pathetic|disgusting|nasty|worthless|total|absolute|complete|massive|such|these|those)|(?:is|was|be|being|like|what|such|am|i['’]?m|he['’]?s|she['’]?s|that['’]?s|you|u|ur|you['’]?re)\s+an?(?:\s+\p{L}{1,20})?)\s+$/iu;

/** Words of `starred` with a `*` for one letter: "d*rn". */
const WITH_A_STAR = /(?<![\p{L}\p{N}*])[\p{L}\p{N}]+\*[\p{L}\p{N}]+(?![\p{L}\p{N}*])/gu;
function starredPlaces(text: string, words: readonly string[]): [number, number][] {
  if (!text.includes("*")) return [];
  const isOne = (written: string, word: string): boolean => {
    const letters = [...word.replace(/\*/g, "")];
    const typed = [...written];
    const star = typed.indexOf("*");
    const last = word.endsWith("*") ? typed.length - letters.length : 0;
    const first = word.startsWith("*") ? typed.length - letters.length : 0;
    for (let at = 0; at <= Math.max(first, 0); at++) {
      const left = typed.length - letters.length - at;
      if (left < 0 || (left > 0 && left > last) || star <= at || star >= at + letters.length - 1) continue;
      if (letters.every((letter, i) => at + i === star || typed[at + i] === letter)) return true;
    }
    return false;
  };
  return [...text.matchAll(WITH_A_STAR)].flatMap((m): [number, number][] => {
    const written = [...m[0]].map((char) => (char === "*" ? char : plainLetter(char))).join("");
    return words.some((word) => isOne(written, word)) ? [[m.index, m.index + m[0].length]] : [];
  });
}

/** Where the words are, in order, joined where they touch. A place inside one of the exceptions does not count. */
export function findWords(text: string, list: WordList): WordPlace[] {
  if (text === "") return [];
  const looks = looksOf(text);
  const placesOf = (words: readonly string[]): [number, number][] =>
    words.flatMap((word) => {
      const blocked = blockedWord(word);
      return blocked ? find(text, looks, blocked) : [];
    });
  const inside = (places: readonly WordPlace[], [from, to]: WordPlace): boolean => places.some(([a, b]) => a <= from && b >= to);
  const sure = [...placesOf(list.words), ...starredPlaces(text, list.starred ?? [])];
  const unsure = placesOf(list.unsure?.words ?? []);
  if (sure.length + unsure.length === 0) return [];
  const fine = placesOf(list.except ?? []);
  const found = sure.filter((place) => !inside(fine, place));
  const doubtful = unsure.filter((place) => !inside(fine, place));
  if (found.length === 0 && doubtful.length > 0) {
    const beside = placesOf(list.unsure?.beside ?? []);
    found.push(...doubtful.filter((place) => inside(beside, place) || SAID_OF_SOMEBODY.test(text.slice(Math.max(0, place[0] - 60), place[0]))));
  } else found.push(...doubtful);
  return joinPlaces(found);
}

/** The places in order, those that overlap made one. */
function joinPlaces(places: readonly WordPlace[]): [number, number][] {
  const joined: [number, number][] = [];
  for (const [from, to] of [...places].sort((a, b) => a[0] - b[0])) {
    const last = joined.at(-1);
    if (last && from < last[1]) last[1] = Math.max(last[1], to);
    else joined.push([from, to]);
  }
  return joined;
}

/** How often a text is looked through again for words that taking or covering others has made. */
const MOST_ROUNDS = 5;

/** What goes over a covered word: always four, so its length does not give it away (O-23). */
export const COVER = "****";

/**
 * The text with each of the words covered. Looked at again afterwards, because covering one can leave
 * the letters of another together. The same text back when there is nothing to cover.
 */
export function coverWords(text: string, list: WordList): string {
  return coverParts([text], list)[0] ?? text;
}

/** "@somebody" in text. */
const MENTION = /@([\p{L}\p{N}_]{1,64})/gu;

/** The names mentioned in the text that have one of these words in them, each as a place. */
function mentionPlaces(text: string, names: WordList): WordPlace[] {
  if (!text.includes("@")) return [];
  return [...text.matchAll(MENTION)].filter((m) => findWords(m[1] ?? "", names).length > 0).map((m) => [m.index + 1, m.index + m[0].length]);
}

/**
 * The same for text that comes in pieces (a chat message is split around its emotes): a word that
 * lies across pieces is covered once, where it starts, and there are as many pieces as before. With
 * `names`, a mentioned name with one of those words in it is covered whole.
 */
export function coverParts(parts: readonly string[], list: WordList, names?: WordList): readonly string[] {
  let now = parts;
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const whole = now.join("");
    const places = joinPlaces([...(names ? mentionPlaces(whole, names) : []), ...findWords(whole, list)]);
    if (places.length === 0) return now;
    const pieces = [...now];
    // Last first, so the places before it still hold.
    for (const [from, to] of places.reverse()) {
      let at = whole.length;
      for (let i = pieces.length - 1; i >= 0; i--) {
        const length = (now[i] ?? "").length;
        at -= length;
        if (from >= at + length || to <= at) continue;
        const piece = pieces[i] ?? "";
        pieces[i] = `${piece.slice(0, Math.max(0, from - at))}${from >= at ? COVER : ""}${to < at + length ? piece.slice(to - at) : ""}`;
      }
    }
    now = pieces;
  }
  return now;
}

/** The whole word at a place, apostrophes included: "he'll". A few letters on each side are enough to know it is none of INNOCENT. */
function wordAround(text: string, start: number, end: number): string {
  const before = /[\p{L}'’]*$/u.exec(text.slice(Math.max(0, start - 10), start))?.[0] ?? "";
  const after = /^[\p{L}'’]*/u.exec(text.slice(end, end + 10))?.[0] ?? "";
  return `${before}${text.slice(start, end)}${after}`.replace(/’/g, "'").toLowerCase();
}

/**
 * The text without its blocked words: whole words, any case, any spacing between a phrase's words,
 * and Twitch's `*` wildcard at the start or end of a word ("darn*" also leaves out "darned").
 * Looked at again after each removal, because taking a word out can bring the letters of another
 * together. The same text back when there is nothing to leave out, and none of it when there are
 * words round words deeper than anybody writes by accident.
 */
export function withoutBlockedWords(text: string, blockedWords: readonly string[] | WordList): string {
  const list = "words" in blockedWords ? blockedWords : { words: blockedWords };
  let now = text;
  for (let round = 0; ; round++) {
    const places = findWords(now, list);
    if (places.length === 0) return now;
    if (round === MOST_ROUNDS) return "";
    // Last first, so the places before it still hold.
    for (const [from, to] of [...places].reverse()) {
      // The underscores that joined it to other words go with it.
      let start = from;
      let end = to;
      while (now[start - 1] === "_") start--;
      while (now[end] === "_") end++;
      now = `${now.slice(0, start)} ${now.slice(end)}`;
    }
  }
}
