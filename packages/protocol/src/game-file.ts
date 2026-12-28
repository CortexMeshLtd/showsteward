/**
 * Decision 78, one game as a file (S-O82 Export, S-O83 Import): the `.showsteward-game` file, and the methods that
 * write and read one (contract/game-layouts.ts).
 *
 * A zip with
 *
 *   game.json                 the game's name, its layouts, and what they use
 *   media/1.png               each picture the layouts use, in the order of game.json's `media`
 *   theme.showsteward-theme   its theme, as a theme file holds one (overlay-own-themes.ts)
 *   looks/1.txt               HTML the theme has for one of these widgets, with its files in looks/1/ (decision 76)
 *
 * and nothing else. What goes in a widget's settings is decided field by field in GAME_FILE_LEFT_OUT and, for what
 * names something kept beside the layouts, by a place of its own (`media`, `counter`). No id leaves with the file:
 * a widget has a number that means something only inside it, the same in every layout where it is the same widget.
 */
import { z } from "zod";
import { ASSET_FORMATS } from "./assets.js";
import { endCreditsGroupSchema } from "./end-credits.js";
import { COUNTERS_LIMITS } from "./counters.js";
import { gameLayoutNameSchema, gameLayoutsStateSchema } from "./game-layouts.js";
import { arrivedLookSchema } from "./look-arriving.js";
import { LOOK_TEXT_LIMITS } from "./look-text.js";
import { GAME_LAYOUT_LIMITS, gameLayoutIdSchema, lookHashSchema, OVERLAY_LAYOUT_LIMITS, PLAYER_LIMITS, playerWidgetSchema } from "./overlay-player.js";
import { OWN_THEME_LIMITS, ownThemeInspectionSchema, THEME_FILE_EXTENSION } from "./overlay-own-themes.js";
import { overlayThemeRefSchema } from "./overlay-screens.js";
import { themeSlug } from "./theme-page.js";
import { WIDGET_TYPES, type WidgetType } from "./widget-types.js";

const text = (max: number) => z.string().max(max);
const size = z.number().int().nonnegative();
const filePath = z.string().min(1).max(4096);
/** Counted from 1. */
const number = z.number().int().positive();
const sha256 = z.string().regex(/^[0-9a-f]{64}$/, "must be a file's hash");
const MB = 1024 * 1024;

export const GAME_FILE_EXTENSION = ".showsteward-game";
export const GAME_FILE_FORMAT = "showsteward-game";
export const GAME_FILE_VERSION = 1;
/** What the file is, and all its settings. No other of ShowSteward's files has one of this name. */
export const GAME_FILE_LIST = "game.json";
export const GAME_FILE_THEME = `theme${THEME_FILE_EXTENSION}`;
export const GAME_FILE_LIMITS = {
  /** The whole file. */
  fileBytes: 250 * MB,
  /** game.json, unpacked. */
  listBytes: 3 * MB,
  /** The layouts' pictures and sounds together. */
  mediaBytes: 100 * MB,
  media: 500,
  scenesOfLayout: 1000,
  /** The HTML in the theme and the HTML for one widget, together. */
  looks: LOOK_TEXT_LIMITS.looks,
} as const;

/** "minecraft.showsteward-game" */
export const gameFileName = (name: string): string => `${themeSlug(name).replace(/^theme$/, "game")}${GAME_FILE_EXTENSION}`;
/** A file worth checking as a game when it is dropped on the window. */
export const mayBeGame = (fileName: string): boolean => fileName.toLowerCase().endsWith(GAME_FILE_EXTENSION);

/**
 * The settings that never go in the file, by type. Every other one a type has goes as it is. A type added to WIDGET_TYPES
 * does not build until it has a line here.
 *
 * - a goal's `current` and a countdown's times: they belong to a stream that has been.
 * - chat's hidden names: they are people.
 * - `counter`, `asset`: they name something of this copy's. A counter goes by its name and a picture as the file it is.
 * - a leaderboard's `currency`: the points it names are this copy's. Without it the board shows the main ones.
 */
