/**
 * Themes of the streamer's own (decision 37; mock-ups S-O01's "Your themes", S-O06 theme editor,
 * S-O07 theme files, S-O08 new theme, S-O09 import, S-O10 export, S-O11 delete).
 *
 * - A theme of their own is a copy of a built-in theme or of one of theirs, or one started from
 *   scratch. Each part (alerts, chat, now playing, widgets, name tags) has its own colours, font,
 *   size, corners, border, shadow and background (overlay-player.ts `ownThemePartSchema`).
 * - It keeps the alert set of the theme it was copied from (Clean's from scratch), and the look its
 *   widgets keep their shapes from (Marquee from scratch).
 * - One picture and one font per theme, kept in the media library (copied in, served by the overlay
 *   at /assets/<id>), so OBS needs no file paths.
 * - Shared as a web page anyone can open (decision 73; theme-page.ts), or as one file,
 *   `.showsteward-theme`: settings, plus the picture and font. Only those are ever read back.
 * - Kept in the `overlay-own-themes` settings area. The theme in use is still the `overlay-theme`
 *   area's `theme`, which may be an own theme's id.
 *
 * `ownThemeCssVars` turns a theme into the custom properties the overlay page (player.css) and the
 * window's previews (app.css) both read, so the two draw it the same way.
 */
import { z } from "zod";
import {
  lookHashSchema,
  lookIdSchema,
  OVERLAY_THEME_IDS,
  OWN_THEME_PARTS,
  ownThemeIdSchema,
  ownThemePartsSchema,
  type OverlayThemeFont,
  type OverlayThemeId,
  type OwnThemeFont,
  type OwnThemePart,
  type OwnThemeParts,
  type OwnThemePartStyle,
  type PlayerOwnLook,
} from "./overlay-player.js";
import { addedLookSchema, arrivedLookSchema, leavingLookSchema } from "./look-arriving.js";
import { lookPlaceKey, lookPlaceSchema, themeLooksSchema, themeOnesSchema } from "./look-places.js";
import { readAtSchema } from "./rules.js";
import { LOOK_LIMITS, LOOK_TYPES } from "./widget-look-rules.js";
import { LOOK_TEXT_LIMITS } from "./look-text.js";
import { themeSlug } from "./theme-page.js";

const text = (max: number) => z.string().max(max);
const epochMs = z.number().int().nonnegative();

export const OWN_THEME_LIMITS = {
  /** Theme names, in characters. */
  name: 40,
  /** Themes of their own kept at once. */
  themes: 50,
  /** A theme file's settings, in bytes. */
  settingsBytes: 256 * 1024,
  /** The largest picture and font a theme file may carry (the media library's own limits are lower still). */
  fileBytes: 50 * 1024 * 1024,
  /** The whole theme file. */
  themeFileBytes: 101 * 1024 * 1024,
  /** A picture sent with the import check for its preview; a larger one is previewed without it. */
  previewPictureBytes: 3 * 1024 * 1024,
  /**
   * A font sent with the import check for its preview (S-O09); a larger one is previewed in Nunito until it
   * is added. The Core also keeps the picture and font together within one IPC answer (own-themes.ts inspect).
   */
  previewFontBytes: 3 * 1024 * 1024,
} as const;

/**
 * S-O07: "Pictures bigger than 1920 × 1080 are scaled down so OBS stays smooth." The box is 1920 by
 * 1080 lying down and 1080 by 1920 standing up, as videos are scaled (CONVERT_LIMITS), and the
 * picture keeps its shape.
 */
export const OWN_THEME_PICTURE_FIT = { long: 1920, short: 1080 } as const;

/** Whether a theme's picture is scaled down when it is added (S-O07). */
export const themePictureTooBig = (width: number, height: number): boolean =>
  Math.max(width, height) > OWN_THEME_PICTURE_FIT.long || Math.min(width, height) > OWN_THEME_PICTURE_FIT.short;

/** The size a theme's picture is kept at: the largest of its shape that fits the box; its own size when it fits already. */
export function themePictureFit(width: number, height: number): { width: number; height: number } {
  if (!themePictureTooBig(width, height)) return { width, height };
  const factor = Math.min(OWN_THEME_PICTURE_FIT.long / Math.max(width, height), OWN_THEME_PICTURE_FIT.short / Math.min(width, height));
  return { width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)) };
}

