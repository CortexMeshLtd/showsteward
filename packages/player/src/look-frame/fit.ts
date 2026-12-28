/**
 * Words on one line that are made smaller where they would be too wide, such as a long name in an alert: an element with
 * `data-fit`, whose CSS says `font-size: calc(72px * var(--fit, 1))`. It is measured at its full size, and `--fit` is what
 * makes it fit. Under LEAST they would be too small to read, so there they end in "…" (`data-cut`).
 */
export const LEAST = 0.3;

export function fitWords(body: ParentNode): void {
  const all = [...body.querySelectorAll<HTMLElement>("[data-fit]")];
  if (all.length === 0) return;
  for (const element of all) {
    element.style.setProperty("--fit", "1");
    delete element.dataset.cut;
  }
  // All of them are read before any is changed: what one is wide may go by another.
  const shares = all.map((element) => element.clientWidth / element.scrollWidth);
  all.forEach((element, i) => {
    const share = shares[i]!;
    // Not a number where nothing is drawn. Both widths are whole pixels, so one too many is only rounding.
    if (!(share < 1) || element.scrollWidth - element.clientWidth <= 1) return;
    element.style.setProperty("--fit", String(Math.max(LEAST, Math.floor(share * 1_000) / 1_000)));
    if (share < LEAST) element.dataset.cut = "";
  });
}
