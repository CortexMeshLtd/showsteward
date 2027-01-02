/**
 * The window process's end of the Studio's preview of looks (bridge/look-preview-api.ts): one page of the overlay's for
 * each window that shows a look, opened when it first asks and closed with it. A window's page says only sizes and places,
 * which picture it has drawn, and whether anybody can see it.
 *
 * Nobody can when its window is hidden, minimised or wholly covered by others, such as a full-screen game: the page's own
 * `document.hidden` says so on Windows for all three (tried in Electron 45). The preview rests then. A window in view that
 * isn't in front goes on as ever: it may be on a second screen.
 *
 * The streamer's HTML for alerts is also looked at on such a page, out of sight, to find the alerts it shows nothing for before one
 * comes (Core widget-looks/not-shown.ts). That needs no preview, and waits for nobody to look: while the Core has some to look at and
 * no window's own page is awake to do it, there is one here that never rests.
 */
import { app, BrowserWindow, type WebContents } from "electron";
import { onNewPage } from "../bridge/host.js";
import { LOOK_PREVIEW_CHANNELS, type LookPainting } from "../bridge/look-preview-api.js";
import { handle, listen, refuse, stopHandling } from "../bridge/trusted.js";
import { isPreviewWindow, openPreviewWindow, type PreviewWindow } from "./preview-window.js";
import { lookSheetOf } from "./sheet.js";

export interface LookPreviewHostOptions {
  overlayPort: () => Promise<number | null>;
  /** Tells whether the Core has HTML to look at out of sight, now and at each change. */
  onLooking?: (heard: (looking: boolean) => void) => () => void;
}

export function startLookPreviewHost(options: LookPreviewHostOptions): () => void {
  const open = new Map<WebContents, { page: PreviewWindow; end: () => void }>();
  /** The windows nobody can see now, with a preview or not. */
  const unseen = new WeakSet<WebContents>();

  let looking = false;
  let own: PreviewWindow | null = null;
  /** ShowSteward's window program ends with its last window, so the page here is never the one that is left. */
  const hasWindow = (): boolean => BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && !isPreviewWindow(w));
  const settle = (): void => {
    if (!looking || !hasWindow()) {
      own?.close();
      own = null;
      return;
    }
    if (own || [...open.keys()].some((contents) => !unseen.has(contents))) return;
    const page = (own = openPreviewWindow(() => undefined));
    void options
      .overlayPort()
      .catch(() => null)
      .then((port) => {
        if (own !== page) return;
        if (port !== null) return page.open(port);
        page.close();
        own = null;
      });
  };
  const watch = (window: BrowserWindow): void => void window.once("closed", () => setImmediate(settle));
  const onWindow = (_event: unknown, window: BrowserWindow): void => {
    watch(window);
    // A page of its own is among them as it is made, and is known as one a moment later.
    setImmediate(settle);
  };
  const stopLooking = options.onLooking?.((on) => {
    looking = on;
    settle();
  });
  if (stopLooking) {
    for (const window of BrowserWindow.getAllWindows()) watch(window);
    app.on("browser-window-created", onWindow);
  }

  const pageFor = (contents: WebContents): PreviewWindow => {
    const now = open.get(contents);
    if (now) return now.page;
    const page = openPreviewWindow((sheet, picture, parts) => {
      if (!contents.isDestroyed()) contents.send(LOOK_PREVIEW_CHANNELS.painted, { sheet, picture, parts } satisfies LookPainting);
    });
    if (unseen.has(contents)) page.rest(true);
    const end = (): void => {
      if (!open.delete(contents)) return;
      stopWatching();
      contents.off("destroyed", end);
      contents.off("render-process-gone", end);
      page.close();
      settle();
    };
    const stopWatching = onNewPage(contents, end);
    contents.once("destroyed", end);
    contents.once("render-process-gone", end);
    open.set(contents, { page, end });
    return page;
  };

  handle(LOOK_PREVIEW_CHANNELS.arrange, async (event, raw) => {
    const sheet = lookSheetOf(raw);
    if (sheet === null) return refuse("bad_request", "The preview can't be drawn at that size.");
    const port = await options.overlayPort().catch(() => null);
    if (port === null) return refuse("unavailable", "The preview needs ShowSteward's overlay, which isn't running.");
    if (!event.sender.isDestroyed()) pageFor(event.sender).arrange(sheet, port);
    return { ok: true, result: null };
  });
  listen(LOOK_PREVIEW_CHANNELS.close, (event) => open.get(event.sender)?.end());
  listen(LOOK_PREVIEW_CHANNELS.drawn, (event, picture) => {
    if (typeof picture === "number") open.get(event.sender)?.page.answered(picture);
  });
  listen(LOOK_PREVIEW_CHANNELS.unseen, (event, now) => {
    if (now === true) unseen.add(event.sender);
    else unseen.delete(event.sender);
    open.get(event.sender)?.page.rest(now === true);
    settle();
  });

  return () => {
    stopHandling(Object.values(LOOK_PREVIEW_CHANNELS));
    stopLooking?.();
    app.off("browser-window-created", onWindow);
    looking = false;
    for (const { end } of [...open.values()]) end();
  };
}