export const OWN_THEME_PART_LABELS: Readonly<Record<OwnThemePart, string>> = {
  alerts: "Alerts",
  chat: "Chat",
  "now-playing": "Now playing",
  widgets: "Widgets",
  tags: "Name tags",
};

/** S-O06's font list, in its order; "own" is the theme's own font file. */
export const OWN_THEME_FONT_LABELS: Readonly<Record<OwnThemeFont, string>> = {
  nunito: "Nunito",
  bungee: "Bungee",
  system: "System",
  rounded: "Rounded",
  condensed: "Condensed",
  typewriter: "Typewriter",
  own: "This theme's own",
};

/** The picture formats a theme can use (S-O07: "themes can only use PNG, JPG or WebP pictures"). */
export const OWN_THEME_PICTURE_FORMATS = ["png", "jpeg", "webp"] as const;
/** The font formats (S-O07: "TTF, OTF or WOFF2"). */
export const OWN_THEME_FONT_FORMATS = ["ttf", "otf", "woff2"] as const;

export const ownThemeNameSchema = z
  .string("must be text")
  .trim()
  .min(1, "needs a name")
  .max(OWN_THEME_LIMITS.name, `must be at most ${OWN_THEME_LIMITS.name} characters`);

const assetId = z.string().regex(/^(?!.*\.\.)[a-z0-9][a-z0-9._-]{0,127}$/, "must be an asset name");

/** The theme's own picture: a media library asset, and what S-O07 says about it. */
export const ownThemePictureSchema = z.strictObject({
  asset: assetId,
  name: text(120).min(1),
  format: z.enum(OWN_THEME_PICTURE_FORMATS, "must be PNG, JPG or WebP"),
  bytes: z.number().int().nonnegative(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  added: epochMs,
});
export type OwnThemePicture = z.output<typeof ownThemePictureSchema>;

/** The theme's own font: a media library asset, with the family name the font list shows. */
export const ownThemeFontSchema = z.strictObject({
  asset: assetId,
  name: text(120).min(1),
  family: text(120).min(1),
  format: z.enum(OWN_THEME_FONT_FORMATS, "must be TTF, OTF or WOFF2"),
  bytes: z.number().int().nonnegative(),
  added: epochMs,
});
export type OwnThemeFontFile = z.output<typeof ownThemeFontSchema>;

const builtInId = z.enum(OVERLAY_THEME_IDS, `must be one of ${OVERLAY_THEME_IDS.join(", ")}`);

export const ownThemeSchema = z.strictObject({
  id: ownThemeIdSchema,
  name: ownThemeNameSchema,
  /** "Made from Cosy" (S-O06): the name of the theme it was copied from; null when started from scratch. */
  madeFrom: text(OWN_THEME_LIMITS.name).nullable(),
  /** The built-in look its widgets keep their shapes from (a copy's; Marquee from scratch). */
  look: builtInId,
  /** The alert set it brings (decision 37: the copied theme's; Clean's from scratch). */
  alertSet: builtInId,
  /**
   * An alert set of the streamer's own it brings instead, by id (decision record 59: the
   * "Intermission" theme brings the "Intermission" set). While that set is there, using the theme
   * moves the alerts to it; `alertSet` is what a shared theme file names in its place.
   */
  ownSet: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,31}$/, "must be a set's id")
    .nullable()
    .optional(),
  parts: ownThemePartsSchema,
  /** How each part looked when the theme was made: S-O06's "Back to Cosy's look". */
  origin: ownThemePartsSchema,
  picture: ownThemePictureSchema.nullable(),
  font: ownThemeFontSchema.nullable(),
  /** Decision 76: its own HTML for each kind of widget, by look. Changed by Save, by an import and by a yes to an assistant's suggestion. */
  looks: themeLooksSchema.optional(),
  /** Its HTML for one widget, one alert or one variation, which counts over the kind's and only in this theme. Never in a file of the theme. */
  ones: themeOnesSchema.optional(),
  /** S-O76: made by "Edit" on the built-in theme in use. The first Save puts it on the overlay, if that one is still in use, and takes this away. */
  useOnSave: z.boolean().optional(),
  created: epochMs,
  updated: epochMs,
});
export type OwnTheme = z.output<typeof ownThemeSchema>;

