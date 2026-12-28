/**
 * Themes of the streamer's own (decision 37): the words and sums for S-O01's "Your themes", the
 * theme editor (S-O06), its files (S-O07) and the new, import, export and delete dialogs (S-O08 to
 * S-O11). Pure, so it is tested alone. Sharing one (S-O43 to S-O48) is in theme-share-format.ts.
 */
import {
  OVERLAY_THEMES,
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
import { partUses } from "@showsteward/player/theme-html";
import { spelt, type IconName } from "@showsteward/ui";
import { dateLocale } from "../language.js";
import { sameContent } from "./place-draft.js";

/** What a theme (or the editor's draft of one) draws with. */
export const draftLook = (draft: Pick<OwnTheme, "parts" | "knobs" | "picture" | "font">): PlayerOwnLook => ownThemeLook(draft);

// ---------------------------------------------------------------- S-O01

/** S-O01: "Your themes sit above the built-in ones, newest first." */
export const newestFirst = (themes: readonly OwnTheme[]): OwnTheme[] => [...themes].sort((a, b) => b.created - a.created);

/** S-O01's line under an own theme's name: "Yours · made from Cosy · its own picture and font". */
export function ownThemeLine(theme: Pick<OwnTheme, "madeFrom" | "picture" | "font">): string {
  const from = theme.madeFrom === null ? "started from scratch" : `made from ${theme.madeFrom}`;
  const files =
    theme.picture && theme.font ? "its own picture and font" : theme.picture ? "its own picture, a built-in font" : theme.font ? "its own font" : null;
  return ["Yours", from, files].filter(Boolean).join(" · ");
}

/** The name the theme in use goes by, built-in or own; null when it is not there (it then draws as Marquee). */
export function themeNameOf(id: string, own: readonly Pick<OwnTheme, "id" | "name">[]): string | null {
  return OVERLAY_THEMES.find((t) => t.id === id)?.name ?? own.find((t) => t.id === id)?.name ?? null;
}

/** S-O01's toast after using one of their own themes. */
export function ownThemeUsedToast(name: string, alertsNote: string | null): { title: string; text: string } {
  return { title: `${name} is now your theme. It is live in OBS.`, text: alertsNote ?? "Your layout and settings stay as they are." };
}

// ---------------------------------------------------------------- S-O08 new theme

export type StartChoice = { kind: "scratch" } | { kind: "built-in"; id: OverlayThemeId } | { kind: "own" };

/** S-O08: "The name starts as the theme's name plus "copy" ("My theme" from scratch)". */
export function startName(choice: StartChoice, ownName: string | null): string {
  if (choice.kind === "scratch") return "My theme";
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
  tags: "The tag that names the viewer when a command animation or reward effect plays.",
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

const samePart = (a: OwnThemePartStyle, b: OwnThemePartStyle): boolean => JSON.stringify(a) === JSON.stringify(b);

/** S-O06's amber dots: each part changed since the last save. */
export function changedParts(draft: ThemeDraft, saved: ThemeDraft): OwnThemePart[] {
  return OWN_THEME_PARTS.filter(
    (p) => !samePart(draft.parts[p], saved.parts[p]) || partUses(draft.look, p, draft.alertSet).knobs.some(({ key }) => draft.knobs[key] !== saved.knobs[key]),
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

export const isDirty = (draft: ThemeDraft, saved: ThemeDraft): boolean =>
  draft.name.trim() !== saved.name.trim() || changedParts(draft, saved).length > 0 || filesChanged(draft, saved) || changedHtml(draft, saved).length > 0;

/** "Alerts and Chat", "Alerts, Chat and Widgets". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** S-O06's "Save your changes to Creeper Cosy?" body: what changed, then what not saving does. `named`: what a place's HTML is called. */
export function leaveBody(draft: ThemeDraft, saved: ThemeDraft, named: (place: string) => string): string {
  const what = changedParts(draft, saved).map((p) => OWN_THEME_PART_LABELS[p]);
  if (filesChanged(draft, saved)) what.push("the theme files");
  what.push(...changedHtml(draft, saved).map(named));
  if (draft.name.trim() !== saved.name.trim()) what.push("the name");
  return `You changed ${listWords(what) || "the theme"}. If you don't save, they go back to how they were, and nothing on stream changes.`;
}

/** S-O06's "…" menu: this part takes another part's look (its settings, as they are now). */
export function copyPart(parts: OwnThemeParts, to: OwnThemePart, from: OwnThemePart): OwnThemeParts {
  return { ...parts, [to]: { ...parts[from] } };
}

/** A part as it was in `from`, with its look's own settings. Without any there, they are as the look has them. */
export function partBack(draft: ThemeDraft, part: OwnThemePart, from: { readonly parts: OwnThemeParts; readonly knobs?: ThemeKnobValues }): ThemeDraft {
  const knobs = { ...draft.knobs };
  for (const { key } of partUses(draft.look, part, draft.alertSet).knobs) {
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

/** "1 picture, 1 font", "1 picture, no font", "No files yet". */
export function filesWords(draft: Pick<ThemeDraft, "picture" | "font">): string {
  if (!draft.picture && !draft.font) return "No files yet";
  return `${draft.picture ? "1 picture" : "no picture"}, ${draft.font ? "1 font" : "no font"}`;
}

// ---------------------------------------------------------------- S-O07 theme files

/** The parts that use the theme's picture (a Picture background) or font. */
export function partsUsing(parts: OwnThemeParts, what: "picture" | "font"): OwnThemePart[] {
  return OWN_THEME_PARTS.filter((p) => (what === "picture" ? parts[p].fill === "picture" : parts[p].font === "own"));
}

/** Removing the picture: the parts that used it go back to their background colour (S-O07). */
export function withoutPicture(parts: OwnThemeParts): OwnThemeParts {
  return Object.fromEntries(OWN_THEME_PARTS.map((p) => [p, parts[p].fill === "picture" ? { ...parts[p], fill: "colour" } : parts[p]])) as OwnThemeParts;
}

/** Removing the font: the parts that used it go back to Nunito (S-O07). */
export function withoutFont(parts: OwnThemeParts): OwnThemeParts {
  return Object.fromEntries(OWN_THEME_PARTS.map((p) => [p, parts[p].font === "own" ? { ...parts[p], font: "nunito" } : parts[p]])) as OwnThemeParts;
}

/**
 * The undo steps after a save that replaced or removed a file: the old file is deleted with it, so a
 * step that had it has the saved one instead, and a step that did nothing else goes.
 */
export function dropGoneFiles<S extends { before: ThemeDraft; after: ThemeDraft }>(steps: readonly S[], before: ThemeDraft, now: ThemeDraft): S[] {
  const picture = before.picture && before.picture.asset !== now.picture?.asset ? before.picture.asset : null;
  const font = before.font && before.font.asset !== now.font?.asset ? before.font.asset : null;
  if (!picture && !font) return [...steps];
  const fix = (d: ThemeDraft): ThemeDraft => {
    let next = d;
    if (picture && next.picture?.asset === picture) next = { ...next, picture: now.picture, parts: now.picture ? next.parts : withoutPicture(next.parts) };
    if (font && next.font?.asset === font) next = { ...next, font: now.font, parts: now.font ? next.parts : withoutFont(next.parts) };
    return next;
  };
  return steps.map((s) => ({ ...s, before: fix(s.before), after: fix(s.after) })).filter((s) => JSON.stringify(s.before) !== JSON.stringify(s.after));
}

/** S-O07's remove-the-picture question. */
export function removePictureBody(draft: ThemeDraft): string {
  const using = partsUsing(draft.parts, "picture").map((p) => OWN_THEME_PART_LABELS[p]);
  if (using.length === 0) return "No part uses it now. You can add a picture again at any time.";
  const colours = [...new Set(partsUsing(draft.parts, "picture").map((p) => draft.parts[p].colour.toUpperCase()))];
  const colour = colours.length === 1 ? ` (${colours[0]})` : "";
  return spelt`${listWords(using)} ${using.length === 1 ? "uses" : "use"} it. ${using.length === 1 ? "It" : "They"} will use ${using.length === 1 ? "its" : "their"} background colour${colour} instead. You can add a picture again at any time.`;
}

/** The toast after removing the font: "BlockyCraft removed. Alerts, Widgets and Name tags now use Nunito." */
export function removeFontToast(draft: ThemeDraft): string {
  const using = partsUsing(draft.parts, "font").map((p) => OWN_THEME_PART_LABELS[p]);
  const name = draft.font?.family ?? "The font";
  return using.length === 0
    ? `${name} removed. Save to keep the change.`
    : `${name} removed. ${listWords(using)} now ${using.length === 1 ? "uses" : "use"} Nunito.`;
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
