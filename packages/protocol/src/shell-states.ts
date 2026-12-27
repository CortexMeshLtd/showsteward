/**
 * The main window's shared states (mock-ups D-21, X-06, X-08, X-09, X-11): test mode, whether the
 * channel is live, notifications and their preferences, the start-up report when settings could
 * not be read, and what the window has already shown once (tips, "What's new").
 */
import { z } from "zod";

// ---- D-21 test mode ----

/** Test mode: every rule runs as a test (plays on the overlay; nothing is sent to Twitch, OBS or another service). */
export const testModeSchema = z.object({ on: z.boolean() });
export type TestMode = z.output<typeof testModeSchema>;

/** D-21 "Chat lines": how many sample chat lines were added to the chat log. */
export const chatTestLinesResultSchema = z.object({ added: z.number().int().nonnegative() });

// ---- Live (X-09 "never restarts while live", D-26's live dot) ----

export const streamLiveSchema = z.object({
  /** null until ShowSteward knows (signed out, or still asking Twitch). */
  live: z.boolean().nullable(),
  /** When Twitch says the stream went live, milliseconds since the Unix epoch; null when not live. */
  startedAt: z.number().int().nonnegative().nullable(),
});
export type StreamLive = z.output<typeof streamLiveSchema>;

// ---- X-08 notifications ----

/** X-08's rows, in the mock-up's order. */
export const NOTICE_EVENTS = ["stream-problems", "connection", "raids", "donations", "follows-subs", "held", "update"] as const;
export const noticeEventSchema = z.enum(NOTICE_EVENTS);
export type NoticeEvent = z.output<typeof noticeEventSchema>;

/** Each row's words: what it is, and what it covers. */
export const NOTICE_EVENT_LABELS: Readonly<Record<NoticeEvent, { label: string; detail: string }>> = {
  "stream-problems": { label: "Stream problems", detail: "dropped frames, lag, a muted mic" },
  connection: { label: "Connection lost or back", detail: "Twitch and OBS" },
  raids: { label: "Raids coming in", detail: "" },
  donations: { label: "Donations", detail: "" },
  "follows-subs": { label: "Follows and subs", detail: "" },
  held: { label: "Alerts held for your approval", detail: "Queues, hold for approval" },
  update: { label: "Update ready", detail: "" },
};

/** Where one kind of notice goes: a toast in the window, a system notification, a sound. */
export const noticeRouteSchema = z.object({ app: z.boolean(), system: z.boolean(), sound: z.boolean() });
export type NoticeRoute = z.output<typeof noticeRouteSchema>;

export interface NotificationPrefs {
  events: Record<NoticeEvent, NoticeRoute>;
  /** While live, only stream problems and connection changes are shown. */
  quietWhileLive: boolean;
}

/** X-08's switches as drawn: problems go everywhere; follows and subs stay on the overlay. */
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  events: {
    "stream-problems": { app: true, system: true, sound: true },
    connection: { app: true, system: true, sound: false },
    raids: { app: true, system: false, sound: true },
    donations: { app: true, system: false, sound: false },
    "follows-subs": { app: false, system: false, sound: false },
    held: { app: true, system: false, sound: true },
    update: { app: true, system: false, sound: false },
  },
  quietWhileLive: true,
};

/** What "Quiet while live" still lets through. */
export const NOTICES_WHILE_LIVE: readonly NoticeEvent[] = ["stream-problems", "connection"];

/** Checks a saved or sent preferences document; missing rows and fields take their defaults. */
export function parseNotificationPrefs(data: unknown): NotificationPrefs {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("notification settings must be an object");
  const { events = {}, quietWhileLive = DEFAULT_NOTIFICATION_PREFS.quietWhileLive } = data as { events?: unknown; quietWhileLive?: unknown };
  if (typeof events !== "object" || events === null || Array.isArray(events)) throw new Error("events must be an object");
  if (typeof quietWhileLive !== "boolean") throw new Error("quietWhileLive must be true or false");
  const out = {} as Record<NoticeEvent, NoticeRoute>;
  for (const event of NOTICE_EVENTS) {
    const given = (events as Record<string, unknown>)[event];
    const base = DEFAULT_NOTIFICATION_PREFS.events[event];
    if (given === undefined) {
      out[event] = { ...base };
      continue;
    }
    if (typeof given !== "object" || given === null) throw new Error(`events.${event} must be an object`);
    const route = { ...base, ...(given as Partial<NoticeRoute>) };
    for (const key of ["app", "system", "sound"] as const) {
      if (typeof route[key] !== "boolean") throw new Error(`events.${event}.${key} must be true or false`);
    }
    out[event] = { app: route.app, system: route.system, sound: route.sound };
  }
  return { events: out, quietWhileLive };
}

/** Where one notice goes, or null when it goes nowhere (switched off, or held back by "Quiet while live"). Pure. */
export function routeNotice(prefs: NotificationPrefs, event: NoticeEvent, live: boolean): { app: boolean; system: boolean; sound: boolean } | null {
  if (prefs.quietWhileLive && live && !NOTICES_WHILE_LIVE.includes(event)) return null;
  const route = prefs.events[event];
  if (!route.app && !route.system && !route.sound) return null;
  return { ...route };
}

