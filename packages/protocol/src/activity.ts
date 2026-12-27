/**
 * The dashboard's Activity panel (mock-ups D-19 to D-22, D-25, D-28; decision record 9 "event
 * history"; feature inventory "Event history: filterable by type, kept on disk, replay an alert").
 *
 * The Core keeps one list of what happened, newest first: Twitch events (follows, subs, gifts,
 * cheers, raids, redemptions, the hype train, bans), donations, commands, timers and rules played
 * by hand, the stream starting and ending, and the things other screens promise "Activity lists":
 * readings Read aloud skipped (X-18), rule steps that could not run (S-17), what happened to a
 * rule's recording question (D-31), title and category changes and clips from chat (S-12, S-29),
 * and test chat replies (S-12 "Reply shown in Activity").
 *
 * Each entry is already in words: the window draws them and never sees an event's payload. Real
 * entries are kept on disk (the newest ACTIVITY_LIMITS.maxEntries), so the panel shows recent
 * activity when it opens and after a restart. Tests are shown but never kept.
 *
 * Whether an alert is held, played, skipped or in a catch-up, and whether it can be replayed, comes
 * from the queue (`queues.state`): the window matches an entry's `eventId` to the queue's plays.
 */
import { z } from "zod";
import { ruleIdSchema } from "./rules.js";

export const ACTIVITY_LIMITS = {
  /** Entries the Core keeps (on disk too). */
  maxEntries: 500,
  /** Of those, messages the chat filters caught, and what else moderators did. A flood fills these, never the rest. */
  maxCaught: 100,
  maxMod: 150,
  /** Pieces of text in one entry. */
  maxWords: 8,
  /** Longest piece of text. */
  maxWordLength: 300,
} as const;

/**
 * D-19's tabs: All shows everything; Alerts the events that play alerts (follows, subs, gifts,
 * cheers, raids, donations, the hype train, catch-ups); Mod what moderators did; System the stream,
 * connections and things that went wrong. "other" (commands, redemptions, timers) shows under All only.
 */
export const ACTIVITY_GROUPS = ["alerts", "mod", "system", "other"] as const;
export type ActivityGroup = (typeof ACTIVITY_GROUPS)[number];

/**
 * The mock-up's colours for the icon: an alert's is pink, a donation's green, a problem's red, a
 * skipped reading's amber, and a recording that started has the red record dot (D-31).
 */
export const ACTIVITY_TONES = ["alert", "don", "err", "warn", "rec"] as const;
export type ActivityTone = (typeof ACTIVITY_TONES)[number];

/** Icons an entry may use (all are in the UI's icon set). */
export const ACTIVITY_ICONS = [
  "heart",
  "eye",
  "star",
  "gift",
  "zap",
  "send",
  "award",
  "shield",
  "ban",
  "dollar",
  "clock",
  "alert",
  "play",
  "stop",
  "command",
  "history",
  "micoff",
  "disc",
  "list",
  "megaphone",
  "chat",
  "flag",
  "sparkle",
  "users",
  "edit",
  "video",
  "obs",
  "bolt",
  "siren",
  "package",
  "user",
  // S-44: a wheel was spun.
  "repeat",
  // Decision record 60: a slots jackpot (a big heist has "users").
  "dice",
  // S-50, D-09: viewer points changed by hand.
  "coin",
  // S-52: a quote added or deleted.
  "quote",
  // Decision record 66: a sound played (D-54).
  "volume",
] as const;
export type ActivityIcon = (typeof ACTIVITY_ICONS)[number];

/**
 * A button an entry offers, besides Replay (which comes from the queue):
 * - "start-recording" / "stop-recording": D-31, a rule's recording request that was not done.
 * - "obs-settings": D-31, recording failed: open the Studio's OBS page.
 * - "read-aloud": X-18, a reading was skipped: open the Studio's Read aloud page.
 * - "shield-mode": more messages were caught at once than can be deleted one by one.
 * - "open-card": D-48, a regular is back: open their card (the entry's `person`).
 * - "plex": D-01, the Plex server went offline: open the Studio's Plex page (S-M09).
 * - "music-folder": a music folder can't be reached: open its page in the Studio (the entry's `source`).
 * - "mixer": the mixer stopped (decision 81): open the Studio's Mixer page, whose banner starts it again.
 * A music source's Fix goes when the source is back, or no longer used (lesson 80).
 */
export const ACTIVITY_OFFERS = [
  "start-recording",
  "stop-recording",
  "obs-settings",
  "read-aloud",
  "shield-mode",
  "open-card",
  "plex",
  "music-folder",
  "mixer",
] as const;
export type ActivityOffer = (typeof ACTIVITY_OFFERS)[number];

/** One piece of an entry's words; `bold` pieces are names ("alexplays", "!hype", "Hydrate!"). */
export const activityWordSchema = z.object({
  text: z.string().max(ACTIVITY_LIMITS.maxWordLength),
  bold: z.boolean(),
});
export type ActivityWord = z.output<typeof activityWordSchema>;

/**
 * D-50's buttons on a mod's line besides Undo: Open (a raid suggestion, D-52; a note, the viewer's card; a wheel),
 * Turn off (shield mode), Choose (a clash left for later, D-51). `target` says which.
 */
