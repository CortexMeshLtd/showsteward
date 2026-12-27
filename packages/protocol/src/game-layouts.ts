/**
 * Decision 77, layout groups and game layouts (S-O81, S-O80, D-58): the `layoutGroups.*` and `gameLayouts.*`
 * methods and the `gameLayouts.state` topic.
 *
 * A layout group is one or more layouts, each on its scenes. "Default" is the one everybody has: it can be
 * duplicated, but not renamed or deleted. One group is in use: its layouts are what `overlayLayouts.state` and
 * the overlay page have. A game is a name, a group and a theme, and picking one puts both on stream at once.
 * It has nothing to do with Twitch's category.
 *
 * The game picks the layouts and the theme, never the other way round: nothing about a layout, a group or a
 * theme says which games use it.
 *
 * Everywhere in the contract a `group` of null is Default, and a layout's id says which group it is in, as no
 * two groups have a layout of the same id.
 */
import { z } from "zod";
import { GAME_LAYOUT_LIMITS, gameLayoutIdSchema, layoutGroupIdSchema, OVERLAY_LAYOUT_LIMITS, overlayLayoutIdSchema } from "./overlay-player.js";
import { savedLayoutGroupSchema } from "./overlay-saved.js";
import { overlayThemeRefSchema } from "./overlay-screens.js";

const text = (max: number) => z.string().max(max);

/** What Default is called, and its id in lists that need one for every line (a deck button, a hotkey). */
export const DEFAULT_LAYOUT_GROUP_NAME = "Default";
export const DEFAULT_GAME_LAYOUT_TARGET = "default";

const nameOf = (none: string) => z.string().trim().min(1, none).max(GAME_LAYOUT_LIMITS.name, `The name can be at most ${GAME_LAYOUT_LIMITS.name} characters.`);
/** What the streamer calls a group. Only they see it: it is never sent to the overlay page. */
export const layoutGroupNameSchema = nameOf("Give it a name.");
/** What the streamer calls a game. Nothing looks it up anywhere. */
export const gameLayoutNameSchema = nameOf("Give the game a name.");

type Named = { readonly id: string | null; readonly name: string };

function nameProblem(schema: typeof layoutGroupNameSchema, name: string, taken: readonly Named[], self: string | undefined, said: (name: string) => string) {
  const parsed = schema.safeParse(name);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Choose another name.";
  const wanted = parsed.data.toLowerCase();
  if (wanted === DEFAULT_LAYOUT_GROUP_NAME.toLowerCase()) return said(DEFAULT_LAYOUT_GROUP_NAME);
  const other = taken.find((one) => (self === undefined || one.id !== self) && one.name.trim().toLowerCase() === wanted);
  return other ? said(other.name) : null;
}

/** Why a group can't have this name, in the words shown under the box; null when it can. `self`: the group being renamed. */
export const layoutGroupNameProblem = (name: string, groups: readonly Named[], self?: string): string | null =>
  nameProblem(layoutGroupNameSchema, name, groups, self, (taken) => `You already have one called ${taken}.`);

/** Why a game can't have this name, as above. "Default" is the line that picks no game. */
export const gameLayoutNameProblem = (name: string, games: readonly Named[], self?: string): string | null =>
  nameProblem(gameLayoutNameSchema, name, games, self, (taken) => `${taken} is in the list already.`);

/** A group, or Default (null). */
export const layoutGroupRefSchema = layoutGroupIdSchema.nullable();

/** One group, with its layouts in tab order and the scenes each is on. */
export const layoutGroupInfoSchema = z.object({
  /** Null for Default. */
  id: layoutGroupRefSchema,
  name: text(GAME_LAYOUT_LIMITS.name),
  layouts: z
    .array(z.object({ id: overlayLayoutIdSchema, name: text(OVERLAY_LAYOUT_LIMITS.name), scenes: z.array(text(256)).max(1000) }))
    .min(1)
    .max(OVERLAY_LAYOUT_LIMITS.layouts),
  defaultLayout: overlayLayoutIdSchema,
  /** Its layouts are the ones on stream. */
  inUse: z.boolean(),
});
export type LayoutGroupInfo = z.output<typeof layoutGroupInfoSchema>;

/** What a game was given that has been deleted since; it uses Default's instead. */
export const GAME_LAYOUT_PROBLEMS = ["layouts-gone", "theme-gone"] as const;
export type GameLayoutProblem = (typeof GAME_LAYOUT_PROBLEMS)[number];

export const gameLayoutInfoSchema = z.object({
  id: gameLayoutIdSchema,
  name: text(GAME_LAYOUT_LIMITS.name),
  /** The group it uses; null for Default. With "layouts-gone", the id of the one that went. */
  group: layoutGroupRefSchema,
  /** The theme it uses. With "theme-gone", the id of the one that went. */
  theme: overlayThemeRefSchema,
  wrong: z.array(z.enum(GAME_LAYOUT_PROBLEMS)).max(GAME_LAYOUT_PROBLEMS.length),
});
export type GameLayoutInfo = z.output<typeof gameLayoutInfoSchema>;