/** S-O43: a web page anyone can open (decision 73), or the file only ShowSteward opens. */
export const themeExportKindSchema = z.enum(["page", "file"], "must be page or file");
export type ThemeExportKind = z.output<typeof themeExportKindSchema>;

/** The `overlay-own-themes` settings area, and what overlayThemes.list returns. Newest first. */
export const ownThemesSettingsSchema = z.strictObject({
  themes: z.array(ownThemeSchema).max(OWN_THEME_LIMITS.themes, `can keep at most ${OWN_THEME_LIMITS.themes} themes of your own`).default([]),
  /** S-O43: the kind picked the last time a theme was exported; the theme page until one is picked. */
  exportKind: themeExportKindSchema.optional(),
});
export type OwnThemesSettings = z.output<typeof ownThemesSettingsSchema>;

// ---------------------------------------------------------------- built-in looks as parts

const part = (base: Partial<OwnThemePartStyle> & Pick<OwnThemePartStyle, "text" | "accent">): OwnThemePartStyle => ({
  font: "nunito",
  size: 100,
  corners: 0,
  borderWidth: 0,
  borderColour: base.accent,
  shadow: "none",
  fill: "none",
  colour: "#000000",
  top: "#000000",
  bottom: "#000000",
  fit: "fill",
  opacity: 100,
  ...base,
});

const allParts = (make: (p: OwnThemePart) => OwnThemePartStyle): OwnThemeParts => Object.fromEntries(OWN_THEME_PARTS.map((p) => [p, make(p)])) as OwnThemeParts;

/** S-O01's font choice on a built-in card, as a part's font ("Theme default" is the theme's own, Nunito). */
export function ownFontOf(font: OverlayThemeFont): OwnThemeFont {
  return font === "theme" ? "nunito" : font;
}

/** The accent each built-in theme draws in (S-O01's first swatch). */
export const BUILT_IN_ACCENTS: Readonly<Record<OverlayThemeId, string>> = { marquee: "#ff5fa8", clean: "#ffffff", neon: "#39f3ff", cosy: "#d9779a" };

/**
 * A built-in theme as the five parts, from the approved mock-ups (O-01 to O-08, sizes at 1080p), with
 * the accent and font the streamer set on its card: what "Make a copy" starts from (S-O08: "A copy
 * takes everything from the theme it is made from, including the accent and font you set on its card").
 */
export function builtInThemeParts(
  id: OverlayThemeId,
  tweak: { accent: string | null; font: OverlayThemeFont } = { accent: null, font: "theme" },
): OwnThemeParts {
  const ac = (tweak.accent ?? BUILT_IN_ACCENTS[id]).toLowerCase();
  const font = ownFontOf(tweak.font);
  switch (id) {
    case "marquee":
      return allParts((p) =>
        part({
          text: "#ffffff",
          accent: p === "chat" ? ac : "#6fd8ee",
          font,
          corners: p === "chat" ? 8 : 23,
          borderWidth: p === "chat" ? 0 : 4,
          borderColour: ac,
          shadow: p === "chat" ? "none" : "glow",
          fill: "gradient",
          colour: "#200c22",
          top: "#200c22",
          bottom: "#100713",
          opacity: 94,
        }),
      );
    case "clean":
      return allParts(() => part({ text: "#ffffff", accent: ac, font, shadow: "soft", borderColour: ac }));
    case "neon":
      return allParts((p) =>
        part({
          text: "#ffffff",
          accent: p === "chat" ? ac : "#ff4fd8",
          font,
          corners: 6,
          borderWidth: p === "chat" ? 0 : 6,
          borderColour: ac,
          shadow: p === "chat" ? "none" : "glow",
          fill: "colour",
          colour: "#060418",
          top: "#060418",
          bottom: "#060418",
          opacity: p === "chat" ? 85 : 76,
        }),
      );
    case "cosy":
      return allParts((p) =>
        part({
          text: "#5a4636",
          accent: ac,
          font,
          corners: p === "alerts" ? 69 : p === "chat" ? 38 : 46,
          borderColour: "#ecc3a8",
          shadow: "soft",
          fill: "colour",
          colour: "#fff4ea",
          top: "#fff4ea",
          bottom: "#f3ddcb",
        }),
      );
  }
}

