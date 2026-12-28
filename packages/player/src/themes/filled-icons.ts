/** Small filled drawings, in the colour of the words beside them, for themes that carve or cut theirs rather than line them. All our own. */
import { html } from "./theme-html.js";

export const FILLED = {
  follow: "M12 21C5 15.5 2.5 12 2.5 8.4 2.5 5.4 4.8 3.2 7.5 3.2c1.9 0 3.5 1 4.5 2.6 1-1.6 2.6-2.6 4.5-2.6 2.7 0 5 2.2 5 5.2C21.5 12 19 15.5 12 21z",
  sub: "m12 2 3 6.4 7 .9-5.2 4.8 1.4 6.9L12 17.6 5.8 21l1.4-6.9L2 9.3l7-.9z",
  gift: "M3 8h8v4H3zM13 8h8v4h-8zM4 13.5h7V21H4zM13 13.5h7V21h-7zM12 7C9 7 6.5 6 6.5 4.2 6.5 2 10.5 1.8 12 5.5 13.5 1.8 17.5 2 17.5 4.2 17.5 6 15 7 12 7z",
  cheer: "M13.5 2 4 14h6.5L9.5 22 20 9.5h-7z",
  raid: "M2 9h11V4l9 8-9 8v-5H2z",
  donation: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z",
  note: "M9 18.5a3.2 2.7 0 1 1-2-2.5V4l13-2.5v13.8a3.2 2.7 0 1 1-2-2.5V6.5L9 8.3z",
  check: "M9.5 20 2.5 13l3-3 4 4L18.5 4.5l3 3z",
  cross: "M5 2.5 12 9.5l7-7L21.5 5l-7 7 7 7-2.5 2.5-7-7-7 7L2.5 19l7-7-7-7z",
  lock: "M7 10V7.5a5 5 0 0 1 10 0V10h2v11H5V10zm3 0h4V7.5a2 2 0 0 0-4 0z",
  speech: "M2.5 3.5h19V17H12l-5.5 4.5V17h-4z",
  sound: "M3 9h4.5L13 4v16l-5.5-5H3zM15.5 8.5c3 1.6 3 5.4 0 7zM18 5c5.3 3 5.3 11 0 14l-1-1.9c3.8-2.3 3.8-7.9 0-10.2z",
  command: "M3 4.5h18v15H3zM6.5 8v2.5L9 12l-2.5 1.5V16l5-4zM12.5 14v2H18v-2z",
  reward: "M12 1.5a7 7 0 0 1 4.5 12.4L18.5 22 12 18.5 5.5 22l2-8.1A7 7 0 0 1 12 1.5zm0 3.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z",
  replay: "M3 4h18v16H3zM9.5 7.5v9l7-4.5z",
} as const;
export type FilledIcon = keyof typeof FILLED;

export const filled = (name: FilledIcon): string =>
  html`<svg class="ic ${name}" viewBox="0 0 24 24"><path fill-rule="evenodd" d="${FILLED[name]}"></path></svg>`;

/** One drawing for each kind of row: the row's class shows the one of its name. */
export const filledFor = (kinds: Readonly<Record<string, FilledIcon>>): string =>
  html`<svg class="ic" viewBox="0 0 24 24">${Object.entries(kinds)
    .map(([kind, name]) => `<path class="on-${kind}" fill-rule="evenodd" d="${FILLED[name]}"></path>`)
    .join("")}</svg>`;
export const filledForCss = (kinds: Readonly<Record<string, FilledIcon>>): string =>
  `.ic [class^="on-"] {\n  display: none;\n}\n\n${Object.keys(kinds)
    .map((kind) => `.${kind} .on-${kind}`)
    .join(",\n")} {\n  display: inline;\n}\n`;

export const EVENT_ICONS = { follow: "follow", sub: "sub", gift: "gift", cheer: "cheer", raid: "raid", donation: "donation" } as const satisfies Record<
  string,
  FilledIcon
>;
export const TOP_ICONS = {
  "top-cheerer": "cheer",
  "top-gifter": "gift",
  "biggest-donation": "donation",
  "top-donor": "follow",
  "biggest-cheer": "cheer",
  "biggest-raid": "raid",
} as const satisfies Record<string, FilledIcon>;
