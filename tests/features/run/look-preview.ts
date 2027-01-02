/**
 * The page nobody sees that the Studio's previews of the streamer's own HTML are drawn by (apps/desktop/src/look-preview): in the
 * app a hidden window of Electron's (preview-window.ts), and here the real overlay page in the run's own browser, on pretend time.
 * All round it is the app's own: who asks for it, what is on its sheet, what is sent of each picture, and what the Studio does with it.
 *
 * It paints each time it has come to rest after something has happened to it, and not thirty times a second.
 */
import { inflateSync } from "node:zlib";
import type { LookSheet } from "../../../apps/desktop/src/bridge/look-preview-api.js";
import { createPictures, type PictureDeps } from "../../../apps/desktop/src/look-preview/pictures.js";
import type { PreviewWindow } from "../../../apps/desktop/src/look-preview/preview-window.js";
import { isDrawn, previewPage, sheetSize, stageAreas } from "../../../apps/desktop/src/look-preview/sheet.js";
import type { PageBeside, RealOverlayPage } from "./overlay-browser.js";
import type { World } from "./world.js";

let world: World | null = null;
/** The scenario whose windows there are now. */
export const drawsPreviewsOf = (now: World): void => void (world = now);

const LOOK_AGAIN_MS = 60;

export function openPreviewWindow(send: PictureDeps["send"]): PreviewWindow {
  if (!world) throw new Error("No scenario has a window open");
  const { realOverlay } = world;
  let beside: PageBeside | null = null;
  let sheet: LookSheet | null = null;
  let drawn: number | null = null;
  let looks = 0;
  let looking: NodeJS.Timeout | undefined;
  let resting = false;
  /** What the page had been through when its last picture was taken. */
  let paintedAt = -1;
  const pictures = createPictures({
    send,
    repaint: () => (paintedAt = -1),
    later: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
  });

  const look = (page: RealOverlayPage): void => {
    clearTimeout(looking);
    const wanted = sheet!;
    const mine = ++looks;
    const settle = (is: unknown): void => {
      if (mine !== looks) return;
      if (is === true) {
        drawn = wanted.number;
        paintedAt = -1;
        pictures.show({ number: wanted.number, areas: stageAreas(wanted) });
      } else looking = setTimeout(() => look(page), LOOK_AGAIN_MS);
    };
    page.run(isDrawn(wanted)).then(settle, () => settle(false));
  };
  const paints = async (page: RealOverlayPage): Promise<boolean> => {
    if (resting || !sheet || drawn !== sheet.number || paintedAt === page.changes) return true;
    paintedAt = page.changes;
    const image = bitmapOf(await page.picture());
    const { width, height } = sheetSize(sheet);
    // One from before the page changed size.
    if (image.width !== width || image.height !== height) return false;
    pictures.painted({ x: 0, y: 0, width, height }, image);
    return false;
  };

  return {
    arrange(next, port) {
      sheet = next;
      drawn = null;
      pictures.show(null);
      const size = sheetSize(next);
      if (beside) void beside.page.resize(size);
      else {
        const page = realOverlay.opensBeside(previewPage(port), size);
        beside = { page, rested: () => paints(page), sheet: () => sheet };
        realOverlay.beside.add(beside);
      }
      look(beside.page);
    },
    // HTML that is looked at out of sight is so on a page of the scenario's own (overlay-world.ts).
    open: () => undefined,
    rest(on) {
      resting = on;
      if (!on) pictures.awake();
    },
    answered: (picture) => pictures.answered(picture),
    close() {
      looks++;
      clearTimeout(looking);
      pictures.stop();
      if (!beside) return;
      realOverlay.beside.delete(beside);
      void beside.page.end();
    },
  };
}

/** A picture of the browser's (PNG, eight bits a colour) as Electron gives one: blue, green, red with the opacity in them, and opacity. */
function bitmapOf(png: Buffer): { width: number; height: number; crop(area: { x: number; y: number; width: number; height: number }): { toBitmap(): Buffer } } {
  const [width, height, colours] = [png.readUInt32BE(16), png.readUInt32BE(20), png[25] === 6 ? 4 : 3];
  const parts = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at))
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const packed = inflateSync(Buffer.concat(parts));
  const row = width * colours;
  const plain = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    const [kind, from, to] = [packed[y * (row + 1)], y * (row + 1) + 1, y * row];
    for (let x = 0; x < row; x++) {
      const left = x < colours ? 0 : plain[to + x - colours]!;
      const up = y === 0 ? 0 : plain[to + x - row]!;
      const corner = x < colours || y === 0 ? 0 : plain[to + x - row - colours]!;
      let guess = 0;
      if (kind === 1) guess = left;
      else if (kind === 2) guess = up;
      else if (kind === 3) guess = (left + up) >> 1;
      else if (kind === 4) {
        const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      plain[to + x] = packed[from + x]! + guess;
    }
  }
  return {
    width,
    height,
    crop: (area) => ({
      toBitmap: () => {
        const out = Buffer.alloc(area.width * area.height * 4);
        for (let y = 0; y < area.height; y++)
          for (let x = 0; x < area.width; x++) {
            const from = (area.y + y) * row + (area.x + x) * colours;
            const to = (y * area.width + x) * 4;
            const alpha = colours === 4 ? plain[from + 3]! : 255;
            for (const [i, n] of [2, 1, 0].entries()) out[to + i] = Math.round((plain[from + n]! * alpha) / 255);
            out[to + 3] = alpha;
          }
        return out;
      },
    }),
  };
}