/** Where a notice is sent. The Core decides from the preferences, "Quiet while live" and the event. */
export const noticeSchema = z.object({
  id: z.string().max(64),
  event: noticeEventSchema,
  /** X-08's four: done, info, warning, problem. */
  kind: z.enum(["done", "info", "warning", "problem"]),
  title: z.string().max(200),
  text: z.string().max(500),
  /** Which connection was lost or is back: "back" takes the "lost" message away. */
  connection: z.enum(["twitch", "obs"]).optional(),
  /** Show as a toast in the window. */
  app: z.boolean(),
  /** Send to Windows (or macOS) when no window can show it. */
  system: z.boolean(),
  /** Play the notification sound (on this computer only, never on stream). */
  sound: z.boolean(),
  /** A warning while live (D-45, decision record 58): sent to Windows (or macOS) even while a window is on screen, as the streamer may be in a game. */
  always: z.boolean().optional(),
  /** Such a warning's key (`warningKey`): its Windows message is taken back when no warning with that key is on (`warnings.state` `on`). */
  about: z.string().max(64).optional(),
  /** Alerts waiting for your approval (owner, 2026-12-21): the dashboard shows no toast for it while its waiting list is on screen, which already has Accept and Reject. */
  approval: z.literal(true).optional(),
  /** Milliseconds since the Unix epoch. */
  at: z.number().int().nonnegative(),
});
export type Notice = z.output<typeof noticeSchema>;

// ---- X-06 settings that could not be read ----

export const startupAreaSchema = z.object({
  area: z.string().max(32),
  /** The part in words ("Alerts, commands, timers and rules"). */
  label: z.string().max(80),
  /** restored: put back from its newest good backup. reset: no good backup, so it starts from the defaults. */
  state: z.enum(["restored", "reset"]),
  /** What was wrong, in a few words, for Details. */
  reason: z.string().max(200),
  /** When the backup it was put back from was made, milliseconds since the Unix epoch. */
  backupAt: z.number().int().nonnegative().nullable(),
  /** The damaged file, kept beside the settings under this name; null if it could not be moved. */
  keptAs: z.string().max(120).nullable(),
});
export type StartupArea = z.output<typeof startupAreaSchema>;

export const startupReportSchema = z.object({
  /** Parts of the settings that could not be read at start-up. Empty when all was well. */
  areas: z.array(startupAreaSchema).max(64),
  /** The streamer has already chosen what to do (this time ShowSteward started). */
  settled: z.boolean(),
});
export type StartupReport = z.output<typeof startupReportSchema>;

/** X-06: keep what was put back from the backups ("keep"), or start those parts from the defaults ("fresh"). */
export const startupChoiceSchema = z.object({ choice: z.enum(["keep", "fresh"]) });

// ---- What the dashboard has already shown once (X-09 "What's new", X-11 tips) ----

export interface GuidanceSettings {
  /** X-11: the three tips have been seen (or skipped). "Show tips again" sets it back. */
  tipsDone: boolean;
  /** X-09: the version the window last ran as; "What's new" shows once when it goes up. null before the first run. */
  lastVersion: string | null;
  /** X-16: the OBS version (its first number) the streamer chose to carry on with, so its warning shows small from then on. null: none. */
  carryOnWithObs: number | null;
  /** Studio notes the streamer pressed "Hide this" on, by name ("widget-pages": UX-135's "Every widget has a page like this"). */
  hiddenNotes: string[];
  /** UX-103: the note under the chat box ("Sent as ...") was hidden, so it never shows again. */
  chatNoteHidden: boolean;
}

export const DEFAULT_GUIDANCE: GuidanceSettings = { tipsDone: false, lastVersion: null, carryOnWithObs: null, hiddenNotes: [], chatNoteHidden: false };

export function parseGuidance(data: unknown): GuidanceSettings {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("guidance settings must be an object");
  const {
    tipsDone = false,
    lastVersion = null,
    carryOnWithObs = null,
    hiddenNotes = [],
    chatNoteHidden = false,
  } = data as { tipsDone?: unknown; lastVersion?: unknown; carryOnWithObs?: unknown; hiddenNotes?: unknown; chatNoteHidden?: unknown };
  if (typeof tipsDone !== "boolean") throw new Error("tipsDone must be true or false");
  if (lastVersion !== null && (typeof lastVersion !== "string" || lastVersion.length > 64)) throw new Error("lastVersion must be a version or null");
  if (carryOnWithObs !== null && (typeof carryOnWithObs !== "number" || !Number.isInteger(carryOnWithObs)))
    throw new Error("carryOnWithObs must be a whole number or null");
  if (!Array.isArray(hiddenNotes) || hiddenNotes.length > 64 || hiddenNotes.some((n) => typeof n !== "string" || n.length > 64))
    throw new Error("hiddenNotes must be a list of note names");
  if (typeof chatNoteHidden !== "boolean") throw new Error("chatNoteHidden must be true or false");
  return { tipsDone, lastVersion, carryOnWithObs, hiddenNotes: [...(hiddenNotes as string[])], chatNoteHidden };
}
