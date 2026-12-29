/**
 * The canvas particles are drawn on inside a closed frame (closed-page.ts). A browser draws no <canvas> in a page that may run
 * no script, so there each piece is a <path> of a drawing instead. It has the few parts of a canvas that particles.ts uses.
 */
import type { Canvas2D } from "./particles.js";

const SVG = "http://www.w3.org/2000/svg";
const n = (value: number): string => String(Math.round(value * 10) / 10);

interface Turn {
  readonly x: number;
  readonly y: number;
  readonly cos: number;
  readonly sin: number;
}
const STILL: Turn = { x: 0, y: 0, cos: 1, sin: 0 };

export interface SvgCanvas {
  readonly element: SVGSVGElement;
  /** Clears it, has it drawn on, and takes away what the last picture had more of. */
  paint(draw: (on: Canvas2D) => void): void;
}

/** The effects paint in plain colours only. */
const plain = (style: Canvas2D["fillStyle"]): string => (typeof style === "string" ? style : "none");

export function createSvgCanvas(doc: Document, width: number, height: number): SvgCanvas {
  const element = doc.createElementNS(SVG, "svg");
  element.setAttribute("viewBox", `0 0 ${width} ${height}`);
  element.setAttribute("aria-hidden", "true");
  const paths: SVGPathElement[] = [];
  let used = 0;
  let path = "";
  let turn = STILL;
  const kept: { readonly turn: Turn; readonly alpha: number }[] = [];

  const at = (x: number, y: number): string => `${n(turn.x + x * turn.cos - y * turn.sin)} ${n(turn.y + x * turn.sin + y * turn.cos)}`;
  const put = (d: string, fill: string, stroke = "none"): void => {
    let piece = paths[used];
    if (!piece) {
      piece = doc.createElementNS(SVG, "path");
      paths.push(piece);
      element.append(piece);
    }
    used++;
    piece.setAttribute("d", d);
    piece.setAttribute("fill", fill);
    piece.setAttribute("opacity", String(Math.round(on.globalAlpha * 1_000) / 1_000));
    piece.setAttribute("stroke", stroke);
    if (stroke === "none") return;
    piece.setAttribute("stroke-width", n(on.lineWidth));
    piece.setAttribute("stroke-linecap", on.lineCap);
  };
  const on: Canvas2D = {
    globalAlpha: 1,
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    lineCap: "butt",
    // Always as it is: the drawing is as big as what is drawn on it.
    setTransform: () => void (turn = STILL),
    clearRect: () => undefined,
    fillRect: (x, y, w, h) => put(`M${at(x, y)}L${at(x + w, y)}L${at(x + w, y + h)}L${at(x, y + h)}Z`, plain(on.fillStyle)),
    beginPath: () => void (path = ""),
    closePath: () => void (path += "Z"),
    moveTo: (x, y) => void (path += `M${at(x, y)}`),
    lineTo: (x, y) => void (path += `L${at(x, y)}`),
    bezierCurveTo: (a, b, c, d, e, f) => void (path += `C${at(a, b)} ${at(c, d)} ${at(e, f)}`),
    // Only ever a whole circle.
    arc: (x, y, r) => void (path += `M${at(x - r, y)}A${n(r)} ${n(r)} 0 1 0 ${at(x + r, y)}A${n(r)} ${n(r)} 0 1 0 ${at(x - r, y)}Z`),
    fill: () => put(path, plain(on.fillStyle)),
    stroke: () => put(path, "none", plain(on.strokeStyle)),
    save: () => void kept.push({ turn, alpha: on.globalAlpha }),
    restore() {
      const before = kept.pop();
      if (before) [turn, on.globalAlpha] = [before.turn, before.alpha];
    },
    translate: (x, y) => void (turn = { ...turn, x: turn.x + x * turn.cos - y * turn.sin, y: turn.y + x * turn.sin + y * turn.cos }),
    rotate(angle) {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      turn = { ...turn, cos: turn.cos * cos - turn.sin * sin, sin: turn.sin * cos + turn.cos * sin };
    },
  };
  return {
    element,
    paint(draw) {
      used = 0;
      draw(on);
      for (const piece of paths.splice(used)) piece.remove();
    },
  };
}
