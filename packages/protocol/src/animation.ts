/**
 * Animation documents (decision 92; before that decision record 5, whose layers animation-layers.ts still reads).
 *
 * An animation is HTML and CSS that fill its stage, or a video, with how long it is, when it leaves, the samples it is shown
 * with and who made it. What a widget's HTML can do, an animation's can: it has the same checker, limits and closed frame
 * (decisions 72 and 91), so one from a stranger can be opened safely. Particles, sounds and videos are tags in the HTML
 * (animation-tags.ts), so the HTML and the CSS are the whole of it.
 *
 * Its words. `{user}`, `{bits}` and the rest are filled in from what the play is given, as text and never as HTML;
 * "{count|a sub|# subs}" is one or many. Three lines can be given new words by an alert or a command: an element with
 * `data-line="main"` ("second", "title") has the words the animation comes with inside it, and `{main}`, `{second}` and
 * `{title}` stand for the same lines anywhere. An element with `data-hide-blank` isn't there while every value in it is empty,
 * and one with `data-fit` has its words made smaller until they fit. One with `data-keep-width` gets no narrower as its words count.
 *
 * Its clock. The CSS's animations go by the animation's own time, and the page's <body> has the class `coming-in`,
 * `on-show` or `going-out`. One with a `leavesAt` can be played for another length, or wait there until it is hidden: what
 * is on show goes on moving, and `going-out` comes when it leaves.
 *
 * `fills`: "stage" is the whole screen. "card" is an alert's card, 960 × 360, as a theme's HTML for alerts is: `card` says
 * where on the stage it is, and it is given all that an alert's HTML is given.
 *
 * Older documents, versions 1 and 2, were layers and tracks. They are read by making HTML of them (animation-convert.ts),
 * wherever a document is read.
 *
 * Also here: the overlay feed events that ask a page to play an animation, a library one by id or one of the streamer's own
 * sent whole.
 */
import { z } from "zod";
import { convertLayers } from "./animation-convert.js";
import { describeLayerPath, layerDocumentSchema, migrateFonts } from "./animation-layers.js";
import {
  ANIMATION_LIMITS,
  animationIdSchema,
  assetIdSchema,
  coordinate,
  describeAnimationIssues,
  documentBase,
  extent,
  isRecord,
  timeMs,
  unit,
  variables,
} from "./animation-schema.js";
import { readAnimationTags } from "./animation-tags.js";
import { checkLookSource } from "./look-check/check.js";
import { alertCardDataSchema, cardValuesSchema, lookFrameSchema, variationNumberSchema } from "./overlay-player.js";
import { fail, ok, type Result } from "./validate.js";

export * from "./animation-schema.js";

export const ANIMATION_VERSION = 3;
/** Versions this ShowSteward reads; older ones are migrated to ANIMATION_VERSION. */
export const ANIMATION_VERSIONS_READ = [1, 2, 3] as const;

/** The lines an alert or a command can give new words to. An alert's big line is the title. */
export const ANIMATION_LINES = ["title", "main", "second"] as const;
export type AnimationLine = (typeof ANIMATION_LINES)[number];

const base = {
  ...documentBase,
  version: z.literal(ANIMATION_VERSION, `must be ${ANIMATION_VERSION}; this ShowSteward reads animations of version ${ANIMATION_VERSIONS_READ.join(", ")}`),
  /** When it is in, ms: the body has `coming-in` until then. */
  comesInMs: timeMs.default(500),
  /**
   * When it starts to leave, ms. It can then be played for a different length (S-10 "How long it stays: Set a time"): shorter,
   * it leaves early; longer, it waits here until it is time. Null: it plays its own length and no other.
   */
  leavesAt: timeMs.nullable().default(null),
  /**
   * Stays on screen until it is hidden (S-A02 Lower third): it waits at `leavesAt` until told to leave
   * ("overlay.animation.hide"). A play given its own length is timed instead.
   */
  untilHidden: z.boolean("must be true or false").default(false),
};

