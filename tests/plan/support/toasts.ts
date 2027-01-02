/**
 * The app's messages (toasts) go by themselves after a few seconds, so a test on a busy computer could look too late. Each window
 * notes every one as it comes, for expectToast (support/ui.ts): one that has come and gone still came.
 */
import type { BrowserContext, Page } from "@playwright/test";

interface Noted {
  el: Element;
  text: string;
  /** A test has asked for it: it doesn't answer for a second one like it. */
  taken: boolean;
}
type Noting = Window & { __planToasts?: Noted[] };

/** Runs in the page, before its own code. */
function noteToasts(): void {
  const page = window as Noting;
  if (page.__planToasts) return;
  const noted: Noted[] = (page.__planToasts = []);
  const look = (): void => {
    for (const el of document.querySelectorAll(".toast")) {
      const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text && noted.findLast((one) => one.el === el)?.text !== text) noted.push({ el, text, taken: false });
    }
  };
  look();
  new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
}

/** Every window of the app notes its messages: those open now, and those to come. */
export async function followToasts(context: BrowserContext): Promise<void> {
  await context.addInitScript(noteToasts);
  await Promise.all(context.pages().map((page) => page.evaluate(noteToasts).catch(() => undefined)));
}

/** What came before this line of the plan is no answer to it. */
export async function forgetToasts(context: BrowserContext): Promise<void> {
  await Promise.all(context.pages().map((page) => page.evaluate(() => void ((window as Noting).__planToasts ?? []).splice(0)).catch(() => undefined)));
}

/** Whether a message with these words is on show, or has been since the line began and nobody has asked for it yet. */
export const toastCame = (page: Page, words: string | RegExp): Promise<boolean> =>
  page.evaluate(
    ({ source, flags }) => {
      const says = new RegExp(source, flags);
      const noted = (window as Noting).__planToasts ?? [];
      const shown = [...document.querySelectorAll(".toast")].find(
        (el) => says.test((el.textContent ?? "").replace(/\s+/g, " ").trim()) && el.getClientRects().length > 0,
      );
      const found = shown ? noted.findLast((one) => one.el === shown) : noted.find((one) => !one.taken && says.test(one.text));
      if (found) found.taken = true;
      return shown !== undefined || found !== undefined;
    },
    // As Playwright's hasText: any part of it, in any case.
    typeof words === "string"
      ? {
          source: words
            .replace(/\s+/g, " ")
            .trim()
            .replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"),
          flags: "i",
        }
      : { source: words.source, flags: words.flags },
  );
