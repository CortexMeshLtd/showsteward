/**
 * A window's or view's page, or null once it has gone. Electron drops `webContents` (it reads as
 * undefined or null) when the page is destroyed, which for a closing window can be before the window
 * says it is destroyed (lesson 62), and always is in its "closed" event. So `win.webContents.isDestroyed()`
 * there throws "Cannot read properties of undefined", an error nobody catches. Read a page through this
 * wherever its window may be closing.
 */
import type { WebContents } from "electron";

interface PageOwner {
  readonly webContents: WebContents;
  /** BrowserWindow has it; a WebContentsView does not. */
  isDestroyed?: () => boolean;
}

export function pageOf(owner: PageOwner | null | undefined): WebContents | null {
  if (!owner) return null;
  if (typeof owner.isDestroyed === "function" && owner.isDestroyed()) return null;
  const contents = owner.webContents as WebContents | null | undefined;
  return contents && !contents.isDestroyed() ? contents : null;
}
