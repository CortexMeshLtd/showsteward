/**
 * The overlay's layouts and OBS's scenes (decision records 47 and 61; S-O02 to S-O04, S-O19 to S-O22,
 * S-O27, S-O28, X-20): the `overlayLayouts.*` methods and the `overlayLayouts.state` topic.
 *
 * Decision 61: each layout has its own overlay address, `/overlay/<number>`, with a number a rename
 * keeps, and its own browser source in OBS, "ShowSteward Overlay: <layout name>". A scene shows the
 * layout whose source it holds, or no overlay. Until the one-time swap (S-O22) a streamer from before
 * keeps the one "ShowSteward Overlay" source, whose address (`/overlay/`) follows the scene on air as
 * before; then a scene with no layout of its own shows the default one (`perLayout` false).
 *
 * Each layout has its own widgets, places and settings. What a widget shows is shared: a widget with
 * the same id in two layouts is the same one to the page, so a running countdown, a goal's amount and
 * chat show the same in every layout. A goal's amount only while both bars are the same goal
 * (`showsTheSame`).
 *
 * Changing the widgets of one layout is `overlayLayout.*` (overlay-layout.ts) and its settings pages
 * `overlayWidgets.*` (overlay-screens.ts); both say which layout they mean.
 */
import { z } from "zod";
import { goalCountsOf, goalWhenReachedOf } from "./goal-bar.js";
import { obsSceneTargetSchema } from "./obs.js";
import {
  layoutGroupIdSchema,
  OVERLAY_LAYOUT_LIMITS,
  overlayLayoutIdSchema,
  playerWidgetIdSchema,
  playerWidgetSchema,
  PLAYER_LIMITS,
  type PlayerWidget,
} from "./overlay-player.js";

const text = (max: number) => z.string().max(max);

/** S-O16: a bar that starts again keeps less than its target, so it is another goal from one that stays full. */
const GOAL_IDENTITY = ["follows", "counts", "counter", "currency", "whenReached"] as const;

/**
 * These widgets, in two layouts, are one: what one shows now (a countdown's end, a goal's amount), the
 * other shows. Goal bars are one goal only while they have the same currency, count the same thing (the
 * same counter) and do the same when it is reached.
 */
export const showsTheSame = (a: Pick<PlayerWidget, "id" | "type" | "props">, b: Pick<PlayerWidget, "id" | "type" | "props">): boolean =>
  a.id === b.id && a.type === b.type && (a.type !== "goal" || GOAL_IDENTITY.every((key) => goalIdentityOf(a.props, key) === goalIdentityOf(b.props, key)));

/** "Stay full" saved and none saved are the same; a currency matters only to money, and a counter only to a bar that follows one. */
function goalIdentityOf(props: PlayerWidget["props"], key: (typeof GOAL_IDENTITY)[number]): unknown {
  const counts = goalCountsOf(props);
  if (key === "whenReached") return goalWhenReachedOf(props);
  if (key === "currency" && counts !== null && counts !== "donations") return "";
  if (key === "counter" && counts !== "counter") return "";
  return props[key] ?? "";
}

/** What the streamer calls a layout. Only they see it: it is never sent to the overlay page. */
export const overlayLayoutNameSchema = z
  .string()
  .trim()
  .min(1, "Give the layout a name.")
  .max(OVERLAY_LAYOUT_LIMITS.name, `The name can be at most ${OVERLAY_LAYOUT_LIMITS.name} characters.`);

/** Why a layout can't have this name, in the words shown under the box; null when it can. `self`: the layout being renamed. */
export function layoutNameProblem(name: string, layouts: readonly { id: string; name: string }[], self?: string): string | null {
  const parsed = overlayLayoutNameSchema.safeParse(name);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Choose another name.";
  const wanted = parsed.data.toLowerCase();
  const other = layouts.find((l) => l.id !== self && l.name.trim().toLowerCase() === wanted);
  return other ? `There is already a layout called "${other.name}".` : null;
}