const share = z.number("must be a number").min(0, "must be from 0 to 1").max(1, "must be from 0 to 1");
/** How far from its place it starts or ends, px, and how big. */
const away = z.strictObject({ x: coordinate.default(0), y: coordinate.default(0), scale: z.number("must be a number").min(0).max(20).default(1) });

/** Where an alert's card is on the stage, and how it comes and goes where its HTML doesn't do that itself. */
export const animationCardSchema = z.strictObject({
  /** The point it is held by, px, and where in the card that is: [0.5, 0] is the middle of its top. */
  x: coordinate,
  y: coordinate,
  anchor: z.tuple([share, share], "must be a pair of numbers, [x, y]").default([0.5, 0.5]),
  /** Its size: 1 is 960 × 360. */
  scale: z.number("must be a number").min(0.25, "must be at least 0.25").max(3, "must be at most 3").default(1),
  /** How wide its words may be, in its own px (`--room`). */
  room: extent.default(960),
  /** When it is first there: a big one waits for the particles. */
  fromMs: timeMs.default(0),
  /** When it starts to go, where that isn't `leavesAt`. */
  leavesMs: timeMs.nullable().default(null),
  comes: away.prefault({}),
  goes: away.prefault({}),
  /** Up and down while it is there. */
  bob: z
    .strictObject({ distance: extent, eachWayMs: z.number().int().min(100).max(60_000) })
    .nullable()
    .default(null),
});
export type AnimationCard = z.output<typeof animationCardSchema>;

const line = z.string("must be text").max(ANIMATION_LIMITS.maxTextLength, `must be at most ${ANIMATION_LIMITS.maxTextLength} characters`);
const code = z.string("must be text").max(ANIMATION_LIMITS.maxHtmlBytes, `must be at most ${ANIMATION_LIMITS.maxHtmlBytes / 1024} KB`);

export const htmlAnimationSchema = z.strictObject({
  ...base,
  kind: z.literal("html"),
  html: code,
  css: code,
  fills: z.enum(["stage", "card"], "must be stage or card").default("stage"),
  /** The words of the lines its HTML only names, `{main}`. One with `data-line` has its own in it. */
  lines: z.strictObject({ title: line.optional(), main: line.optional(), second: line.optional() }).default({}),
  /** For one that fills a card, and for one with an element that has `data-card`: a streamer's own HTML for alerts goes in its place. */
  card: animationCardSchema.nullable().default(null),
});

const gain = { volume: unit.default(1), bus: z.enum(["alerts", "effects"], "must be alerts or effects").default("alerts") };
const duck = z.enum(["off", "little", "half", "lot"], "must be off, little, half or lot");
const fade = z.number().int().min(0, "cannot be negative").max(10_000, "must be at most 10 seconds").default(0);

export const videoAnimationSchema = z.strictObject({
  ...base,
  kind: z.literal("video"),
  video: z.strictObject({
    asset: assetIdSchema,
    ...gain,
    /** Where on the stage, px. Null: all of it. */
    box: z.strictObject({ x: coordinate, y: coordinate, width: extent, height: extent }).nullable().default(null),
    fit: z.enum(["contain", "cover", "fill"], "must be contain, cover or fill").default("contain"),
    loop: z.boolean("must be true or false").default(false),
    /** Where in the file it starts. */
    trimStartMs: timeMs.default(0),
    fadeInMs: fade,
    fadeOutMs: fade,
    /** How far music dips while its own sound plays. */
    duck: duck.default("off"),
  }),
  /** A sound with it, beside its own. */
  sound: z
    .strictObject({
      asset: assetIdSchema,
      ...gain,
      startMs: timeMs.default(0),
      trimStartMs: timeMs.default(0),
      trimEndMs: timeMs.nullable().default(null),
      fadeInMs: fade,
      fadeOutMs: fade,
      duck: duck.default("half"),
      /** What it does while alerts are muted. */
      whenMuted: z.enum(["silent", "play"], "must be silent or play").default("silent"),
    })
    .nullable()
    .default(null),
  /** A name tag says who set it off, for a command or a reward (S-O88 "Show who set it off"). */
  nameTag: z.boolean("must be true or false").default(true),
});