/** S-O08 "Start from scratch": dark see-through cards, white text, small rounded corners, a soft shadow, no border, the System font. */
export function scratchThemeParts(): OwnThemeParts {
  return allParts(() =>
    part({
      text: "#ffffff",
      accent: "#b9b4c7",
      font: "system",
      corners: 15,
      borderColour: "#ffffff",
      shadow: "soft",
      fill: "colour",
      colour: "#121018",
      top: "#121018",
      bottom: "#0a090f",
      opacity: 86,
    }),
  );
}

/** What the overlay draws an own theme with. */
export function ownThemeLook(theme: Pick<OwnTheme, "parts" | "picture" | "font">): PlayerOwnLook {
  return {
    parts: theme.parts,
    picture: theme.picture?.asset ?? null,
    font: theme.font ? { asset: theme.font.asset, family: theme.font.family } : null,
  };
}

/**
 * The animation stages' prop for an own theme's Alerts part: the built-in alert sets' cards are
 * drawn in it (decision 37; the player's own-card.ts reads it). The Core puts it on every animation
 * stage when it publishes (theme.ts withTheme), and S-O04's preview does the same.
 */
export const OWN_CARD_PROP = "ownCard";

/** What `OWN_CARD_PROP` holds. */
export interface OwnCardProp {
  readonly text: string;
  readonly accent: string;
  readonly font: OwnThemeFont;
  /** Per cent. */
  readonly size: number;
  readonly ownFont: PlayerOwnLook["font"];
}

/** An own theme's Alerts part as the animation stages take it. */
export function ownAlertCard(own: PlayerOwnLook): OwnCardProp {
  const alerts = own.parts.alerts;
  return { text: alerts.text, accent: alerts.accent, font: alerts.font, size: alerts.size, ownFont: own.font };
}

// ---------------------------------------------------------------- drawing: custom properties

/** The short name of each part in the custom properties (`--ss-own-np-bg`). */
export const OWN_THEME_PART_KEYS: Readonly<Record<OwnThemePart, string>> = {
  alerts: "alerts",
  chat: "chat",
  "now-playing": "np",
  widgets: "widgets",
  tags: "tags",
};

const FONT_STACKS: Readonly<Record<Exclude<OwnThemeFont, "own">, string>> = {
  nunito: '"ss-builtin-nunito", "Nunito", "Segoe UI", sans-serif',
  bungee: '"ss-builtin-bungee", "Bungee", "Segoe UI", sans-serif',
  system: 'system-ui, "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "ss-builtin-nunito", "Nunito", sans-serif',
  condensed: '"Bahnschrift SemiCondensed", "Bahnschrift Condensed", "Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", sans-serif',
  typewriter: '"American Typewriter", "Courier Prime", "Courier New", ui-monospace, monospace',
};

/** The name a theme's own font file is loaded under (FontFace), on the page and in the window: the same as an animation's font file (player.ts). */
export const ownFontAlias = (asset: string): string => `ss-font-${asset}`;

/** A part's font as a CSS font list. A theme's own font falls back to Nunito until it loads (or when it is gone). */
export function ownFontStack(font: OwnThemeFont, own: PlayerOwnLook["font"]): string {
  if (font === "own") return own ? `"${ownFontAlias(own.asset)}", ${FONT_STACKS.nunito}` : FONT_STACKS.nunito;
  return FONT_STACKS[font];
}

/** How sizes are written: canvas pixels on the page, container units in the window's small previews. */
export interface OwnThemeUnits {
  px(n: number): string;
  /** The address of a media library asset. */
  asset(id: string): string;
}

const hexAlpha = (hex: string, alpha: number): string =>
  `${hex.toLowerCase()}${Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, "0")}`;

/** The background a part draws behind its words (its opacity is a property of its own). */
export function ownBackground(style: OwnThemePartStyle, picture: string | null, units: OwnThemeUnits): string {
  switch (style.fill) {
    case "none":
      return "none";
    case "colour":
      return style.colour.toLowerCase();
    case "gradient":
      return `linear-gradient(180deg, ${style.top.toLowerCase()}, ${style.bottom.toLowerCase()})`;
    case "picture":
      if (!picture) return style.colour.toLowerCase();
      return style.fit === "tile"
        ? `url("${units.asset(picture)}") 0 0 / auto repeat, ${style.colour.toLowerCase()}`
        : `url("${units.asset(picture)}") center / cover no-repeat, ${style.colour.toLowerCase()}`;
  }
}

