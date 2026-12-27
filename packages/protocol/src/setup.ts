/**
 * The first-run setup wizard (mock-ups W-01 to W-25; milestone M12, decision record 53).
 *
 * The Core remembers which of the nine steps are done or skipped, so setup can be closed part way and
 * carried on (W-18, and D-25's banner). It does not do the steps: each step uses the same methods as the
 * Studio's page for it. What a step shows as connected comes from that service's own state, never from here.
 */
import { z } from "zod";

/** The foot's nine steps, in order. W-01 and W-19 to W-25 come before them ("Before you start"). */
export const SETUP_STEPS = ["twitch", "obs", "theme", "alerts", "commands", "family", "music", "donations", "finish"] as const;
export const setupStepSchema = z.enum(SETUP_STEPS);
export type SetupStep = z.output<typeof setupStepSchema>;
/** As the foot and W-18 name them. */
export const SETUP_STEP_WORDS: Readonly<Record<SetupStep, string>> = {
  twitch: "Twitch",
  obs: "OBS",
  theme: "Theme",
  alerts: "Alerts",
  commands: "Commands",
  // W-26 "Is your stream family friendly?"
  family: "Chat",
  music: "Music",
  donations: "Donations",
  finish: "Finish",
};

export const setupStepStateSchema = z.enum(["todo", "done", "skipped"]);
export type SetupStepState = z.output<typeof setupStepStateSchema>;

/** W-11's choices. */
export const SETUP_MUSIC_CHOICES = ["folders", "plex", "websites", "other-app"] as const;
export const setupMusicChoiceSchema = z.enum(SETUP_MUSIC_CHOICES);
export type SetupMusicChoice = z.output<typeof setupMusicChoiceSchema>;

/**
 * - "new": never opened, on a new install. The main window opens on W-01.
 * - "open": begun. The main window opens on W-18 until it is finished or put off.
 * - "later": put off ("Skip setup for now", "Finish later"). The dashboard opens, with D-25's banner.
 * - "finished": done, or the banner was closed, or this copy was in use before there was a wizard.
 */
export const setupStatusSchema = z.enum(["new", "open", "later", "finished"]);
export type SetupStatus = z.output<typeof setupStatusSchema>;

export const setupStateSchema = z.object({
  status: setupStatusSchema,
  steps: z.record(setupStepSchema, setupStepStateSchema),
  /** The steps done at any time before setup was last started again: what was chosen in them is still in use. */
  doneBefore: z.array(setupStepSchema).max(SETUP_STEPS.length),
  /** The steps whose page isn't in the Studio's menu (decision 85): setup doesn't ask them, or count them. Absent: none. */
  leftOut: z.array(setupStepSchema).max(SETUP_STEPS.length).optional(),
  /** The first step still to do; null when none is. */
  next: setupStepSchema.nullable(),
  /** W-11, as last ticked. */
  music: z.array(setupMusicChoiceSchema).max(SETUP_MUSIC_CHOICES.length),
});
export type SetupState = z.output<typeof setupStateSchema>;

/** A step's Continue ("done") or Skip for now ("skipped"). Doing a skipped step later makes it done; skipping never undoes a done one. */
export const setupMarkParamsSchema = z.object({ step: setupStepSchema, as: z.enum(["done", "skipped"]) });
export const setupStatusParamsSchema = z.object({ status: z.enum(["open", "later", "finished"]) });
export const setupMusicParamsSchema = z.object({ music: setupStateSchema.shape.music });