export const animationDocumentSchema = z
  .discriminatedUnion("kind", [htmlAnimationSchema, videoAnimationSchema], "must have a kind of html or video")
  .superRefine((doc, ctx) => {
    const issue = (path: string[], message: string): void => ctx.addIssue({ code: "custom", path, message });
    const late = `is after the end of the animation (${doc.durationMs} ms)`;
    if (doc.leavesAt !== null && doc.leavesAt > doc.durationMs) issue(["leavesAt"], late);
    if (doc.untilHidden && doc.leavesAt === null) issue(["untilHidden"], "needs a time it leaves at, where it waits until it is hidden");
    if (doc.kind !== "html") return;
    if (doc.fills === "card" && !doc.card) issue(["card"], "is where its card goes, and it has none");
    if (doc.card && doc.card.fromMs > doc.durationMs) issue(["card", "fromMs"], late);
  });
export type AnimationDocument = z.output<typeof animationDocumentSchema>;
/** A document as written, before defaults are filled in. */
export type AnimationDocumentInput = z.input<typeof animationDocumentSchema>;
export type HtmlAnimation = z.output<typeof htmlAnimationSchema>;
export type VideoAnimation = z.output<typeof videoAnimationSchema>;

/** Largest document accepted, as JSON. */
export const ANIMATION_MAX_BYTES = 512 * 1024;

/** The files an animation's HTML and CSS may name: anything that looks like one in the media library. */
export const lookFilesIn = (text: string): string[] => [
  ...new Set(text.match(/(?<![A-Za-z0-9_.-])[a-z0-9][a-z0-9_-]{0,58}\.(?:png|jpg|webp|gif|svg|ttf|otf|woff2)(?![A-Za-z0-9_-])/g) ?? []),
];

/** What the one checker says of an animation's HTML and CSS. `arriving`: it is coming in now, from outside. */
export const checkAnimationHtml = ({ html, css }: Pick<HtmlAnimation, "html" | "css">, arriving = false) =>
  checkLookSource("animation", { html, css, files: lookFilesIn(html + css), arriving });

/** One made of layers, as versions up to 0.1.0-beta.7 read it; null for any other, or one that can't be read. */
export function layerDocumentOf(raw: unknown): unknown {
  if (!isRecord(raw) || (raw.version !== 1 && raw.version !== 2)) return null;
  return layerDocumentSchema.safeParse(migrateFonts(raw)).data ?? null;
}

/** Checks an animation document, migrating an older version first. The error is a short sentence a streamer can act on. Never throws. */
export function parseAnimationDocument(raw: unknown, { arriving = false }: { readonly arriving?: boolean } = {}): Result<AnimationDocument> {
  if (!isRecord(raw)) return fail("This is not an animation: expected an object.");
  const refuse = (why: string): Result<AnimationDocument> => fail(`This animation cannot be used. ${why}`);
  let current: unknown = raw;
  if (raw.version === 1 || raw.version === 2) {
    const fonts = migrateFonts(raw);
    const layers = layerDocumentSchema.safeParse(fonts);
    if (!layers.success) return refuse(describeAnimationIssues(layers.error, fonts, describeLayerPath));
    current = convertLayers(layers.data);
  }
  const parsed = animationDocumentSchema.safeParse(current);
  if (!parsed.success) return refuse(describeAnimationIssues(parsed.error, current));
  const doc = parsed.data;
  // What was made of layers is ShowSteward's own HTML, with nothing in it but what the layers' strict reading let through.
  if (doc.kind === "html" && current === raw) {
    const wrong = checkAnimationHtml(doc, arriving).problems.find((p) => p.severity === "error");
    if (wrong) return refuse(`${wrong.where === "css" ? "CSS" : "HTML"}, line ${wrong.line}: ${wrong.text}`);
  }
  return ok(doc);
}

/** An amount and a message for one with none of its own: they can be put in anywhere, and would be blank in every picture of it. */
const SHOWN_WITH = { amount: "£5.00", message: "Love the stream!" } as const;
/** What an animation is shown with while nothing real sets it off. A built-in alert's card says only what its own samples do. */
export const samplesOf = (doc: AnimationDocument): Readonly<Record<string, string>> =>
  doc.kind === "html" && doc.fills === "card" ? doc.samples : { ...SHOWN_WITH, ...doc.samples };

