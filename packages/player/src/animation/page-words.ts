/**
 * An animation's words on its page: what its HTML says is taken out and put back as values, so an alert's or a command's own
 * words can stand in the same place, and a viewer's name is only ever text.
 *
 * - An element with `data-line="main"` has that line in it, `{main}`.
 * - "{count|a sub|# subs}" is a value of its own, worked out from `count`.
 * - One with `data-hide-blank` isn't there while all its values are empty, or it has no words.
 */
import { ANIMATION_LIMITS, isAnimationLine, oneLine, type AnimationLine } from "@showsteward/protocol";
import { fillText, isBlank, type Variables } from "./text.js";

type Lines = Readonly<Partial<Record<AnimationLine, string>>>;
const COUNTED = /\{[A-Za-z0-9_]{1,32}\|[^{}|]*\|[^{}|]*\}/g;

/** What has no words of its own. */
const PIECES = "img, video, ss-effect, ss-sound";
/** Whether any of the words in it come before this. */
function textBefore(element: Element, piece: Element): boolean {
  const range = element.ownerDocument.createRange();
  range.setStart(element, 0);
  range.setEndBefore(piece);
  return range.toString().trim() !== "";
}

export interface PageWords {
  /** Called with the HTML before it is on the page. */
  prepare(content: DocumentFragment): void;
  /** Every value its page can ask for. `said`: new words for its lines. */
  texts(variables: Variables, said: Lines): Record<string, string>;
  /** Shows and hides what has no words. True when that changed anything. */
  settle(variables: Variables, said: Lines): boolean;
}

/** `given`: the lines its document has, which its HTML only names. */
export function createPageWords(given: Lines): PageWords {
  let lines: Lines = given;
  let counted: string[] = [];
  let hides: { readonly element: HTMLElement; readonly words: string }[] = [];
  const now = (said: Lines): Lines => ({ ...lines, ...said });
  const withLines = (words: string, said: Lines): string => words.replace(/\{(title|main|second)\}/g, (_, name: AnimationLine) => now(said)[name] ?? "");

  return {
    prepare(content) {
      const own: Partial<Record<AnimationLine, string>> = { ...given };
      counted = [];
      const doc = content.ownerDocument;
      for (const element of content.querySelectorAll<HTMLElement>("[data-line]")) {
        const name = element.dataset.line?.trim() ?? "";
        if (!isAnimationLine(name)) continue;
        own[name] = (element.textContent ?? "").replace(/\s+/g, " ").trim();
        // Only its words are swapped: a picture, an effect or a sound among them stays, before or after them.
        const pieces = [...element.querySelectorAll(PIECES)];
        const first = pieces.findIndex((piece) => textBefore(element, piece));
        const after = first < 0 ? [] : pieces.slice(first);
        element.textContent = `{${name}}`;
        element.prepend(...pieces.slice(0, pieces.length - after.length));
        element.append(...after);
      }
      lines = own;
      hides = [...content.querySelectorAll<HTMLElement>("[data-hide-blank]")].map((element) => ({ element, words: element.textContent ?? "" }));
      const walk = doc.createTreeWalker(content, 4 /* text */);
      for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null)
        if (node.data.includes("|")) node.data = node.data.replace(COUNTED, (token) => `{ss-w-${counted.push(token)}}`);
    },
    texts(variables, said) {
      const texts: Record<string, string> = {};
      for (const [name, value] of Object.entries(variables)) texts[name] = oneLine(value).slice(0, ANIMATION_LIMITS.maxVariableLength);
      counted.forEach((token, i) => (texts[`ss-w-${i + 1}`] = fillText(token, variables)));
      for (const [name, words] of Object.entries(now(said))) texts[name] = fillText(words, variables);
      return texts;
    },
    settle(variables, said) {
      let changed = false;
      for (const { element, words } of hides) {
        const all = withLines(words, said);
        const blank = isBlank(all, variables) || fillText(all, variables).trim() === "";
        if (element.hasAttribute("data-blank") === blank) continue;
        element.toggleAttribute("data-blank", blank);
        changed = true;
      }
      return changed;
    },
  };
}
