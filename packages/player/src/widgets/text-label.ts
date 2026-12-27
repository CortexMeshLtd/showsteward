/**
 * The text label widget, in two forms:
 *
 * - plain (the first built-in widget, for tests and the check page): text in a colour and size;
 * - card (O-07's "Tonight · Building the workshop"): a small label above the text on the
 *   overlay theme's card (card.ts), as the other info widgets are drawn.
 *
 * Props:
 *   text    the words, up to 1000 characters
 *   size    the text's size in canvas pixels, 4 to 1000; default 48 plain, 35 on a card
 *   color   plain only: a CSS colour, default white (a card takes the theme's colours)
 *   align   "left" (default), "center" or "right"
 *   card    true draws it on the theme's card; default false
 *   label   card only: the small line above, up to 60 characters, default none
 *   look    card only: "marquee" (default), "clean", "neon" or "cosy" (the Core sets the theme's)
 *
 * Every string goes in as text.
 */
import { fail, ok, type Result } from "@showsteward/protocol";
import { buildCard, CARD_LABEL_MAX, type Card } from "./card.js";
import { ownSize, parseLook, textProp, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface TextLabelProps {
  readonly text: string;
  readonly size: number;
  readonly color: string;
  readonly align: "left" | "center" | "right";
  readonly card: boolean;
  readonly label: string;
  readonly look: OverlayLook;
}

const ALIGNS = ["left", "center", "right"] as const;
/** Colour names, hex and rgb()/hsl() forms; no url() or other functions. */
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\))$/i;
/** A card's text size when none is given: the approved design's card text (1.8cqw of 1920). */
export const TEXT_CARD_SIZE = 35;

export function parseTextLabelProps(raw: RawProps): Result<TextLabelProps> {
  const card = raw.card ?? false;
  if (typeof card !== "boolean") return fail("card must be true or false");
  const text = raw.text ?? "";
  const size = raw.size ?? (card ? TEXT_CARD_SIZE : 48);
  const color = raw.color ?? "#ffffff";
  const align = raw.align ?? "left";
  if (typeof text !== "string" || text.length > 1000) return fail("text must be up to 1000 characters");
  if (typeof size !== "number" || !Number.isFinite(size) || size < 4 || size > 1000) return fail("size must be a number from 4 to 1000");
  if (typeof color !== "string" || color.length > 64 || !COLOR.test(color)) return fail("color is not a colour");
  if (!ALIGNS.includes(align as TextLabelProps["align"])) return fail('align must be "left", "center" or "right"');
  const label = textProp(raw, "label", CARD_LABEL_MAX);
  if (!label.ok) return label;
  const look = parseLook(raw);
  if (!look.ok) return look;
  return ok({ text, size, color, align: align as TextLabelProps["align"], card, label: label.value, look: look.value });
}

function mountTextLabel({ element }: WidgetContext, first: TextLabelProps) {
  const doc = element.ownerDocument;
  let parts: { card: Card; text: HTMLElement } | null = null;
  let words: HTMLElement | null = null;

  const plain = (p: TextLabelProps) => {
    element.classList.add("ss-text-label");
    // In an element of its own, as the box also holds the widget's own look, if it has one.
    if (!words) {
      words = doc.createElement("span");
      element.append(words);
    }
    words.textContent = p.text;
    element.style.setProperty("font-size", `${p.size}px`);
    element.style.setProperty("color", p.color);
    element.style.setProperty("text-align", p.align);
  };

  const carded = (p: TextLabelProps) => {
    if (!parts) {
      const card = buildCard(element, "text");
      const text = doc.createElement("div");
      text.className = "ss-text-card__text";
      card.body.append(text);
      parts = { card, text };
    }
    parts.card.show({ label: p.label, align: p.align, look: p.look });
    parts.text.textContent = p.text;
    element.style.setProperty("--ss-text-card-size", `${p.size}px`);
    // Decision 37: a text size of its own (S-O03) wins over an own theme's size percentage (player.css).
    ownSize(element, p.size !== TEXT_CARD_SIZE);
  };

  /** Switching between plain and card starts the box again. */
  const reset = () => {
    words?.remove();
    parts?.card.card.remove();
    element.classList.remove("ss-text-label", "ss-card-widget");
    for (const name of ["font-size", "color", "text-align", "--ss-text-card-size"]) element.style.removeProperty(name);
    delete element.dataset.look;
    delete element.dataset.align;
    ownSize(element, false);
    parts = null;
    words = null;
  };

  let wasCard = first.card;
  const show = (p: TextLabelProps) => {
    if (p.card !== wasCard) reset();
    wasCard = p.card;
    if (p.card) carded(p);
    else plain(p);
  };
  show(first);
  return { update: show };
}

export const textLabel: WidgetDefinition<TextLabelProps> = {
  type: "text-label",
  props: parseTextLabelProps,
  mount: mountTextLabel,
};
