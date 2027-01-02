/**
 * The overlay as the Core keeps it (decision record 47): every layout, the scenes that show each, the
 * sound levels, and the views from before layouts until their OBS sources are swapped. Windows get
 * overlay-layouts.ts's shapes and the overlay page gets overlay-player.ts's; these two are only saved.
 */
import { z } from "zod";
import { overlayLayoutNumberSchema } from "./overlay-layouts.js";
import {
  GAME_LAYOUT_LIMITS,
  gameLayoutIdSchema,
  layoutGroupIdSchema,
  OVERLAY_LAYOUT_LIMITS,
  overlayLayoutIdSchema,
  PLAYER_LIMITS,
  playerAudioSchema,
  playerNameSchema,
  playerRegionSchema,
  playerWidgetSchema,
} from "./overlay-player.js";
import { overlayThemeRefSchema } from "./overlay-screens.js";
import { parseWith, type Result } from "./validate.js";

const sceneLayoutSchema = z.object({
  /** The scene's OBS UUID, which a rename keeps; null when it came from another PC and has not been seen here. */
  uuid: z.string().min(1).max(64).nullable(),
  name: z.string().max(256),
  /** Null: the default one, whatever another scene collection's scene of this name shows. */
  layout: overlayLayoutIdSchema.nullable(),
});

const savedViewSchema = z.object({
  /** Its name in the old source's address. */
  name: playerNameSchema,
  widgets: z.array(playerWidgetSchema).max(PLAYER_LIMITS.maxWidgets),
  region: playerRegionSchema.optional(),
  /** One of the two every overlay started with ("alerts", "chat"), not made by the streamer: dropped when OBS has no source for it. */
  starter: z.boolean().optional(),
});

const MAX_SWAPS = OVERLAY_LAYOUT_LIMITS.layouts;

const oldViewsSchema = z.object({
  views: z.array(savedViewSchema).max(PLAYER_LIMITS.maxViews),
  /** The sources still to swap, as OBS was last read: views shown together in a scene are one row. Empty when there are none. */
  swaps: z
    .array(
      z.object({
        layout: overlayLayoutIdSchema,
        views: z.array(playerNameSchema).min(1).max(PLAYER_LIMITS.maxViews),
        /** The scenes that now show the layout. */
        scenes: z.array(z.object({ name: z.string().max(256), uuid: z.string().max(64) })).max(200),
        /** Those of them the sources are in themselves (not through another scene): where the overlay goes. */
        addTo: z.array(z.object({ name: z.string().max(256), uuid: z.string().max(64) })).max(200),
        /** How many sources it takes out of OBS. A view in two rows is counted once. */
        sources: z.number().int().nonnegative(),
      }),
    )
    .max(MAX_SWAPS)
    .default([]),
  /** The layout made from each set of views (their names in order, joined by "+"): made once, also when the streamer has deleted it since. */
  made: z.record(z.string().max(2000), overlayLayoutIdSchema).default({}),
  /** The UUIDs of the scenes given a layout for what they showed: done once, so one the streamer changes since stays changed. */
  placed: z.array(z.string().max(64)).max(1000).default([]),
  /** S-O22 "Not now". */
  seen: z.boolean().default(false),
  /** "Swap when OBS opens". */
  waiting: z.boolean().default(false),
});

/** S-O22's answers: for the OBS scene collection open, here; for the others, in `overlay-scenes` (`collections`). */
export const overlaySwapAnswersSchema = z.object({
  seen: z.boolean().default(false),
  waiting: z.boolean().default(false),
  lineHidden: z.boolean().default(false),
  failed: z
    .array(z.object({ name: z.string().max(256), problem: z.string().max(2000) }))
    .max(200)
    .default([]),
});

const savedLayoutsSchema = z
  .array(
    z.object({
      id: overlayLayoutIdSchema,
      name: z.string().trim().min(1).max(OVERLAY_LAYOUT_LIMITS.name),
      widgets: z.array(playerWidgetSchema).max(PLAYER_LIMITS.maxWidgets),
      /** Decision 61: its address's number, `/overlay/<number>`. Left out by files from before: one is given when it is read. */
      number: overlayLayoutNumberSchema.optional(),
    }),
  )
  .min(1, "needs at least one layout")
  .max(OVERLAY_LAYOUT_LIMITS.layouts, `can have up to ${OVERLAY_LAYOUT_LIMITS.layouts} layouts`)
  .refine((layouts) => new Set(layouts.map((l) => l.id)).size === layouts.length, "two layouts have the same id");
const savedScenesSchema = z.array(sceneLayoutSchema).max(1000);

const groupNameSchema = z.string().trim().min(1).max(GAME_LAYOUT_LIMITS.name);
/** Decision 77: a layout group that isn't in use, whole. Default is one of these, with the id "default", while another is in use. */
export const savedLayoutGroupSchema = z.object({
  id: layoutGroupIdSchema,
  name: groupNameSchema,
  layouts: savedLayoutsSchema,
  defaultLayout: overlayLayoutIdSchema,
  scenes: savedScenesSchema.default([]),
});
export type SavedLayoutGroup = z.output<typeof savedLayoutGroupSchema>;
/** Decision 77: a game, with its layout group (null: Default) and its theme. Either may have been deleted since. */
export const savedGameLayoutSchema = z.object({
  id: gameLayoutIdSchema,
  name: groupNameSchema,
  group: layoutGroupIdSchema.nullable(),
  theme: overlayThemeRefSchema,
});
export type SavedGameLayout = z.output<typeof savedGameLayoutSchema>;
export const savedGroupInUseSchema = z.object({ id: layoutGroupIdSchema, name: groupNameSchema });

/**
 * `layouts`, `defaultLayout` and `scenes` are those of the layout group in use (decision 77), so whatever asks what is
 * on the overlay needs to know nothing about groups. The others are in `groups`.
 */