export const GAME_FILE_LEFT_OUT: Readonly<Record<WidgetType, readonly string[]>> = {
  "animation-stage": [],
  "text-label": [],
  image: ["asset"],
  countdown: ["endsAt", "startedAt"],
  counter: ["counter"],
  goal: ["current", "counter"],
  "latest-follower": [],
  "latest-donation": [],
  "event-list": [],
  "stream-tops": [],
  "emote-wall": [],
  chat: ["hiddenNames", "hiddenNamesOff"],
  "chat-highlight": [],
  poll: [],
  prediction: [],
  "hype-train": [],
  sounds: [],
  "giveaway-card": [],
  "now-playing": [],
  "next-stream": [],
  "end-credits": [],
  wheel: [],
  "heist-card": [],
  leaderboard: ["currency"],
};

/** The end credits' lists are read one group at a time (endCreditsSettings), so their schema takes anything. */
const LISTS_OF_GROUPS: readonly string[] = ["order", "groups"];

/** The same all the way down, whatever order the keys are in. */
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return Object.is(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [has, wants] = [Object.entries(a), Object.keys(b)];
  return has.length === wants.length && has.every(([key, value]) => Object.hasOwn(b, key) && same(value, (b as Record<string, unknown>)[key]));
}

/** One setting as it may go in a file; `undefined` when it is another ShowSteward's, or can't be used. */
function settingOf(type: WidgetType, key: string, value: unknown): unknown {
  const shape: Readonly<Record<string, z.core.$ZodType>> = WIDGET_TYPES[type].settings.shape;
  if (!Object.hasOwn(shape, key)) return undefined;
  if (type === "end-credits" && LISTS_OF_GROUPS.includes(key))
    return Array.isArray(value) ? value.filter((v) => endCreditsGroupSchema.safeParse(v).success) : undefined;
  const read = z.safeParse(shape[key]!, value);
  return read.success ? read.data : undefined;
}

/** What of a widget's settings goes in the file: those its type has, without GAME_FILE_LEFT_OUT. Nothing the Core fills in, and nothing unknown, does. */
export function gameFileSettings(type: WidgetType, props: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(props).flatMap(([key, value]) => {
      if (GAME_FILE_LEFT_OUT[type].includes(key)) return [];
      const setting = settingOf(type, key, value);
      return setting === undefined ? [] : [[key, setting]];
    }),
  );
}

/**
 * Why a widget's settings in a file can't be used: "newer" for one this ShowSteward doesn't have, "wrong" for one that never
 * goes in a file or that its type can't use. Null when every one can, just as it is.
 */
export function gameFileSettingsProblem(type: WidgetType, settings: Readonly<Record<string, unknown>>): "newer" | "wrong" | null {
  for (const [key, value] of Object.entries(settings)) {
    if (GAME_FILE_LEFT_OUT[type].includes(key)) return "wrong";
    if (!Object.hasOwn(WIDGET_TYPES[type].settings.shape, key)) return "newer";
    if (!same(settingOf(type, key, value), value)) return "wrong";
  }
  return null;
}

// ---------------------------------------------------------------- game.json

const place = playerWidgetSchema.shape;
/** One widget. Its type and `settings` are checked against what this ShowSteward's widgets have by the reader (packages/core/src/overlay/game-file.ts). */
export const gameFileWidgetSchema = z.strictObject({
  number,
  type: place.type,
  x: place.x,
  y: place.y,
  width: place.width,
  height: place.height,
  layer: place.layer.unwrap(),
  visible: place.visible.unwrap(),
  locked: place.locked,
  anchor: place.anchor,
  settings: z.record(z.string(), z.unknown()),
  /** Its picture's place in `media`. */
  media: number.optional(),
  /** Its counter's place in `counters`. */
  counter: number.optional(),
});
export type GameFileWidget = z.output<typeof gameFileWidgetSchema>;

