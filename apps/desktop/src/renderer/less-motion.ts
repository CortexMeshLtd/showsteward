/**
 * Whether what a window moves by script should keep still: S-19's Reduce motion says On or Off, and with "Match Windows"
 * the PC does. Style sheets ask the same with `data-motion` and the media query.
 */
export function lessMotion(): boolean {
  const { motion } = document.documentElement.dataset;
  if (motion === "reduce" || motion === "full") return motion === "reduce";
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