/**
 * The custom properties for every part: `--ss-own-<part>-<what>`. Only validated colours, numbers and
 * the page's own font lists go in; a picture is named by its asset id, never a path.
 */
export function ownThemeCssVars(look: PlayerOwnLook, units: OwnThemeUnits): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of OWN_THEME_PARTS) {
    const s = look.parts[p];
    const k = `--ss-own-${OWN_THEME_PART_KEYS[p]}`;
    const glowColour = s.borderWidth > 0 ? s.borderColour : s.accent;
    const boxed = s.fill !== "none";
    const shadow = !boxed
      ? "none"
      : s.shadow === "soft"
        ? `0 ${units.px(8)} ${units.px(30)} #00000073`
        : s.shadow === "glow"
          ? `0 0 ${units.px(46)} ${hexAlpha(glowColour, 0.6)}`
          : s.shadow === "hard"
            ? `${units.px(12)} ${units.px(12)} 0 #00000073`
            : "none";
    // With no card behind the words, the shadow falls on the words themselves (Clean's soft shadow).
    const textShadow = boxed
      ? "none"
      : s.shadow === "soft"
        ? `0 ${units.px(4)} ${units.px(10)} #000000e6, 0 0 ${units.px(31)} #00000099`
        : s.shadow === "glow"
          ? `0 0 ${units.px(19)} ${glowColour.toLowerCase()}`
          : s.shadow === "hard"
            ? `${units.px(4)} ${units.px(4)} 0 #000000b3`
            : "none";
    out[`${k}-fg`] = s.text.toLowerCase();
    out[`${k}-accent`] = s.accent.toLowerCase();
    out[`${k}-font`] = ownFontStack(s.font, look.font);
    out[`${k}-scale`] = String(s.size / 100);
    out[`${k}-radius`] = units.px(s.corners);
    out[`${k}-border`] = s.borderWidth > 0 ? `${units.px(s.borderWidth)} solid ${s.borderColour.toLowerCase()}` : "0 solid transparent";
    out[`${k}-shadow`] = shadow;
    out[`${k}-text-shadow`] = textShadow;
    out[`${k}-bg`] = ownBackground(s, look.picture, units);
    out[`${k}-bg-opacity`] = String(s.opacity / 100);
    // The plain card colour, for animations made with the theme's colours (S-A05 "Match my theme").
    out[`${k}-colour`] = (s.fill === "gradient" ? s.top : s.colour).toLowerCase();
  }
  return out;
}

/** The colours already used in a theme, for S-O06's "In this theme" row: each once, in the order the parts use them. */
export function coloursInTheme(parts: OwnThemeParts): string[] {
  const seen: string[] = [];
  const add = (c: string) => {
    const up = c.toUpperCase();
    if (!seen.includes(up)) seen.push(up);
  };
  for (const p of OWN_THEME_PARTS) {
    const s = parts[p];
    add(s.text);
    add(s.accent);
    if (s.borderWidth > 0) add(s.borderColour);
    if (s.fill === "colour" || s.fill === "picture") add(s.colour);
    if (s.fill === "gradient") {
      add(s.top);
      add(s.bottom);
    }
  }
  return seen;
}

// ---------------------------------------------------------------- methods

/** S-O08 "Start from". */
export const ownThemeStartSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("scratch") }),
  z.object({ kind: z.literal("built-in"), id: builtInId }),
  z.object({ kind: z.literal("own"), id: ownThemeIdSchema }),
]);
export type OwnThemeStart = z.output<typeof ownThemeStartSchema>;

/** `useOnSave`: "Edit" on the built-in theme in use (S-O76). A copy of one of theirs has its HTML too. */
export const ownThemeCreateParamsSchema = z.object({
  name: ownThemeNameSchema,
  from: ownThemeStartSchema,
  useOnSave: z.boolean().optional(),
  /** How it looks from the first, over what it is made from (an assistant's, decision 79). */
  look: z.object({ parts: ownThemePartsSchema, picture: ownThemePictureSchema.nullable(), font: ownThemeFontSchema.nullable() }).optional(),
});

/**
 * One place whose HTML this Save changes (S-O75). With a `look`: its draft, or its version where it has no draft, is put to
 * use, if it is still the `hash` that was seen. `look` null: "Back to the built-in one" or "Same as the others", which
 * deletes the one there. `revision` is the look's, as last answered; null where there was none.
 */
