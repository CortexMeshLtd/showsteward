/**
 * An animation as its editor has it (S-O87): its HTML and its CSS, with effects and sounds as tags in the HTML. The document
 * keeps the rest, its name, folder, length, when it leaves, samples and settings, which the editor's Settings tab changes.
 */
import { checkAnimationHtml, type AnimationDocument } from "./animation.js";
import { readAnimationTags } from "./animation-tags.js";
import { BUILT_IN_SOUNDS } from "./assets.js";
import type { HtmlAnimationFault, HtmlAnimationText } from "./theme-animations.js";

/** A video has none. */
export const animationText = (doc: AnimationDocument): HtmlAnimationText => (doc.kind === "html" ? { html: doc.html, css: doc.css } : { html: "", css: "" });

/** What is wrong with it, in the order of the lines, the HTML's first. Any error stops a save. */
export function animationFaults(text: HtmlAnimationText): HtmlAnimationFault[] {
  const faults = checkAnimationHtml(text).problems.map((p): HtmlAnimationFault => ({ part: p.where, line: p.line, text: p.text, level: p.severity }));
  const missing = readAnimationTags(text.html).sounds.flatMap(({ name }) => (name !== null && !BUILT_IN_SOUNDS.some((s) => s.id === name) ? [name] : []));
  for (const name of new Set(missing)) {
    const line = text.html.slice(0, Math.max(0, text.html.search(new RegExp(`name\\s*=\\s*["']?\\s*${name}\\b`)))).split("\n").length;
    faults.push({ part: "html", line, text: `ShowSteward has no sound called "${name}".`, level: "error" });
  }
  return faults.sort((a, b) => Number(a.part === "css") - Number(b.part === "css") || a.line - b.line);
}

/** Which of the two an entry in the library is. */
export const animationKindOf = (doc: AnimationDocument): AnimationDocument["kind"] => doc.kind;
