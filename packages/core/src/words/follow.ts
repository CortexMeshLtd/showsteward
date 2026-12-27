/**
 * Following a blocked word through a text, letter by letter (what counts as one is at the top of match.ts).
 *
 * By hand and not as a regular expression: a streamer may block any word and a viewer may send any
 * text, and for some pairs of the two (one letter three times in a row, a few `*`, a phrase in signs)
 * an expression tries the same thing again and again, for minutes. Here a step that led nowhere from
 * a place in the text is not taken from there again, so the work is never more than the steps of the
 * word times the length of the text.
 */

/** Digits and symbols written for a letter: what else each letter may look like. */
const WRITTEN_AS: Readonly<Record<string, string>> = {
  a: "4@",
  b: "8",
  e: "3€",
  g: "96",
  i: "1!|",
  l: "1!|£",
  o: "0",
  s: "5$",
  t: "7+",
  y: "¥",
};
export const SYMBOLS = "@$!|+€£¥";
/** Where the voice starts a new word inside a run of letters and digits (text.ts splitNames). */
export const JOIN = "\u0001";
/** What folded text has between letters: JOIN, a space for any white space, _ as it is, and a full stop for everything else. */
const GAPS = `${JOIN} _.`;

const isGap = (char: string): boolean => GAPS.includes(char);
const isGapOrSymbol = (char: string): boolean => GAPS.includes(char) || SYMBOLS.includes(char);
/** The text has no letter or digit there: a gap, a symbol, or its end. */
const noLetterAt = (text: string, at: number): boolean => at >= text.length || isGapOrSymbol(text[at] ?? "");

type Step =
  /** A letter, or what is written for it. `gaps`: there may be some before it. `held`: the step to go on with when the letter is held instead. */
  | { do: "letter"; letter: string; also: string; gaps: boolean; held: number | null }
  /** Twitch's `*`: the rest of the word, as the voice says it (darn* takes darned whole, and only darn out of darn_good). */
  | { do: "rest" }
  /** The same word over and over without a gap (darndarn). */
  | { do: "again"; from: number }
  | { do: "end"; word: number }
  /** From one word of a phrase to the next. */
  | { do: "between" }
  | { do: "start"; word: number };

export interface WordSteps {
  steps: readonly Step[];
  /** How many words the phrase has. */
  words: number;
  /** The characters it can start with; null for any. */
  first: string | null;
}

/** The letters of a word (or the part of one beside a `*`), as steps. */
function addLetters(steps: Step[], letters: string): void {
  const start = steps.length;
  for (const run of letters.match(/(.)\1*/gsu) ?? []) {
    const all = [...run];
    const letter = all[0] ?? "";
    // Held three times or more is the same letter, however many the word has.
    const held = /\p{L}/u.test(letter) ? steps.length + all.length : null;
    for (const i of all.keys()) steps.push({ do: "letter", letter, also: WRITTEN_AS[letter] ?? "", gaps: steps.length > start, held: i === 0 ? held : null });
  }
}

/** The steps of a word or phrase: for each of its words, the parts between its `*`, folded. Null when there are no letters in it. */
export function stepsOf(phrase: readonly (readonly string[])[]): WordSteps | null {
  const steps: Step[] = [];
  let words = 0;
  for (const parts of phrase) {
    if (parts.every((letters) => letters === "")) continue;
    if (words > 0) steps.push({ do: "between" }, { do: "start", word: words });
    const from = steps.length;
    for (const [i, letters] of parts.entries()) {
      if (i > 0) steps.push({ do: "rest" });
      addLetters(steps, letters);
    }
    // Short ones over and over make real words (dodo).
    if (parts.length === 1 && (parts[0] ?? "").length >= 4) steps.push({ do: "again", from });
    steps.push({ do: "end", word: words });
    words++;
  }
  const [first] = steps;
  if (!first) return null;
  return { steps, words, first: first.do === "letter" ? `${first.letter[0] ?? ""}${first.also}` : null };
}