export const gameFileListSchema = z.strictObject({
  format: z.literal(GAME_FILE_FORMAT),
  version: z.literal(GAME_FILE_VERSION),
  name: gameLayoutNameSchema,
  canvas: z.strictObject({
    width: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas),
    height: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas),
  }),
  /** In tab order. */
  layouts: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(OVERLAY_LAYOUT_LIMITS.name),
        /** What the scenes it was on were called. */
        scenes: z.array(text(256)).max(GAME_FILE_LIMITS.scenesOfLayout),
        widgets: z.array(gameFileWidgetSchema).max(PLAYER_LIMITS.maxWidgets),
      }),
    )
    .min(1)
    .max(OVERLAY_LAYOUT_LIMITS.layouts),
  /** The default layout's place in `layouts`. */
  defaultLayout: number,
  /** `media/<its place here>.<its format>` */
  media: z.array(z.strictObject({ name: text(120).min(1), format: z.enum(ASSET_FORMATS), sha256 })).max(GAME_FILE_LIMITS.media),
  /** By name only: they start from nothing. */
  counters: z.array(z.strictObject({ name: z.string().trim().min(1).max(COUNTERS_LIMITS.name) })).max(COUNTERS_LIMITS.max),
  /** `built-in`: every ShowSteward has it, so its id is enough. `own`: it is in the file. Null: it was left out. */
  theme: z
    .discriminatedUnion("kind", [z.strictObject({ kind: z.literal("built-in"), id: overlayThemeRefSchema }), z.strictObject({ kind: z.literal("own") })])
    .nullable(),
  /** Which widget each of looks/1.txt, looks/2.txt and so on is for. */
  widgetHtml: z.array(z.strictObject({ widget: number })).max(GAME_FILE_LIMITS.looks),
});
export type GameFileList = z.output<typeof gameFileListSchema>;

// ---------------------------------------------------------------- out (S-O82)

/** What exporting a game would put in the file, asked before anything is written. */
export const gameExportCheckSchema = z.object({
  name: gameLayoutNameSchema,
  layouts: z.number().int().positive(),
  /** Pictures and sounds the layouts use, not the theme's own. */
  media: size,
  theme: z.object({
    name: text(OWN_THEME_LIMITS.name),
    /** One of "Your themes", with a tick to leave it out. A built-in one always goes, by name. */
    own: z.boolean(),
    /** How many widgets' and kinds of widget's HTML goes with it. */
    looks: size,
    /** What HTML of the theme's can't go, "Goal bar": it doesn't pass the checks, or was stopped. */
    looksLeftOut: z.array(text(200)).max(1000),
  }),
  counters: size,
  goals: size,
  /** What to know before it goes, in plain words: its layouts or theme were deleted, or some HTML can't go. */
  notes: z.array(text(400)).max(8),
});
export type GameExportCheck = z.output<typeof gameExportCheckSchema>;

export const gameExportParamsSchema = z.object({
  id: gameLayoutIdSchema,
  path: filePath,
  /** "Put its theme in". A built-in theme goes by name whatever this says. */
  theme: z.boolean().default(true),
  /** The streamer chose this very file in the save dialog and said yes to replacing it. Otherwise a file that is there is left alone. */
  replace: z.boolean().default(false),
});
export const gameExportResultSchema = z.discriminatedUnion("saved", [
  z.object({ saved: z.literal(true), bytes: size }),
  z.object({ saved: z.literal(false), title: text(200), reason: text(600), bytes: size }),
]);
export type GameExportResult = z.output<typeof gameExportResultSchema>;

// ---------------------------------------------------------------- in (S-O83)

/** One of the streamer's own scenes. */
export const gameFileSceneSchema = z.object({ name: text(256), uuid: z.string().min(1).max(64) });
export type GameFileScene = z.output<typeof gameFileSceneSchema>;

const foundTheme = ownThemeInspectionSchema.options[0].shape.theme.shape;
const gameFileFactsSchema = z.object({ name: text(260), bytes: size });

/**
 * - `newer`: made by a newer ShowSteward. An update helps.
 * - `damaged`: part of it is missing, or it doesn't hold what a game file holds.
 * - `other-file`: another of ShowSteward's files, or something else. `text` says where it goes in.
 * - `full`: there is no room for what it would add. `text` says what is full.
 */
export const GAME_REFUSAL_KINDS = ["newer", "damaged", "too-big", "other-file", "full", "unreadable"] as const;
export const gameFileRefusalSchema = z.object({ kind: z.enum(GAME_REFUSAL_KINDS), title: text(400), text: text(600) });
export type GameFileRefusal = z.output<typeof gameFileRefusalSchema>;

