/**
 * Layout maths, pure. A layout places widgets on a fixed-resolution canvas (1920x1080 unless the
 * state says otherwise). The state carries the layout showing now (decision record 47). A page at an
 * old view's address (`?view=`, from before layouts) shows that view's widgets as they were instead,
 * optionally only a region of the canvas, until the streamer swaps its source for the overlay.
 */
import { ANIMATION_LANES, drawnProps, fail, ok, type LookFrame, type PlayerTheme, type Result } from "@showsteward/protocol";
import type { PlayerRegion, PlayerState } from "../state/player-state.js";

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Where one widget sits within the view, in canvas pixels relative to the view's region. */
export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly layer: number;
  readonly visible: boolean;
}

export interface PlacedWidget {
  readonly id: string;
  readonly type: string;
  readonly placement: Placement;
  /** What it is drawn from: its settings and its live values together. */
  readonly props: Readonly<Record<string, unknown>>;
  /** Decision 72: the look of the streamer's own to draw it with. */
  readonly lookFrame?: LookFrame;
  /** Only in the Studio's preview: the theme this widget alone is drawn in. */
  readonly theme?: PlayerTheme;
  /** The side of the stream its box is on: where a widget with no setting for it keeps its card (LookNow.bySide). */
  readonly side?: Side;
}
export type Side = "left" | "center" | "right";

/** A box as far from both edges as this share of the picture, or nearer, is in the middle. */
const MIDDLE = 0.12;
export function sideOfStream({ x, width }: Pick<Placement, "x" | "width">, across: number): Side {
  const off = x - (across - (x + width));
  return Math.abs(off) <= across * MIDDLE ? "center" : off < 0 ? "left" : "right";
}

export interface ResolvedView {
  /** The part of the canvas shown, in canvas pixels. */
  readonly region: PlayerRegion;
  readonly widgets: readonly PlacedWidget[];
}

/**
 * The overlay's readings and sounds on their own play here, one stage for each lane that is on every
 * layout and shows nothing: they carry on when the scene changes, and are heard in a layout without alerts.
 */
const soundStages = (): PlacedWidget[] =>
  ANIMATION_LANES.map((lane) => ({
    id: `${lane}-sounds`,
    type: "animation-stage",
    props: { lane, plays: "sounds" },
    placement: { x: 0, y: 0, width: 1, height: 1, layer: 0, visible: false },
  }));

/**
 * The widgets a page shows. `view` null means the layout showing. An unknown view name fails, so a
 * mistyped source shows nothing rather than everything.
 */
export function resolveView({ layout, oldViews }: Pick<PlayerState, "layout" | "oldViews">, view: string | null): Result<ResolvedView> {
  const canvas: PlayerRegion = { x: 0, y: 0, width: layout.canvas.width, height: layout.canvas.height };
  let region = canvas;
  let shown = layout.widgets;
  if (view !== null) {
    const spec = oldViews && Object.hasOwn(oldViews, view) ? oldViews[view] : undefined;
    if (!spec) return fail(`the overlay has no view named "${view}" any more. Views are layouts now: use the ShowSteward Overlay source.`);
    region = spec.region ?? canvas;
    shown = spec.widgets;
  }
  const widgets: PlacedWidget[] = [];
  const seen = new Set<string>();
  for (const w of shown) {
    if (seen.has(w.id)) continue;
    seen.add(w.id); // a repeated id keeps its first entry
    const x = w.x - region.x;
    widgets.push({
      id: w.id,
      type: w.type,
      props: drawnProps(w),
      ...(w.lookFrame ? { lookFrame: w.lookFrame } : {}),
      ...(w.theme ? { theme: w.theme } : {}),
      side: sideOfStream({ x, width: w.width }, region.width),
      placement: { x, y: w.y - region.y, width: w.width, height: w.height, layer: w.layer, visible: w.visible },
    });
  }
  if (view !== null || layout.id === undefined) return ok({ region, widgets });
  const stages = widgets.map((w) => (w.type === "animation-stage" ? { ...w, props: { ...w.props, plays: "animations" } } : w));
  return ok({ region, widgets: [...stages, ...soundStages().filter((s) => !seen.has(s.id))] });
}

export interface Fit {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/**
 * Scales the region to fit the browser source, keeping its proportions and centring it (a
 * 1920x1080 canvas in a 1280x720 source is scaled to two thirds). An empty viewport gives scale 0.
 */
export function fitToViewport(region: Size, viewport: Size): Fit {
  if (viewport.width <= 0 || viewport.height <= 0 || region.width <= 0 || region.height <= 0) {
    return { scale: 0, offsetX: 0, offsetY: 0 };
  }
  const scale = Math.min(viewport.width / region.width, viewport.height / region.height);
  return {
    scale,
    offsetX: (viewport.width - region.width * scale) / 2,
    offsetY: (viewport.height - region.height * scale) / 2,
  };
}