const TEXT_TOKEN = /\{\{|\}\}|\{([A-Za-z0-9_]{1,32})(?:\|([^{}|]*)\|([^{}|]*))?\}/g;

/**
 * The variable names some words use, in order of first use: "Cheered {bits|# bit|# bits}" uses "bits". Same token rules as
 * the player's text (and the engine's templates, plus the "{count|one|# many}" form). "{{" and "}}" are literal braces.
 */
export function animationTextVariables(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(TEXT_TOKEN)) {
    const name = match[1];
    if (name !== undefined && !names.includes(name)) names.push(name);
  }
  return names;
}

/** The sounds in an animation: whether it is heard, and what lowers the music for it. */
export const animationSounds = (doc: AnimationDocument) => (doc.kind === "html" ? readAnimationTags(doc.html).sounds : doc.sound ? [doc.sound] : []);
/** The videos in it, which may be heard too. */
export const animationVideos = (doc: AnimationDocument) => (doc.kind === "html" ? readAnimationTags(doc.html).videos : [doc.video]);

// ---- Overlay feed: play a library animation ----

/** Feed events for the overlay's animation stages (player widget type "animation-stage"). */
export const ANIMATION_FEED_EVENTS = {
  play: "overlay.animation.play",
  stop: "overlay.animation.stop",
  /** A play of an `untilHidden` animation leaves: it plays its way out. Payload `{ id }`, as stop. */
  hide: "overlay.animation.hide",
  /**
   * What stays on screen now, sent to each page as it connects: `{ plays }`, the ids of the held
   * plays. One the page holds that is not named was hidden while it was away (or by a Core that has
   * gone), so it leaves.
   */
  held: "overlay.animation.held",
  /** Then each of those plays, as `play`, for a page that does not have it: shown where it waits, at once. */
  resume: "overlay.animation.resume",
  /** New words for a play on the page, shown at once ("Cover swear words" switched, O-23). Payload animationWordsPayloadSchema. */
  words: "overlay.animation.words",
} as const;

/** Longest a held animation stays on screen before it leaves by itself: one hour. The Core and the page each keep to it. */
export const ANIMATION_HOLD_MAX_MS = 60 * 60 * 1000;

/** The scheduler lane, which is also the stage on the page that plays it. */
export const ANIMATION_LANES = ["alerts", "effects"] as const;
export type AnimationLane = (typeof ANIMATION_LANES)[number];

/** Shortest and longest length a play may ask for (S-10 "Set a time"). */
export const ANIMATION_PLAY_LIMITS = { minDurationMs: 1000, maxDurationMs: ANIMATION_LIMITS.maxDurationMs } as const;

/**
 * The seconds left until a moment, in an animation's words: "Ad playing · {ad_left}s left" (decision
 * record 49). The page counts it down each second. One that stays until it is hidden leaves at zero.
 */
export const COUNTDOWN_VARIABLE = "ad_left";

/** Whole seconds from `now` to `endsAt`, rounded up, so it shows 1 until the very end; never below 0. */
export const secondsLeft = (endsAt: number, now: number): number => Math.max(0, Math.ceil((endsAt - now) / 1000));

const playId = z.string().min(1, "cannot be empty").max(64, "must be at most 64 characters");

/** What a name tag says someone did: used a command (`what` is "!hype") or redeemed a reward (`what` is its title). */
export const ANIMATION_TAG_KINDS = ["command", "reward"] as const;
export const animationPlayTagSchema = z.strictObject({
  kind: z.enum(ANIMATION_TAG_KINDS, "must be command or reward"),
  name: z.string("must be text").min(1, "cannot be empty").max(64, "must be at most 64 characters"),
  what: z.string("must be text").min(1, "cannot be empty").max(64, "must be at most 64 characters"),
});
export type AnimationPlayTag = z.output<typeof animationPlayTagSchema>;

/**
 * What an alert's card says, for the theme's HTML that draws it (decision 91). `look`, decision 72: the streamer has their
 * own HTML for it, which goes in the card's place. The page is told which, never what is in it, and has the theme's card
 * running underneath for when that can't be shown (O-35).
 */