export const themeHtmlChangeSchema = z.union([
  z.object({ place: lookPlaceSchema, look: lookIdSchema, revision: z.number().int().min(1), hash: lookHashSchema }),
  z.object({ place: lookPlaceSchema, look: z.null(), revision: z.number().int().min(1).nullable() }),
]);
export type ThemeHtmlChange = z.output<typeof themeHtmlChangeSchema>;

/** S-O06 Save: the whole theme as the editor has it. The Core checks the picture and font are its own assets. */
export const ownThemeSaveParamsSchema = z.object({
  id: ownThemeIdSchema,
  name: ownThemeNameSchema,
  parts: ownThemePartsSchema,
  picture: ownThemePictureSchema.nullable(),
  font: ownThemeFontSchema.nullable(),
  /** The places whose HTML changed, saved with the rest or not at all. Any other stays as it is. */
  html: z
    .array(themeHtmlChangeSchema)
    .max(LOOK_LIMITS.looks)
    .refine((html) => new Set(html.map((h) => lookPlaceKey(h.place))).size === html.length, "names a place twice")
    .default([]),
  /** The `updated` of the version these changes were made from: see readAtSchema. */
  readAt: readAtSchema.optional(),
  /** The picture or font it no longer uses stays in the media library, so an Undo can put it back (an assistant's change). */
  keepFiles: z.boolean().optional(),
});

/** Why nothing was saved. `place`: the widget or alert whose HTML it is about, which `reason` names; null when it is about the theme itself. */
export const ownThemeSaveResultSchema = z.discriminatedUnion("ok", [
  /** `used`: this first Save put the theme on the overlay (`useOnSave`). */
  z.object({ ok: z.literal(true), theme: ownThemeSchema, used: z.boolean() }),
  z.object({
    ok: z.literal(false),
    why: z.enum(["stale", "gone", "name", "file", "problems", "held", "full", "type"]),
    place: lookPlaceSchema.nullable(),
    reason: text(600),
  }),
]);
export type OwnThemeSaveResult = z.output<typeof ownThemeSaveResultSchema>;

export const ownThemeTargetSchema = z.object({ id: ownThemeIdSchema });

/** S-O11: when the theme is in use, the theme the overlay switches to first (Clean unless chosen). */
export const ownThemeRemoveParamsSchema = z.object({
  id: ownThemeIdSchema,
  switchTo: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "must be a theme id")
    .nullable()
    .default(null),
});

/** A line of a theme page, as plain text (S-O46, S-O48). */
export const themePageLineSchema = z.object({ line: z.number().int().positive(), text: text(200) });
export type ThemePageLine = z.output<typeof themePageLineSchema>;

/**
 * Why a file can't be added (S-O46): `title` and `text` are what to show, as they are written.
 * "line": a value in a theme page needs putting right, and "Check again" is worth offering.
 * "newer": an update helps. "file": the reasons a theme file is refused for (S-O09).
 */
export const themeRefusalSchema = z.object({
  kind: z.enum(["line", "not-theme", "cut-short", "two-themes", "picture", "font", "newer", "too-big", "file"]),
  title: text(200),
  text: text(600),
  /** The mistake's number in the file, with the lines around it; null and none for any other refusal. */
  line: z.number().int().positive().nullable(),
  around: z.array(themePageLineSchema).max(8),
  /** The other mistakes, "Line 41: chat text must be …", and how many there are in all with the first. */
  others: z.array(themePageLineSchema).max(50),
  mistakes: z.number().int().nonnegative(),
});
export type ThemeRefusal = z.output<typeof themeRefusalSchema>;

/** Which of the two a file is (S-O45 "Theme page" or "Theme file" under its name). */
const themeFileFactsSchema = z.object({ name: text(260), bytes: z.number().int().nonnegative(), kind: themeExportKindSchema });

