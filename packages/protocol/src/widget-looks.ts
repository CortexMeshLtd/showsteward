/**
 * Decision 72: a widget's own HTML and CSS, its look (S-O31 to S-O38, O-34), as the Core keeps looks and as windows and
 * assistants ask for them. What may be in one is in widget-look-rules.ts.
 *
 * A look is stored by itself, in the `widget-looks` settings area, and belongs to one place in one theme of the streamer's
 * own (decision 76; look-places.ts): its `home`. The theme names its looks by id. The overlay page is told only the id and
 * the version's hash (`lookFrame`): the HTML goes to the closed frame alone, once.
 *
 * What is typed is kept as the look's draft. The theme's Save (`overlayThemes.save`) makes the draft the next version; no
 * method here puts anything on stream.
 *
 * Every change names the `revision` it was made from. One made from an older one is refused (`stale`) with the look as it
 * is now, so a window or an assistant never writes over what it has not seen.
 */
import { z } from "zod";
import { assetIdSchema } from "./animation.js";
import {
  lookFrameSchema,
  lookHashSchema,
  lookHidesSchema,
  lookIdSchema,
  lookOwnWaySchema,
  lookTrialSchema,
  OVERLAY_THEME_IDS,
  overlayLayoutIdSchema,
  PLAYER_LIMITS,
  ownThemeIdSchema,
  playerThemeSchema,
  playerWidgetIdSchema,
} from "./overlay-player.js";
import { LOOK_CHAT_MOST, lookChatLineSchema } from "./look-chat-lines.js";
import { LOOK_STEPS_MOST, lookStepSchema } from "./look-steps.js";
import { lookHomeKey, lookHomeSchema, lookPlaceType } from "./look-places.js";
import { ALERT_LOOK_BOX } from "./alert-look-rules.js";
import { alertSampleAskSchema } from "./alert-sample.js";
import { SOUNDS_LIMITS } from "./sounds.js";
import { LOOK_CAUSE_NAME, LOOK_CAUSES, LOOK_FILE_NAME, LOOK_LIMITS, LOOK_TYPES, NAME_TAG_BOX, SOUND_ALERT_BOX, type LookType } from "./widget-look-rules.js";

const alertKind = alertSampleAskSchema.shape.kind;

const epochMs = z.number().int().nonnegative();
const revision = z.number().int().min(1);
const words = (max: number) => z.string().max(max);

export const lookTypeSchema = z.enum(LOOK_TYPES);
/** What a look is called: words the Core makes from its place, "Goal bar" or "Goal: Nether fund". Never typed. */
export const lookNameSchema = words(200);

/** A picture or font it uses: the name written in the HTML or CSS, and the media library's file. */
export const lookFileSchema = z.object({ name: z.string().regex(LOOK_FILE_NAME, "must be a file's name, such as lava.png"), asset: assetIdSchema });
export type LookFile = z.output<typeof lookFileSchema>;

/**
 * The HTML, the CSS and the files. Over the limit in characters is refused here only far beyond it: the checker says it in
 * words, and what is over is still kept as a draft.
 */
const source = z.string().max(LOOK_LIMITS.bytes * 4);
export const lookContentSchema = z.object({
  html: source,
  css: source,
  files: z
    .array(lookFileSchema)
    .max(LOOK_LIMITS.files, `A look can use up to ${LOOK_LIMITS.files} pictures and fonts.`)
    .refine((files) => new Set(files.map((f) => f.name.toLowerCase())).size === files.length, "Two files have the same name."),
  /** Only on a look for alerts, and off unless it is there. */
  ownWay: lookOwnWaySchema.optional(),
});
export type LookContent = z.output<typeof lookContentSchema>;

/** Who made it: the streamer, an assistant (with their yes), or whoever made the file it came in. */
export const lookAuthorSchema = z.object({ who: z.enum(["you", "assistant", "file"]), name: words(80).nullable() });
export type LookAuthor = z.output<typeof lookAuthorSchema>;

