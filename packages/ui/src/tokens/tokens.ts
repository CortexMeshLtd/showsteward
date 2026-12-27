/**
 * Token names as typed constants, for code that sets or reads them (CSSOM, the gallery).
 * The values live in tokens.css; tokens.unit.test.ts checks every name here exists there.
 */

export const THEMES = ["dark", "light"] as const;
export type Theme = (typeof THEMES)[number];

/** S-19 accent colours ([data-accent] in tokens.css; pink is each theme's own). The same list as the protocol's ACCENTS. */
export const ACCENT_COLOURS = ["pink", "cyan", "violet", "green", "amber"] as const;
export type AccentColour = (typeof ACCENT_COLOURS)[number];

export const DENSITIES = ["comfortable", "compact"] as const;
export type Density = (typeof DENSITIES)[number];

/** Colour roles. Each theme defines every one. */
export const COLOR_TOKENS = [
  "--bg-0",
  "--bg-1",
  "--bg-2",
  "--bg-3",
  "--bg-4",
  "--line",
  "--line-strong",
  "--control-edge",
  "--text",
  "--text-2",
  "--text-3",
  "--accent",
  "--accent-ink",
  "--accent-fg",
  "--info",
  "--info-ink",
  "--good",
  "--warn",
  "--bad",
  "--focus",
] as const;
export type ColorToken = (typeof COLOR_TOKENS)[number];

/** Tints derived from a colour role (color-mix), shared by both themes. */
export const TINT_TOKENS = ["--accent-soft", "--info-soft", "--good-soft", "--warn-soft", "--bad-soft", "--bad-edge"] as const;
export type TintToken = (typeof TINT_TOKENS)[number];

export const SIZE_TOKENS = [
  "--fs-xs",
  "--fs-sm",
  "--fs-label",
  "--fs-nav",
  "--fs-lg",
  "--fs-h3",
  "--fs-h2",
  "--fs-h1",
  "--fs",
  "--space-1",
  "--space-2",
  "--space-3",
  "--space-4",
  "--space-5",
  "--space-6",
  "--space-7",
  "--r-xs",
  "--r-sm",
  "--r",
  "--r-lg",
  "--ctl",
  "--pad",
  "--gap",
] as const;
export type SizeToken = (typeof SIZE_TOKENS)[number];

export const MOTION_TOKENS = ["--dur-fast", "--dur", "--dur-slow", "--ease"] as const;
export const LAYER_TOKENS = ["--z-tooltip", "--z-popover", "--z-drawer", "--z-dialog", "--z-toast"] as const;

export type Token = ColorToken | TintToken | SizeToken | (typeof MOTION_TOKENS)[number] | (typeof LAYER_TOKENS)[number];

export function setDensity(el: HTMLElement, density: Density): void {
  el.dataset.density = density;
}

/**
 * Pairs whose contrast matters, checked in both themes against WCAG 2.2 AA:
 * 4.5:1 for text, 3:1 for non-text parts of controls and focus rings (1.4.11).
 * `on` may be a tint, which is composited over `over` first.
 */
export interface ContrastPair {
  fg: ColorToken | `--badge-${string}`;
  on: ColorToken | TintToken | `--badge-${string}`;
  /** The opaque surface under a tint. */
  over?: ColorToken;
  min: 4.5 | 3;
  use: string;
}

const surfaces = ["--bg-0", "--bg-1", "--bg-2", "--bg-3"] as const;
const tones = [
  ["--info", "--info-soft"],
  ["--good", "--good-soft"],
  ["--warn", "--warn-soft"],
  ["--bad", "--bad-soft"],
] as const;

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  ...surfaces.flatMap((on) =>
    (["--text", "--text-2", "--text-3"] as const).map((fg): ContrastPair => ({ fg, on, min: 4.5, use: "body, secondary and hint text" })),
  ),
  { fg: "--text", on: "--bg-4", min: 4.5, use: "toasts, selected rows" },
  { fg: "--text-2", on: "--bg-4", min: 4.5, use: "secondary text on toasts" },
  { fg: "--text-3", on: "--bg-4", min: 4.5, use: "hint text on toasts, pressed and selected rows" },
  ...(["--warn-soft", "--bad-soft"] as const).map((on): ContrastPair => ({
    fg: "--text-3",
    on,
    over: "--bg-2",
    min: 4.5,
    use: "hint text and greyed words on a tinted row",
  })),
  { fg: "--accent-ink", on: "--accent", min: 4.5, use: "primary button label" },
  { fg: "--info-ink", on: "--info", min: 4.5, use: "coach tip text" },
  ...(["--bg-0", "--bg-1", "--bg-2"] as const).map((on): ContrastPair => ({ fg: "--accent-fg", on, min: 4.5, use: "pink text and icons" })),
  ...(["--bg-0", "--bg-1", "--bg-2"] as const).map((over): ContrastPair => ({
    fg: "--accent-fg",
    on: "--accent-soft",
    over,
    min: 4.5,
    use: "selected nav item, accent chip, pressed toggle",
  })),
  ...tones.flatMap(([fg]) => (["--bg-1", "--bg-2", "--bg-3"] as const).map((on): ContrastPair => ({ fg, on, min: 4.5, use: "status text and links" }))),
  ...tones.flatMap(([fg, soft]) =>
    (["--bg-1", "--bg-2"] as const).flatMap((over): ContrastPair[] => [
      { fg, on: soft, over, min: 4.5, use: "status pill, banner icon" },
      { fg: "--text", on: soft, over, min: 4.5, use: "banner title" },
      { fg: "--text-2", on: soft, over, min: 4.5, use: "banner body" },
    ]),
  ),
  ...surfaces.map((on): ContrastPair => ({ fg: "--focus", on, min: 3, use: "focus ring" })),
  ...(["--bg-1", "--bg-2", "--bg-3"] as const).map((on): ContrastPair => ({
    fg: "--control-edge",
    on,
    min: 3,
    use: "input, checkbox, switch and slider edges",
  })),
  ...(["--bg-1", "--bg-2"] as const).map((on): ContrastPair => ({ fg: "--accent", on, min: 3, use: "switch on, checkbox on, selection edge" })),
  { fg: "--badge-mod-fg", on: "--badge-mod-bg", min: 4.5, use: "mod badge" },
  { fg: "--badge-vip-fg", on: "--badge-vip-bg", min: 4.5, use: "VIP badge" },
  { fg: "--badge-sub-fg", on: "--badge-sub-bg", min: 4.5, use: "sub badge" },
];