/** S-O09's file, checked: what is inside, or one plain reason it can't be added. */
export const ownThemeInspectionSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    file: themeFileFactsSchema,
    theme: z.object({
      name: ownThemeNameSchema,
      madeFrom: text(OWN_THEME_LIMITS.name).nullable(),
      look: builtInId,
      alertSet: builtInId,
      parts: ownThemePartsSchema,
      picture: z
        .object({
          name: text(120),
          format: z.enum(OWN_THEME_PICTURE_FORMATS),
          width: z.number().int().positive().nullable(),
          height: z.number().int().positive().nullable(),
          bytes: z.number().int().nonnegative(),
        })
        .nullable(),
      font: z.object({ name: text(120), family: text(120), format: z.enum(OWN_THEME_FONT_FORMATS), bytes: z.number().int().nonnegative() }).nullable(),
    }),
    /** The picture for the preview, as a data: address; null when there is none or it is large. */
    previewPicture: z
      .string()
      .max(OWN_THEME_LIMITS.previewPictureBytes * 2)
      .nullable(),
    /**
     * S-O09: the font for the preview, its bytes in base64 (the window loads it from them for the
     * preview only and drops it when the dialog closes; nothing is added to the media library). Null
     * when there is none or it is large.
     */
    previewFont: z
      .string()
      .max(OWN_THEME_LIMITS.previewFontBytes * 2)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/, "must be base64")
      .nullable()
      .default(null),
    /** "You already have a theme called …": the name taken, or null. */
    clash: text(OWN_THEME_LIMITS.name).nullable(),
    /** "Keep both" adds it as this name. */
    keepBothName: ownThemeNameSchema,
    /**
     * S-O52: each widget look in the file, checked by itself, in the file's order. None of them is added unless
     * `overlayThemes.import` names it: without `looks` there, the theme is added and every one of these is left out.
     * Always given; optional so screens made before looks still type check.
     */
    looks: z.array(arrivedLookSchema).max(LOOK_TEXT_LIMITS.looks).optional(),
  }),
  z.object({
    ok: z.literal(false),
    file: themeFileFactsSchema,
    /** S-O09: "It is incomplete, probably because the download stopped early. …", the refusal in one piece. */
    reason: text(900),
    refusal: themeRefusalSchema,
  }),
]);
export type OwnThemeInspection = z.output<typeof ownThemeInspectionSchema>;

export const ownThemeImportParamsSchema = z.object({
  path: z.string().min(1).max(4096),
  /** S-O09: a name that is taken. Keep both adds a number; replace swaps the settings, picture and font. */
  clash: z.enum(["keep-both", "replace"]).default("keep-both"),
  /**
   * S-O53 "Keep it": the hash of each look to add with it, as it was seen. Left out: "Add without the looks". If the file no
   * longer holds one of them, or it doesn't pass, nothing at all is added. With "replace", each is the next version of what
   * the theme has for that kind; what the file has none for stays.
   */
  looks: z.array(lookHashSchema).max(LOOK_TYPES.length).default([]),
});

export const ownThemeImportResultSchema = z.object({
  theme: ownThemeSchema,
  replaced: z.boolean(),
  /** What became of the looks that were named. */
  looks: z.array(addedLookSchema).max(LOOK_TYPES.length).default([]),
  /** The names of the looks in the file that were not added. */
  leftOut: z.array(text(200)).max(LOOK_TEXT_LIMITS.looks).default([]),
});

const filePath = z.string().min(1).max(4096);

/** The window process asks for the theme page or file (never a page of the app's: it names the path). */
export const ownThemeExportParamsSchema = z.object({
  id: ownThemeIdSchema,
  path: filePath,
  kind: themeExportKindSchema,
  /** The kind was picked by hand, so S-O43 starts on it next time. */
  remember: z.boolean().default(false),
  /** The streamer chose this very file in the save dialog and said yes to replacing it. Otherwise a file that is there is left alone. */
  replace: z.boolean().default(false),
  /** S-O51: the looks that are ticked, by id. Left out: none, as a screen that shows no looks can't say what goes. */
  looks: z.array(lookIdSchema).max(LOOK_TYPES.length).default([]),
});

/**
 * S-O43: what exporting a theme would make, asked before anything is written. `page.fits` false is
 * "Too big for a page", with the words for its card; `smallerPicture` is the copy the page gets.
 */
