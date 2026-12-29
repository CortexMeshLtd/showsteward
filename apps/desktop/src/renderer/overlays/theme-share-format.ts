/**
 * Sharing a theme as a web page or a file (decision 73): the words of S-O43 to S-O48. Pure, so it is
 * tested alone. What a refused page says (S-O46) comes from the Core, in the same words the page uses.
 */
import {
  OVERLAY_THEMES,
  overlayTheme,
  themePictureFit,
  themePictureTooBig,
  type LookType,
  type OverlayThemeId,
  type OwnThemeExportCheck,
  type OwnThemeInspection,
  type ThemeExportKind,
  type ThemeRefusal,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { bytesWords } from "../assets/assets-format.js";
import { fromWords } from "./own-themes-format.js";
import { looksInIt } from "../widget-looks/arriving-format.js";

type Inside = Extract<OwnThemeInspection, { ok: true }>;

export const KIND_ICONS: Readonly<Record<ThemeExportKind, IconName>> = { page: "globe", file: "package" };
export const KIND_WORDS: Readonly<Record<ThemeExportKind, string>> = { page: "Theme page", file: "Theme file" };

// ---------------------------------------------------------------- S-O43 export

/** The line on each of S-O43's cards. `reason` is why the theme doesn't fit a page, in the Core's words. */
export function exportCardLines(check: OwnThemeExportCheck): Record<ThemeExportKind, string> {
  const only = "Only ShowSteward can open it.";
  if (!check.page.fits) return { page: check.page.reason, file: `${only} Big pictures and fonts are fine here.` };
  return {
    page: "Opens in any browser, so people can see the theme and play with it.",
    file: check.page.smallerPicture ? `${only} Keeps the picture exactly as it is.` : `${only} For chat apps and email that refuse web pages.`,
  };
}

/** "stars.png is 13 MB, and a page holds up to 10 MB. The copy is 1.1 MB. …", or null when the page has the picture as it is. */
export function smallerPictureWords(check: OwnThemeExportCheck): string | null {
  if (!check.page.fits || !check.page.smallerPicture || !check.picture) return null;
  const { picture, limitBytes, page } = check;
  return `${picture.name} is ${bytesWords(picture.bytes)}, and a page holds up to ${bytesWords(limitBytes)}. The copy is ${bytesWords(page.smallerPicture!.bytes)}. Your own theme keeps the big one.`;
}

/** "In it: how all five parts look, and its picture, stars.png." `looks`: what the HTML ticked is for (S-O51). */
export function inItWords(check: Pick<OwnThemeExportCheck, "picture" | "font">, looks: readonly LookType[] = []): string {
  const { picture, font } = check;
  const more = [picture && `its picture, ${picture.name}`, font && `its font, ${font.name}`, looksInIt(looks)].filter((w) => w !== null);
  const last = more.pop();
  return `In it: how all five parts look${more.map((w) => `, ${w}`).join("")}${last === undefined ? "" : `, and ${last}`}.`;
}

// ---------------------------------------------------------------- S-O45 import

/** "Theme page · from your Downloads folder". */
export const fileLine = (kind: ThemeExportKind, path: string): string => `${KIND_WORDS[kind]} · from ${fromWords(path)}`;

/** S-O46's line: "From your Downloads folder". */
export const refusedFileLine = (path: string): string => `From ${fromWords(path)}`;

/** Which of the two a file looks like, until the Core has read it. */
export const kindByName = (name: string): ThemeExportKind => (/\.html?$/i.test(name) ? "page" : "file");

/** S-O45's "What's inside", its alerts apart. What can't be shown in the drawing says so, as the drawing is what will be added. */
export function insideLines(inspection: Inside): { icon: IconName; text: string }[] {
  const { theme, previewPicture, previewFont } = inspection;
  const lines: { icon: IconName; text: string }[] = [{ icon: "sliders", text: "How all five parts look" }];
  if (theme.picture) {
    const { name, width, height } = theme.picture;
    let text = `A picture: ${name}`;
    if (width && height) text += `, ${width} × ${height}`;
    const notes: string[] = [];
    if (width && height && themePictureTooBig(width, height)) {
      const fit = themePictureFit(width, height);
      notes.push(`It is scaled down to ${fit.width} × ${fit.height} when it is added, so OBS stays smooth.`);
    }
    if (!previewPicture) notes.push("It is too large to show here.");
    lines.push({ icon: "image", text: [text, ...notes].join(". ") });
  }
  if (theme.font)
    lines.push({
      icon: "type",
      text: `A font: ${theme.font.family}${previewFont ? "" : ". It is too large to show here, so the preview uses Nunito until it is added."}`,
    });
  return lines;
}

/** What its alerts play: "Its alerts play Cosy's animations, and 2 picked for them", then the animations in the file. */
export function alertLines({
  theme,
  animations = [],
  picks = 0,
}: Pick<Inside, "theme"> & { animations?: readonly string[] | undefined; picks?: number | undefined }): {
  icon: IconName;
  text: string;
}[] {
  const from = OVERLAY_THEMES.find((t) => t.id === theme.alertSet)?.name ?? "Clean";
  return [
    {
      icon: "bell",
      text: `Its alerts play ${from}'s animations${picks > 0 ? `, and ${picks} ${picks === 1 ? "plays one" : "play ones"} picked for ${picks === 1 ? "it" : "them"}` : ""}`,
    },
    ...(animations.length > 0 ? [{ icon: "film" as const, text: animationsWords(animations) }] : []),
  ];
}

/** "2 animations: Gold rain and Our raid", at most five by name. */
export function animationsWords(names: readonly string[]): string {
  const shown = names.length > 5 ? [...names.slice(0, 4), `${names.length - 4} more`] : names;
  const last = shown.length > 1 ? ` and ${shown.at(-1)!}` : "";
  return `${names.length} ${names.length === 1 ? "animation" : "animations"}: ${(last ? shown.slice(0, -1) : shown).join(", ")}${last}`;
}

/** "The theme's values, picture and font, each one checked": only what is in it. */
export function takesWords(theme: Pick<Inside["theme"], "picture" | "font">, looks = false): string {
  const words = ["values", theme.picture && "picture", theme.font && "font", looks && "widgets' HTML"].filter(Boolean);
  const last = words.length > 1 ? ` and ${words.pop()}` : "";
  return `The theme's ${words.join(", ")}${last}, each one checked`;
}

/** The line beside Add theme. `replacesLive`: "Replace mine" is picked, and mine is on the overlay now. */
export const addNote = (replacesLive: boolean): string =>
  replacesLive ? "This theme is on your overlay now, so your stream changes as soon as you add it." : "Your overlay doesn't change until you use it.";

/** `without`: ", without some of its HTML" (S-O52, S-O54). */
export function addedToast(result: { name: string; replaced: boolean }, clash: boolean, live: boolean, without = ""): string {
  if (result.replaced) return `${result.name} replaced with the one from the file${without}${live ? ". It is live in OBS." : ""}`;
  return clash ? `Added as ${result.name}${without}` : `${result.name} added to Your themes${without}`;
}

// ---------------------------------------------------------------- S-O46 refused

/** The mistakes after the first, "Line 41: Chat text must be …", and how many more there are than are listed. */
export function otherMistakes(refusal: Pick<ThemeRefusal, "others" | "mistakes">): { lines: string[]; more: string | null } {
  const lines = refusal.others.map((o) => `Line ${o.line}: ${o.text}`);
  const left = refusal.mistakes - 1 - lines.length;
  return { lines, more: left > 0 ? `And ${left} more.` : null };
}

// ---------------------------------------------------------------- lines of a page (S-O46, S-O48)

export interface PageLineParts {
  kind: "heading" | "comment" | "value";
  text: string;
  /** What a value may be, written after it: "// 0 to 80". */
  note: string | null;
}

/** A line of a theme page as it is drawn. Its long rows of "=" are cut to eight, so the line fits the box. */
export function pageLineParts(line: string): PageLineParts {
  if (line.startsWith("//")) return { kind: "comment", text: line.replace(/={9,}/g, "========"), note: null };
  if (line.startsWith("[")) return { kind: "heading", text: line, note: null };
  const note = /\s\/\/ /.exec(line);
  return note ? { kind: "value", text: line.slice(0, note.index).trimEnd(), note: line.slice(note.index).trim() } : { kind: "value", text: line, note: null };
}

// ---------------------------------------------------------------- S-O47 by hand

export type PageStart = { kind: "scratch" } | { kind: "built-in"; id: OverlayThemeId };

/** S-O47's "Start from", with these built-in themes. */
export const pageStarts = (themes: readonly OverlayThemeId[]): readonly { key: string; from: PageStart; title: string }[] => [
  { key: "scratch", from: { kind: "scratch" }, title: "Plain" },
  ...themes.map((id) => ({ key: id, from: { kind: "built-in" as const, id }, title: `${overlayTheme(id).name} copy` })),
];