export const lookVersionSchema = lookContentSchema.extend({
  number: z.number().int().min(1),
  hash: lookHashSchema,
  by: lookAuthorSchema,
  /** Where it started, in words, when it wasn't typed from the one before: "The built-in HTML", "From version 3", "From Creeper Cosy". */
  from: words(120).nullable(),
  at: epochMs,
});
export type LookVersion = z.output<typeof lookVersionSchema>;

export const lookDraftSchema = lookContentSchema.extend({
  by: lookAuthorSchema,
  at: epochMs,
  /** The version it was started from. */
  basedOn: z.number().int().min(1),
  /** As a version's, which it becomes. */
  from: words(120).nullable().default(null),
});

/** Too slow (O-34): this version stays off, also after a restart, until another version is used or the streamer tries it again. */
export const lookStoppedSchema = z.object({
  hash: lookHashSchema,
  at: epochMs,
  /** Frames a second while it was showing, and without it. */
  fps: z.number().min(0).max(1000),
  smooth: z.number().min(0).max(1000),
  /** The last counts, oldest first, ending with those without it. */
  counts: z.array(z.number().min(0).max(1000)).max(20),
  /** Left out: too slow. `stuck`: it stopped answering. `froze`: the whole overlay page did, while it drew an alert. */
  why: z.enum(["stuck", "froze"]).optional(),
});

export const savedLookSchema = z
  .object({
    id: lookIdSchema,
    /** The one place it belongs to. No two looks have the same. */
    home: lookHomeSchema,
    /** The kind of its place. */
    type: lookTypeSchema,
    revision,
    /** Oldest first; the last is the one used on stream, once the theme names the look. The first is what it started from. */
    versions: z.array(lookVersionSchema).min(1).max(LOOK_LIMITS.versions),
    draft: lookDraftSchema.nullable().default(null),
    /** It came from a file or a backup and nobody here has looked at it: never drawn on stream until then. */
    held: z.boolean().default(false),
    stopped: lookStoppedSchema.nullable().default(null),
    created: epochMs,
  })
  .refine((look) => look.type === lookPlaceType(look.home.place), "is for another kind of widget than its place");
export type SavedLook = z.output<typeof savedLookSchema>;

/** The `widget-looks` settings area. One whose theme has gone counts for nothing. */
export const widgetLooksSettingsSchema = z.object({
  looks: z
    .array(savedLookSchema)
    .max(LOOK_LIMITS.looks)
    .refine((looks) => new Set(looks.map((l) => l.id)).size === looks.length, "two looks have the same id")
    .refine((looks) => new Set(looks.map((l) => lookHomeKey(l.home))).size === looks.length, "two looks have the same place")
    .default([]),
});
export type WidgetLooksSettings = z.output<typeof widgetLooksSettingsSchema>;

// ---------------------------------------------------------------- the checker's answer

export const lookProblemSchema = z.object({
  /** An error keeps a version off the stream; a warning is advice. */
  severity: z.enum(["error", "warning"]),
  where: z.enum(["html", "css"]),
  /** Counted from 1. */
  line: z.number().int().min(1),
  /** A few words beside the line: "Scripts can't be used". */
  short: words(120),
  text: words(400),
  /** It is about how quickly it draws, so it is the likely cause when a look is slow. */
  speed: z.boolean().optional(),
});
export type LookProblem = z.output<typeof lookProblemSchema>;

export const lookCheckSchema = z.object({
  /** What was checked, exactly. The theme's Save names it, so what goes on stream is what was seen. */
  hash: lookHashSchema,
  /** No errors. */
  ok: z.boolean(),
  problems: z.array(lookProblemSchema).max(100),
  /** S-O33's Checks: how much of each limit it uses. */
  bytes: z.number().int().min(0),
  parts: z.number().int().min(0),
});
export type LookCheck = z.output<typeof lookCheckSchema>;

// ---------------------------------------------------------------- what windows see

