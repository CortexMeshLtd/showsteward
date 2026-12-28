import type { ThemeHtml } from "../theme-html.js";

export const CLASSIC_THEMES = ["marquee", "clean", "neon", "cosy"] as const;
export type ClassicTheme = (typeof CLASSIC_THEMES)[number];

/** One widget's HTML for the four themes, and what each of them does its own way: CSS after everybody's. */
export type ClassicHtml = ThemeHtml & { readonly [theme in ClassicTheme]?: string };
