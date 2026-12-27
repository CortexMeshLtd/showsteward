/**
 * The small card the info widgets share (O-07: image, countdown, goal bar, latest follower and
 * latest donation): a label in small capitals above the content, on the look's card (player.css,
 * `.ss-card`). The card sits in the widget's box at its `align`, with room left round it for the
 * look's glow, which the box would otherwise clip.
 *
 * Every string goes in as text.
 */
import { fail, ok, type Result } from "@showsteward/protocol";
import { applyLook, parseLook, textProp, type OverlayLook } from "./look.js";
import type { RawProps } from "./types.js";

export const CARD_ALIGNS = ["left", "center", "right"] as const;
export type CardAlign = (typeof CARD_ALIGNS)[number];

/** Label text: short, as the cards in the approved design ("Nether trip in", "Latest follower"). */
export const CARD_LABEL_MAX = 60;

export interface CardProps {
  readonly label: string;
  readonly align: CardAlign;
  readonly look: OverlayLook;
}

/** The props every card widget has: label (with this default), align and look. */
export function parseCardProps(raw: RawProps, defaults: { label: string; align: CardAlign }): Result<CardProps> {
  const label = textProp(raw, "label", CARD_LABEL_MAX, defaults.label);
  if (!label.ok) return label;
  const align = raw.align ?? defaults.align;
  if (!CARD_ALIGNS.includes(align as CardAlign)) return fail('align must be "left", "center" or "right"');
  const look = parseLook(raw);
  if (!look.ok) return look;
  return ok({ label: label.value, align: align as CardAlign, look: look.value });
}

export interface Card {
  readonly card: HTMLElement;
  readonly label: HTMLElement;
  /** Where the widget puts its own content, below the label. */
  readonly body: HTMLElement;
  /** Applies the shared props: look, align and the label text (hidden when empty). */
  show(props: CardProps): void;
}

/** Builds the card in the widget's container, with `kind` as its modifier class (ss-card--goal). */
export function buildCard(root: HTMLElement, kind: string): Card {
  const doc = root.ownerDocument;
  root.classList.add("ss-card-widget");
  const card = doc.createElement("div");
  card.className = `ss-card ss-card--${kind}`;
  const label = doc.createElement("div");
  label.className = "ss-card__label";
  const body = doc.createElement("div");
  body.className = "ss-card__body";
  card.append(label, body);
  root.append(card);
  return {
    card,
    label,
    body,
    show(props) {
      applyLook(root, props.look);
      root.dataset.align = props.align;
      label.textContent = props.label;
      label.hidden = props.label === "";
    },
  };
}
