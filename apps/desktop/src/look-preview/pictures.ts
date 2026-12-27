/**
 * What the Studio is sent of what the preview's page paints (preview-window.ts), with no Electron in it so it is tested alone.
 *
 * One picture is on its way at a time. The Studio answers when it has drawn it, and until then what is painted is only
 * noted: which parts changed, and the newest whole picture. So a Studio that can't keep up gets fewer pictures, never a
 * queue of old ones. What is sent is always cut from the newest picture, stage by stage, and only the rows of a stage that
 * differ from what the Studio has: two that move don't send all that lies between them.
 *
 * A lost answer never leaves the preview standing still. When none has come after ANSWER_MS, what the Studio has isn't
 * known any more, so the page is asked to paint again and every stage is sent whole. If the Studio was only slow, it draws
 * them all the same. Each time that happens in a row the wait doubles, up to ANSWER_MOST_MS, so a Studio that has stopped is
 * sent next to nothing. A page that is left or loaded again closes the preview's window, and its pictures with it.
 */

export interface Area {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** Electron's NativeImage, as far as it is used here. */
export interface Picture {
  crop(area: Area): { toBitmap(): Buffer };
}
/** One rectangle of the sheet, in pixels: four bytes each, blue, green, red and opacity. */
export interface PicturePart extends Area {
  readonly pixels: Uint8Array;
}

export const ANSWER_MS = 2_000;
export const ANSWER_MOST_MS = 30_000;
/**
 * After a rest the page first paints what it had before, and then what has changed since, without saying that it changed
 * (Electron 45). So this many are looked at whole, whatever the page says of them.
 */
const LOOKED_AT_WHOLE = 5;
const PIXEL = 4;

export interface PictureDeps {
  send(sheet: number, picture: number, parts: readonly PicturePart[]): void;
  /** Has the page paint all of itself again, which comes back as a call of `painted`. */
  repaint(): void;
  later(run: () => void, ms: number): () => void;
}

export interface Pictures {
  /** The page shows this sheet now, with a stage in each of these places; null while it is between two. */
  show(sheet: { readonly number: number; readonly areas: readonly Area[] } | null): void;
  painted(dirty: Area, picture: Picture): void;
  /** The Studio has drawn this one. */
  answered(picture: number): void;
  /** The page paints again after a rest: every stage is sent whole, and what it says has changed isn't relied on at first. */
  awake(): void;
  stop(): void;
}

interface Stage {
  readonly area: Area;
  /** What the Studio has of it, or null when that isn't known. */
  has: Buffer | null;
  /** What has changed since that was sent. */
  changed: Area | null;
}

/** What two rectangles share, or null. */
export function shared(a: Area, b: Area): Area | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** The smallest rectangle round both. */
export function round(a: Area | null, b: Area | null): Area | null {
  if (!a || !b) return a ?? b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** The rows of `area` that differ from what the Studio has of the stage, which is brought up to date with them. */
function news(stage: Stage, area: Area, pixels: Buffer): PicturePart[] {
  const { has } = stage;
  if (!has) {
    stage.has = pixels;
    return [{ ...area, pixels }];
  }
  const row = area.width * PIXEL;
  const at = (y: number): number => ((area.y - stage.area.y + y) * stage.area.width + area.x - stage.area.x) * PIXEL;
  const same = (y: number): boolean => pixels.compare(has, at(y), at(y) + row, y * row, (y + 1) * row) === 0;
  let top = 0;
  while (top < area.height && same(top)) top++;
  if (top === area.height) return [];
  let bottom = area.height;
  while (same(bottom - 1)) bottom--;
  for (let y = top; y < bottom; y++) pixels.copy(has, at(y), y * row, (y + 1) * row);
  // A copy of only those rows: the bridge would send all of the memory a slice looks at.
  return [{ x: area.x, y: area.y + top, width: area.width, height: bottom - top, pixels: new Uint8Array(pixels.subarray(top * row, bottom * row)) }];
}

export function createPictures(deps: PictureDeps): Pictures {
  let sheet: { readonly number: number; readonly stages: readonly Stage[] } | null = null;
  /** The newest the page has painted, while something of it is still to be sent. */
  let newest: Picture | null = null;
  let numbers = 0;
  /** The one on its way. */
  let waiting: number | null = null;
  let wait = ANSWER_MS;
  let stopWaiting = (): void => undefined;
  let lookWhole = 0;

  const forget = (): void => {
    for (const stage of sheet?.stages ?? []) stage.has = null;
  };

  function sendNewest(): void {
    if (!sheet || !newest || waiting !== null) return;
    const picture = newest;
    newest = null;
    const parts = sheet.stages.flatMap((stage) => {
      const area = stage.has ? stage.changed : stage.area;
      stage.changed = null;
      return area ? news(stage, area, picture.crop(area).toBitmap()) : [];
    });
    if (parts.length === 0) return;
    waiting = ++numbers;
    stopWaiting = deps.later(noAnswer, wait);
    deps.send(sheet.number, waiting, parts);
  }

  function noAnswer(): void {
    waiting = null;
    wait = Math.min(ANSWER_MOST_MS, wait * 2);
    forget();
    deps.repaint();
    sendNewest();
  }

  return {
    show(next) {
      newest = null;
      sheet = next && { number: next.number, stages: next.areas.map((area) => ({ area, has: null, changed: null })) };
    },
    painted(dirty, picture) {
      if (!sheet) return;
      const whole = lookWhole > 0;
      if (whole) lookWhole--;
      for (const stage of sheet.stages) stage.changed = whole ? stage.area : round(stage.changed, shared(dirty, stage.area));
      if (!sheet.stages.some((stage) => stage.changed || !stage.has)) return;
      newest = picture;
      sendNewest();
    },
    answered(picture) {
      // An answer to one before it says nothing of the one on its way.
      if (picture !== waiting) return;
      stopWaiting();
      waiting = null;
      wait = ANSWER_MS;
      sendNewest();
    },
    awake() {
      forget();
      lookWhole = LOOKED_AT_WHOLE;
    },
    stop() {
      stopWaiting();
      sheet = null;
      newest = null;
    },
  };
}