/** Why a look isn't on stream though a widget has it (O-34). */
export const lookFaultSchema = z.discriminatedUnion("kind", [
  z.object({
    /** It slowed the overlay, so it stays off until it is changed or tried again. */
    kind: z.literal("slow"),
    since: epochMs,
    fps: z.number(),
    smooth: z.number(),
    counts: z.array(z.number()).max(20),
    /** What is most likely to be slow in it, when the checker can say. */
    likely: lookProblemSchema.nullable(),
    text: words(400),
  }),
  z.object({
    /** It never finished drawing, so it stays off until it is changed or tried again. `page`: it stopped the whole overlay page. */
    kind: z.literal("stuck"),
    since: epochMs,
    page: z.boolean(),
    text: words(400),
  }),
  z.object({
    /** It couldn't be drawn, and is tried again by itself. */
    kind: z.literal("undrawn"),
    since: epochMs,
    tries: z.number().int().min(0),
    /** When it is tried again; null when it only comes back by being changed. */
    nextAt: epochMs.nullable(),
    text: words(400),
  }),
]);
export type LookFault = z.output<typeof lookFaultSchema>;

/** A widget that is drawn with the look now, as its theme is in use. For a sound alert: an Alerts widget, which shows it. */
export const lookUseSchema = z.object({ layout: overlayLayoutIdSchema, layoutName: words(80), widget: playerWidgetIdSchema });

export const lookSummarySchema = z.object({
  id: lookIdSchema,
  home: lookHomeSchema,
  type: lookTypeSchema,
  /** "Goal bar", "Goal: Nether fund", "Alerts", "Cheer alert", "Cheer alert, 1,000 or more". */
  name: lookNameSchema,
  /** Its theme's name. */
  themeName: words(80),
  /** The theme names it: it was saved. Not so, it is only a draft of something new, and is never on stream. */
  named: z.boolean(),
  revision,
  /** The version saved last. */
  version: z.number().int().min(1),
  hash: lookHashSchema,
  at: epochMs,
  by: lookAuthorSchema,
  /** When the draft was last changed: there is something in this place that isn't saved. Null without one. */
  draftAt: epochMs.nullable(),
  held: z.boolean(),
  /** The version used passes the checks. One that doesn't is never drawn (a file from a ShowSteward with other rules). */
  passes: z.boolean(),
  usedBy: z.array(lookUseSchema).max(1000),
  /** For a look for alerts, which no widget has: what has it now, "every alert but Cheer", or null when nothing does. */
  alerts: words(300).nullable().optional(),
  /** And the alerts viewers see none of its words in: those have the built-in card (isHidden). Left out: none. */
  hides: lookHidesSchema.optional(),
  fault: lookFaultSchema.nullable(),
});
export type LookSummary = z.output<typeof lookSummarySchema>;

/** `widgetLooks.state`: every look, newest first, without the HTML and CSS. */
export const lookStateSchema = z.object({
  /** Of every theme: `home` says which, and where in it. */
  looks: z.array(lookSummarySchema).max(LOOK_LIMITS.looks),
  /** The theme in use. `own` false: a built-in one, which has no HTML of its own. */
  theme: z.object({ id: words(60), name: words(80), own: z.boolean() }),
});
export type LookListState = z.output<typeof lookStateSchema>;

/** One look with its HTML and CSS: the version used, the draft, and the versions without theirs. */
export const lookDetailSchema = lookSummarySchema.extend({
  current: lookVersionSchema,
  draft: lookDraftSchema.nullable(),
  /** The draft's, or the version's without one. */
  check: lookCheckSchema,
  /** Newest first. */
  versions: z.array(lookVersionSchema.omit({ html: true, css: true, files: true, ownWay: true })).max(LOOK_LIMITS.versions),
});
export type LookDetail = z.output<typeof lookDetailSchema>;

// ---------------------------------------------------------------- requests

/**
 * Why a change was not made. `stale`: it has changed since, and `look` has the newer one. `problems`: the checks found
 * errors. `held`: it came from a file and must be looked at first. `type`: not HTML for this kind of widget. `busy`: it
 * couldn't be looked at now ("Try it again").
 */
