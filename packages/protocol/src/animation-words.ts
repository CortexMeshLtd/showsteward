/**
 * The words in an animation's HTML: the lines an alert or a command can give new ones to, and the values they use. Read from
 * the text, so the Core and the windows can ask without drawing it.
 */
import { animationTextVariables, ANIMATION_LINES, type AnimationDocument, type AnimationLine } from "./animation.js";
import { readHtml } from "./look-check/html-tokens.js";
import { LOOK_VOID_ELEMENTS } from "./widget-look-rules.js";

export interface AnimationWords {
  /** Each line it shows, with the words it comes with. */
  readonly lines: Readonly<Partial<Record<AnimationLine, string>>>;
  /** Every value its words use, in order of first use. */
  readonly variables: readonly string[];
  /** It has a card, which a streamer's own HTML for alerts can take the place of. */
  readonly hasCard: boolean;
}

export const isAnimationLine = (name: string): name is AnimationLine => (ANIMATION_LINES as readonly string[]).includes(name);
const kept = new WeakMap<AnimationDocument, AnimationWords>();

function read(doc: AnimationDocument): AnimationWords {
  if (doc.kind !== "html") return { lines: {}, variables: [], hasCard: false };
  const lines: Partial<Record<AnimationLine, string>> = {};
  const names: string[] = [];
  let hasCard = doc.fills === "card";
  /** The elements open now; `line`: the one whose words these are. */
  const open: { readonly name: string; readonly line: AnimationLine | null }[] = [];
  const find = (text: string): void => {
    for (const name of animationTextVariables(text)) {
      if (!isAnimationLine(name)) names.push(name);
      else lines[name] ??= doc.lines[name] ?? "";
    }
  };
  for (const token of readHtml(doc.html)) {
    if (token.kind === "open") {
      if (token.attributes.some((a) => a.name === "data-card") && doc.card) hasCard = true;
      if (token.closed || LOOK_VOID_ELEMENTS.has(token.name)) continue;
      const said = token.attributes.find((a) => a.name === "data-line")?.value.trim() ?? "";
      const line = isAnimationLine(said) ? said : null;
      if (line) lines[line] = "";
      open.push({ name: token.name, line });
    } else if (token.kind === "close") {
      const at = open.findLastIndex((e) => e.name === token.name);
      if (at >= 0) open.length = at;
    } else if (token.kind === "text") {
      const line = open.findLast((e) => e.line !== null)?.line;
      if (line) lines[line] += token.text;
      else find(token.text);
    }
  }
  for (const name of ANIMATION_LINES) if (lines[name] !== undefined) lines[name] = lines[name].replace(/\s+/g, " ").trim();
  // An alert's own order: its line, its big line, what is under it.
  for (const name of ["main", "title", "second"] as const) names.push(...animationTextVariables(lines[name] ?? ""));
  return { lines, variables: [...new Set(names)], hasCard };
}

export function animationWords(doc: AnimationDocument): AnimationWords {
  let words = kept.get(doc);
  if (!words) kept.set(doc, (words = read(doc)));
  return words;
}
