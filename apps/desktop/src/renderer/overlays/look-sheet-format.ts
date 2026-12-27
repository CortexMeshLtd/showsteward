/**
 * The sheet the Studio's previews of looks are cut from (S-O31 to S-O35): one page of the overlay's draws every widget
 * that shows, one under another, and each preview takes its own piece. Pure, so it is tested alone (look-preview.tsx
 * has the pictures).
 */

/** The sheet's widest and highest, on the canvas and in pixels: what the window process takes (look-preview/sheet.ts). */
const MOST = 8_192;
const MOST_SCALE = 4;
/** Windows makes no window smaller than about 140 pixels wide, so a sheet of only small previews is drawn bigger than they are. */
const LEAST = { width: 200, height: 60 };
/**
 * How many times its own size a preview is drawn at when a bigger one on the sheet wants more. The browser makes it smaller
 * from there, which is as sharp as making it smaller from the big one's size, for a small part of the pixels.
 */
const OVER = 2;
/** Between two widgets, so the soft edge of one never shows in the next. */
const GAP = 8;

export interface SheetAsk {
  readonly key: string;
  /** The widget's box on the canvas. */
  readonly width: number;
  readonly height: number;
  /** How many pixels of the screen each of the canvas's gets. */
  readonly scale: number;
}
export interface SheetPlace {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** A widget on the sheet: its own size, and how much of that it is drawn at beside the biggest (1). */
export interface PackedPlace extends SheetPlace {
  readonly zoom: number;
}
export interface PackedSheet {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly places: ReadonlyMap<string, PackedPlace>;
}

/**
 * Puts them one under another, and in another column where there is no more room. One that fits nowhere is left out. The
 * sheet is as sharp as the one that needs it most, and the others are drawn smaller on it.
 */
export function packSheet(asks: readonly SheetAsk[]): PackedSheet | null {
  const places = new Map<string, PackedPlace>();
  const wanted = Math.max(0.05, ...asks.map((ask) => ask.scale));
  let x = 0;
  let y = 0;
  let column = 0;
  let width = 0;
  let height = 0;
  for (const ask of asks) {
    const own = { width: Math.max(1, Math.ceil(ask.width)), height: Math.max(1, Math.ceil(ask.height)) };
    const zoom = Math.min(1, (ask.scale * OVER) / wanted);
    const w = Math.max(1, Math.ceil(own.width * zoom));
    const h = Math.max(1, Math.ceil(own.height * zoom));
    if (y > 0 && y + h > MOST) {
      x += column + GAP;
      y = 0;
      column = 0;
    }
    if (x + w > MOST || h > MOST) continue;
    places.set(ask.key, { x, y, ...own, zoom });
    column = Math.max(column, w);
    width = Math.max(width, x + w);
    height = Math.max(height, y + h);
    y += h + GAP;
  }
  if (places.size === 0) return null;
  const most = Math.min(MOST_SCALE, MOST / width, MOST / height);
  return { width, height, scale: Math.min(most, Math.max(wanted, LEAST.width / width, LEAST.height / height)), places };
}

export function sameSheet(a: PackedSheet, b: PackedSheet): boolean {
  if (a.width !== b.width || a.height !== b.height || a.scale !== b.scale || a.places.size !== b.places.size) return false;
  return [...a.places].every(([key, at]) => {
    const other = b.places.get(key);
    return other !== undefined && other.x === at.x && other.y === at.y && other.width === at.width && other.height === at.height && other.zoom === at.zoom;
  });
}

/** What was painted, as a canvas takes it: blue, green, red with the opacity already in them, to red, green, blue without. */
export function canvasPixels(painted: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(painted.length);
  for (let i = 0; i + 3 < painted.length; i += 4) {
    const alpha = painted[i + 3]!;
    if (alpha === 0) continue;
    const share = alpha === 255 ? 1 : 255 / alpha;
    out[i] = painted[i + 2]! * share;
    out[i + 1] = painted[i + 1]! * share;
    out[i + 2] = painted[i]! * share;
    out[i + 3] = alpha;
  }
  return out;
}

/** The widget's box, as big as its stage has room for: `fit` of the width, and nearly all of the height. */
export const fitScale = (box: { width: number; height: number }, stage: { width: number; height: number }, fit: number): number =>
  Math.min((stage.width * fit) / Math.max(1, box.width), (stage.height * 0.92) / Math.max(1, box.height));

/**
 * Which of the previews in view are drawn now, when there are more than the sheet takes: the big ones first, then those
 * with no picture yet, in the order they are on the page. `mostFrames`: how many of them may be alerts with a look, whose
 * page opens only so many frames at once (LOOK_LIMITS.alerts.open) and would leave the others waiting.
 */
export function chosenStages<S extends { readonly main: boolean; readonly painted: boolean; readonly frame?: boolean }>(
  stages: readonly S[],
  most: number,
  mostFrames = most,
): S[] {
  const rank = (s: S): number => (s.main ? 0 : s.painted ? 2 : 1);
  let frames = 0;
  const kept = new Set(
    [...stages]
      .sort((a, b) => rank(a) - rank(b))
      .filter((s) => !s.frame || ++frames <= mostFrames)
      .slice(0, most),
  );
  return stages.filter((s) => kept.has(s));
}