export const lookRefusalSchema = z.object({
  ok: z.literal(false),
  why: z.enum(["stale", "problems", "held", "gone", "full", "type", "busy"]),
  reason: words(400),
  problems: z.array(lookProblemSchema).max(100),
  /** The look as it is now, where there still is one. */
  look: lookDetailSchema.nullable(),
});
export type LookRefusal = z.output<typeof lookRefusalSchema>;
export const lookResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    look: lookDetailSchema,
    /** After "Try it again" on one that showed nothing for some alerts: those it still shows nothing for (LookFrame's `hides`). */
    hides: lookHidesSchema.optional(),
  }),
  lookRefusalSchema,
]);
export type LookResult = z.output<typeof lookResultSchema>;

/** The themes, each with an alert's card to start from (S-O66). */
export const ALERT_LOOK_SETS = OVERLAY_THEME_IDS;

const target = z.object({ id: lookIdSchema });
/** A change to a look: which, and the revision it was made from. */
const changed = target.extend({ revision });

/** What "Start from something else" (S-O78) offers. */
const startKinds = [
  /** `set`: for alerts, which theme's card (S-O66). Left out, and for a widget: that of the theme it is a copy of. */
  z.object({ kind: z.literal("built-in"), set: z.enum(ALERT_LOOK_SETS).optional() }),
  /** What another theme of theirs has for this kind, as it was last saved there. */
  z.object({ kind: z.literal("theme"), theme: ownThemeIdSchema }),
  /** Just the name and amount, with no styling. */
  z.object({ kind: z.literal("empty") }),
] as const;
export const lookSourceSchema = z.discriminatedUnion("kind", [...startKinds]);
export type LookSource = z.output<typeof lookSourceSchema>;
/** Where a draft was started from, said when its whole content is put there: the version it becomes says so. */
export const lookFromSchema = z.discriminatedUnion("kind", [...startKinds, z.object({ kind: z.literal("version"), number: z.number().int().min(1) })]);
export type LookFrom = z.output<typeof lookFromSchema>;

export const lookTargetSchema = target;
export const lookOpenParamsSchema = lookHomeSchema;
export const lookOpenResultSchema = z.object({
  /** The HTML of this very place, saved or only started. Null: it has none, and the editor shows `builtIn`. */
  look: lookDetailSchema.nullable(),
  /** What it has without any of its own: the built-in HTML, or for one widget or alert that of its kind in this theme. */
  builtIn: lookContentSchema,
  /** Where `builtIn` is from. `kind`: the theme's own for every such widget; `alert`: for a variation, its alert's. */
  builtInFrom: z.enum(["built-in", "kind", "alert"]),
  /** What the checks say of `builtIn`; the look has its own. */
  check: lookCheckSchema,
});
export type LookOpened = z.output<typeof lookOpenResultSchema>;
export const lookStartParamsSchema = lookHomeSchema.extend({ content: lookContentSchema, from: lookFromSchema.optional() });
export const lookStartResultSchema = z.discriminatedUnion("ok", [
  /** `made` false: there was one already, and this is it, as it was: the content sent isn't in it. */
  z.object({ ok: z.literal(true), made: z.boolean(), look: lookDetailSchema }),
  lookRefusalSchema,
]);
export type LookStartResult = z.output<typeof lookStartResultSchema>;
export const lookSourceParamsSchema = lookHomeSchema.extend({ from: lookSourceSchema });
export const lookSourceResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), content: lookContentSchema, check: lookCheckSchema }),
  lookRefusalSchema,
]);
export type LookSourceResult = z.output<typeof lookSourceResultSchema>;
export const lookDraftParamsSchema = changed.extend({ content: lookContentSchema, from: lookFromSchema.optional() });
/** `hash`: what was checked and drawn. */
export const lookAcceptParamsSchema = changed.extend({ hash: lookHashSchema });
export const lookVersionParamsSchema = target.extend({ number: z.number().int().min(1) });
export const lookChangedTargetSchema = changed;
export const lookVersionResultSchema = z.object({ version: lookVersionSchema, check: lookCheckSchema });

// ---------------------------------------------------------------- the overlay page