export const animationPlayCardSchema = z.strictObject({
  look: lookFrameSchema.omit({ measure: true, trial: true }).optional(),
  ...alertCardDataSchema.shape,
  /** The number of the variation playing; null for the alert itself. */
  variation: variationNumberSchema.nullable(),
});
export type AnimationPlayCard = z.output<typeof animationPlayCardSchema>;

export const animationPlayPayloadSchema = z.strictObject({
  /** This play's id, for stop. */
  id: playId,
  /** The animation to play: a built-in the page has, or the id of `document`. */
  animation: animationIdSchema,
  /**
   * The whole document, for an animation the page does not have built in: the streamer's own, or
   * an unsaved one sent as a test (S-A12 "Send to OBS as a test"). Null for a built-in, played by
   * id. The Core sends at most ANIMATION_MAX_BYTES of it, well inside the feed's message limit.
   */
  document: animationDocumentSchema.nullable().default(null),
  /** Plays ahead of anything waiting on the page's lane (S-A12: a test plays "straight away, ahead of anything waiting"). */
  first: z.boolean().default(false),
  /**
   * Its lane is set to "Together" (S-18): the Core lets several play at once, so the page plays it
   * straight away, on top of anything showing, in a layer of its own, and it holds nothing up.
   */
  together: z.boolean().default(false),
  lane: z.enum(ANIMATION_LANES, "must be alerts or effects"),
  /** Text variables, already filled in by the Core: { user: "mossy_owl", bits: "500" }. Shown as plain text. */
  variables: variables.default({}),
  /** When {ad_left} reaches zero, ms since the Unix epoch: the page counts it down. Null: its words stay as sent. */
  countdownTo: z.number().int().nonnegative().nullable().default(null),
  /**
   * New words for its lines (an alert's main and second line, S-10), with {variables} in them, filled in from `variables`
   * on the page.
   */
  text: z
    .record(
      z.string().regex(/^(?:title|main|second)$/, "must be title, main or second"),
      z.string("must be text").max(ANIMATION_LIMITS.maxTextLength, `must be at most ${ANIMATION_LIMITS.maxTextLength} characters`),
    )
    .default({}),
  /** How long it stays on screen, ms; null for the animation's own length. One that can leave (`leavesAt`) does so in time for it. */
  durationMs: z.number().int().min(ANIMATION_PLAY_LIMITS.minDurationMs).max(ANIMATION_PLAY_LIMITS.maxDurationMs).nullable().default(null),
  /**
   * A sound played with it, from the start (an alert's or command's chosen sound). The Core lowers
   * the music for it. When it plays instead of the animation's own sounds (`silent`), `bus` and `whenMuted` are
   * those of the sound it replaces; left out, it counts as the play's lane and stays silent while muted.
   */
  sound: z
    .strictObject({
      asset: assetIdSchema,
      volume: unit,
      bus: z.enum(ANIMATION_LANES, "must be alerts or effects").optional(),
      whenMuted: z.enum(["silent", "play"], "must be silent or play").optional(),
    })
    .nullable()
    .default(null),
  /** Its own sounds, the <ss-sound> tags in it, aren't heard: the alert has another, or none (its videos are sent without theirs then). */
  silent: z.boolean().optional(),
  /** A test run (nothing went to Twitch). */
  test: z.boolean().default(false),
  /**
   * O-05 and O-06: who started it, for the small name tag in the corner ("tin_can_tom used
   * !hype", "Rookwood redeemed Hydrate!"). Null when there is nobody to name. Plain text.
   */
  tag: animationPlayTagSchema.nullable().default(null),
  /**
   * Decision 61: it was already playing on another layout's page when the scene changed, so it carries on
   * here from this far in, ms, with its sound. 0: from the start.
   */
  startAtMs: z.number().int().min(0).max(ANIMATION_HOLD_MAX_MS).optional(),
  /** Only for an alert. */
  card: animationPlayCardSchema.optional(),
});
export type AnimationPlayPayload = z.output<typeof animationPlayPayloadSchema>;