/** A game file, checked whole, with nothing added. */
const gameInspectionShape = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    file: gameFileFactsSchema,
    /** What was looked at: adding names it, and a file changed since is refused. */
    hash: sha256,
    /** The game's name in the file. */
    name: gameLayoutNameSchema,
    /** The name to start on: the same, or "Minecraft 2" when it is taken. */
    suggested: gameLayoutNameSchema,
    /** The streamer's game that has the name already; null for none. */
    taken: text(GAME_LAYOUT_LIMITS.name).nullable(),
    /** In tab order. */
    layouts: z
      .array(
        z.object({
          name: text(OVERLAY_LAYOUT_LIMITS.name),
          /** What the scenes it was on were called; none for a layout that was on no scene. */
          scenes: z.array(text(256)).max(GAME_FILE_LIMITS.scenesOfLayout),
          /** The streamer's own scene of the same name, to start on. No two layouts start on the same one. */
          match: gameFileSceneSchema.nullable(),
        }),
      )
      .min(1)
      .max(OVERLAY_LAYOUT_LIMITS.layouts),
    /** The streamer's scenes, top of OBS's list first; as last seen while OBS is closed. */
    scenes: z.array(gameFileSceneSchema).max(1000),
    /** Pictures and sounds the layouts use. */
    media: size,
    /** Null when it was left out: the game gets the theme used when no game is picked. */
    theme: z
      .object({
        name: text(OWN_THEME_LIMITS.name),
        /** It is in the file, and would be added to "Your themes". */
        own: z.boolean(),
        look: foundTheme.look,
        /** Null for a built-in theme. */
        parts: foundTheme.parts.nullable(),
        knobs: foundTheme.knobs,
        font: z.object({ family: text(120) }).nullable(),
        /** The theme's HTML, and its HTML for one widget, each checked by itself. None is added unless it is named. */
        looks: z.array(arrivedLookSchema).max(GAME_FILE_LIMITS.looks),
      })
      .nullable(),
    /** By name, only what isn't there already. They start from nothing. */
    adds: z.object({ counters: z.array(text(COUNTERS_LIMITS.name)).max(COUNTERS_LIMITS.max), goals: z.array(text(60)).max(1000) }),
  }),
  z.object({ ok: z.literal(false), file: gameFileFactsSchema, refusal: gameFileRefusalSchema }),
]);
export type GameFileInspection = z.output<typeof gameInspectionShape>;
/** Named, which keeps the app contract short enough to write out (TS7056). */
export const gameFileInspectionSchema: z.ZodType<GameFileInspection, GameFileInspection> = gameInspectionShape;

export const gameImportParamsSchema = z.object({
  path: filePath,
  hash: sha256,
  name: gameLayoutNameSchema,
  /** One for each layout, in the file's order; null for "Choose later". A scene shows one of the game's layouts, so none is named twice. */
  scenes: z.array(gameFileSceneSchema.nullable()).min(1).max(OVERLAY_LAYOUT_LIMITS.layouts),
  /** "Keep it": the hash of each piece of HTML to add, as it was seen. */
  looks: z.array(lookHashSchema).max(GAME_FILE_LIMITS.looks).default([]),
});
export const gameImportResultSchema = z.object({
  /** The new game. Undo names it. */
  id: gameLayoutIdSchema,
  name: text(GAME_LAYOUT_LIMITS.name),
  state: gameLayoutsStateSchema,
  /** The names of the HTML in the file that was not added. */
  leftOut: z.array(text(200)).max(GAME_FILE_LIMITS.looks),
  /** What OBS would not do, in plain words; null when all went well. The game is added either way. */
  problem: text(2000).nullable(),
});
export type GameImportResult = z.output<typeof gameImportResultSchema>;

export const gameUndoImportParamsSchema = z.object({ id: gameLayoutIdSchema });
export const gameUndoImportResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    state: gameLayoutsStateSchema,
    /** What stayed because something else uses it now, a sentence each. */
    kept: z.array(text(300)).max(10),
  }),
  /** Nothing was taken away. */
  z.object({ ok: z.literal(false), reason: text(400) }),
]);
export type GameUndoImportResult = z.output<typeof gameUndoImportResultSchema>;
