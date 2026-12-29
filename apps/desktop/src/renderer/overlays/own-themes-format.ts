/**
 * Themes of the streamer's own (decision 37): the words and sums for S-O01's "Your themes", a
 * theme's Look (S-O06), its files (S-O07) and the new, import, export and delete dialogs (S-O08 to
 * S-O11). Pure, so it is tested alone. Sharing one (S-O43 to S-O48) is in theme-share-format.ts.
 */
import {
  knobNow,
  lookPlaceOf,
  lookPlaceType,
  OVERLAY_THEMES,
  overlayTheme,
  OWN_THEME_FONT_LABELS,
  OWN_THEME_LIMITS,
  OWN_THEME_PART_LABELS,
  OWN_THEME_PARTS,
  ownThemeLook,
  type LookContent,
  type OverlayThemeId,
  type OwnTheme,
  type OwnThemeFont,
  type OwnThemeFontFile,
  type OwnThemePart,
  type OwnThemeParts,
  type OwnThemePartStyle,
  type OwnThemePicture,
  type OwnThemeStart,
  type PlayerOwnLook,
  type ThemeKnobValues,
} from "@showsteward/protocol";
import { partUses, type OwnPlaceHtml, type PartUses } from "@showsteward/player/theme-html";
import { spelt, type IconName } from "@showsteward/ui";
import { dateLocale } from "../language.js";
import { sameContent } from "./place-draft.js";

/** What a theme (or the editor's draft of one) draws with. */
export const draftLook = (draft: Pick<OwnTheme, "parts" | "knobs" | "picture" | "font">): PlayerOwnLook => ownThemeLook(draft);

// ---------------------------------------------------------------- S-O01

/** S-O01: "Your themes sit above the built-in ones, newest first." */
export const newestFirst = (themes: readonly OwnTheme[]): OwnTheme[] => [...themes].sort((a, b) => b.created - a.created);

/** S-O01's line under an own theme's name: "Your copy of Cosy · its own picture and font". */
export function ownThemeLine(theme: Pick<OwnTheme, "madeFrom" | "picture" | "font">): string {
  const from = theme.madeFrom === null ? "Started from scratch" : `Your copy of ${theme.madeFrom}`;
  const files =
    theme.picture && theme.font ? "its own picture and font" : theme.picture ? "its own picture, a built-in font" : theme.font ? "its own font" : null;
  return [from, files].filter(Boolean).join(" · ");
}

/** The name the theme in use goes by, built-in or own; null when it is not there (it then draws as Marquee). */
export function themeNameOf(id: string, own: readonly Pick<OwnTheme, "id" | "name">[]): string | null {
  return OVERLAY_THEMES.find((t) => t.id === id)?.name ?? own.find((t) => t.id === id)?.name ?? null;
}

/** S-O01's toast after a theme is used. `alerts`: how many alerts play something else now (decision 92). */
export const themeUsedToast = (name: string, alerts: number): { title: string; text: string } => ({
  title: `${name} is on your stream`,
  text: alerts > 0 ? "All your alerts changed with it. Your layout stays as it is." : "Your layout and settings stay as they are.",
});

// ---------------------------------------------------------------- S-O08 new theme

export type StartChoice = { kind: "scratch" } | { kind: "built-in"; id: OverlayThemeId } | { kind: "own" };

/** S-O08: "The name starts as the theme's name plus "copy" ("My theme" from nothing)". "My theme 2" when there is one: it is made at one press. */
export function startName(choice: StartChoice, ownName: string | null, own: readonly Pick<OwnTheme, "id" | "name">[] = []): string {
  if (choice.kind === "scratch") {
    for (let n = 1; ; n++) {
      const name = n === 1 ? "My theme" : `My theme ${n}`;
      if (nameProblem(name, own) === null) return name;
    }
  }
  const base = choice.kind === "built-in" ? (OVERLAY_THEMES.find((t) => t.id === choice.id)?.name ?? "Theme") : (ownName ?? "Theme");
  return `${base} copy`.slice(0, OWN_THEME_LIMITS.name);
}

/** The Core's start for a choice; one of their own needs which. */
export function startOf(choice: StartChoice, ownId: string | null): OwnThemeStart | null {
  if (choice.kind === "own") return ownId ? { kind: "own", id: ownId } : null;
  return choice;
}