export const ACTIVITY_MOD_OPENS = ["raid", "note", "wheel", "shield-off", "clash"] as const;
export type ActivityModOpen = (typeof ACTIVITY_MOD_OPENS)[number];

/** One change of a mod's, alone or among those made at the start (D-51). */
const activityModChangeShape = {
  /** Undo's id while it can be offered (modView.undo); null when the change can't be put back (a spin, a refund). */
  undoId: z.string().min(1).max(80).nullable(),
  /** Undone already: "· undone" (D-50). */
  undone: z.boolean(),
};

export const activityModSchema = z.object({
  by: z.object({ login: z.string().max(25), name: z.string().max(64) }),
  /** After the words: "mod view", or "mod view, on Twitch as PixelWarden" for what the page did on Twitch as the mod. */
  how: z.string().max(80),
  ...activityModChangeShape,
  open: z.enum(ACTIVITY_MOD_OPENS).nullable(),
  /** What `open` is about: a suggestion's or clash's id, a viewer's id, a wheel's id. */
  target: z.string().max(80).nullable(),
  /** D-51: the changes one mod prepared while ShowSteward was closed, made at the start, each with its own Undo (Hide/Show). */
  items: z
    .array(
      z.object({ words: z.array(activityWordSchema).min(1).max(ACTIVITY_LIMITS.maxWords), heldAt: z.number().int().nonnegative(), ...activityModChangeShape }),
    )
    .max(50)
    .optional(),
});
export type ActivityMod = z.output<typeof activityModSchema>;

export const activityEntrySchema = z.object({
  /** Unique; the event's id for an event. */
  id: z.string().min(1).max(80),
  /** Milliseconds since the Unix epoch. */
  at: z.number().int().nonnegative(),
  group: z.enum(ACTIVITY_GROUPS),
  icon: z.enum(ACTIVITY_ICONS),
  tone: z.enum(ACTIVITY_TONES).nullable(),
  /** The line, in order: "alexplays" (bold) + " gifted 5 Tier 1 subs". */
  words: z.array(activityWordSchema).min(1).max(ACTIVITY_LIMITS.maxWords),
  /** A test (a test alert, a rule test, test mode). Shown as such, never kept after a restart. */
  test: z.boolean(),
  /** The event behind it, to match the queue's plays (Held, In the catch-up, Replay); null when none. */
  eventId: z.string().max(64).nullable(),
  offer: z.enum(ACTIVITY_OFFERS).nullable(),
  /** D-48: a second, quieter line under the words (the streamer's note on a regular). */
  detail: z.string().max(600).optional(),
  /** D-48: who the line is about, for "open-card". */
  person: z.object({ id: z.string().min(1).max(64), login: z.string().max(25), name: z.string().max(100) }).optional(),
  /** The music source the line is about ("local/…"), for "music-folder". */
  source: z.string().min(1).max(200).optional(),
  /** D-50, D-51 (decision record 64): a change a mod made from the mod view. Drawn in the cyan of links, with the mod's name. */
  mod: activityModSchema.optional(),
});
export type ActivityEntry = z.output<typeof activityEntrySchema>;

/** The id of a caught message's entry starts with this; its message id follows. */
export const ACTIVITY_CAUGHT = "caught:";

/** What is kept of a list, newest first: a raid of spam has a share of its own, so the evening's follows and donations stay. */
export function keepActivity(entries: readonly ActivityEntry[]): ActivityEntry[] {
  let caught = 0;
  let mod = 0;
  return entries
    .filter((e) => {
      if (e.id.startsWith(ACTIVITY_CAUGHT)) return ++caught <= ACTIVITY_LIMITS.maxCaught;
      return e.group !== "mod" || ++mod <= ACTIVITY_LIMITS.maxMod;
    })
    .slice(0, ACTIVITY_LIMITS.maxEntries);
}

/** `activity.get`: the newest entries first, and how many the Core keeps. */
export const activityListSchema = z.object({
  entries: z.array(activityEntrySchema).max(ACTIVITY_LIMITS.maxEntries),
  limit: z.number().int().min(1).max(ACTIVITY_LIMITS.maxEntries),
});
export type ActivityList = z.output<typeof activityListSchema>;

/**
 * The `activity.log` topic. The first message after subscribing has `replace: true` and holds every
 * entry kept, newest first: drop what was shown and draw these. Later messages have
 * `replace: false` and hold entries added, newest first; a window puts them on top by `id`.
 */
export const activityChangeSchema = z.object({
  replace: z.boolean(),
  entries: z.array(activityEntrySchema).max(ACTIVITY_LIMITS.maxEntries),
});
export type ActivityChange = z.output<typeof activityChangeSchema>;

/** `<dataRoot>/activity.json`. */
export const activityFileSchema = z.object({
  version: z.literal(1),
  entries: z.array(activityEntrySchema).max(ACTIVITY_LIMITS.maxEntries),
});
export type ActivityFile = z.output<typeof activityFileSchema>;

/** D-22 "Run now": a command or rule played by hand, as the streamer's own press. */
export const ruleRunNowParamsSchema = z.object({ id: ruleIdSchema });
export const ruleRunNowResultSchema = z.object({
  ok: z.boolean(),
  /** "Playing !hype", or why it did not run. */
  message: z.string().max(600),
});
export type RuleRunNowResult = z.output<typeof ruleRunNowResultSchema>;