export const animationStopPayloadSchema = z.strictObject({ id: playId });

export function parseAnimationPlay(raw: unknown): Result<AnimationPlayPayload> {
  const parsed = animationPlayPayloadSchema.safeParse(raw);
  if (!parsed.success) return fail(`animation play: ${describeAnimationIssues(parsed.error, raw)}`);
  const { document } = parsed.data;
  if (document && document.id !== parsed.data.animation)
    return fail(`animation play: document, id: must be the same as animation ("${parsed.data.animation}")`);
  return ok(parsed.data);
}

export function parseAnimationStop(raw: unknown): Result<string> {
  const parsed = animationStopPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data.id) : fail(`animation stop: ${describeAnimationIssues(parsed.error, raw)}`);
}

/** "overlay.animation.hide": the same `{ id }` as stop. */
export const animationHidePayloadSchema = animationStopPayloadSchema;

export function parseAnimationHide(raw: unknown): Result<string> {
  const parsed = animationHidePayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data.id) : fail(`animation hide: ${describeAnimationIssues(parsed.error, raw)}`);
}

export const animationWordsPayloadSchema = z.strictObject({
  id: playId,
  variables,
  tag: animationPlayTagSchema.nullable(),
  /** The same for its look, when it has one. */
  values: cardValuesSchema.optional(),
});

/** "overlay.animation.words": the play's id, its variables and its name tag as they are now. */
export function parseAnimationWords(raw: unknown): Result<z.output<typeof animationWordsPayloadSchema>> {
  const parsed = animationWordsPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data) : fail(`animation words: ${describeAnimationIssues(parsed.error, raw)}`);
}

export const animationHeldPayloadSchema = z.strictObject({ plays: z.array(playId).max(100) });

/** "overlay.animation.held": the ids of the plays that stay on screen now. */
export function parseAnimationHeld(raw: unknown): Result<string[]> {
  const parsed = animationHeldPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data.plays) : fail(`animation held: ${describeAnimationIssues(parsed.error, raw)}`);
}

// ---- Overlay feed: a sound on its own ----

/**
 * A sound with no animation (S-17 "Play a sound", S-18 Sounds lane "Sound-only commands and
 * rewards"). The Core gives it its turn in the Sounds lane; the page plays it at once, beside
 * anything else playing, through its audio graph on `bus` (the "Alert sounds" or "Effect sounds"
 * volume), silent while alert sounds are muted.
 */
export const SOUND_FEED_EVENTS = {
  play: "overlay.sound.play",
  /** Stops the sound with this id now. Payload `{ id }`. */
  stop: "overlay.sound.stop",
} as const;

/** Longest a sound on its own plays: the Sounds lane's watchdog. */
export const SOUND_PLAY_MAX_MS = 2 * 60 * 1000;

export const soundPlayPayloadSchema = z.strictObject({
  id: playId,
  asset: assetIdSchema,
  volume: unit,
  /** Which volume it counts as: "effects" (Effect sounds) unless the rule says Alert sounds. */
  bus: z.enum(ANIMATION_LANES, "must be alerts or effects").default("effects"),
  /** How long it plays, ms (the file's length, or less). */
  durationMs: z.number().int().min(100, "must be at least 100 ms").max(SOUND_PLAY_MAX_MS, "must be at most 2 minutes"),
  test: z.boolean().default(false),
  /** Decision 61: carried on from another layout's page when the scene changed, from this far in, ms. */
  startAtMs: z.number().int().min(0).max(SOUND_PLAY_MAX_MS).optional(),
});
export type SoundPlayPayload = z.output<typeof soundPlayPayloadSchema>;

export function parseSoundPlay(raw: unknown): Result<SoundPlayPayload> {
  const parsed = soundPlayPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data) : fail(`sound play: ${describeAnimationIssues(parsed.error, raw)}`);
}

export function parseSoundStop(raw: unknown): Result<string> {
  const parsed = animationStopPayloadSchema.safeParse(raw);
  return parsed.success ? ok(parsed.data.id) : fail(`sound stop: ${describeAnimationIssues(parsed.error, raw)}`);
}
