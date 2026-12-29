/**
 * What a base animation is written as (decision 92): its HTML and CSS, as a streamer would write one, and the few things
 * beside them. Its name, length, words' variables and the rest are the protocol's catalogue (BUILT_IN_ANIMATIONS).
 *
 * How they are written, for anybody who opens one to learn from:
 * - The stage is 1920 x 1080. The CSS's animations count from the start, or, in a rule for `.going-out`, from when it leaves.
 * - `{user}` and the rest are filled in. An element with `data-line` holds a line an alert or a command can change;
 *   `data-hide-blank` takes it away while it is empty; `data-fit` makes its words smaller until they fit;
 *   `data-keep-width` keeps it as wide as it was while its words count down.
 * - `--ss-accent`, `--ss-accent-2`, `--ss-card-text` and `--ss-card` are the theme's colours.
 */
import {
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  animationDocumentSchema,
  builtInAnimation,
  type AnimationDocument,
  type AnimationDocumentInput,
  type BuiltInAnimation,
  type HtmlAnimation,
} from "@showsteward/protocol";
import { madeHere } from "../animation/library.js";
import { tidyCss, tidyHtml } from "./tidy.js";

export { css, html } from "../themes/theme-html.js";

export interface BaseAnimation {
  readonly html: string;
  readonly css: string;
  /** When it is in, ms. */
  readonly comesInMs?: number;
  /** When it leaves, ms, where it can stay for longer. */
  readonly leavesAt?: number;
  /** Where its words are, for one an alert can have: a streamer's own HTML for alerts goes there. */
  readonly card?: NonNullable<Extract<AnimationDocumentInput, { kind: "html" }>["card"]>;
  /** What it is shown with until it is played. */
  readonly samples?: Readonly<Record<string, string>>;
}

/** The catalogue entry for a built-in document. */
export function entryFor(id: string): BuiltInAnimation {
  const entry = builtInAnimation(id);
  if (!entry) throw new Error(`The animation catalogue has no entry "${id}".`);
  return entry;
}

type Written = Pick<HtmlAnimation, "html" | "css"> &
  Partial<Pick<HtmlAnimation, "fills" | "lines" | "comesInMs">> &
  Pick<BaseAnimation, "card" | "leavesAt" | "samples">;

/** A whole document for a catalogue entry, checked against the schema. */
export function builtInDocument(entry: BuiltInAnimation, { samples = {}, leavesAt, html: page, css: sheet, ...written }: Written): AnimationDocument {
  if (entry.lengthAdjustable !== (leavesAt !== undefined))
    throw new Error(`"${entry.id}": the catalogue and the animation don't agree on whether it can stay for a set time.`);
  return madeHere(
    animationDocumentSchema.parse({
      format: ANIMATION_FORMAT,
      version: ANIMATION_VERSION,
      id: entry.id,
      name: entry.name,
      group: entry.group,
      ...(entry.set ? { set: entry.set } : {}),
      footprint: entry.footprint,
      stage: { width: 1920, height: 1080 },
      durationMs: entry.durationMs,
      reduceFlashing: true,
      untilHidden: entry.untilHidden ?? false,
      samples,
      credit: { madeBy: "ShowSteward", licence: "no-credit", note: "Made for ShowSteward from HTML, CSS and particles. No third-party files." },
      kind: "html",
      leavesAt: leavesAt ?? null,
      html: tidyHtml(page),
      css: tidyCss(sheet),
      ...written,
    }),
  );
}

export const baseDocuments = (all: Readonly<Record<string, BaseAnimation>>): AnimationDocument[] =>
  Object.entries(all).map(([id, base]) => builtInDocument(entryFor(id), base));