const sameName = (a: string, b: string): boolean => a.trim().toLocaleLowerCase("en-GB") === b.trim().toLocaleLowerCase("en-GB");

/** S-O08 and S-O06: the name's problem, in words, or null. Two of their themes can't share a name. */
export function nameProblem(name: string, themes: readonly Pick<OwnTheme, "id" | "name">[], except: string | null = null): string | null {
  const clean = name.trim();
  if (!clean) return "Give it a name.";
  if (clean.length > OWN_THEME_LIMITS.name) return `Keep the name to ${OWN_THEME_LIMITS.name} characters or fewer.`;
  return themes.some((t) => t.id !== except && sameName(t.name, clean)) ? `You already have a theme called ${clean}` : null;
}

// ---------------------------------------------------------------- S-O06 editor

export const PART_ICONS: Readonly<Record<OwnThemePart, IconName>> = {
  alerts: "bell",
  chat: "chat",
  "now-playing": "music",
  widgets: "sliders",
  tags: "command",
};

/** S-O06's line under the preview for each part. */
export const PART_NOTES: Readonly<Record<OwnThemePart, string>> = {
  alerts:
    "Follows, subs, gifts, cheers, raids, donations and catch-up alerts. Each alert animation keeps its own movement; these settings style the card it is drawn on, and the small alert of a sound a viewer plays.",
  chat: "Every line of chat on stream, in the main chat box and any other chat box you add.",
  "now-playing": 'The music card that shows the track playing through "ShowSteward Music".',
  widgets: "Text labels, countdowns, counters, goal bars, latest follower and latest donation.",
  tags: "The tag that names the viewer when a command animation or reward effect plays, and the instant replay's frame and Replay tag.",
};

/** What the editor changes and keeps: the theme as it will be saved. */
export interface ThemeDraft {
  name: string;
  /** Whose HTML it is drawn with, and whose its alerts are. Neither changes here. */
  look: OverlayThemeId;
  alertSet: OverlayThemeId;
  parts: OwnThemeParts;
  /** The settings only its look has, by key; one that isn't here is as the look has it. */
  knobs: ThemeKnobValues;
  picture: OwnThemePicture | null;
  font: OwnThemeFontFile | null;
  /**
   * S-O75: the HTML of each widget and alert that has been opened, by its place (lookPlaceKey); null for none of its own. One
   * that isn't here was never opened, so it is as it was saved.
   */
  html: PlacesHtml;
}
export type PlacesHtml = Readonly<Record<string, LookContent | null>>;

export const draftOf = (theme: OwnTheme, html: PlacesHtml = {}): ThemeDraft => ({
  name: theme.name,
  look: theme.look,
  alertSet: theme.alertSet,
  parts: theme.parts,
  knobs: theme.knobs ?? {},
  picture: theme.picture,
  font: theme.font,
  html,
});

/** The HTML of their own in it, for what its settings do (partUses). `draws`: whether the HTML of a place can be drawn; until it can, what it follows is. */
export const ownPlaces = ({ html }: Pick<ThemeDraft, "html">, draws: (key: string) => boolean): OwnPlaceHtml[] =>
  Object.entries(html).flatMap(([key, content]) => {
    const place = content && lookPlaceOf(key);
    return place ? [{ kind: lookPlaceType(place), html: content.html, css: content.css, instead: place.kind === "type" && draws(key) }] : [];
  });

/** Its look's own settings that show in a part, with its HTML or their own: what was set stays the part's when the HTML changes. */
const partKnobs = (draft: ThemeDraft, part: OwnThemePart): PartUses["knobs"] =>
  partUses(
    draft.look,
    part,
    draft.alertSet,
    ownPlaces(draft, () => false),
  ).knobs;

const samePart = (a: OwnThemePartStyle, b: OwnThemePartStyle): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Each part changed since the last save. */
export function changedParts(draft: ThemeDraft, saved: ThemeDraft): OwnThemePart[] {
  return OWN_THEME_PARTS.filter(
    (p) => !samePart(draft.parts[p], saved.parts[p]) || partKnobs(draft, p).some(({ key }) => draft.knobs[key] !== saved.knobs[key]),
  );
}

/** Whether the theme's files differ from the saved ones. */
export const filesChanged = (draft: ThemeDraft, saved: ThemeDraft): boolean =>
  draft.picture?.asset !== saved.picture?.asset || draft.font?.asset !== saved.font?.asset;

