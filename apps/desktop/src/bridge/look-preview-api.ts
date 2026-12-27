/**
 * The Studio's preview of widgets with HTML of their own through the bridge (S-O75, decision 72): the page's
 * `window.showsteward.lookPreview`. A look is never drawn inside the Studio's own page. The window process opens the
 * overlay's own page (look-preview/preview-window.ts), where nobody sees it, and hands the Studio what it painted: pixels,
 * and nothing that could run. What it shows is the Core's (`widgetLooks.showPreview`); the page here says only how big the
 * picture is and where each widget is on it.
 *
 * Shared by the main process, the preload (types only) and the page (types only).
 */

/** The Electron IPC channels. Fixed names; the preload repeats them (it cannot import). */
export const LOOK_PREVIEW_CHANNELS = {
  arrange: "showsteward:look-preview-arrange",
  close: "showsteward:look-preview-close",
  painted: "showsteward:look-preview-painted",
  /** The preload's own: a picture has been drawn, so the next may come; and whether anybody can see the window. */
  drawn: "showsteward:look-preview-drawn",
  unseen: "showsteward:look-preview-unseen",
} as const;

export interface LookSheet {
  /** Another number for each one. Pictures of it say this one. */
  readonly number: number;
  /** The canvas asked of the Core, and how many pixels to draw for each of its. */
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  /** The widgets on it: nothing is handed over until the page has them all in their places. */
  readonly widgets: readonly LookSheetWidget[];
}
export interface LookSheetWidget {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Its own size on the canvas, and how much of that it is drawn at: 1, or less for a small picture beside a big one. */
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
}

/** What has changed since the last. The next one comes when the page has been given this one. */
export interface LookPainting {
  readonly sheet: number;
  readonly picture: number;
  readonly parts: readonly LookPaintedPart[];
}
/** One rectangle of the sheet, in pixels. */
export interface LookPaintedPart {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Four bytes each: blue, green, red and opacity, the colours already multiplied by the opacity. */
  readonly pixels: Uint8Array;
}

export interface LookPreviewBridge {
  /** Opens the preview's page if it isn't, at this size. Rejects while the overlay server isn't running. */
  arrange(sheet: LookSheet): Promise<void>;
  /** Nothing shows a look any more. */
  close(): void;
  /** Returns an unsubscribe function. */
  onPainted(listener: (painting: LookPainting) => void): () => void;
}
