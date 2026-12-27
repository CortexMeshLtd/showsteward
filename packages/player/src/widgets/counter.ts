/**
 * The counter widget (roadmap 6a.14): a named count such as deaths, as a small card with the label
 * above the number, in the same look as the alert card and chat lines.
 *
 * The Core puts the counter's `label` and `value` into this widget's props when it publishes the
 * state (packages/core/src/counters/overlay.ts), so a page that loads or reconnects shows the
 * right number at once. A change arrives as new props: the number is set straight away and gets a
 * short "bump" (a CSS animation; none of it waits for an animation frame, so a page that gets no
 * frames still shows the new number). Without a value (the counter was removed) the widget shows
 * nothing.
 *
 * Props:
 *   counter    the counter's id (the Core's; not shown)
 *   label      text shown above the number, up to 40 characters, may be empty (from the Core):
 *              empty shows the number only (O-08 "Number only")
 *   value      a whole number (from the Core); absent shows nothing
 *   align      where the card sits across its box: "left", "center" or "right", default "center"
 *   valign     where the card sits down its box: "top", "middle" or "bottom", default "middle"
 *              (the Core sets both from S-28's "Where", so a card at top right hugs that corner)
 *   textAlign  how the label and number line up in the card (S-28 "Line up"), default "center"
 *   fontSize   the number's size in canvas pixels, 24 to 300, default 96
 *   look       the overlay theme's look (O-08): "marquee" (the default), "clean", "neon" or "cosy"
 *
 * All text is set with textContent. Looks come from player.css (--ss-counter-*, [data-look]).
 */
import { fail, ok, type Result } from "@showsteward/protocol";
import { applyLook, ownSize, parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface CounterProps {
  readonly label: string;
  readonly value: number | null;
  readonly align: "left" | "center" | "right";
  readonly valign: "top" | "middle" | "bottom";
  readonly textAlign: "left" | "center" | "right";
  readonly fontSize: number;
  readonly look: OverlayLook;
}

/** Matches the Core's COUNTER_LIMITS. */
export const COUNTER_WIDGET_LIMITS = { label: 40, maxValue: 999_999_999, minValue: -999_999_999 } as const;
/** How long the bump runs; the CSS animation is the same length. */
export const COUNTER_BUMP_MS = 450;

const ALIGNS = ["left", "center", "right"] as const;
const VALIGNS = ["top", "middle", "bottom"] as const;

export function parseCounterProps(raw: RawProps): Result<CounterProps> {
  const { label = "", value, align = "center", valign = "middle", textAlign = "center", fontSize = 96 } = raw;
  if (typeof label !== "string" || label.length > COUNTER_WIDGET_LIMITS.label) return fail(`label must be up to ${COUNTER_WIDGET_LIMITS.label} characters`);
  if (value !== undefined && value !== null) {
    const { minValue, maxValue } = COUNTER_WIDGET_LIMITS;
    if (typeof value !== "number" || !Number.isInteger(value) || value < minValue || value > maxValue) return fail("value must be a whole number");
  }
  if (!ALIGNS.includes(align as CounterProps["align"])) return fail('align must be "left", "center" or "right"');
  if (!VALIGNS.includes(valign as CounterProps["valign"])) return fail('valign must be "top", "middle" or "bottom"');
  if (!ALIGNS.includes(textAlign as CounterProps["textAlign"])) return fail('textAlign must be "left", "center" or "right"');
  if (typeof fontSize !== "number" || !Number.isInteger(fontSize) || fontSize < 24 || fontSize > 300)
    return fail("fontSize must be a whole number from 24 to 300");
  const look = parseLook(raw);
  if (!look.ok) return look;
  return ok({
    label,
    value: typeof value === "number" ? value : null,
    align: align as CounterProps["align"],
    valign: valign as CounterProps["valign"],
    textAlign: textAlign as CounterProps["textAlign"],
    fontSize,
    look: look.value,
  });
}

const format = (n: number): string => n.toLocaleString("en-GB");

function mountCounter(ctx: WidgetContext, first: CounterProps) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-counter");
  const card = doc.createElement("div");
  card.className = "ss-counter__card";
  const label = doc.createElement("div");
  label.className = "ss-counter__label";
  const value = doc.createElement("div");
  value.className = "ss-counter__value";
  card.append(label, value);
  root.append(card);

  let shown: number | null = null;
  let flip = false;
  let stopBump: (() => void) | null = null;

  const bump = (direction: "up" | "down") => {
    stopBump?.();
    // Two names for the same animation, in turn, so a bump during a bump starts again from the top.
    flip = !flip;
    value.dataset.bump = flip ? "a" : "b";
    value.dataset.direction = direction;
    stopBump = ctx.later(() => {
      stopBump = null;
      delete value.dataset.bump;
      delete value.dataset.direction;
    }, COUNTER_BUMP_MS);
  };

  const show = (p: CounterProps) => {
    applyLook(root, p.look);
    root.dataset.align = p.align;
    root.dataset.valign = p.valign;
    root.dataset.textAlign = p.textAlign;
    root.dataset.look = p.look;
    root.style.setProperty("--ss-counter-value-size", `${p.fontSize}px`);
    // Decision 37: a text size of its own (S-O03) wins over an own theme's size percentage (player.css).
    ownSize(root, p.fontSize !== 96);
    label.textContent = p.label;
    label.hidden = p.label === "";
    card.hidden = p.value === null;
    value.textContent = p.value === null ? "" : format(p.value);
    if (p.value !== null && shown !== null && p.value !== shown) bump(p.value > shown ? "up" : "down");
    shown = p.value;
  };

  show(first);
  return {
    update: show,
    unmount() {
      stopBump?.();
    },
  };
}

export const counter: WidgetDefinition<CounterProps> = {
  type: "counter",
  props: parseCounterProps,
  mount: mountCounter,
};
