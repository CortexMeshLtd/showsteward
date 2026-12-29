/**
 * Where a menu or pop-over goes, so that all of it is inside the window (decision 62, UX-004).
 * Pure, so it is tested alone (place.unit.test.ts); menu.tsx measures and applies it.
 *
 *   - Under its button, its right edge on the button's (align "right", the default) or its left
 *     edge on the button's (align "left").
 *   - Moved along so it never crosses the window's side, `margin` px in.
 *   - Above the button when it doesn't fit below and there is more room above.
 *   - Taller than the room on the side it opens: as tall as that room, and it scrolls inside.
 *   - With hardly any room either side (a very short window): over the button, as tall as the window.
 *
 * placeBeside is for the panels of the main window's bar (rail-panel.tsx): to the right of the bar, the top level with
 * the icon's, moved up as far as it takes to fit, never over the title bar.
 */

export interface AnchorBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface PlaceOptions {
  /** Which edge lines up with the button's. */
  align?: "left" | "right";
  /** Between the button and the menu. */
  gap?: number;
  /** Kept clear at every edge of the window. */
  margin?: number;
}

export interface FloatingPlace {
  left: number;
  top: number;
  /** The menu's own scroll starts past this. */
  maxHeight: number;
  maxWidth: number;
  /** It opens above the button. */
  above: boolean;
}

/** Below this much room on both sides, the menu goes over its button instead. */
export const TOO_LITTLE_ROOM = 120;

export function placeFloating(anchor: AnchorBox, size: Size, view: Size, options: PlaceOptions = {}): FloatingPlace {
  const { align = "right", gap = 4, margin = 8 } = options;
  const maxWidth = Math.max(0, view.width - 2 * margin);
  const width = Math.min(size.width, maxWidth);
  const wanted = align === "right" ? anchor.right - width : anchor.left;
  const left = Math.max(margin, Math.min(wanted, view.width - margin - width));

  const below = view.height - anchor.bottom - gap - margin;
  const above = anchor.top - gap - margin;
  if (Math.max(below, above) < TOO_LITTLE_ROOM) {
    const maxHeight = Math.max(0, view.height - 2 * margin);
    return { left, top: margin, maxHeight, maxWidth, above: false };
  }
  const up = size.height > below && above > below;
  const room = up ? above : below;
  const height = Math.min(size.height, room);
  return {
    left,
    top: up ? anchor.top - gap - height : anchor.bottom + gap,
    maxHeight: room,
    maxWidth,
    above: up,
  };
}

export interface BesidePlace {
  left: number;
  top: number;
  width: number;
  /** Its middle scrolls past this. */
  maxHeight: number;
}

/** `bar`: the bar's right edge, and its top, which is under the title bar. */
export function placeBeside(icon: AnchorBox, bar: { right: number; top: number }, size: Size, view: Size, margin = 8): BesidePlace {
  const left = bar.right + margin;
  const highest = bar.top + margin;
  const maxHeight = Math.max(0, view.height - highest - margin);
  const height = Math.min(size.height, maxHeight);
  return {
    left,
    top: Math.max(highest, Math.min(icon.top, view.height - margin - height)),
    width: Math.max(0, Math.min(size.width, view.width - left - margin)),
    maxHeight,
  };
}