/** One look on one overlay page, in its status report. */
const lookMovesSchema = z.object({
  fps: z.number().min(0).max(1000),
  still: z.number().min(0).max(1000),
  cause: z.object({ what: z.enum(LOOK_CAUSES), on: z.string().regex(LOOK_CAUSE_NAME) }).optional(),
});
/** What the Core keeps of a version of a look for alerts, by its hash (its widget-looks/not-shown.ts). */
export const looksNotShownSchema = z.object({
  looks: z
    .array(
      z.object({
        hash: lookHashSchema,
        /** The alerts it shows nothing for, from looking at it. */
        hides: lookHidesSchema,
        /** From alerts that viewers saw. */
        onStream: lookHidesSchema,
        /** The sizes it was looked at in ("cheer 2"). Null: it hasn't been. */
        sizes: z.array(z.string().max(80)).max(2_000).nullable(),
      }),
    )
    .max(500),
});
export type LooksNotShown = z.output<typeof looksNotShownSchema>;

export const lookReportSchema = z.object({
  widget: playerWidgetIdSchema,
  ...lookFrameSchema.pick({ look: true, hash: true, turn: true }).shape,
  /** `stuck`: it stopped answering, and stays away like a slow one. */
  state: z.enum(["loading", "shown", "undrawn", "slow", "stuck"]),
  /** Undrawn: why, and the file when it is one. `beside`: another look stopped answering, and took this one's frame with it. */
  why: z.enum(["file", "error", "time", "gone", "beside"]).optional(),
  file: words(80).optional(),
  tries: z.number().int().min(0).max(1_000_000).optional(),
  /** Undrawn: how long until it is tried again, ms. */
  next: z.number().int().min(0).max(86_400_000).optional(),
  /** Slow. */
  fps: z.number().min(0).max(1000).optional(),
  smooth: z.number().min(0).max(1000).optional(),
  counts: z.array(z.number().min(0).max(1000)).max(20).optional(),
  /** Where it was asked to measure (the Studio's preview): how long one change takes to draw, ms. */
  ms: z.number().min(0).max(100_000).optional(),
  /** The same: how smoothly it moves (LookMoves). It comes a while after `ms`. */
  moves: lookMovesSchema.optional(),
  /** The same: how much of it its box cuts off, px on the canvas. */
  cut: z.number().int().min(0).max(100_000).optional(),
  /** The same, for an alert's: nothing of it is seen half-way through. */
  blank: z.boolean().optional(),
});
export type LookReport = z.output<typeof lookReportSchema>;

/**
 * What came of trying a look as every kind of alert there is (the Studio's preview). `stuck`: it never finished drawing this
 * one, and those after it weren't tried. `blank`: nobody would see the words of these, so the built-in card shows them.
 */
export const alertsTriedSchema = z.object({ done: z.boolean(), stuck: alertKind.nullable(), blank: z.array(alertKind).max(40) });
export type AlertsTried = z.output<typeof alertsTriedSchema>;
/** A page plays no more kinds, sizes and tiers than this without the Core having heard of the first of them. */
export const ALERT_UNSEEN_MAX = 40;
/** One look for alerts on one overlay page (O-35), kept ready there before an alert needs it. */
export const alertLookReportSchema = z.object({
  ...lookFrameSchema.pick({ look: true, hash: true, turn: true }).shape,
  state: z.enum(["loading", "ready", "undrawn", "slow", "stuck"]),
  ...lookReportSchema.pick({ why: true, file: true, tries: true, next: true, fps: true, smooth: true, counts: true }).shape,
  /** How long it took to be made ready, ms. */
  ms: z.number().min(0).max(100_000).optional(),
  /** Only in the Studio's preview: LookReport's `ms`, `moves`, `cut` and `blank`. */
  measured: lookReportSchema.pick({ ms: true, moves: true, cut: true, blank: true }).extend({ alerts: alertsTriedSchema.optional() }).optional(),
  /** It is drawing an alert at this moment, on a page that is being drawn. */
  playing: z.boolean().optional(),
  /** The alerts nobody saw its words in while they played on this page (LookFrame's `hides`). */
  unseen: z.array(z.string().max(80)).max(ALERT_UNSEEN_MAX).optional(),
});
export type AlertLookReport = z.output<typeof alertLookReportSchema>;
/** One alert whose look didn't show all of it (alert-looks.ts alertCardFaultSchema). `until`: when the built-in card took over, ms from its start. */
export const alertCardReportSchema = z.object({
  play: words(64),
  ...lookFrameSchema.pick({ look: true, hash: true, turn: true }).shape,
  how: z.enum(["late", "broke", "slow", "crowded", "unseen"]),
  until: z.number().int().min(0).max(86_400_000),
  length: z.number().int().min(0).max(86_400_000),
  ...lookReportSchema.pick({ why: true, fps: true, smooth: true, counts: true }).shape,
});
export type AlertCardReport = z.output<typeof alertCardReportSchema>;
export const ALERT_REPORTS_MAX = { looks: LOOK_LIMITS.alerts.ready, cards: 5 } as const;