/** The name of the old single source (decision record 47), swapped for a source for each layout (S-O22). */
export const SHARED_OVERLAY_SOURCE = "ShowSteward Overlay";
/** "ShowSteward Overlay: Gameplay": what ShowSteward calls a layout's own source in OBS (decision 61). */
export const layoutSourceName = (layoutName: string): string => `${SHARED_OVERLAY_SOURCE}: ${layoutName}`;
/** A layout's address number: given when it is made, never used again for another layout. */
export const overlayLayoutNumberSchema = z.number().int().min(1).max(9999);
/** The overlay name a layout's page asks the feed for: "layout-3" for `/overlay/3`. */
export const layoutOverlayName = (number: number): string => `layout-${number}`;
/** The number in a layout's overlay name, or null for another name. */
export function layoutNumberOf(overlay: string): number | null {
  const found = /^layout-([1-9][0-9]{0,3})$/.exec(overlay);
  return found ? Number(found[1]) : null;
}

/** One scene a layout's source is in (S-O27). */
export const overlayLayoutPlaceSchema = z.object({
  name: text(256),
  uuid: text(64),
  /** "placed": ShowSteward put it there; "hand": the streamer did ("Added by you"); "nested": it shows through the scene `via`. */
  how: z.enum(["placed", "hand", "nested"]),
  via: text(256).nullable(),
  /** Its eye, or that of what holds it, is off in OBS. */
  hidden: z.boolean(),
});
export type OverlayLayoutPlace = z.output<typeof overlayLayoutPlaceSchema>;

/** A layout's source in OBS as last read (S-O02's In OBS line, S-O27, X-20). */
export const overlayLayoutObsSchema = z.object({
  /** Its name in OBS; null while OBS has no source for it. */
  source: text(256).nullable(),
  /** Its size in OBS, when it has a source. */
  size: z.object({ width: z.number().int().nonnegative(), height: z.number().int().nonnegative() }).nullable(),
  scenes: z.array(overlayLayoutPlaceSchema).max(1000),
  /** Scenes given this layout whose source was taken out in OBS, and when ShowSteward first saw that (ms since the epoch; null: not known). */
  takenOut: z.array(z.object({ name: text(256), uuid: text(64), since: z.number().int().nonnegative().nullable() })).max(1000),
  /** Muted in OBS's audio mixer. */
  muted: z.boolean(),
  /** Decision 77: a layout of another group has the same source, so it stays in OBS when this layout is deleted, and keeps its name unless this is Default's. */
  shared: z.boolean().optional(),
  /** It has the name ShowSteward gave it; false once the streamer has renamed it. */
  named: z.boolean().optional(),
  /** OBS itself has loaded its page, and it is listening. */
  answering: z.boolean(),
});
export type OverlayLayoutObs = z.output<typeof overlayLayoutObsSchema>;

export const overlayLayoutInfoSchema = z.object({
  id: overlayLayoutIdSchema,
  name: text(OVERLAY_LAYOUT_LIMITS.name),
  /** Its address's number (`/overlay/<number>`). */
  number: overlayLayoutNumberSchema,
  /** Its own address; null while the overlay server is not running. */
  address: text(2048).nullable(),
  /** Its source in OBS; null while OBS is closed or has not been read yet, and before the swap (`perLayout` false). */
  obs: overlayLayoutObsSchema.nullable(),
  /** How many widgets it has, without the stages alerts and effects play on ("Its 3 elements…"). */
  widgets: z.number().int().nonnegative(),
  /** It has an Alerts element that shows, so alerts play while it is on. */
  alerts: z.boolean(),
  /** Animations from commands and channel rewards play while it is on (S-O02 "Effects"). */
  effects: z.boolean(),
});
export type OverlayLayoutInfo = z.output<typeof overlayLayoutInfoSchema>;