const gameLayoutsStateShape = z.object({
  /** Default first, then the others by name. */
  groups: z
    .array(layoutGroupInfoSchema)
    .min(1)
    .max(GAME_LAYOUT_LIMITS.groups + 1),
  /** In the order they were added. */
  games: z.array(gameLayoutInfoSchema).max(GAME_LAYOUT_LIMITS.games),
  /** The group in use; null for Default. */
  group: layoutGroupRefSchema,
  /** The game in use; null for none ("Default" in the drop-down). */
  game: gameLayoutIdSchema.nullable(),
  /** The theme used when no game is picked. */
  themeWithoutGame: overlayThemeRefSchema,
  /** Scenes with more than three overlay sources, as OBS was last read: each is a page OBS keeps loaded. */
  crowded: z.array(z.object({ scene: text(256), sources: z.number().int().positive() })).max(1000),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface GameLayoutsState extends z.output<typeof gameLayoutsStateShape> {}
export const gameLayoutsStateSchema: z.ZodType<GameLayoutsState, GameLayoutsState> = gameLayoutsStateShape;

// ---------------------------------------------------------------- layout groups

export const layoutGroupCreateParamsSchema = z.object({
  name: layoutGroupNameSchema,
  /** A group to copy, layouts, scenes and all (null: Default). Left out: one layout with just Alerts, on no scene. */
  copyOf: layoutGroupRefSchema.optional(),
});
/** `id`: the new group. */
export const layoutGroupMadeResultSchema = z.object({
  id: layoutGroupIdSchema,
  state: gameLayoutsStateSchema,
  /** What OBS would not do, in plain words; null when all went well. The group is made either way. */
  problem: text(2000).nullable(),
});
export const layoutGroupRenameParamsSchema = z.object({ group: layoutGroupIdSchema, name: layoutGroupNameSchema });
/** `problem`: what OBS would not do (renaming its sources); null when all went well. */
export const layoutGroupRenameResultSchema = z.object({ state: gameLayoutsStateSchema, problem: text(2000).nullable() });
export const layoutGroupDuplicateParamsSchema = z.object({ group: layoutGroupRefSchema });
export const layoutGroupTargetSchema = z.object({ group: layoutGroupIdSchema });

/** What deleting a group took away, so Undo can bring it back as it was. The games that used it are right again by themselves. */
export const layoutGroupRemovedSchema = z.object({
  group: savedLayoutGroupSchema,
  /** The game in use was using it: Undo puts its layouts back on stream too, while that game is still the one in use. */
  game: gameLayoutIdSchema.nullable(),
});
export type LayoutGroupRemoved = z.output<typeof layoutGroupRemovedSchema>;
export const layoutGroupRemoveResultSchema = z.object({
  removed: layoutGroupRemovedSchema,
  state: gameLayoutsStateSchema,
  /** OBS is closed: the sources only it used are taken out when OBS next connects. */
  later: z.boolean(),
  /** What OBS would not do, in plain words; null when all went well. The group is deleted either way. */
  problem: text(2000).nullable(),
});
export const layoutGroupRestoreParamsSchema = z.object({ removed: layoutGroupRemovedSchema });

// ---------------------------------------------------------------- games

export const gameLayoutAddParamsSchema = z.object({ name: gameLayoutNameSchema, group: layoutGroupRefSchema, theme: overlayThemeRefSchema });
export const gameLayoutAddResultSchema = z.object({ id: gameLayoutIdSchema, state: gameLayoutsStateSchema });
/** What is left out stays. A new group or theme for the game in use is on stream at once. */
export const gameLayoutUpdateParamsSchema = z.object({
  id: gameLayoutIdSchema,
  name: gameLayoutNameSchema.optional(),
  group: layoutGroupRefSchema.optional(),
  theme: overlayThemeRefSchema.optional(),
});
export const gameLayoutTargetSchema = z.object({ id: gameLayoutIdSchema });
/** A game as it was, for Undo. */
export const gameLayoutRemovedSchema = z.object({
  id: gameLayoutIdSchema,
  name: text(GAME_LAYOUT_LIMITS.name),
  group: layoutGroupRefSchema,
  theme: overlayThemeRefSchema,
  /** Its place in the list. */
  index: z.number().int().min(0).max(GAME_LAYOUT_LIMITS.games),
  /** It was the game in use: Undo puts it back on stream, unless another has been picked since. */
  inUse: z.boolean(),
});
export type GameLayoutRemoved = z.output<typeof gameLayoutRemovedSchema>;
export const gameLayoutRemoveResultSchema = z.object({ removed: gameLayoutRemovedSchema, state: gameLayoutsStateSchema });
export const gameLayoutRestoreParamsSchema = z.object({ removed: gameLayoutRemovedSchema });
export const gameLayoutsStateResultSchema = z.object({ state: gameLayoutsStateSchema });

/** The game to put on stream; null for Default. */
export const gameLayoutUseParamsSchema = z.object({ id: gameLayoutIdSchema.nullable() });
export const gameLayoutUseResultSchema = z.object({
  state: gameLayoutsStateSchema,
  /** What to know about alerts after the theme changed ("Alerts moved to Neon's ready-made set."), as choosing a theme says; null for nothing. */
  note: text(2000).nullable(),
});

/** The name of a layout's own source when its group isn't Default: "Minecraft: Talk" after "ShowSteward Overlay: ". */
export const groupLayoutName = (group: string, layout: string): string => `${group}: ${layout}`;