/** As many as fit a page's message (OVERLAY_MAX_INBOUND_BYTES) with every problem it may list. Those with something wrong go first. */
export const LOOK_REPORTS_MAX = 12;

// ---------------------------------------------------------------- the Studio's preview

/** Test data over the widget's own values: "£10 donation", "A very long name", "Nobody yet" (null). Never kept, and never on stream. */
export const lookTestSchema = z.object({
  label: words(60).optional(),
  name: words(100).nullable().optional(),
  amount: words(40).nullable().optional(),
  current: z.number().min(0).max(1_000_000_000).optional(),
  target: z.number().gt(0).max(1_000_000_000).optional(),
  value: z.number().int().min(-999_999_999).max(999_999_999).optional(),
  hidden: z.boolean().optional(),
  noTarget: z.boolean().optional(),
  /** A chat box's lines, oldest first: made-up ones only (look-chat-lines.ts). */
  lines: z.array(lookChatLineSchema).max(LOOK_CHAT_MOST).optional(),
  /** The buttons pressed, oldest first, for the kinds with made-up data by name (look-steps.ts). */
  steps: z.array(lookStepSchema).max(LOOK_STEPS_MOST).optional(),
  /** For a sound alert: a sound of the streamer's by its name with its #, and its own words (S-57). Who played it is always made up. */
  sound: z.strictObject({ name: words(SOUNDS_LIMITS.name + 1), text: words(SOUNDS_LIMITS.alertText) }).optional(),
});
export type LookTest = z.output<typeof lookTestSchema>;

const box = z.number().min(0).max(PLAYER_LIMITS.maxCanvas);
/**
 * What "Add widget" puts on the canvas of each kind that can have a look, and what a look no widget has is drawn with. A new
 * chat box has a size of its own (overlay/layout-edit.ts); this is S-O34's.
 */