/** The places whose HTML isn't as it was saved. */
export const changedHtml = (draft: Pick<ThemeDraft, "html">, saved: Pick<ThemeDraft, "html">): string[] =>
  Object.keys(draft.html).filter((key) => !sameContent(draft.html[key] ?? null, saved.html[key] ?? null));

/** The HTML of one place put in, or null for none of its own. */
export const withHtml = (draft: ThemeDraft, key: string, content: LookContent | null): ThemeDraft =>
  key in draft.html && sameContent(draft.html[key] ?? null, content) ? draft : { ...draft, html: { ...draft.html, [key]: content } };

/** What somebody else changed it to, in a step that had it as it was here; a step with something else keeps that. */
export const swapHtml = (draft: ThemeDraft, key: string, was: LookContent | null, now: LookContent | null): ThemeDraft =>
  key in draft.html && sameContent(draft.html[key] ?? null, was) ? withHtml(draft, key, now) : draft;

/** Whether its name, its parts or its files wait to be saved. HTML waits for Save (changedHtml). */
export const lookChanged = (draft: ThemeDraft, saved: ThemeDraft): boolean =>
  draft.name.trim() !== saved.name.trim() || changedParts(draft, saved).length > 0 || filesChanged(draft, saved);

/** "Alerts and Chat", "Alerts, Chat and Widgets". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** S-O06's "Save your changes to Creeper Cosy?" body. `html`: what each place whose HTML changed is called. */
export const leaveBody = (html: readonly string[]): string =>
  `You changed the HTML of ${listWords(html)}. If you don't save, it goes back to how it was, and nothing on stream changes.`;

/** S-O06's "…" menu: this part takes another part's look (its settings, as they are now). */
export function copyPart(parts: OwnThemeParts, to: OwnThemePart, from: OwnThemePart): OwnThemeParts {
  return { ...parts, [to]: { ...parts[from] } };
}

/** A part as it was in `from`, with its look's own settings. Without any there, they are as the look has them. */
export function partBack(draft: ThemeDraft, part: OwnThemePart, from: { readonly parts: OwnThemeParts; readonly knobs?: ThemeKnobValues }): ThemeDraft {
  const knobs = { ...draft.knobs };
  for (const { key } of partKnobs(draft, part)) {
    const was = from.knobs?.[key];
    if (was === undefined) delete knobs[key];
    else knobs[key] = was;
  }
  return { ...draft, knobs, parts: { ...draft.parts, [part]: from.parts[part] } };
}

/** One setting of a part. */
export function setPart<K extends keyof OwnThemePartStyle>(parts: OwnThemeParts, part: OwnThemePart, key: K, value: OwnThemePartStyle[K]): OwnThemeParts {
  return { ...parts, [part]: { ...parts[part], [key]: value } };
}

/** One setting of every part at once: the accent and the font of the whole theme (S-O06). */
export const setEvery = <K extends "accent" | "font">(parts: OwnThemeParts, key: K, value: OwnThemePartStyle[K]): OwnThemeParts =>
  Object.fromEntries(OWN_THEME_PARTS.map((p) => [p, { ...parts[p], [key]: value }])) as OwnThemeParts;
/** One font for all of it, its own big words too, as a font picked for a built-in theme is (builtInThemeKnobs). */
export const withFont = (draft: ThemeDraft, font: OwnThemeFont): ThemeDraft => ({
  ...draft,
  parts: setEvery(draft.parts, "font", font),
  knobs: {
    ...draft.knobs,
    ...Object.fromEntries(
      overlayTheme(draft.look)
        .knobs.filter((knob) => knob.kind === "font")
        .map(({ key }) => [key, font]),
    ),
  },
});
/** What every part has; null when they differ. */
export function everyPart<K extends "accent" | "font">(parts: OwnThemeParts, key: K): OwnThemePartStyle[K] | null {
  const [first, ...rest] = OWN_THEME_PARTS.map((p) => parts[p][key]);
  return rest.every((value) => value === first) ? first! : null;
}

/** "#B6F36A" from what was typed ("b6f36a", "#B6F36A", "#abc"); null when it is not a colour. */
export function parseHex(raw: string): string | null {
  const t = raw.trim().replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(t)) return `#${t.toLowerCase()}`;
  if (/^[0-9a-f]{3}$/i.test(t))
    return `#${t
      .split("")
      .map((c) => c + c)
      .join("")
      .toLowerCase()}`;
  return null;
}

