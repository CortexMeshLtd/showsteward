/**
 * What a text layer shows once the player has laid it out: the words before the "…" a line too long
 * for its box ends in, or before the lines a wrapping layer leaves out (S-10's note "the card cuts it
 * after "Thank y"", UX-062). The layout report (layout-report.ts) says whether a layer was cut; this
 * says where, so it reads the page: call it once the playback is ready, with the stage on show.
 */

/** About how wide the "…" is against the letters' size, so the letters it covers count as cut. */
const ELLIPSIS_EM = 0.9;

/**
 * The words layer `layerId` shows in `stage` (a playback's element, or a container holding it), as
 * far as the last letter that can be seen; null when it is not on the page, not drawn (hidden at
 * this moment) or reads right to left, where the measure below does not hold.
 */
export function shownText(stage: ParentNode, layerId: string): string | null {
  const outer = [...stage.querySelectorAll<HTMLElement>("[data-layer]")].find((el) => el.dataset.layer === layerId);
  const words = outer?.querySelector<HTMLElement>(".ss-anim__words");
  const node = words?.firstChild;
  if (!words || !node || node.nodeType !== 3) return null;
  const view = words.ownerDocument.defaultView;
  const style = view?.getComputedStyle(words);
  if (!style || style.direction === "rtl") return null;
  const box = words.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0 || words.offsetWidth <= 0) return null;
  // The stage is drawn scaled; what is measured on the page is scaled the same way.
  const scale = box.width / words.offsetWidth;
  const ellipsis = (Number.parseFloat(style.fontSize) || 0) * ELLIPSIS_EM * scale;
  const text = node.textContent ?? "";
  // Words that fit lose nothing to a "…".
  if (words.scrollWidth <= words.clientWidth + 0.5 && words.scrollHeight <= words.clientHeight + 0.5) return text;
  const range = words.ownerDocument.createRange();
  let shown = 0;
  for (let i = 0; i < text.length; i++) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const r = range.getBoundingClientRect();
    // A space where a line breaks takes no room.
    if (r.width === 0 && r.height === 0) continue;
    // A line below the box is left out.
    if (r.top >= box.bottom - 0.5) break;
    // On the box's last line, the "…" covers the letters under it.
    const lastLine = r.bottom > box.bottom - r.height * 0.5;
    if (r.right > box.right + 0.5 || (lastLine && r.right > box.right - ellipsis + 0.5)) break;
    shown = i + 1;
  }
  return text.slice(0, shown);
}