/** One OBS scene and the layout it shows. */
export const overlaySceneSchema = z.object({
  name: text(256),
  /** Null for one that came from another PC and has not been matched to a scene here yet. */
  uuid: text(64).nullable(),
  /** Its own layout. Null: no overlay; before the swap (`perLayout` false), the default layout. */
  layout: overlayLayoutIdSchema.nullable(),
  /** False for a scene with a layout that is not in this scene collection (S-O20 "Forget it"). While OBS is closed: as last seen. */
  inObs: z.boolean(),
  /** The overlay is in it, on its own or through another scene; null when not known (OBS is closed and it was never read). */
  hasOverlay: z.boolean().nullable(),
  /** On air now. */
  onAir: z.boolean(),
  /** The layouts whose sources are in it now, its own first; more than one is X-20's "two layouts in one scene". Empty while not known. */
  holds: z.array(overlayLayoutIdSchema).max(OVERLAY_LAYOUT_LIMITS.layouts),
  /** It shows a layout through a scene nested in it, and has no source of its own. */
  through: z.object({ layout: overlayLayoutIdSchema, via: text(256) }).nullable(),
  /** "Leave it out" or "Leave it without" (S-O27, X-20): it has no overlay on purpose, so nobody is asked about it again. */
  leftOut: z.boolean(),
  /** "Keep both" (X-20): two layouts' sources stay in it, and that is not said again. */
  bothKept: z.boolean(),
});
export type OverlayScene = z.output<typeof overlaySceneSchema>;

/** One scene in S-O22's swap: what it has now, the layout it will show, and what changes in OBS. */
export const overlaySwapRowSchema = z.object({
  name: text(256),
  uuid: text(64),
  /** "shared": the one ShowSteward Overlay source; "views": view sources from before layouts; "own": the streamer's own browser source with the old address; "none": no overlay. */
  has: z.enum(["shared", "views", "own", "none"]),
  /** The views' names, or the streamer's own sources' names. */
  names: z.array(text(256)).max(PLAYER_LIMITS.maxViews),
  /** The layout it will show; null: no overlay. */
  layout: overlayLayoutIdSchema.nullable(),
  /** It had no layout of its own, so it takes the default. */
  byDefault: z.boolean(),
  /** Two or more views shared it, so they became one layout. */
  joined: z.boolean(),
  /** The first scene of its layout in the list: its source is made here, and the rest get "the same" source. */
  first: z.boolean(),
});
export type OverlaySwapRow = z.output<typeof overlaySwapRowSchema>;

/** S-O22: the one-time swap of the old single source, and view sources from before layouts, for a source for each layout. */
export const overlaySwapSchema = z.object({
  rows: z.array(overlaySwapRowSchema).max(1000),
  /** Some of the old sources are views' (S-O22 "With views from before"). */
  views: z.boolean(),
  /** How many view sources go. */
  viewSources: z.number().int().nonnegative(),
  /** The streamer has answered once ("Not now", or a swap that waits for OBS): the dialog doesn't open by itself again. */
  seen: z.boolean(),
  /** "Swap when OBS opens" was pressed: it happens when OBS next connects. */
  waiting: z.boolean(),
  /** "Hide this" on the line at the top of Overlay layouts. Layout options still offers the swap. */
  lineHidden: z.boolean(),
  /** Scenes the last swap could not change, with why; "Try again" swaps again. */
  failed: z.array(z.object({ name: text(256), problem: text(2000) })).max(200),
});
export type OverlaySwap = z.output<typeof overlaySwapSchema>;

/** Every layout, every scene and what is showing: what the tabs, pickers and dialogs draw from. */
const overlayLayoutsStateShape = z.object({
  /** The layout group these are of (decision 77); null for Default. The Core always says it. */
  group: layoutGroupIdSchema.nullable().optional(),
  /** In the order of the tabs. */
  layouts: z.array(overlayLayoutInfoSchema).min(1).max(OVERLAY_LAYOUT_LIMITS.layouts),
  defaultLayout: overlayLayoutIdSchema,
  /**
   * The layout of the scene on air. With OBS closed: the last one, or the default. With no overlay in the scene on air:
   * the default. For a group that isn't in use: the one of its layouts that scene would show.
   */
  showing: overlayLayoutIdSchema,
  /** A rule has hidden the whole overlay (decision record 48): nothing on it is seen or heard until it is shown again. */
  hidden: z.boolean(),
  /** Top of OBS's list first, then the ones that are not in OBS. While OBS is closed: as last seen. */
  scenes: z.array(overlaySceneSchema).max(1000),
  /** OBS is connected, so `scenes` is what OBS has now. */
  obsOpen: z.boolean(),
  /** The old single address (`/overlay/`), which follows the scene on air; null while the overlay server is not running. */
  address: text(2048).nullable(),
  /** Each layout has its own source in OBS (decision 61): false until the swap of the old single source is done. */
  perLayout: z.boolean(),
  /** S-O22; null when there is nothing to swap. */
  swap: overlaySwapSchema.nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface OverlayLayoutsState extends z.output<typeof overlayLayoutsStateShape> {}
export const overlayLayoutsStateSchema: z.ZodType<OverlayLayoutsState, OverlayLayoutsState> = overlayLayoutsStateShape;

/** S-O19 "Start with". `alerts`: just the Alerts element, with the settings it has in another layout (decision 61). */
export const overlayLayoutStartSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("alerts") }),
  z.object({ kind: z.literal("copy"), layout: overlayLayoutIdSchema }),
  z.object({ kind: z.literal("empty") }),
]);
export type OverlayLayoutStart = z.output<typeof overlayLayoutStartSchema>;