/** The font list (S-O06): the built-in fonts and, when the theme has one, its own. */
export function fontChoices(font: Pick<OwnThemeFontFile, "family"> | null): {
  builtIn: { value: OwnThemeFont; label: string }[];
  own: { value: "own"; label: string } | null;
} {
  const builtIn = (Object.keys(OWN_THEME_FONT_LABELS) as OwnThemeFont[])
    .filter((f) => f !== "own")
    .map((value) => ({ value, label: OWN_THEME_FONT_LABELS[value] }));
  return { builtIn, own: font ? { value: "own", label: `${font.family} (this theme's own)` } : null };
}

// ---------------------------------------------------------------- S-O07 theme files

/** The parts that use the theme's picture (a Picture background) or font. */
export function partsUsing(parts: OwnThemeParts, what: "picture" | "font"): OwnThemePart[] {
  return OWN_THEME_PARTS.filter((p) => (what === "picture" ? parts[p].fill === "picture" : parts[p].font === "own"));
}

/** The fonts its words are in: "Jolly Lodger, Alegreya Sans". */
export const fontsIn = ({ look, parts, knobs, font }: Pick<ThemeDraft, "look" | "parts" | "knobs" | "font">): string => {
  const used = [
    ...overlayTheme(look)
      .knobs.filter((knob) => knob.kind === "font")
      .map((knob) => knobNow(knob, knobs, font !== null) as OwnThemeFont),
    ...OWN_THEME_PARTS.map((p) => parts[p].font),
  ];
  return [...new Set(used)].map((f) => (f === "own" && font ? font.family : OWN_THEME_FONT_LABELS[f])).join(", ");
};

/** Removing the picture: the parts that used it go back to their background colour (S-O07). */
export function withoutPicture(parts: OwnThemeParts): OwnThemeParts {
  return Object.fromEntries(OWN_THEME_PARTS.map((p) => [p, parts[p].fill === "picture" ? { ...parts[p], fill: "colour" } : parts[p]])) as OwnThemeParts;
}

/** Removing the font: the parts that used it go back to Nunito (S-O07). */
export function withoutFont(parts: OwnThemeParts): OwnThemeParts {
  return Object.fromEntries(OWN_THEME_PARTS.map((p) => [p, parts[p].font === "own" ? { ...parts[p], font: "nunito" } : parts[p]])) as OwnThemeParts;
}

/** S-O07's remove-the-picture question. */
export function removePictureBody(draft: ThemeDraft): string {
  const using = partsUsing(draft.parts, "picture").map((p) => OWN_THEME_PART_LABELS[p]);
  if (using.length === 0) return "No part uses it now. You can add a picture again at any time.";
  const colours = [...new Set(partsUsing(draft.parts, "picture").map((p) => draft.parts[p].colour.toUpperCase()))];
  const colour = colours.length === 1 ? ` (${colours[0]})` : "";
  return spelt`${listWords(using)} ${using.length === 1 ? "uses" : "use"} it. ${using.length === 1 ? "It" : "They"} will use ${using.length === 1 ? "its" : "their"} background colour${colour} instead. You can add a picture again at any time.`;
}

/** The toast after removing the font: "BlockyCraft removed. Alert card, Widgets and Name tags now use Nunito." */
export function removeFontToast(draft: ThemeDraft): string {
  const using = partsUsing(draft.parts, "font").map((p) => OWN_THEME_PART_LABELS[p]);
  const name = draft.font?.family ?? "The font";
  return using.length === 0 ? `${name} removed` : `${name} removed. ${listWords(using)} now ${using.length === 1 ? "uses" : "use"} Nunito.`;
}

const PICTURE_EXTENSIONS = ["png", "jpg", "jpeg", "webp"];
const FONT_EXTENSIONS = ["ttf", "otf", "woff2"];
const KNOWN_TYPES: Readonly<Record<string, string>> = {
  psd: "a Photoshop file",
  gif: "a GIF",
  svg: "an SVG drawing",
  bmp: "a BMP picture",
  tif: "a TIFF picture",
  tiff: "a TIFF picture",
  heic: "a HEIC photo",
  avif: "an AVIF picture",
  apng: "a moving PNG",
  woff: "an older WOFF font",
  ttc: "a font collection",
  fon: "an old Windows font",
};