/** Where a blocked word can start in folded text: wherever a letter, digit or symbol does not follow a letter or digit. */
export function startsIn(text: string): number[] {
  const starts: number[] = [];
  for (let at = 0; at < text.length; at++) if (!isGap(text[at] ?? "") && (at === 0 || isGapOrSymbol(text[at - 1] ?? ""))) starts.push(at);
  return starts;
}

/** Where each word of a phrase is in the folded text, [start, end). */
export type Followed = readonly (readonly [start: number, end: number])[];

/** For each step at each place: the last search that took it, and the step it came from. Kept, as hundreds of words are looked for in each message. */
let taken = new Int32Array(0);
let cameFrom = new Int32Array(0);
let searches = 0;

/** Looks for one word in one text. Asked about each start in turn, as what led nowhere for one start does for the next. */
export function follower({ steps, words }: WordSteps, text: string): (start: number) => Followed | null {
  const places = text.length + 1;
  if (taken.length < steps.length * places) {
    taken = new Int32Array(steps.length * places);
    cameFrom = new Int32Array(steps.length * places);
    searches = 0;
  }
  if (searches === 2 ** 31 - 1) {
    taken.fill(0);
    searches = 0;
  }
  const search = ++searches;
  const from = new Array<number>(words).fill(0);
  const to = new Array<number>(words).fill(0);
  /** Where the run of one letter that was last looked at starts and ends. */
  let run = { letter: "", from: 0, to: 0 };
  const endOfRun = (letter: string, at: number): number => {
    if (letter !== run.letter || at < run.from || at >= run.to || (at - run.from) % letter.length !== 0) {
      let end = at;
      while (text.startsWith(letter, end)) end += letter.length;
      run = { letter, from: at, to: end };
    }
    return run.to;
  };

  /** Still to be tried, the last one first. Each is a step and its place in one number, then the one it came from. */
  const waiting: number[] = [];
  return (start) => {
    from[0] = start;
    waiting.push(start, -1);
    while (waiting.length > 0) {
      const before = waiting.pop() ?? -1;
      const now = waiting.pop() ?? 0;
      if (taken[now] === search) continue;
      taken[now] = search;
      cameFrom[now] = before;
      const at = now % places;
      const index = (now - at) / places;
      const step = steps[index];
      if (!step) continue;
      const go = (next: number, place: number): void => void waiting.push(next * places + place, now);
      switch (step.do) {
        case "letter": {
          let place = at;
          if (step.gaps) while (place < text.length && isGap(text[place] ?? "")) place++;
          if (text.startsWith(step.letter, place)) {
            const end = step.held === null ? place : endOfRun(step.letter, place);
            if (step.held !== null && end - place >= 3 * step.letter.length) go(step.held, end);
            go(index + 1, place + step.letter.length);
          } else if (place < text.length && step.also.includes(text[place] ?? "")) go(index + 1, place + 1);
          break;
        }
        case "rest":
          go(index + 1, at);
          if (!noLetterAt(text, at)) go(index, at + 1);
          break;
        case "again":
          go(index + 1, at);
          go(step.from, at);
          break;
        case "end":
          if (!noLetterAt(text, at)) break;
          to[step.word] = at;
          if (step.word < words - 1) {
            go(index + 1, at);
            break;
          }
          // These did lead somewhere, so another start may come this way.
          for (let passed = now; passed >= 0; passed = cameFrom[passed] ?? -1) taken[passed] = 0;
          waiting.length = 0;
          return from.map((place, word) => [place, to[word] ?? place] as const);
        case "between":
          if (at >= text.length || !noLetterAt(text, at)) break;
          go(index + 1, at + 1);
          go(index, at + 1);
          break;
        case "start":
          from[step.word] = at;
          go(index + 1, at);
          break;
      }
    }
    return null;
  };
}
