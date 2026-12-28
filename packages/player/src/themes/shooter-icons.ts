/** The small solid drawings of the two shooter themes, on a 24 x 24 grid, in the colour of the words beside them. */
import { css } from "./theme-html.js";

const PATHS = {
  follow: "M12 21C5 15.5 2.5 12 2.5 8.4 2.5 5.4 4.8 3.2 7.5 3.2c1.9 0 3.5 1 4.5 2.6 1-1.6 2.6-2.6 4.5-2.6 2.7 0 5 2.2 5 5.2C21.5 12 19 15.5 12 21z",
  sub: "m12 2 3 6.4 7 .9-5.2 4.8 1.4 6.9L12 17.6 5.8 21l1.4-6.9L2 9.3l7-.9z",
  gift: "M3 8h8v4H3zM13 8h8v4h-8zM4 13.5h7V21H4zM13 13.5h7V21h-7zM12 7C9 7 6.5 6 6.5 4.2 6.5 2 10.5 1.8 12 5.5 13.5 1.8 17.5 2 17.5 4.2 17.5 6 15 7 12 7z",
  cheer: "M13.5 2 4 14h6.5L9.5 22 20 9.5h-7z",
  raid: "M2 9h11V4l9 8-9 8v-5H2z",
  donation: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z",
  note: "M9 18.5a3.2 2.7 0 1 1-2-2.5V4l13-2.5v13.8a3.2 2.7 0 1 1-2-2.5V6.5L9 8.3z",
  check: "M4 12.6 6.6 10l3.9 3.9L17.4 7 20 9.6l-9.5 9.5z",
  cross: "M6.5 4 12 9.5 17.5 4 20 6.5 14.5 12l5.5 5.5-2.5 2.5-5.5-5.5L6.5 20 4 17.5 9.5 12 4 6.5z",
  lock: "M7 10V8a5 5 0 0 1 10 0v2h2v11H5V10zM9.5 10h5V8a2.5 2.5 0 0 0-5 0z",
  volume: "M3 9h4l6-5v16l-6-5H3zM15.5 7.5c3.2 2 3.2 7 0 9zM18 4.2c5.4 3.6 5.4 12 0 15.6v-2.9c3-2.6 3-7.2 0-9.8z",
  film: "M2 4h20v16H2zM4 6v2.5h2.5V6zM4 10.75v2.5h2.5v-2.5zM4 15.5V18h2.5v-2.5zM17.5 6v2.5H20V6zM17.5 10.75v2.5H20v-2.5zM17.5 15.5V18H20v-2.5zM9.5 8v8l6-4z",
  command: "M2 4h20v16H2zM5.5 8.3 9.2 12l-3.7 3.7 1.8 1.8L12.8 12 7.3 6.5zM12.5 15v2.5H18V15z",
  award:
    "M12 2a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 3.2 1.3 2.5 2.7.4-2 2 .5 2.7-2.5-1.3-2.5 1.3.5-2.7-2-2 2.7-.4zM7 16.4 5.5 22.5 12 20l6.5 2.5-1.5-6.1a9 9 0 0 1-10 0z",
  crown: "M2.5 6.5 7.5 11 12 3.5 16.5 11l5-4.5L19.5 19h-15z",
} as const;
export type ShooterIcon = keyof typeof PATHS;

/** Its path data, for a drawing that has it as a part. */
export const outlineOf = (name: ShooterIcon): string => PATHS[name];
const path = (name: ShooterIcon, className = ""): string => `<path${className && ` class="${className}"`} fill-rule="evenodd" d="${PATHS[name]}"></path>`;
export const icon = (name: ShooterIcon): string => `<svg class="ic ${name}" viewBox="0 0 24 24" aria-hidden="true">${path(name)}</svg>`;
/** One drawing out of several: that of the class its row, or the widget, has. */
export const iconFor = (kinds: Readonly<Record<string, ShooterIcon>>): string =>
  `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${Object.entries(kinds)
    .map(([kind, name]) => path(name, `on-${kind}`))
    .join("")}</svg>`;
export const iconForCss = (kinds: Readonly<Record<string, ShooterIcon>>): string => css`
.ic [class^="on-"] {
  display: none;
}

${Object.keys(kinds)
  .map((kind) => `.${kind} .on-${kind}`)
  .join(",\n")} {
  display: inline;
}
`;

export const EVENT_KINDS = { follow: "follow", sub: "sub", gift: "gift", cheer: "cheer", raid: "raid", donation: "donation" } as const;
export const TOP_KINDS = {
  "top-cheerer": "cheer",
  "top-gifter": "gift",
  "biggest-donation": "donation",
  "top-donor": "follow",
  "biggest-cheer": "cheer",
  "biggest-raid": "raid",
} as const;