/** Decision 77: the layout group meant; null for Default, left out for the one in use. */
const inGroup = layoutGroupIdSchema.nullable().optional();
export const overlayLayoutsGetParamsSchema = z.object({ group: inGroup });

export const overlayLayoutCreateParamsSchema = z.object({
  group: inGroup,
  name: overlayLayoutNameSchema,
  start: overlayLayoutStartSchema,
  /** The scenes to show it on; each moves from the layout it has now. */
  scenes: z.array(obsSceneTargetSchema).max(200).default([]),
});

/** What giving scenes a layout did in OBS. */
export const overlayScenesResultSchema = z.object({
  state: overlayLayoutsStateSchema,
  /** Scenes changed in OBS: a layout's source added, swapped for another or taken out. */
  added: z.array(text(256)).max(200),
  /** Scenes changed when OBS next connects. */
  later: z.array(text(256)).max(200),
  /** What OBS would not do, in plain words; null when all went well. The layouts are saved either way. */
  problem: text(2000).nullable(),
});
export type OverlayScenesResult = z.output<typeof overlayScenesResultSchema>;

export const overlayLayoutCreateResultSchema = overlayScenesResultSchema.extend({ id: overlayLayoutIdSchema });

export const overlayLayoutTargetSchema = z.object({ layout: overlayLayoutIdSchema });
export const overlayLayoutRenameParamsSchema = z.object({ layout: overlayLayoutIdSchema, name: overlayLayoutNameSchema });
export const overlayLayoutDuplicateResultSchema = z.object({ id: overlayLayoutIdSchema, state: overlayLayoutsStateSchema });
export const overlayLayoutsStateResultSchema = z.object({ state: overlayLayoutsStateSchema });
/** S-O28 Rename: also what OBS would not do (renaming its source); null when all went well. */
export const overlayLayoutRenameResultSchema = z.object({ state: overlayLayoutsStateSchema, problem: text(2000).nullable().default(null) });

const keptSceneSchema = z.object({ name: text(256), uuid: text(64).nullable() });

/** What deleting a layout took away, so Undo can bring it back as it was. */
export const overlayLayoutRemovedSchema = z.object({
  id: overlayLayoutIdSchema,
  name: text(OVERLAY_LAYOUT_LIMITS.name),
  /** Its address's number, which comes back with it. */
  number: overlayLayoutNumberSchema.optional(),
  widgets: z.array(playerWidgetSchema).max(PLAYER_LIMITS.maxWidgets),
  scenes: z.array(keptSceneSchema).max(1000),
  /** Its place among the tabs. */
  index: z.number().int().min(0).max(OVERLAY_LAYOUT_LIMITS.layouts),
  /** The layout group it was in, which it comes back to. */
  group: inGroup,
});
export type OverlayLayoutRemoved = z.output<typeof overlayLayoutRemovedSchema>;
export const overlayLayoutRemoveResultSchema = z.object({
  removed: overlayLayoutRemovedSchema,
  state: overlayLayoutsStateSchema,
  /** OBS is closed: its scenes get the default layout's source, and its source is deleted, when OBS next connects. */
  later: z.boolean(),
  /** What OBS would not do, in plain words; null when all went well. The layout is deleted either way. */
  problem: text(2000).nullable(),
});
export const overlayLayoutRestoreParamsSchema = z.object({ removed: overlayLayoutRemovedSchema });

