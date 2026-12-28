/** Patchwork's drawings: felt shapes, cut out and sewn on. Each is filled, on a 24 x 24 grid. */
import { css, html } from "../theme-html.js";

const PATHS = {
  heart: "M12 21C5 15.5 2.5 12 2.5 8.4 2.5 5.4 4.8 3.2 7.5 3.2c1.9 0 3.5 1 4.5 2.6 1-1.6 2.6-2.6 4.5-2.6 2.7 0 5 2.2 5 5.2C21.5 12 19 15.5 12 21z",
  star: "m12 2 3 6.4 7 .9-5.2 4.8 1.4 6.9L12 17.6 5.8 21l1.4-6.9L2 9.3l7-.9z",
  gift: "M3 8h8v4H3zM13 8h8v4h-8zM4 13.5h7V21H4zM13 13.5h7V21h-7zM12 7C9 7 6.5 6 6.5 4.2 6.5 2 10.5 1.8 12 5.5 13.5 1.8 17.5 2 17.5 4.2 17.5 6 15 7 12 7z",
  bolt: "M13.5 2 4 14h6.5L9.5 22 20 9.5h-7z",
  arrow: "M2 9h11V4l9 8-9 8v-5H2z",
  coin: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z",
  note: "M9 18.5a3.2 2.7 0 1 1-2-2.5V4l13-2.5v13.8a3.2 2.7 0 1 1-2-2.5V6.5L9 8.3z",
  check: "M9.5 20 2.5 13l3-3 4 4L18.5 5l3 3z",
  cross: "M6.5 3.5 12 9l5.5-5.5 3 3L15 12l5.5 5.5-3 3L12 15l-5.5 5.5-3-3L9 12 3.5 6.5z",
  lock: "M7 10V8a5 5 0 0 1 10 0v2h2v11H5V10zm2.5 0h5V8a2.5 2.5 0 0 0-5 0z",
  bubble: "M3 4h18v12h-8.5L7 21v-5H3z",
  crown: "m2.5 7 5 4L12 4l4.5 7 5-4-2 12h-15z",
  calendar: "M6 2h3v3h6V2h3v3h3v16H3V5h3zm-.5 8v8.5h13V10z",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-1.5 4.5h3v5l3.8 2.3-1.5 2.5-5.3-3.2z",
  mask: "M2 8q10-4 20 0 0 9-6 9-3 0-4-3-1 3-4 3-6 0-6-9zm4 2.5q1 3.5 4.3 1.5-1-2.3-4.3-1.5zm12 0q-3.3-.8-4.3 1.5 3.3 2 4.3-1.5z",
  rosette: "M12 2a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM7.5 16.5 6 22.5l6-3 6 3-1.5-6a9.5 9.5 0 0 1-9 0z",
  command: "m4.5 4.5 7.5 7.5-7.5 7.5-2-2L8 12 2.5 6.5zM12 16h10v3H12z",
  horn: "M3 9h4l6-5v16l-6-5H3zM15.5 7.5a5.5 5.5 0 0 1 0 9zM18 3.5a10 10 0 0 1 0 17v-3a7 7 0 0 0 0-11z",
  film: "M3 4h18v16H3zm2 2v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM17 6v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM10 8v8l5.5-4z",
} as const;
export type Icon = keyof typeof PATHS;

export const icon = (name: Icon, className = ""): string =>
  html`<svg class="ic ${className || name}" viewBox="0 0 24 24"><path fill-rule="evenodd" d="${PATHS[name]}"></path></svg>`;
export const iconPath = (name: Icon, more = ""): string => html`<path fill-rule="evenodd" ${more} d="${PATHS[name]}"></path>`;

export const IC = css`
.ic {
  flex: none;
  width: 20px;
  height: 20px;
  fill: currentColor;
}
`;
/** A drawing that depends on the class of what it is in: `each` has the drawing for each class. */
export const icons = (each: Readonly<Record<string, Icon>>): string =>
  html`<svg class="ic" viewBox="0 0 24 24">${Object.entries(each)
    .map(([kind, name]) => iconPath(name, `class="on-${kind}"`))
    .join("")}</svg>`;
export const iconsCss = (each: Readonly<Record<string, Icon>>): string => css`
.ic [class^="on-"] {
  display: none;
}

${Object.keys(each)
  .map((kind) => `.${kind} .on-${kind}`)
  .join(",\n")} {
  display: inline;
}
`;
