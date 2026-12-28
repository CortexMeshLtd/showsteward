/**
 * Which of a theme's settings do anything (decision 91): a setting is CSS variables (protocol theme-style.ts), so a part
 * whose HTML and CSS name none of them is drawn the same however it is set, and the quick edit screen leaves it out.
 */
import { overlayTheme, type OverlayThemeId, type OwnThemePart, type ThemeKnob } from "@showsteward/protocol";
import { THEME_HTML } from "./index.js";
import { partOfKind, type ThemeKind } from "./theme-html.js";

/** What the quick edit screen has for every part. */
export type PartSetting = "text" | "accent" | "font" | "size" | "corners" | "border" | "shadow" | "background";
const NAMED: Readonly<Record<PartSetting, RegExp>> = {
  text: /--ss-card-text\b/,
  // Words with a glow, and a border's colour, are in it too.
  accent: /--ss-(?:accent|main|shadow|text-shadow)\b/,
  font: /--ss-font\b/,
  size: /--ss-size\b/,
  corners: /--ss-corners\b/,
  border: /--ss-border\b/,
  shadow: /--ss-(?:text-)?shadow\b/,
  background: /--ss-(?:card(?!-text)|fill-)/,
};

export interface PartUses {
  readonly settings: ReadonlySet<PartSetting>;
  /** The theme's own settings that show in this part, in the theme's order. One can show in several. */
  readonly knobs: readonly ThemeKnob[];
}

/** The same for any words of CSS. `shadows`: the theme's own, which may have its settings in them. */
export function usesIn(css: string, all: readonly ThemeKnob[], shadows: OverlayThemeId | null = null): PartUses {
  const said = css.replace(/\/\*[^]*?\*\//g, "");
  const settings = new Set((Object.keys(NAMED) as PartSetting[]).filter((setting) => NAMED[setting].test(said)));
  const words = shadows && settings.has("shadow") ? said + JSON.stringify(overlayTheme(shadows).shadows ?? {}) : said;
  return { settings, knobs: all.filter(({ key }) => new RegExp(`--ss-x-${key}(?![\\w-])`).test(words)) };
}

const known = new Map<string, PartUses>();
/** What a part of one of ShowSteward's themes uses, in any of the things it draws. `set`: whose alerts it has, where they aren't its own. */
export function partUses(theme: OverlayThemeId, part: OwnThemePart, set: OverlayThemeId = theme): PartUses {
  const key = `${theme} ${part} ${set}`;
  let uses = known.get(key);
  if (!uses) {
    const kinds = Object.entries(THEME_HTML[theme]).filter(([kind]) => partOfKind(kind as ThemeKind) === part);
    const from = (theme: OverlayThemeId, of: typeof kinds): PartUses => {
      const { knobs } = overlayTheme(theme);
      const said = usesIn(of.map(([, { html, css }]) => html + css).join("\n"), knobs, theme);
      return { ...said, knobs: knobs.filter((k) => said.knobs.includes(k) || k.toldTo === part) };
    };
    const mine = from(
      theme,
      kinds.filter(([kind]) => kind !== "alert" || set === theme),
    );
    if (set === theme || part !== "alerts") uses = mine;
    else {
      const its = from(set, [["alert", THEME_HTML[set].alert]]);
      const more = its.knobs.filter(({ key }) => !mine.knobs.some((k) => k.key === key));
      uses = { settings: new Set([...mine.settings, ...its.settings]), knobs: [...more, ...mine.knobs] };
    }
    known.set(key, uses);
  }
  return uses;
}