export const ownThemeExportCheckSchema = z.object({
  /** The kind to start on: the last one picked, or the file when the page doesn't fit. */
  kind: themeExportKindSchema,
  picture: z.object({ name: text(120), bytes: z.number().int().nonnegative() }).nullable(),
  font: z.object({ name: text(120), bytes: z.number().int().nonnegative() }).nullable(),
  /** The most a page holds of each. */
  limitBytes: z.number().int().positive(),
  page: z.discriminatedUnion("fits", [
    z.object({ fits: z.literal(true), smallerPicture: z.object({ bytes: z.number().int().nonnegative() }).nullable() }),
    z.object({ fits: z.literal(false), reason: text(600) }),
  ]),
  /** S-O51: the theme's looks. Every one that can go starts ticked; the export names those that are. Always given, as is the room; optional so screens made before looks still type check. */
  looks: z.array(leavingLookSchema).max(LOOK_TYPES.length).optional(),
  /** How many widgets and alerts have HTML of their own in the theme. That never goes with it (decision 76). */
  ones: z.number().int().nonnegative().optional(),
  /** The room there is for looks in a page, of which each takes its `pageBytes`. Ticks that come to more make the page too big. */
  lookRoomBytes: z.number().int().nonnegative().optional(),
});
export type OwnThemeExportCheck = z.output<typeof ownThemeExportCheckSchema>;

/**
 * S-O47 "Make a theme by hand": a theme page to change in a text editor. Nothing is added to the
 * streamer's own themes. The window process names `path`, and lets through only a picture and a
 * font chosen on that window.
 */
export const themePageMakeParamsSchema = z.object({
  name: ownThemeNameSchema,
  from: z.discriminatedUnion("kind", [z.object({ kind: z.literal("scratch") }), z.object({ kind: z.literal("built-in"), id: builtInId })]),
  picture: filePath.nullable().default(null),
  font: filePath.nullable().default(null),
  path: filePath,
});

export const ownThemeExportResultSchema = z.discriminatedUnion("saved", [
  z.object({
    saved: z.literal(true),
    bytes: z.number().int().nonnegative(),
    picture: text(120).nullable(),
    font: text(120).nullable(),
    /** S-O48: a few of the page's lines, to show the part to change. None for a theme file. */
    lines: z.array(themePageLineSchema).max(12).default([]),
    /** What the looks that went in it are for: "Goal bar". */
    looks: z.array(text(40)).max(LOOK_TYPES.length).default([]),
  }),
  /** S-O10 "couldn't be exported": the reason and a way round it, in plain words. */
  z.object({ saved: z.literal(false), title: text(200), reason: text(600), bytes: z.number().int().nonnegative() }),
]);
export type OwnThemeExportResult = z.output<typeof ownThemeExportResultSchema>;

// ---------------------------------------------------------------- the theme file

export const THEME_FILE_EXTENSION = ".showsteward-theme";
export const THEME_FILE_FORMAT = "showsteward-theme";
export const THEME_FILE_VERSION = 1;

/** theme.json inside the file: settings only. The picture and font sit beside it as files of their own. */
export const themeFileSettingsSchema = z.strictObject({
  format: z.literal(THEME_FILE_FORMAT),
  version: z.number().int().min(1),
  name: ownThemeNameSchema,
  madeFrom: text(OWN_THEME_LIMITS.name).nullable(),
  look: builtInId,
  alertSet: builtInId,
  parts: ownThemePartsSchema,
  picture: z.strictObject({ name: text(120).min(1), format: z.enum(OWN_THEME_PICTURE_FORMATS) }).nullable(),
  font: z.strictObject({ name: text(120).min(1), family: text(120).min(1), format: z.enum(OWN_THEME_FONT_FORMATS) }).nullable(),
});
export type ThemeFileSettings = z.output<typeof themeFileSettingsSchema>;

/** The file's name for a theme: "Creeper Cosy" is "creeper-cosy.showsteward-theme". */
export const themeFileName = (name: string): string => `${themeSlug(name)}${THEME_FILE_EXTENSION}`;

/** A file worth checking as a theme when it is dropped on the window: a theme file, or any web page. */
export const mayBeTheme = (fileName: string): boolean => /\.(?:showsteward-theme|html?)$/i.test(fileName);

/** "Midnight Arcade (2)": the first free name with a number. */
export function freeThemeName(name: string, taken: (name: string) => boolean): string {
  if (!taken(name)) return name;
  for (let n = 2; n < 1000; n++) {
    const suffix = ` (${n})`;
    const candidate = `${name.slice(0, OWN_THEME_LIMITS.name - suffix.length).trimEnd()}${suffix}`;
    if (!taken(candidate)) return candidate;
  }
  return name;
}
