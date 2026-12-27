/** The preview's page and its sheet, pure (preview-window.ts has the window). */
import { LOOK_PREVIEW_OVERLAY, playerWidgetIdSchema } from "@showsteward/protocol";
import type { LookSheet } from "../bridge/look-preview-api.js";
import { shared, type Area } from "./pictures.js";

/** The widest and highest a page may be, in pixels and in the canvas's own. */
const MOST = 8_192;
const MOST_WIDGETS = 64;

/** Smaller than any preview is drawn (look-sheet-format.ts). */
const LEAST_ZOOM = 0.001;

const within = (value: unknown, least: number, most: number): value is number => typeof value === "number" && value >= least && value <= most;

/** What a page asked for, or null for anything that isn't a sheet that can be drawn. */
export function lookSheetOf(raw: unknown): LookSheet | null {
  const { number, width, height, scale, widgets } = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<Record<keyof LookSheet, unknown>>;
  if (!within(number, 0, Number.MAX_SAFE_INTEGER) || !Number.isInteger(number)) return null;
  if (!within(width, 1, MOST) || !within(height, 1, MOST) || !Number.isInteger(width) || !Number.isInteger(height)) return null;
  if (!within(scale, 0.05, 4) || width * scale > MOST || height * scale > MOST) return null;
  if (!Array.isArray(widgets) || widgets.length > MOST_WIDGETS) return null;
  const placed = widgets.map((widget: unknown) => {
    const { id, x, y, width, height, zoom } = (typeof widget === "object" && widget !== null ? widget : {}) as Record<string, unknown>;
    const known = playerWidgetIdSchema.safeParse(id);
    const placed = within(x, 0, MOST) && within(y, 0, MOST) && within(width, 1, MOST) && within(height, 1, MOST) && within(zoom, LEAST_ZOOM, 1);
    return known.success && placed ? { id: known.data, x, y, width, height, zoom } : null;
  });
  return placed.every((w) => w !== null) ? { number, width, height, scale, widgets: placed } : null;
}

export const previewPage = (port: number): string => `http://127.0.0.1:${port}/overlay/?overlay=${LOOK_PREVIEW_OVERLAY}`;

/** The overlay server's pages, files and feed, and nothing else on this computer or off it. */
export function previewMayLoad(url: string, port: number | null): boolean {
  if (port === null || !URL.canParse(url)) return false;
  const { protocol, hostname, port: asked } = new URL(url);
  return (protocol === "http:" || protocol === "ws:") && hostname === "127.0.0.1" && asked === String(port);
}

export const sheetSize = (sheet: LookSheet): { width: number; height: number } => ({
  width: Math.max(1, Math.round(sheet.width * sheet.scale)),
  height: Math.max(1, Math.round(sheet.height * sheet.scale)),
});

/** Where each widget is in the picture, in whole pixels, with one more all round for the edge the Studio's scaling reads. */
export function stageAreas(sheet: LookSheet): Area[] {
  const page = { x: 0, y: 0, ...sheetSize(sheet) };
  return sheet.widgets.flatMap(({ x, y, width, height, zoom }) => {
    const left = Math.floor(x * sheet.scale) - 1;
    const top = Math.floor(y * sheet.scale) - 1;
    const right = Math.ceil((x + width * zoom) * sheet.scale) + 1;
    const bottom = Math.ceil((y + height * zoom) * sheet.scale) + 1;
    return shared({ x: left, y: top, width: right - left, height: bottom - top }, page) ?? [];
  });
}

/** The page's styles that draw each widget as small as its place on the sheet is. The ids hold only letters, digits, "-" and "_". */
export const zoomStyles = (sheet: LookSheet): string =>
  sheet.widgets
    .filter((w) => w.zoom < 1)
    .map((w) => `[data-widget="${w.id}"] { scale: ${w.zoom} !important; transform-origin: 0 0 !important; }`)
    .join("\n");

/** Run in the page: whether it is this sheet, drawn. The sheet's numbers and ids go in as JSON. */
export const isDrawn = (sheet: LookSheet): string => `((sheet, size, styles) => {
  // Asked again after the page has been loaded again, which takes its styles with it.
  const zooms = (globalThis.previewZooms ??= { sheet: new CSSStyleSheet(), text: "" });
  if (!document.adoptedStyleSheets.includes(zooms.sheet)) document.adoptedStyleSheets.push(zooms.sheet);
  if (zooms.text !== styles) zooms.sheet.replaceSync((zooms.text = styles));
  const stage = document.querySelector(".ss-stage");
  if (!stage || innerWidth !== size.width || innerHeight !== size.height) return false;
  if (stage.style.width !== sheet.width + "px" || stage.style.height !== sheet.height + "px") return false;
  // Every overlay page also has its two places for alerts' and effects' sounds, which show nothing. An alert's look is on a stage of its own.
  const asked = new Set(sheet.widgets.map((w) => w.id));
  const all = [...stage.querySelectorAll("[data-widget]")].filter((e) => e.dataset.type !== "animation-stage" || asked.has(e.dataset.widget));
  const there = new Map(all.map((e) => [e.dataset.widget, e.style]));
  if (there.size !== sheet.widgets.length) return false;
  if (!sheet.widgets.every((w) => there.get(w.id)?.left === w.x + "px" && there.get(w.id)?.top === w.y + "px")) return false;
  return new Promise((done) => {
    setTimeout(() => done(true), 250);
    requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
  });
})(${JSON.stringify(sheet)}, ${JSON.stringify(sheetSize(sheet))}, ${JSON.stringify(zoomStyles(sheet))})`;
