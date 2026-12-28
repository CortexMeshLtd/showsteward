/**
 * The fonts ShowSteward's themes are drawn in, and which files hold them. Every one is OFL (SOURCES.md beside the files has the list),
 * is in the app, and is loaded by the overlay page only when a theme on it uses it.
 */
import { builtInFont } from "./animation-look.js";

export interface ThemeFont {
  readonly id: string;
  readonly name: string;
  readonly files: readonly ThemeFontFile[];
}
export interface ThemeFontFile {
  /** Its name under /assets/. */
  readonly asset: string;
  readonly weight: string;
  readonly style: "normal" | "italic";
  /** The letters it holds; left out: all there are. */
  readonly range?: string;
}

/** What Google Fonts splits every family into: Western Europe, and the rest of the Latin letters. */
const RANGES = {
  latin:
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext":
    "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0305-0307,U+0309-0328,U+032A-036F,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020-2021,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
} as const;

/** `weights`: with an i after an italic one. */
const family = (id: string, name: string, weights: readonly string[]): ThemeFont => ({
  id,
  name,
  files: weights.flatMap((w) =>
    (Object.keys(RANGES) as (keyof typeof RANGES)[]).map((part) => ({
      asset: `${id}-${w}-${part}.woff2`,
      weight: String(parseInt(w, 10)),
      style: w.endsWith("i") ? ("italic" as const) : ("normal" as const),
      range: RANGES[part],
    })),
  ),
});
/** One that an animation can use as well, in one file for every weight. */
const own = (id: string): ThemeFont => {
  const { family: name, weightRange, asset, italicAsset } = builtInFont(id)!;
  const weight = weightRange.join(" ");
  return { id, name, files: [{ asset: asset!, weight, style: "normal" }, ...(italicAsset ? [{ asset: italicAsset, weight, style: "italic" as const }] : [])] };
};

/** In the order a theme's font list has them. Only the weights a theme uses are in the app. */
export const THEME_FONTS: readonly ThemeFont[] = [
  own("nunito"),
  own("bungee"),
  family("alegreya-sans", "Alegreya Sans", ["700", "800"]),
  family("alegreya-sans-sc", "Alegreya Sans SC", ["700"]),
  family("almendra", "Almendra", ["700"]),
  family("baloo-2", "Baloo 2", ["600", "700", "800"]),
  family("barlow-condensed", "Barlow Condensed", ["600", "700", "800"]),
  family("fugaz-one", "Fugaz One", ["400"]),
  family("jolly-lodger", "Jolly Lodger", ["400"]),
  family("kanit", "Kanit", ["500", "500i", "600i"]),
  family("lilita-one", "Lilita One", ["400"]),
  family("metamorphous", "Metamorphous", ["400"]),
  family("patrick-hand", "Patrick Hand", ["400"]),
  family("saira-semi-condensed", "Saira Semi Condensed", ["600", "700"]),
  family("saira-stencil-one", "Saira Stencil One", ["400"]),
  family("sniglet", "Sniglet", ["800"]),
  family("vt323", "VT323", ["400"]),
];

export const themeFont = (id: string): ThemeFont | undefined => THEME_FONTS.find((f) => f.id === id);
/** The name its files are loaded under on the overlay page. */
export const themeFontAlias = (id: string): string => `ss-builtin-${id}`;
/** The fonts of ShowSteward's own named in a CSS font list. */
export const themeFontsIn = (list: string): readonly ThemeFont[] => THEME_FONTS.filter((f) => list.includes(`"${themeFontAlias(f.id)}"`));
