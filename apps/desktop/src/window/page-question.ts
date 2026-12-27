/** The question about a page that keeps stopping or hangs (page-rescue.ts), over its own window. True: open it again. */
import { dialog, type BrowserWindow } from "electron";
import { pageRescueWords } from "./page-rescue.js";

export async function askAboutPage(win: BrowserWindow, page: string, about: "stopped" | "hangs", signal: AbortSignal): Promise<boolean> {
  if (win.isDestroyed()) return false;
  const words = pageRescueWords(page, about);
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    title: "ShowSteward",
    message: words.message,
    detail: words.detail,
    buttons: [words.again, words.leave],
    // Waiting is the safe answer; a page that has gone has nothing left to lose.
    defaultId: about === "stopped" ? 0 : 1,
    cancelId: 1,
    noLink: true,
    signal,
  });
  return response === 0;
}
