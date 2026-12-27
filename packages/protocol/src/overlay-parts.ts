/**
 * What a widget on the overlay is called where it is picked as a whole thing (decision record 48):
 * "Show or hide a widget" in the rule editor, hotkeys, deck buttons and the plugins. Everything in any
 * layout, once each: a widget copied from one layout to another keeps its id, so it is one thing.
 * Shared by the Core (the Remote API's choices) and the windows, so every list says the same.
 */
import type { PlayerWidget } from "./overlay-player.js";
import { widgetTypeOf } from "./widget-types.js";

/** The effects' own stage (command animations and reward effects), apart from the alerts'. */
export const isEffects = (w: Pick<PlayerWidget, "type" | "props">): boolean => w.type === "animation-stage" && w.props.lane === "effects";

const text = (value: unknown, max = 28): string | null => {
  if (typeof value !== "string" || !value.trim()) return null;
  const t = value.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/**
 * What the Copy dialog and the rule editor call a widget: "Alerts", "Chat", "Goal: Nether fund", "Text: Back
 * soon". The layout editor itself uses widgetNames (overlays-format.ts), the widget picker's names, so two
 * images read "Image" and "Image (2)" in both places (UX-072).
 */
export function widgetLabel(w: PlayerWidget): string {
  switch (w.type) {
    case "animation-stage":
      return isEffects(w) ? "Command animations and reward effects" : "Alerts";
    case "goal": {
      const name = text(w.props.label);
      // A new goal bar is called "Goal" until it is named.
      return name && name !== "Goal" ? `Goal: ${name}` : "Goal bar";
    }
    case "counter": {
      const name = text(w.props.label) ?? text(w.props.counter);
      return name ? `Counter: ${name}` : "Counter";
    }
    case "text-label": {
      const words = text(w.props.text);
      return words ? `Text: ${words}` : "Text label";
    }
    default:
      return widgetTypeOf(w.type)?.name ?? w.type;
  }
}

export interface OverlayPart {
  id: string;
  label: string;
  /** The layouts that have it. */
  layouts: readonly string[];
  /** The alerts' own place: while it is hidden, alerts that come are skipped. */
  alerts: boolean;
}
export interface OverlayParts {
  layouts: readonly { id: string; name: string }[];
  parts: readonly OverlayPart[];
}

/** Everything in any layout, once each, named so two alike can be told apart, in name order. */
export function overlayParts(layouts: readonly { id: string; name: string; widgets: readonly PlayerWidget[] }[]): OverlayParts {
  const parts = new Map<string, { id: string; name: string; layouts: string[]; alerts: boolean }>();
  for (const layout of layouts)
    for (const w of layout.widgets) {
      const known = parts.get(w.id);
      if (known) known.layouts.push(layout.id);
      else
        parts.set(w.id, {
          id: w.id,
          name: isEffects(w) ? "Effects" : widgetLabel(w),
          layouts: [layout.id],
          alerts: w.type === "animation-stage" && !isEffects(w),
        });
    }
  const all = [...parts.values()];
  const nameOf = (id: string): string => layouts.find((l) => l.id === id)?.name ?? "";
  return {
    layouts: layouts.map(({ id, name }) => ({ id, name })),
    parts: all
      .map(({ name, ...p }): OverlayPart => {
        const twins = all.filter((o) => o.name === name);
        // Two called the same: say which layouts each is in, and number the ones that still look alike.
        const where = p.layouts.map(nameOf).join(", ");
        const alike = twins.filter((o) => o.layouts.map(nameOf).join(", ") === where);
        const nth = alike.length > 1 ? ` ${alike.findIndex((o) => o.id === p.id) + 1}` : "";
        return { ...p, label: twins.length > 1 ? `${name}${nth} (${where})` : name };
      })
      .sort((a, b) => a.label.localeCompare(b.label, "en-GB", { numeric: true })),
  };
}