/** Why a file can't be a theme's picture or font (S-O07, S-O47); null when its type is one themes use (ShowSteward still checks what is inside). */
export function themeFileTypeProblem(name: string, kind: "picture" | "font"): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  if ((kind === "picture" ? PICTURE_EXTENSIONS : FONT_EXTENSIONS).includes(ext)) return null;
  const type = KNOWN_TYPES[ext] ?? (ext ? `a ${ext.toUpperCase()} file` : "a file with no type");
  return kind === "picture"
    ? `It's ${type}, and themes can only use PNG, JPG or WebP pictures. Save it as a PNG and add that instead.`
    : `It's ${type}, and themes can only use TTF, OTF or WOFF2 fonts.`;
}

/** S-O07: the same, before the file is copied into a theme. */
export function themeFileRefusal(name: string, kind: "picture" | "font"): string | null {
  const problem = themeFileTypeProblem(name, kind);
  return problem && `${problem} Nothing in the theme was changed.`;
}

/** "PNG · 1920 × 1080 · 1.2 MB · added 18 Dec". */
export function pictureMeta(picture: OwnThemePicture, bytesWords: (n: number) => string): string {
  const size = picture.width && picture.height ? `${picture.width} × ${picture.height}` : null;
  return [picture.format === "jpeg" ? "JPG" : picture.format === "webp" ? "WebP" : "PNG", size, bytesWords(picture.bytes), `added ${dayWords(picture.added)}`]
    .filter(Boolean)
    .join(" · ");
}

/** "TTF · 64 KB · added 18 Dec". */
export function fontMeta(font: OwnThemeFontFile, bytesWords: (n: number) => string): string {
  return [font.format === "woff2" ? "WOFF2" : font.format.toUpperCase(), bytesWords(font.bytes), `added ${dayWords(font.added)}`].join(" · ");
}

const dayWords = (at: number): string => new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" });

// ---------------------------------------------------------------- S-O11 delete

/** S-O11's "Switch your overlay to" list: the built-in themes, then their other themes. */
export function switchChoices(themes: readonly Pick<OwnTheme, "id" | "name">[], deleting: string): { id: string; name: string }[] {
  return [...OVERLAY_THEMES.map((t) => ({ id: t.id, name: t.name })), ...themes.filter((t) => t.id !== deleting).map((t) => ({ id: t.id, name: t.name }))].sort(
    (a, b) => (a.id === "clean" ? -1 : b.id === "clean" ? 1 : 0),
  );
}

/** S-O11's words for a theme that is not in use. */
export function deleteFreeBody(theme: Pick<OwnTheme, "picture" | "font">): string {
  const files = theme.picture && theme.font ? "its picture and font are" : theme.picture ? "its picture are" : theme.font ? "its font are" : "are";
  const what = files === "are" ? "Its settings are" : `Its settings and ${files}`;
  return `${what} deleted from ShowSteward. It isn't in use, so nothing on stream changes. To keep a copy, export it first.`;
}

/** S-O11's words for the theme in use. */
export function deleteInUseBody(theme: Pick<OwnTheme, "picture" | "font">): string {
  const files =
    theme.picture && theme.font
      ? " Its picture and font are deleted with it."
      : theme.picture
        ? " Its picture is deleted with it."
        : theme.font
          ? " Its font is deleted with it."
          : "";
  return `It's on your overlay right now. Your overlay switches to another theme first, so nothing on stream is left without a look.${files}`;
}

/** S-O45 "from your Downloads folder": where the chosen file is, in words, from its path. */
export function fromWords(file: string): string {
  const parts = file.split(/[\\/]+/).filter(Boolean);
  const folder = parts.at(-2) ?? "";
  const known: Readonly<Record<string, string>> = {
    downloads: "your Downloads folder",
    desktop: "your Desktop",
    documents: "your Documents folder",
    videos: "your Videos folder",
    exports: "your exports folder",
  };
  return known[folder.toLowerCase()] ?? (folder ? `the folder ${folder}` : "this computer");
}

/** UX-138: "spooky-season.showsteward-theme" in the pieces it may break between: after each hyphen and before the dot. */
export const fileNameParts = (name: string): string[] => name.split(/(?<=-)|(?=\.)/).filter((part) => part !== "");
