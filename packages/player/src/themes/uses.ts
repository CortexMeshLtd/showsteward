/**
 * Which of a theme's settings do anything (decision 91): a setting is CSS variables (protocol theme-style.ts), so a part
 * whose HTML and CSS name none of them is drawn the same however it is set, and the quick edit screen leaves it out.
 * Where the streamer has HTML of their own, it is that HTML which counts.
 */
import { overlayTheme, type OverlayThemeId, type OwnThemePart, type ThemeKnob } from "@showsteward/protocol";
import { THEME_HTML } from "./index.js";
import { partOfKind, type ThemeHtml, type ThemeKind } from "./theme-html.js";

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
  const said = css.replace(/\/\*[^]*?(?:\*\/|$)/g, "");
  const settings = new Set((Object.keys(NAMED) as PartSetting[]).filter((setting) => NAMED[setting].test(said)));
  const words = shadows && settings.has("shadow") ? said + JSON.stringify(overlayTheme(shadows).shadows ?? {}) : said;
  return { settings, knobs: all.filter(({ key }) => new RegExp(`--ss-x-${key}(?![\\w-])`).test(words)) };
}

/** HTML of the streamer's own in a theme. */
export interface OwnPlaceHtml {
  readonly kind: ThemeKind;
  readonly html: string;
  readonly css: string;
  /** Nothing of this kind is drawn with the theme's own HTML any more. Not so for one widget's or alert's, or for HTML that can't be drawn yet. */
  readonly instead: boolean;
}

function workOut(theme: OverlayThemeId, part: OwnThemePart, set: OverlayThemeId, own: readonly OwnPlaceHtml[]): PartUses {
  const gone = new Set(own.filter((o) => o.instead).map((o) => o.kind));
  const from = (theme: OverlayThemeId, draws: (kind: ThemeKind) => boolean): PartUses => {
    const { knobs } = overlayTheme(theme);
    const builtIn = (Object.entries(THEME_HTML[theme]) as [ThemeKind, ThemeHtml][]).filter(([kind]) => draws(kind) && !gone.has(kind)).map(([, its]) => its);
    const theirs = own.filter(({ kind }) => draws(kind));
    const said = usesIn([...builtIn, ...theirs].map(({ html, css }) => html + css).join("\n"), knobs, theme);
    return { ...said, knobs: knobs.filter((k) => said.knobs.includes(k) || k.toldTo === part) };
  };
  const itsAlerts = set !== theme && part === "alerts";
  const mine = from(theme, (kind) => partOfKind(kind) === part && !(itsAlerts && kind === "alert"));
  if (!itsAlerts) return mine;
  const its = from(set, (kind) => kind === "alert");
  const more = its.knobs.filter(({ key }) => !mine.knobs.some((k) => k.key === key));
  return { settings: new Set([...mine.settings, ...its.settings]), knobs: [...more, ...mine.knobs] };
}

const known = new Map<string, PartUses>();
/**
 * What a part of one of ShowSteward's themes uses, in any of the things it draws. `set`: whose alerts it has, where they
 * aren't its own. `own`: the HTML the streamer has written for things in it.
 */
export function partUses(theme: OverlayThemeId, part: OwnThemePart, set: OverlayThemeId = theme, own: readonly OwnPlaceHtml[] = []): PartUses {
  const here = own.filter(({ kind }) => partOfKind(kind) === part);
  if (here.length > 0) return workOut(theme, part, set, here);
  const key = `${theme} ${part} ${set}`;
  let uses = known.get(key);
  if (!uses) known.set(key, (uses = workOut(theme, part, set, [])));
  return uses;
}
