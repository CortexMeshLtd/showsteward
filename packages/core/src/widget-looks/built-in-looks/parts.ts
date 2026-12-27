/** The CSS the built-in looks have in common. */
export interface BuiltIn {
  readonly html: string;
  readonly css: string;
  /** The HTML of "Almost empty". */
  readonly empty: string;
}

/** Room round the card for its glow, which the widget's box cuts off. */
export const BOX = `body {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: var(--ss-align);
  padding: 46px;
}`;

export const card = (extra: string): string => `.card {
  box-sizing: border-box;
  max-width: 100%;
  padding: 17px 31px;
  font: 700 calc(35px * var(--ss-size)) / 1.3 var(--ss-font);
  color: var(--ss-card-text);
  background: var(--ss-card);
  border: 4px solid var(--ss-accent);
  border-radius: 21px;
  box-shadow: 0 0 46px color-mix(in srgb, var(--ss-accent) 45%, transparent);
  overflow-wrap: anywhere;${extra}
}`;

export const label = (px: number): string => `.label {
  font-size: calc(${px}px * var(--ss-size));
  letter-spacing: 0.3em;
  text-transform: uppercase;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--ss-accent);
}`;

/** A short pop when there is a new one. */
export const pop = (scale: number): string => `@keyframes pop {
  30% {
    transform: scale(${scale});
  }
}`;

/** The small words above the rest take no room when there are none. */
export const NO_LABEL = `.label:empty {
  display: none;
}`;

/** A drawing in the accent colour. `path`: the approved icons' own (packages/player/src/animation/icons.ts). */
export const ICONS = {
  heart: "M12 20S4 14.5 4 9a4.2 4.2 0 0 1 8-2 4.2 4.2 0 0 1 8 2c0 5.5-8 11-8 11z",
  star: "m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z",
  gift: "M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7S10.5 3 8 3a2 2 0 0 0 0 4zM12 7s1.5-4 4-4a2 2 0 0 1 0 4z",
  zap: "M13 2 4 14h7l-1 8 9-12h-7z",
  send: "M21 3 3 10.5l7 3 3 7zM10 13.5 21 3",
  dollar: "M12 3v18M16.5 7.5C16 6 14.5 5 12 5 9.5 5 8 6.2 8 8s1.5 2.7 4 3.3 4.5 1.5 4.5 3.7-2 3.5-4.5 3.5-4.2-1-4.7-3",
  note: "M9 18V5l11-2v13M4 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M15 16a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
} as const;

/** The row's own picture: each kind of row has its class, and shows the drawing of the same name. */
export const rowIcons = (indent: string, icons: Readonly<Record<string, keyof typeof ICONS>>): string =>
  Object.entries(icons)
    .map(([kind, icon]) => `${indent}<path class="on-${kind}" d="${ICONS[icon]}" />`)
    .join("\n");
export const rowIconsCss = (icons: Readonly<Record<string, unknown>>, px: string): string => `.icon {
  flex: none;
  width: ${px};
  height: ${px};
  fill: none;
  stroke: var(--ss-accent);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* One drawing for each kind of row. */
.icon path {
  display: none;
}

${Object.keys(icons)
  .map((kind) => `.${kind} .on-${kind}`)
  .join(",\n")} {
  display: inline;
}`;
