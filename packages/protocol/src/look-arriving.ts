/**
 * Widget looks on their way in and out of files (decisions 72 and 73; S-O38, S-O51 to S-O55), as windows are told of them.
 *
 * A look that arrives is somebody else's HTML, so nothing of it is added until the streamer has seen it and said "Keep it".
 * Adding names the exact `hash` that was seen: a file changed since then has another, and is refused whole.
 *
 * On its own so that both themes (overlay-own-themes.ts) and looks (widget-looks.ts, which needs themes) can use it.
 */
import { z } from "zod";
import { lookHomeSchema } from "./look-places.js";
import { lookHashSchema, lookIdSchema } from "./overlay-player.js";
import { themeSlug } from "./theme-page.js";
import { LOOK_LIMITS, LOOK_TYPES } from "./widget-look-rules.js";

const text = (max: number) => z.string().max(max);
const size = z.number().int().nonnegative();
const lineNumber = z.number().int().positive();
/** widget-looks.ts lookTypeSchema, which needs this file. */
const type = z.enum(LOOK_TYPES);
const filePath = z.string().min(1).max(4096);

export const LOOK_FILE_EXTENSION = ".showsteward-look";
export const LOOK_FILE_FORMAT = "showsteward-look";
export const LOOK_FILE_VERSION = 1;
const MB = 1024 * 1024;
export const LOOK_FILE_LIMITS = {
  /** A look's own file, whole. */
  fileBytes: 50 * MB,
  /** One look's words, in a look's file or a theme file. */
  textBytes: 2 * MB,
  /** The pictures and fonts of every look in one theme file, unpacked. */
  lookFilesBytes: 100 * MB,
} as const;
/** "redstone-meter.showsteward-look" (S-O38). */
export const lookFileName = (name: string): string => `${themeSlug(name).replace(/^theme$/, "look")}${LOOK_FILE_EXTENSION}`;

/** Something the checks say about a look in a file (S-O54): `source` is the line itself, to show as plain text. */
export const arrivedLookProblemSchema = z.object({
  /** The line in the file, counted from 1. */
  line: lineNumber,
  /** The same place as the editor counts it, for S-O38's "HTML, line 12"; null in the lines above the HTML. */
  within: z.object({ part: z.enum(["html", "css"]), line: lineNumber }).nullable(),
  severity: z.enum(["error", "warning"]),
  short: text(120),
  text: text(400),
  source: text(200),
});
export type ArrivedLookProblem = z.output<typeof arrivedLookProblemSchema>;

/** One look in a file, checked, with nothing added yet. `name` and `widget` are as the file says them, right or not. */
export const arrivedLookSchema = z.object({
  /**
   * - `ready`: passed every check. To be looked at (S-O53), then kept or left out.
   * - `problems`: it can't be added. `problems` says why, by line.
   * - `newer`: it is for a kind of widget only a newer ShowSteward has looks for (S-O54 "Can't be added yet").
   */
  state: z.enum(["ready", "problems", "newer"]),
  name: text(200),
  /** "goal bar" */
  widget: text(200),
  type: type.nullable(),
  /** What adding it names. Null when it isn't for any kind of widget known here. */
  hash: lookHashSchema.nullable(),
  /** The HTML and CSS together. */
  bytes: size,
  /** To read (S-O53), with the number, in the file, of the first line of each. Null unless `ready`: one that can't be used is never read. */
  html: z.object({ line: lineNumber, text: z.string() }).nullable(),
  css: z.object({ line: lineNumber, text: z.string() }).nullable(),
  /** Its own pictures and fonts, which come with it. */
  files: z.array(z.object({ name: text(80), kind: z.enum(["picture", "font"]), bytes: size })).max(LOOK_LIMITS.files),
  /**
   * For its picture: the closed frame every look is drawn in, at `lookPath(look, hash)` on the overlay server. Only while this
   * is the last file checked. Null unless `ready`.
   */
  frame: z.object({ look: lookIdSchema, hash: lookHashSchema }).nullable(),
  /** The first 30, by line; `errors` counts every one that keeps it out. */
  problems: z.array(arrivedLookProblemSchema).max(30),
  errors: size,
});
export type ArrivedLookInfo = z.output<typeof arrivedLookSchema>;

/** What became of a look that was kept with a theme: the theme's first HTML for that kind, or the next version of what it had. */
export const addedLookSchema = z.object({ id: lookIdSchema, type, how: z.enum(["added", "next-version"]) });
export type AddedLook = z.output<typeof addedLookSchema>;

/** Taking back the last import: refused, in words for the streamer, once what it added has been used or changed. */
export const importUndoResultSchema = z.discriminatedUnion("ok", [z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), reason: text(300) })]);
export type ImportUndoResult = z.output<typeof importUndoResultSchema>;

// ---------------------------------------------------------------- going out

/** One look that could go in a file (S-O51). It goes as the version on stream, never the draft. */
export const leavingLookSchema = z.object({
  id: lookIdSchema,
  /** What it is for, "Goal bar", which the theme's file calls it. A look's own file has the theme's name too: "Creeper Cosy goal bar". */
  name: text(LOOK_LIMITS.name),
  type,
  /** The HTML and CSS together, and its own pictures and fonts, in a theme file. */
  bytes: size,
  files: z.array(text(80)).max(LOOK_LIMITS.files),
  /** The room it takes in a theme page, where pictures and fonts are written as text. */
  pageBytes: size,
  /** Why it can't be ticked; null when it can. */
  why: text(300).nullable(),
  /** "It says "rookwood" on line 8 of its HTML": the channel's name, typed in it. To say before it goes; it never stops it. */
  says: z.array(z.object({ part: z.enum(["html", "css"]), line: lineNumber, word: text(60) })).max(10),
});
export type LeavingLook = z.output<typeof leavingLookSchema>;

// ---------------------------------------------------------------- a look's own file

export const lookFileInspectionSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), file: z.object({ name: text(260), bytes: size }), look: arrivedLookSchema }),
  /** S-O38 "Couldn't be read". `newer`: an update helps. */
  z.object({ ok: z.literal(false), file: z.object({ name: text(260), bytes: size }), newer: z.boolean(), title: text(200), reason: text(600) }),
]);
export type LookFileInspection = z.output<typeof lookFileInspectionSchema>;

/**
 * Adding a look's file to one place in a theme (S-O78), where it arrives as that place's draft: nothing goes on stream until
 * the theme's Save. The path is one the streamer chose or dropped, and `hash` what they looked at. `withProblems` is "Open
 * in the editor" for one that didn't pass.
 */
export const lookFileImportParamsSchema = z.object({ path: filePath, hash: lookHashSchema, home: lookHomeSchema, withProblems: z.boolean().default(false) });

/** The window process asks for this: it names the path. `replace`: the streamer chose this very file and said yes to replacing it. */
export const lookExportParamsSchema = z.object({ id: lookIdSchema, path: filePath, replace: z.boolean().default(false) });
export const lookExportResultSchema = z.discriminatedUnion("saved", [
  z.object({ saved: z.literal(true), bytes: size }),
  z.object({ saved: z.literal(false), title: text(200), reason: text(600), bytes: size }),
]);
export type LookExportResult = z.output<typeof lookExportResultSchema>;