export const NEW_LOOK_WIDGETS: Readonly<Record<LookType, { width: number; height: number; props: Record<string, unknown> }>> = {
  // S-O16's first choices: donations in pounds, towards 100, staying full when reached.
  goal: { width: 440, height: 140, props: { label: "Goal", target: 100, counts: "donations", currency: "GBP" } },
  counter: { width: 300, height: 150, props: {} },
  "latest-follower": { width: 500, height: 110, props: {} },
  "latest-donation": { width: 500, height: 110, props: {} },
  chat: { width: 600, height: 400, props: {} },
  poll: { width: 610, height: 340, props: {} },
  prediction: { width: 610, height: 720, props: {} },
  "hype-train": { width: 700, height: 170, props: {} },
  "chat-highlight": { width: 640, height: 240, props: {} },
  "giveaway-card": { width: 540, height: 380, props: {} },
  "heist-card": { width: 540, height: 380, props: {} },
  "event-list": { width: 580, height: 310, props: {} },
  // O-29: with room for ten rows.
  leaderboard: { width: 450, height: 480, props: {} },
  "stream-tops": { width: 440, height: 250, props: {} },
  // O-04: shown only while music plays.
  "now-playing": { width: 520, height: 130, props: {} },
  // O-24: with room for a date and a title of two lines each.
  "next-stream": { width: 880, height: 300, props: {} },
  countdown: { width: 400, height: 200, props: {} },
  "text-label": { width: 640, height: 96, props: { text: "Your words here" } },
  // O-26: the credits roll over the whole canvas (newWidgetBox).
  "end-credits": { width: 1920, height: 1080, props: {} },
  image: { width: 360, height: 360, props: {} },
  // O-25, O-12: over the whole canvas (newWidgetBox).
  wheel: { width: 1920, height: 1080, props: {} },
  "emote-wall": { width: 1920, height: 1080, props: {} },
  // O-31 (decision record 66): a quarter of the canvas wide, a 16:9 video with its line under it.
  sounds: { width: 480, height: 302, props: {} },
  // No widget: its card, on its own (ALERT_LOOK_BOX).
  alert: { ...ALERT_LOOK_BOX, props: {} },
  // No widget either: its box in a corner of the Alerts widget.
  "sound-alert": { ...SOUND_ALERT_BOX, props: {} },
  // Nor these: the tag's corner, and the whole stage.
  "name-tag": { ...NAME_TAG_BOX, props: {} },
  replay: { width: 1920, height: 1080, props: {} },
};

/** One picture in the Studio: a widget of the streamer's as it would be with this look. */
export const lookPreviewItemSchema = z.object({
  key: playerWidgetIdSchema,
  layout: overlayLayoutIdSchema.optional(),
  widget: playerWidgetIdSchema.optional(),
  /** Where there is no such widget: one made up, of this kind. */
  type: lookTypeSchema.optional(),
  /** Where it is on the preview's own page, at the widget's own size. */
  x: box,
  y: box,
  /** A look by exactly what is in it, so a draft is drawn without being used. "empty": what "Almost empty" starts from. */
  look: z.union([z.literal("built-in"), z.literal("empty"), z.object({ id: lookIdSchema, hash: lookHashSchema })]),
  test: lookTestSchema.optional(),
  /** S-O67, for an alert's look: which made-up alert it is drawn on, and where on its time line. Its picture is as big as an alerts stage (ALERT_STAGE); left out, a cheer half-way through in the box of NEW_LOOK_WIDGETS. */
  alert: alertSampleAskSchema.optional(),
  trial: lookTrialSchema.optional(),
  measure: z.boolean().optional(),
  /** A theme it isn't on stream in: one being imported, or edited. Left out: the theme in use. */
  theme: playerThemeSchema.optional(),
});
export type LookPreviewItem = z.output<typeof lookPreviewItemSchema>;
export const lookPreviewParamsSchema = z.object({
  canvas: z.object({ width: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas), height: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas) }),
  items: z.array(lookPreviewItemSchema).max(LOOK_REPORTS_MAX),
});
export type LookPreviewParams = z.output<typeof lookPreviewParamsSchema>;

export const lookPreviewStateSchema = z.object({
  items: z
    .array(
      z.object({
        key: playerWidgetIdSchema,
        /** What it is drawn from now: the widget's settings with the live values and any test data over them. */
        props: z.record(z.string(), z.unknown()),
        /** Nobody has followed or donated yet, or no counter is picked, so a made-up one is shown. */
        sample: z.boolean(),
        /** Null: the built-in look. `gone` with `undrawn` also says that what was asked for doesn't pass the checks. */
        drawn: lookReportSchema
          .pick({ hash: true, state: true, why: true, file: true, ms: true, moves: true, cut: true, blank: true })
          .extend({
            /** An alert's: how long it took to be made ready, ms. */
            readyMs: z.number().min(0).optional(),
            alerts: alertsTriedSchema.optional(),
          })
          .nullable(),
      }),
    )
    .max(LOOK_REPORTS_MAX),
  /** Something is to be looked at out of sight (lookOverSchema), so the preview's page is needed though no window shows a preview. */
  looking: z.boolean().optional(),
});
export type LookPreviewState = z.output<typeof lookPreviewStateSchema>;