/** S-O20: every scene this layout shows on (one left out goes back to the default layout). */
export const overlayLayoutScenesParamsSchema = z.object({ layout: overlayLayoutIdSchema, scenes: z.array(keptSceneSchema).max(1000) });

/** S-O21: one widget's settings, place or both, put into other layouts once. */
export const overlayWidgetCopyParamsSchema = z.object({
  from: overlayLayoutIdSchema,
  widget: playerWidgetIdSchema,
  /** `widget`: the one of the same kind to change there; null adds it (with its place and size, always). */
  to: z
    .array(z.object({ layout: overlayLayoutIdSchema, widget: playerWidgetIdSchema.nullable() }))
    .min(1)
    .max(OVERLAY_LAYOUT_LIMITS.layouts),
  settings: z.boolean(),
  place: z.boolean(),
});
/** What a copy changed in each layout: `before` null where the widget was added. */
export const overlayWidgetCopyResultSchema = z.object({
  changed: z
    .array(z.object({ layout: overlayLayoutIdSchema, before: playerWidgetSchema.nullable(), after: playerWidgetSchema }))
    .max(OVERLAY_LAYOUT_LIMITS.layouts),
});
export type OverlayWidgetCopyResult = z.output<typeof overlayWidgetCopyResultSchema>;

/** Undo and Redo of a copy: puts a widget in a layout exactly as given, or takes it off (`widget: null`). */
export const overlayWidgetPutParamsSchema = z.object({
  layout: overlayLayoutIdSchema,
  id: playerWidgetIdSchema,
  widget: playerWidgetSchema.nullable(),
});

/** S-O22 "Swap them in OBS": what was done ("Each layout has its own source"). */
export const overlaySwapResultSchema = z.object({
  state: overlayLayoutsStateSchema,
  /** True when OBS is closed: it is done when OBS next connects. */
  waiting: z.boolean(),
  /** Each layout's source and the scenes it is in now; `own`: the streamer's own sources now pointed at it. */
  layouts: z
    .array(
      z.object({
        layout: overlayLayoutIdSchema,
        source: text(256),
        scenes: z.array(text(256)).max(1000),
        own: z.array(z.object({ name: text(256), scene: text(256) })).max(200),
      }),
    )
    .max(OVERLAY_LAYOUT_LIMITS.layouts),
  /** The old ShowSteward Overlay source was deleted from OBS. */
  removedShared: z.boolean(),
  /** How many view sources were deleted. */
  removedViews: z.number().int().nonnegative(),
  /** Scenes that could not be swapped, with why. */
  failed: z.array(z.object({ name: text(256), problem: text(2000) })).max(200),
  problem: text(2000).nullable(),
});
export type OverlaySwapResult = z.output<typeof overlaySwapResultSchema>;

/** S-O27 and X-20: put one thing right for one layout in one scene. */
export const OVERLAY_FIXES = ["show", "put-back", "leave-out", "unmute", "reload", "take-out", "keep-both"] as const;
export type OverlayFix = (typeof OVERLAY_FIXES)[number];
export const overlayLayoutFixParamsSchema = z.object({
  layout: overlayLayoutIdSchema,
  /** The scene; null for what is about the source itself (Unmute it, Reload it). */
  scene: keptSceneSchema.nullable(),
  fix: z.enum(OVERLAY_FIXES),
});
export const overlayLayoutFixResultSchema = z.object({
  state: overlayLayoutsStateSchema,
  /** What OBS would not do, in plain words; null when it was done. */
  problem: text(2000).nullable(),
});

/** X-20 "Give it a layout" and "Leave it without": one scene's layout, or none. `group` is for none: a layout says its own. */
export const overlaySceneLayoutParamsSchema = z.object({ scene: keptSceneSchema, layout: overlayLayoutIdSchema.nullable(), group: inGroup });

/** The layout a scene shows: its own; else, before the swap, the default; else the one it shows through a nested scene; else none. */
export function layoutOfScene(
  state: Pick<OverlayLayoutsState, "defaultLayout" | "perLayout">,
  scene: Pick<OverlayScene, "layout"> & Partial<Pick<OverlayScene, "through">>,
): string | null {
  if (scene.layout !== null) return scene.layout;
  if (!state.perLayout) return state.defaultLayout;
  return scene.through?.layout ?? null;
}