export const overlaySavedSchema = z.object({
  canvas: z.object({
    width: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas),
    height: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas),
  }),
  layouts: savedLayoutsSchema,
  defaultLayout: overlayLayoutIdSchema,
  scenes: savedScenesSchema.default([]),
  audio: playerAudioSchema.optional(),
  oldViews: oldViewsSchema.optional(),
  /** The number the next layout gets: numbers are never given twice, so an address added by hand never shows another layout. */
  nextNumber: overlayLayoutNumberSchema.optional(),
  /** Decision 61: each layout has its own source in OBS. False for an overlay from before, until the swap (S-O22) is done. */
  perLayout: z.boolean().default(false),
  /** S-O22's answers. */
  swap: overlaySwapAnswersSchema.optional(),
  /** The group in use; left out for Default. */
  group: savedGroupInUseSchema.optional(),
  /** The groups not in use; left out when there are none. */
  groups: z.array(savedLayoutGroupSchema).max(GAME_LAYOUT_LIMITS.groups).optional(),
  games: z.array(savedGameLayoutSchema).max(GAME_LAYOUT_LIMITS.games).optional(),
  /** The game in use; left out for none. */
  game: gameLayoutIdSchema.optional(),
  /** The theme there was before a game was picked, to go back to; left out while none is. */
  themeWithoutGame: overlayThemeRefSchema.optional(),
});
export type OverlaySaved = z.output<typeof overlaySavedSchema>;
/** Checks the saved overlay. Never throws. */
export const parseOverlaySaved = (data: unknown): Result<OverlaySaved> => parseWith(overlaySavedSchema, data, "overlay layouts");

const MAX_SCENES = 1000;

/** The `overlay-scenes` settings area: the scenes last seen in OBS on this PC. */
export const overlayScenesSeenSchema = z.object({
  /** Top of OBS's list first. */
  seen: z
    .array(z.object({ name: z.string().max(256), uuid: z.string().min(1).max(64), overlay: z.boolean().nullable() }))
    .max(MAX_SCENES)
    .default([]),
  /** Chosen for a layout while OBS was closed, without the overlay in them. */
  addTo: z
    .array(z.object({ name: z.string().max(256), uuid: z.string().min(1).max(64).nullable() }))
    .max(MAX_SCENES)
    .default([]),
  /** Decision 61: the scenes ShowSteward put a layout's source in (S-O27 "where ShowSteward put it"; any other is "Added by you"). */
  placed: z
    .array(z.object({ uuid: z.string().min(1).max(64), layout: overlayLayoutIdSchema }))
    .max(MAX_SCENES * 2)
    .default([]),
  /** Scenes changed while OBS was closed: their layout's source goes in, and another's comes out, when OBS next connects. */
  pending: z
    .array(z.object({ name: z.string().max(256), uuid: z.string().min(1).max(64).nullable() }))
    .max(MAX_SCENES)
    .default([]),
  /** The layout sources ShowSteward made, by OBS UUID, so one renamed in OBS is still known as its own (and deleted with its layout). */
  made: z
    .array(z.object({ uuid: z.string().min(1).max(64), number: overlayLayoutNumberSchema }))
    .max(500)
    .default([]),
  /** Deleted layouts' numbers whose sources are still to be taken out of OBS; until then their address shows the default layout (S-O28). */
  retired: z.array(overlayLayoutNumberSchema).max(200).default([]),
  /** Those of `retired` whose address shows nothing meanwhile, as no layout on stream had them (decision 77). */
  retiredBlank: z.array(overlayLayoutNumberSchema).max(200).default([]),
  /** Scenes left without an overlay on purpose ("Leave it out", "Leave it without"). */
  leftOut: z.array(z.string().min(1).max(64)).max(MAX_SCENES).default([]),
  /** Scenes where two layouts' sources were kept ("Keep both"). */
  bothKept: z.array(z.string().min(1).max(64)).max(MAX_SCENES).default([]),
  /** Scenes whose layout's source was taken out in OBS, and when that was first seen. */
  takenOut: z
    .array(z.object({ uuid: z.string().min(1).max(64), layout: overlayLayoutIdSchema, since: z.number().int().nonnegative() }))
    .max(MAX_SCENES)
    .default([]),
  /**
   * Sources of games not on stream that ShowSteward hid in OBS, so it shows these again and never one the streamer hid (decision
   * 77): the scene or group each is in, and OBS's number for it there. Of every scene collection.
   */
  asleep: z
    .array(z.object({ parent: z.string().min(1).max(64), item: z.number().int().nonnegative(), number: overlayLayoutNumberSchema }))
    .max(5000)
    .default([]),
  /**
   * Decision 61's swap is made in each OBS scene collection (LAY5-4): the collection the overlay's `perLayout` and
   * `swap` describe now, and what each other collection had when it was last open. Null and empty before they were kept.
   */
  collection: z.string().max(256).nullable().default(null),
  collections: z
    .array(
      z.object({
        name: z.string().max(256),
        perLayout: z.boolean(),
        swap: overlaySwapAnswersSchema.nullable().default(null),
        /** As `behind` below, for that collection. */
        behind: z.boolean().default(false),
      }),
    )
    .max(50)
    .default([]),
  /**
   * The overlay was replaced whole (another profile, S-02; a restore; a set-up file) and the collection open still
   * holds the sources of the one before: every scene is brought to its layout's source before what OBS holds counts again.
   */
  behind: z.boolean().default(false),
});
export type OverlayScenesSeen = z.output<typeof overlayScenesSeenSchema>;
export const parseOverlayScenesSeen = (data: unknown): Result<OverlayScenesSeen> => parseWith(overlayScenesSeenSchema, data, "overlay scenes");
