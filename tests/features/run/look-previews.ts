/**
 * The page the window process has out of sight to draw the previews of widgets and alerts in (apps/desktop look-preview). Here it is the
 * same page of the same server, open as the overlay's own are (overlay-page.ts): what it draws can be read, and none of it is painted
 * unless a scenario is about the pictures themselves (`paints`).
 */
import type { Locator } from "@playwright/test";
import { LOOK_PREVIEW_CHANNELS, type LookSheet, type LookPainting } from "../../../apps/desktop/src/bridge/look-preview-api.js";
import type { WebContents } from "electron";
import { handle, listen, stopHandling } from "../../../apps/desktop/src/bridge/trusted.js";
import { lookSheetOf, previewPage } from "../../../apps/desktop/src/look-preview/sheet.js";
import { OverlayPage, type OnShow } from "./overlay-page.js";
import { says } from "./seeing.js";
import { drawnOnCanvas } from "./show-page.js";
import type { World } from "./world.js";

/** The app's own browser: the server refuses OBS this page. */
export const NOT_OBS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Electron/45.0.0 Safari/537.36";

const pages = new WeakMap<World, OverlayPage>();
const sheets = new WeakMap<World, LookSheet>();
/** The window that shows them. */
const windows = new WeakMap<World, WebContents>();
/** Where each preview is on the picture they share, and how large, by its widget. */
export const sheetOf = (world: World): LookSheet => {
  const sheet = sheets.get(world);
  if (!sheet) throw new Error("No page has asked for a preview yet");
  return sheet;
};
/** What the previews in front of me draw now, each by itself. */
export const previewed = (world: World): OnShow[] => pages.get(world)?.shows() ?? [];

const PATCH = 32;
let picture = 0;
/** Hands the window a picture of what the page draws now: a patch of white in the middle of each widget with something in it. */
export function paints(world: World): void {
  const drawn = new Set(previewed(world).flatMap(({ widget }) => (widget ? [widget.id] : [])));
  const { number, scale, widgets } = sheetOf(world);
  const parts = widgets
    .filter(({ id }) => drawn.has(id))
    .map(({ x, y, width, height, zoom }) => ({
      ...{ x: Math.round((x + (width * zoom) / 2) * scale - PATCH / 2), y: Math.round((y + (height * zoom) / 2) * scale - PATCH / 2) },
      ...{ width: PATCH, height: PATCH, pixels: new Uint8Array(PATCH * PATCH * 4).fill(255) },
    }));
  windows.get(world)?.send(LOOK_PREVIEW_CHANNELS.painted, { sheet: number, picture: ++picture, parts } satisfies LookPainting);
}

/** `port`: the overlay server's. */
export function startLookPreviews(world: World, port: () => Promise<number | null>): () => void {
  const close = (): void => {
    pages.get(world)?.close();
    pages.delete(world);
  };
  handle(LOOK_PREVIEW_CHANNELS.arrange, async ({ sender }, raw) => {
    const sheet = lookSheetOf(raw);
    if (!sheet) throw new Error(`The page asks for a preview that can't be drawn: ${JSON.stringify(raw)}`);
    sheets.set(world, sheet);
    windows.set(world, sender);
    const there = await port();
    if (there === null) throw new Error("The overlay isn't running, so there is no preview");
    if (!pages.has(world))
      pages.set(
        world,
        new OverlayPage(
          previewPage(there),
          () => world.time.now(),
          () => undefined,
          world.overlay.troubles,
          NOT_OBS,
        ),
      );
    return { ok: true, result: null };
  });
  listen(LOOK_PREVIEW_CHANNELS.close, close);
  // The next one waits for no answer here.
  listen(LOOK_PREVIEW_CHANNELS.drawn, () => undefined);
  return () => {
    stopHandling([LOOK_PREVIEW_CHANNELS.arrange, LOOK_PREVIEW_CHANNELS.close, LOOK_PREVIEW_CHANNELS.drawn]);
    close();
  };
}

/**
 * What the page draws itself, by the words in it: "Neon preview", or "Neon preview of the leaderboard", and on Overlay layouts the whole
 * layout where no such one is in front of it. Null: no page has one.
 */
export async function drawnThere(world: World): Promise<Locator | null> {
  if (!world.windows.isOpen()) return null;
  const { page } = world.windows.front();
  for (const picture of [
    page.getByRole("img", { name: / preview(?: of .+)?$/ }),
    page.locator(".stage.ovs[aria-label*=', as it looks in ']"),
    page.locator(".ol-stage"),
  ])
    if ((await picture.filter({ visible: true }).count()) > 0) return picture.filter({ visible: true });
  return null;
}
/** Whether these words are among what is drawn, where the theme may have made them all capitals. */
export const saysDrawn = (drawn: string, words: string): boolean => says(drawn.toLowerCase(), words.toLowerCase());
/** The words in it, a theme's from the shadow of their own that they are in. With a whole layout each widget's: none, where nothing is left on it. */
export async function wordsThere(world: World): Promise<string[] | null> {
  const picture = await drawnThere(world);
  if (!picture) return null;
  const themes = await picture.locator(".ss-drawn body").allInnerTexts();
  const isLayout = (await picture.and(picture.page().locator(".ol-stage")).count()) > 0;
  return isLayout ? [...((await drawnOnCanvas(world.windows.front())) ?? []), ...themes] : themes;
}
