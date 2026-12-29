/**
 * The animation library as windows see it (mock-up S-A01, roadmap 7.4): the built-in animations and
 * the streamer's own ("Mine"), what each one is used by, and the `animations.*` methods that list,
 * read, copy, save and remove the streamer's own documents.
 *
 * Built-in animations are data in the protocol's catalogue (animation-catalogue.ts); their documents
 * are built by the player package. The Core keeps only the streamer's own documents, each checked
 * with the animation document schema (animation.ts).
 */
import { z } from "zod";
import { ALERT_TYPE_KEYS } from "./animation-catalogue.js";
import { ANIMATION_FOOTPRINTS, ANIMATION_GROUPS, animationDocumentSchema, animationIdSchema } from "./animation.js";
import { ruleKindSchema } from "./rules.js";
import { ANIMATION_KINDS, animationFolderSchema } from "./theme-animations.js";

export const ANIMATION_LIBRARY_LIMITS = {
  /** Animations of the streamer's own. */
  maxMine: 200,
  /** Things one animation lists as using it. */
  maxUsedBy: 100,
} as const;

/**
 * One thing that plays an animation: an alert ("Follow alert"), a command ("!hype"), a rule of the streamer's own,
 * or a profile not in use ("profile", by its name), whose commands or rules play it or which has a
 * theme that picks it for an alert. One a profile not in use plays can't be deleted (as the media library's files).
 */
export const animationUseSchema = z.object({
  kind: z.union([ruleKindSchema, z.literal("profile")]),
  name: z.string().max(120),
});
export type AnimationLibraryUse = z.output<typeof animationUseSchema>;

/**
 * Why an animation the profiles not in use play can't be deleted, naming them, in the media library's words for a
 * profile ("profile not in use"). The Core refuses in these words; S-A01's Delete says them before anything is pressed.
 */
export function animationKeptForProfiles(profiles: readonly string[]): string {
  const names = profiles.length > 1 ? `${profiles.slice(0, -1).join(", ")} and ${profiles.at(-1)}` : (profiles[0] ?? "");
  const which = profiles.length === 1 ? `1 profile not in use (${names})` : `${profiles.length} profiles not in use (${names})`;
  return `This animation is used in ${which}, so it can't be deleted. Switch to ${profiles.length === 1 ? "it" : "each of them"} in Backups and moving and change what plays it first, so nothing breaks on stream.`;
}

/** One animation in the library, built-in or the streamer's own. */
export const animationEntrySchema = z.object({
  id: animationIdSchema,
  name: z.string().max(80),
  group: z.enum(ANIMATION_GROUPS),
  /** The built-in theme whose own it is ("marquee"), or null. */
  set: z.string().max(32).nullable(),
  /** The alert it was made for, or null. */
  forAlert: z.enum(ALERT_TYPE_KEYS).nullable(),
  durationMs: z.number().int().positive(),
  /** Where it sits on screen (S-A01's "Full screen" and "Corner" filters). Absent counts as "part". */
  footprint: z.enum(ANIMATION_FOOTPRINTS).optional(),
  /** Every variable its text uses ({user}, {amount}, ...). */
  variables: z.array(z.string().max(32)).max(64),
  /** The name of the sound it plays, or null for a silent one. */
  sound: z.string().max(80).nullable(),
  builtIn: z.boolean(),
  /** "base", or the theme it is kept with (decision 92). A built-in theme's own are in its folder. */
  folder: animationFolderSchema,
  kind: z.enum(ANIMATION_KINDS),
  /** What plays it now: alerts, commands and other rules, in rule order. */
  usedBy: z.array(animationUseSchema).max(ANIMATION_LIBRARY_LIMITS.maxUsedBy),
  /** The streamer's own only: the built-in or other animation it was copied from. */
  basedOn: animationIdSchema.nullable(),
  /** The streamer's own only: who made it, when it came from someone else. */
  madeBy: z.string().max(64).nullable(),
  /** The streamer's own only: when it was made and last changed (ms since the Unix epoch). */
  createdAt: z.number().int().nonnegative().nullable(),
  updatedAt: z.number().int().nonnegative().nullable(),
});
export type AnimationEntry = z.output<typeof animationEntrySchema>;

export const animationsListSchema = z.object({
  /** Built-ins first, in the catalogue's order, then the streamer's own, newest change first. */
  animations: z.array(animationEntrySchema).max(500 + ANIMATION_LIBRARY_LIMITS.maxMine),
  limits: z.object({ maxMine: z.number().int() }),
});
export type AnimationsList = z.output<typeof animationsListSchema>;

export const animationTargetSchema = z.object({ id: animationIdSchema });

/**
 * `animations.duplicate`: copies an animation into "Mine". A built-in's document is built by the
 * player, not the Core, so copying a built-in needs `source`: its document as the window's player
 * builds it (its id must be the built-in's).
 */
export const animationDuplicateParamsSchema = z.object({
  id: animationIdSchema,
  source: z.unknown().optional(),
  /** Where the copy goes. Left out: the folder of the one copied. */
  folder: animationFolderSchema.optional(),
});

/**
 * `animations.save`: a document of the streamer's own, added or replaced by id. Checked by the Core.
 *
 * `madeFrom`: the `updatedAt` (animations.open, or the last save's entry) of the version the document
 * was made from. The save is refused when the animation has changed since. Left out: saved over
 * whatever is there.
 * `folder`: where a new one goes ("base" when left out); one that is there stays in its folder.
 */
export const animationSaveParamsSchema = z.object({
  document: z.unknown(),
  madeFrom: z.number().int().nonnegative().optional(),
  folder: animationFolderSchema.optional(),
});

/** `animations.rename` (S-A01's "..." menu): one of the streamer's own animations gets a new name. */
export const animationRenameParamsSchema = z.object({
  id: animationIdSchema,
  name: z.string("must be text").trim().min(1, "cannot be empty").max(80, "must be at most 80 characters"),
});

/** One thing that played a deleted animation, and what it plays now: "Follow", now "Marquee · Follow". */
export const animationRemoveChangeSchema = z.object({
  kind: ruleKindSchema,
  name: z.string().max(120),
  /** For an alert: the theme that picked it, by name. */
  theme: z.string().max(80).optional(),
  /** The animation it plays now, by name, or null when it plays none. */
  now: z.string().max(80).nullable(),
});
export type AnimationRemoveChange = z.output<typeof animationRemoveChangeSchema>;

/** `animations.remove`: what was moved off it first. An alert that picked it plays its theme's own again. */
export const animationRemoveResultSchema = z.object({ id: animationIdSchema, changed: z.array(animationRemoveChangeSchema).max(200) });
export type AnimationRemoveResult = z.output<typeof animationRemoveResultSchema>;

/** animations.open: the document and the version it is (its last change's time), or null when it is not in the library. */
export const animationOpenResultSchema = z.object({ document: animationDocumentSchema, updatedAt: z.number().int().nonnegative() }).nullable();

export const animationDocumentResultSchema = animationDocumentSchema;
