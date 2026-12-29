import { describe, expect, it } from "vitest";
import { wordsCut, type WordsPage } from "./words-cut.js";

type Style = ReturnType<WordsPage["styleOf"]>;
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });
const PLAIN: Style = { display: "block", visibility: "visible", opacity: "1", position: "static", overflowX: "visible", overflowY: "visible" };
const CLIPS: Partial<Style> = { overflowX: "hidden", overflowY: "hidden" };

interface Round {
  readonly style?: Partial<Style>;
  readonly box?: ReturnType<typeof rect>;
  readonly name?: string;
}
const styles = new Map<unknown, Style>();
/** Words on one line, in boxes from the nearest one out. */
function place(data: string, line: ReturnType<typeof rect>, ...round: Round[]) {
  const parentElement = round.reduceRight<unknown>((parent, { style, box = rect(0, 0, 400, 100), name }) => {
    const element = { parentElement: parent, classList: { contains: (c: string) => c === name }, getBoundingClientRect: () => box };
    styles.set(element, { ...PLAIN, ...style });
    return element;
  }, null);
  return { name: "user", node: { data, line, parentElement } as unknown as Text };
}
const cut = (...words: ReturnType<typeof place>[]): boolean =>
  wordsCut(words, { styleOf: (e) => styles.get(e)!, linesOf: (node) => [(node as unknown as { line: ReturnType<typeof rect> }).line] });
const cutBy = (line: ReturnType<typeof rect>, ...round: Round[]): boolean => cut(place("TheLegendaryMiner", line, ...round));

describe("words that something round them cuts", () => {
  const LONG = rect(10, 10, 600, 40);
  it("sees a line that goes past a box that hides it, whichever of those round it that is", () => {
    expect(cutBy(LONG, { style: CLIPS })).toBe(true);
    expect(cutBy(LONG, {}, { style: CLIPS })).toBe(true);
    expect(cutBy(rect(10, 80, 200, 40), { style: CLIPS })).toBe(true);
    expect(cutBy(LONG, {}, {})).toBe(false);
    expect(cutBy(rect(10, 10, 380, 40), { style: CLIPS })).toBe(false);
    // Only the way it hides them.
    expect(cutBy(LONG, { style: { overflowY: "clip" } })).toBe(false);
  });

  it("allows for letters whose own box is taller or wider than what is drawn", () => {
    expect(cutBy(rect(0, -8, 404, 112), { style: CLIPS })).toBe(false);
  });

  it("leaves out words that aren't there, words that scroll by, and boxes that don't hold them", () => {
    expect(cutBy(LONG, { style: { ...CLIPS, opacity: "0" } })).toBe(false);
    expect(cutBy(LONG, {}, { style: { ...CLIPS, display: "none" } })).toBe(false);
    expect(cutBy(LONG, { style: CLIPS, name: "ss-scrolls" })).toBe(false);
    expect(cutBy(LONG, { style: { position: "absolute" } }, { style: CLIPS })).toBe(false);
    expect(cutBy(LONG, { style: { position: "absolute" } }, { style: { ...CLIPS, position: "relative" } })).toBe(true);
  });

  it("loses nothing where the same words are said in full in another place", () => {
    const short = place("Thank you all", LONG, { style: CLIPS });
    expect(cut(short, place("Thank you all", rect(10, 10, 300, 40), { style: CLIPS }))).toBe(false);
    expect(cut(short, place("Thank you", rect(10, 10, 300, 40), { style: CLIPS }))).toBe(true);
  });
});
