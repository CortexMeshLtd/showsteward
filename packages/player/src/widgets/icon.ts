/**
 * A small stroked icon for widgets that draw one before a row (the event list, Top of the stream):
 * the approved mock-ups' own drawings (animation/icons.ts), by name. Only these shapes can be drawn.
 */
import type { TextIcon } from "@showsteward/protocol";
import { ICON_PATHS, ICON_STROKE, ICON_VIEWBOX } from "../animation/icons.js";

const SVG = "http://www.w3.org/2000/svg";

export function buildIcon(doc: Document, icon: TextIcon, className: string): Element {
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("viewBox", ICON_VIEWBOX);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("stroke-width", String(ICON_STROKE));
  const path = doc.createElementNS(SVG, "path");
  path.setAttribute("d", ICON_PATHS[icon]);
  svg.append(path);
  return svg;
}

/**
 * The approved design system's marks (packages/ui icons): check and lock for the poll, prediction and
 * hype train cards, the note and record that stand in for a cover on the now-playing card, and the
 * cross for those caught in a heist (O-28).
 */
const MARKS = {
  check: "m5 12.5 4.5 4.5L19 7.5",
  lock: "M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3",
  music: "M9 18V5l11-2v13M4 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M15 16a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  disc: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M9.5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  x: "M6 6l12 12M18 6 6 18",
} as const;

export function buildMark(doc: Document, mark: keyof typeof MARKS, className: string): Element {
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("viewBox", ICON_VIEWBOX);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("stroke-width", mark === "music" || mark === "disc" ? String(ICON_STROKE) : "2.2");
  const path = doc.createElementNS(SVG, "path");
  path.setAttribute("d", MARKS[mark]);
  svg.append(path);
  return svg;
}
