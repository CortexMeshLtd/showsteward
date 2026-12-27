/**
 * The page key in the page's own address (PAGE_KEY_PARAM in the protocol): read, then taken out of the address, so nothing that writes
 * the address down has it (OBS's log names the page beside each line it logs from one).
 *
 * It is kept for this tab only, as reloading the page (page-reload.ts, or "Refresh" in OBS) loads the address without it. The address
 * wins over what was kept: a source whose address was renewed has a new one. Where nothing can be kept, the address stays as it is.
 */
import { PAGE_KEY, PAGE_KEY_PARAM } from "@showsteward/protocol";

const KEPT = "showsteward.page-key";

type PageWindow = Pick<Window, "location" | "history" | "sessionStorage">;

export function takePageKey(win: PageWindow): string | null {
  const url = new URL(win.location.href);
  const said = url.searchParams.get(PAGE_KEY_PARAM);
  try {
    if (said === null) {
      const kept = win.sessionStorage.getItem(KEPT);
      return kept !== null && PAGE_KEY.test(kept) ? kept : null;
    }
    win.sessionStorage.setItem(KEPT, said);
    url.searchParams.delete(PAGE_KEY_PARAM);
    win.history.replaceState(win.history.state, "", url.href);
  } catch {
    // No storage, or an address that can't be changed: the key stays in the address.
  }
  return said !== null && PAGE_KEY.test(said) ? said : null;
}
