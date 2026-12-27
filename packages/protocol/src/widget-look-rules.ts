/**
 * Decision 72: what may be in a widget's own HTML and CSS, in plain lists with no code of their own. The Core's checker
 * (packages/protocol/src/look-check) reads them to say what is wrong early, and the closed frame that draws a
 * look (packages/player/src/look-frame) reads the same ones to leave out whatever is not here. It has an entry point of
 * its own, `@showsteward/protocol/widget-look-rules`, so the frame's small script doesn't carry the rest of the protocol.
 */
import { ALERT_LOOK_KINDS, ALERT_LOOK_VALUES, ALERT_LOOK_WORDS, type LookOwnWay } from "./alert-look-rules.js";

// For an exported theme page, whose script has this file and not the rest of the protocol.
export { ALERT_LOOK_BOX, alertCardNow, ownWayIn, type AlertMoment } from "./alert-look-rules.js";
export { SOUND_ALERT_BOX, SOUND_ALERT_WAY } from "./look-kinds/sound-alert.js";
import { CHAT_HIGHLIGHT_LOOK } from "./look-kinds/chat-highlight.js";
import { GIVEAWAY_CARD_LOOK } from "./look-kinds/giveaway-card.js";
import { HEIST_CARD_LOOK } from "./look-kinds/heist-card.js";
import { HYPE_TRAIN_LOOK } from "./look-kinds/hype-train.js";
import { POLL_LOOK, PREDICTION_LOOK } from "./look-kinds/polls.js";
import { END_CREDITS_LOOK } from "./look-kinds/end-credits.js";
import { EVENT_LIST_LOOK } from "./look-kinds/event-list.js";
import { NOW_PLAYING_LOOK } from "./look-kinds/now-playing.js";
import { SOUND_ALERT_LOOK } from "./look-kinds/sound-alert.js";
import { TEXT_LOOK } from "./look-kinds/text.js";
import { COUNTDOWN_LOOK, NEXT_STREAM_LOOK } from "./look-kinds/times.js";
import { LEADERBOARD_LOOK, STREAM_TOPS_LOOK } from "./look-kinds/tops.js";

/**
 * The limits, in one place. NOT MEASURED ON A SLOW PC. Tried in OBS 33.0.3 (Chrome 150) on a PC with a very fast graphics
 * card, where 8 frames, 2,000 moving elements and 60 px blurs all stayed at 60 frames a second, so none of these come from
 * there: they are careful guesses, each with its reason. What protects a stream is `slow`, which counts the frames as they
 * are drawn.
 *
 * A second reading, in Chrome 159 with no graphics card and the processor slowed six times (2026-12-23): the built-in looks
 * take under 1 ms for a change, 300 parts that all move take 30 to 46 ms and drop to about 50 frames a second, and four of
 * those at once drop to 8 to 31. Blurs didn't show in the count at all. It is a stand-in for a slow PC, not one.
 */
export const LOOK_LIMITS = {
  /** HTML and CSS together, in bytes. */
  bytes: 64 * 1024,
  /** Elements in the HTML. */
  parts: 300,
  /** How deep they may be inside each other. */
  depth: 32,
  /** Different attributes on one tag. Everything a look may have on one comes to about sixty. */
  attributes: 100,
  /** Pictures and fonts one look may use. */
  files: 20,
  /**
   * Pixels in all its pictures together: a browser keeps four bytes for each, however small the file, so this is 128 MB.
   * Room for fifteen as big as a whole 1920 x 1080 overlay. A drawing (SVG) isn't counted: it takes what it is drawn at.
   */
  pixels: 32_000_000,
  /** Looks kept at once over every theme, and versions kept of each. */
  looks: 300,
  versions: 20,
  name: 40,
  /** A list's repeats (`each`) at once, whatever the list holds. */
  repeats: 100,
  /** A blur wider than this is slow to draw; under the other it is quick. */
  blurWarnPx: 20,
  blurQuickPx: 12,
  draw: {
    /** "Tested with 50 changes in a row. Under 4 ms is best, and over 12 ms can't be used." */
    changes: 50,
    bestMs: 4,
    mostMs: 12,
  },
  slow: {
    /** One count of frames, and how often one is taken while a look is on show: more often once one was slow. */
    countMs: 1_000,
    calmMs: 5_000,
    everyMs: 2_500,
    /** This many slow ones in a row, about 10 seconds, and the looks are tried without. */
    inARow: 4,
    /**
     * Or this share of the counts of the last minute or so, however often it rests in between; and at least this many slow
     * ones, in as many spells, so a scene that changes or a game that loads isn't held against a look.
     */
    windowMs: 75_000,
    often: 0.4,
    spells: 3,
    /** Good counts without it before such a one is to blame: more time than it can rest and still be slow that often. */
    sure: 6,
    /** Slow: under this share of the best the page has reached, or under this many a second where it has never been better. */
    share: 0.6,
    floorFps: 20,
    /** Better without a look: this many times the slow rate. */
    betterBy: 1.4,
    /** Nothing got better without any look, so they are not to blame: not asked again for this long. */
    restMs: 5 * 60_000,
  },
  /** Looks for alerts (O-35). */
  alerts: {
    /** Kept ready before an alert needs one: the looks the alerts have, in the order of how many have each. */
    ready: 6,
    /** Open at once on one page, those of alerts that play together too. One more alert has the built-in card. */
    open: 8,
    /** This many slow seconds in a row, not `slow.inARow`: most alerts are over in 6. */
    slowSeconds: 3,
    /** The built-in card fades in over this. */
    takeOverMs: 250,
    /** The words are looked for as often as this, until they have been seen for `seenMs`. */
    seenEveryMs: 250,
    seenMs: 1_000,
    /** Nothing that still moves is called empty before half-way through, or before this much of a long alert. */
    seenByMs: 8_000,
  },
  /**
   * A frame is asked now and then whether it still answers, as one look can keep a browser busy for good. The heaviest look
   * there may be answers in 17 ms, and in 300 on a PC six times slower. Counted by the page's own clock while it runs, so a
   * PC that stands still for a moment isn't held against a look.
   */
  answer: {
    /** While an alert's look plays, as what moves may hang it later. */
    everyMs: 500,
    /** The built-in card takes over. The look is used again if it answers after all. */
    lateMs: 1_000,
    /** It never will: it is closed, and stays off until it is changed or tried again. */
    stuckMs: 5_000,
    /** Messages a second from one frame. One that says more is closed. */
    messages: 60,
    /** While a look draws an alert, the page tells the Core so this often, and one that is silent for `silentMs` stands still. */
    beatMs: 2_000,
    silentMs: 10_000,
  },
  /** How long a frame may take to draw a look for the first time. */
  readyMs: 6_000,
} as const;

/** Elements a look may be made of. Anything else is refused by the checker and left out by the frame. */
export const LOOK_ELEMENTS: ReadonlySet<string> = new Set(
  (
    "div span p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd b strong i em u s small sub sup br hr wbr img table caption colgroup col thead tbody tfoot tr td th " +
    "section article header footer main aside nav figure figcaption blockquote q cite code pre kbd samp var mark time abbr address bdi bdo ruby rt rp"
  ).split(" "),
);

/** Drawings: shapes, colours and words. No `use`, `image`, `filter`, `animate` or `foreignObject`, which load or change things. */
export const LOOK_SVG_ELEMENTS: ReadonlySet<string> = new Set(
  "svg g path rect circle ellipse line polyline polygon defs lineargradient radialgradient stop clippath mask text tspan title desc".split(" "),
);

/** Elements with no end tag. */
export const LOOK_VOID_ELEMENTS: ReadonlySet<string> = new Set("br hr wbr img col".split(" "));

const GLOBAL_ATTRIBUTES: ReadonlySet<string> = new Set("class id style title lang dir hidden role each".split(" "));
const HTML_ATTRIBUTES: Readonly<Record<string, ReadonlySet<string>>> = {
  img: new Set(["src", "alt", "width", "height"]),
  td: new Set(["colspan", "rowspan"]),
  th: new Set(["colspan", "rowspan"]),
  col: new Set(["span"]),
  colgroup: new Set(["span"]),
  ol: new Set(["start", "reversed", "type"]),
  li: new Set(["value"]),
};
const SVG_ATTRIBUTES: ReadonlySet<string> = new Set(
  (
    "viewbox preserveaspectratio xmlns width height x y x1 y1 x2 y2 cx cy r rx ry fx fy d points transform fill fill-opacity fill-rule stroke " +
    "stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity offset stop-color stop-opacity " +
    "gradientunits gradienttransform spreadmethod clip-path clip-rule clippathunits mask maskunits maskcontentunits text-anchor dominant-baseline dx dy " +
    "textlength lengthadjust font-family font-size font-weight font-style letter-spacing pathlength vector-effect"
  ).split(" "),
);
/** The drawing's attributes that may name another part of the same drawing, `url(#glow)`, and nothing else. */
export const LOOK_PAINT_ATTRIBUTES: ReadonlySet<string> = new Set(["fill", "stroke", "clip-path", "mask"]);

/** Whether an attribute may stay. `element` and `name` in lower case. */
export function lookAttributeAllowed(element: string, name: string): boolean {
  if (GLOBAL_ATTRIBUTES.has(name) || /^(?:aria|data)-[a-z0-9-]+$/.test(name)) return true;
  if (LOOK_SVG_ELEMENTS.has(element)) return SVG_ATTRIBUTES.has(name);
  return HTML_ATTRIBUTES[element]?.has(name) ?? false;
}

/** `url(#glow)`, or no address at all. */
export const lookPaintAllowed = (value: string): boolean => !/url|\\/i.test(value) || /^\s*url\(\s*["']?#[A-Za-z_][\w-]*["']?\s*\)\s*$/i.test(value);

/** A picture or font as a look names it: `lava.png`. No folders, so it can only be one of the look's own. */
export const LOOK_FILE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,58}\.(?:png|jpg|webp|gif|svg|ttf|otf|woff2)$/;

/** Where a value goes in the HTML: `{name}`. */
export const LOOK_VALUE = /\{([A-Za-z][A-Za-z0-9_-]{0,39})\}/g;

/** What a list's items hold (`each="message"`), as the widget itself does. */
export interface LookFields {
  /** Written `{name}` in the HTML. */
  readonly texts: Readonly<Record<string, string>>;
  /** Read in the CSS: `--percent`. */
  readonly vars: Readonly<Record<string, string>>;
  /** On the look while it is so: `.reached`. */
  readonly classes: Readonly<Record<string, string>>;
}

/** What one kind of widget gives its looks, each with what it is, for S-O33's Values tab, the checker and assistants. */
export interface LookKind extends LookFields {
  readonly lists: Readonly<Record<string, LookFields>>;
}

/**
 * The kinds of widget that can have a look, with the values each gives (S-O33 "Values", S-O34 for chat). A value is always
 * written in as plain text, whatever a viewer called themselves; in a chat message, Twitch's own pictures go in as pictures
 * (LookPiece), and so does a track's cover. The same name means the same thing in every kind.
 * An alert's are written out alert by alert in alert-look-rules.ts (S-O68).
 */
export const LOOK_KINDS = {
  goal: {
    texts: {
      name: "The goal's name",
      amount: "How far it has got",
      target: "The target",
      left: "What is still to go",
    },
    vars: { "--percent": "0 to 100, for the bar's width in CSS" },
    classes: { reached: "On the widget once the goal is reached" },
    lists: {},
  },
  counter: {
    texts: { name: "The counter's name", amount: "Its number" },
    vars: {},
    classes: { new: "On the widget for a second after the number changes" },
    lists: {},
  },
  "latest-follower": {
    texts: { label: "The small words above the name", name: "Who followed last" },
    vars: {},
    classes: { new: "On the widget for a second after a follow" },
    lists: {},
  },
  "latest-donation": {
    texts: { label: "The small words above the name", name: "Who donated last", amount: "How much, written as money" },
    vars: {},
    classes: { new: "On the widget for a second after a donation" },
    lists: {},
  },
  chat: {
    texts: {},
    vars: {},
    classes: {},
    lists: {
      message: {
        texts: { name: "Who said it", message: "What they said, with emotes as pictures" },
        vars: { "--name-colour": "The viewer's own colour on Twitch" },
        classes: {
          mod: "On a moderator's message",
          vip: "On a VIP's message",
          sub: "On a subscriber's message",
          host: "On your own messages",
        },
      },
    },
  },
  poll: POLL_LOOK,
  prediction: PREDICTION_LOOK,
  "hype-train": HYPE_TRAIN_LOOK,
  "chat-highlight": CHAT_HIGHLIGHT_LOOK,
  "giveaway-card": GIVEAWAY_CARD_LOOK,
  "heist-card": HEIST_CARD_LOOK,
  "event-list": EVENT_LIST_LOOK,
  leaderboard: LEADERBOARD_LOOK,
  "stream-tops": STREAM_TOPS_LOOK,
  "now-playing": NOW_PLAYING_LOOK,
  "next-stream": NEXT_STREAM_LOOK,
  countdown: COUNTDOWN_LOOK,
  "text-label": TEXT_LOOK,
  "end-credits": END_CREDITS_LOOK,
  alert: {
    texts: { ...ALERT_LOOK_WORDS, ...ALERT_LOOK_VALUES },
    vars: {
      "--number": "The alert's number, for sums in CSS. 0 when it has none",
      "--alert-length": "How long the whole alert is, in seconds: 6s",
      "--alert-in": "How long the way in takes, in seconds",
      "--alert-out": "How long the way out takes, in seconds",
    },
    classes: {
      ...(Object.fromEntries(Object.values(ALERT_LOOK_KINDS).map((k) => [k.className, `On a ${k.label} alert`])) as Record<
        (typeof ALERT_LOOK_KINDS)[keyof typeof ALERT_LOOK_KINDS]["className"],
        string
      >),
      "coming-in": "While the card comes in",
      "on-show": "Between the way in and the way out",
      "going-out": "While the card goes out",
      "has-message": "When there is a second line",
      "long-name": "When the big line is more than 14 letters",
      "tier-1": "Tier 1 subs and gifts",
      "tier-2": "Tier 2",
      "tier-3": "Tier 3",
      "variation-1": "On variation 1 of the alert. The others are .variation-2, .variation-3 and so on, and each keeps its number",
    },
    lists: {},
  },
  "sound-alert": SOUND_ALERT_LOOK,
} as const satisfies Record<string, LookKind>;
/** Every kind of widget that can have a look: what the Core, the overlay page, the Studio, files, themes and assistants go by. */
export type LookType = keyof typeof LOOK_KINDS;
export const LOOK_TYPES = [
  "goal",
  "counter",
  "latest-follower",
  "latest-donation",
  "chat",
  "poll",
  "prediction",
  "hype-train",
  "chat-highlight",
  "giveaway-card",
  "heist-card",
  "event-list",
  "leaderboard",
  "stream-tops",
  "now-playing",
  "next-stream",
  "countdown",
  "text-label",
  "end-credits",
  "alert",
  "sound-alert",
] as const satisfies readonly LookType[];
export const isLookType = (type: string): type is LookType => Object.hasOwn(LOOK_KINDS, type);
export const lookKindOf = (type: LookType): LookKind => LOOK_KINDS[type];

/** The kinds that are no widget of their own but are drawn in the Alerts widget, and what each is called. */
export const LOOKS_IN_ALERTS = { alert: "Alerts", "sound-alert": "Sound alert" } as const satisfies Partial<Record<LookType, string>>;
/** The kinds that are widgets: one of them can have HTML just for itself. */
export type LookWidgetType = Exclude<LookType, keyof typeof LOOKS_IN_ALERTS>;
export const isLookWidgetType = (type: string): type is LookWidgetType => isLookType(type) && !Object.hasOwn(LOOKS_IN_ALERTS, type);
/** The kinds that are played from the top each time, in three moments (LookPlay). */
export const lookIsPlayed = (type: LookType): boolean => !isLookWidgetType(type);

/**
 * The kinds whose looks are handed pictures as bytes: Twitch's own in chat and a chat highlight, and a track's cover. Only their frames may show
 * pictures made of bytes at all (packages/core/src/overlay-server/look-page.ts).
 */
const PICTURE_KINDS: ReadonlySet<LookType> = new Set<LookType>(["chat", "chat-highlight", "now-playing"]);
export const lookHasPictures = (type: LookType): boolean => PICTURE_KINDS.has(type);

/** The easy settings and the theme, as every look can read them. */
export const LOOK_STYLE_VARS = {
  "--ss-accent": "The accent colour",
  "--ss-font": "The font",
  "--ss-card": "The card's background",
  "--ss-card-text": "The colour of words on the card",
  "--ss-size": "The text size: 1 is the usual one",
  "--ss-align": "Which side the words are on: left, center or right",
  "--ss-border": "The card's border: its width, style and colour",
  "--ss-corners": "How round the card's corners are",
  "--ss-shadow": "The card's shadow or glow",
  "--ss-text-shadow": "The words' own shadow, in a theme with no card behind them",
} as const;
export type LookStyle = Record<keyof typeof LOOK_STYLE_VARS, string>;

// ---------------------------------------------------------------- between the overlay page and the frame

/** The address a look is served at, ending in "/": its pictures and fonts are beside it. */
export const LOOK_MOUNT = "look";
export const lookPath = (look: string, hash: string): string => `/${LOOK_MOUNT}/${look}/${hash}/`;
/** The frame's script, beside the overlay page's own. */
export const LOOK_SCRIPT = "look.js";

/** What the frame's document holds, as JSON in a data block. */
export interface LookDocument {
  readonly type: LookType;
  readonly html: string;
  readonly css: string;
  /** An alert's look that comes in and goes out by its own CSS. */
  readonly ownWay?: LookOwnWay;
  /** The pictures and fonts it uses, all loaded before it is shown. */
  readonly files: readonly string[];
}

/** A list's item, or the widget's own values. */
export interface LookValues {
  readonly texts: Readonly<Record<string, string>>;
  readonly vars: Readonly<Record<string, number>>;
  /** On now. */
  readonly classes: readonly string[];
  /** On for a second from now, again if it is on already. On an item: once, as it comes into a look that is on show. */
  readonly pulse: readonly string[];
  /** In place of the text of the same name. */
  readonly pieces?: Readonly<Record<string, readonly LookPiece[]>>;
  /** Colours for the CSS, `#rrggbb`. */
  readonly colours?: Readonly<Record<string, string>>;
}

/**
 * A piece of a chat message: words, or one of Twitch's pictures with the words that stand for it. `picture` is only the
 * name its bytes come under (LookToFrame "picture"), never an address; the words show until they are in, and if they never
 * come. `after`: what follows the picture once it shows, a cheer's amount. `cover`: a track's.
 */
export type LookPiece = string | { readonly text: string; readonly picture?: string; readonly after?: string; readonly badge?: true; readonly cover?: true };

/** A line of an item's own: a name, and the small words after it. */
export interface LookLine {
  readonly text: string;
  readonly detail?: string;
}

export interface LookItem extends LookValues {
  readonly key: string;
  /** The same number as before: nothing in it has changed. Left out: look and see. */
  readonly turn?: number;
  /** Another one than before, or a new item, puts `.new` on for a second. None is new when a look is first drawn. */
  readonly newness?: string;
  /**
   * In place of the text of the same name, each line an element of its own (`.ss-line`, its small words `.ss-detail`). For
   * an item that holds more than a list may repeat. A line already there is left where it is.
   */
  readonly lines?: Readonly<Record<string, readonly LookLine[]>>;
  /** Its time is up: it fades out over LOOK_LEAVING_MS, and then isn't in the list. */
  readonly leaving?: boolean;
}
export type LookLists = Readonly<Record<string, readonly LookItem[]>>;
export const LOOK_LEAVING_MS = 700;

export interface LookState extends LookValues {
  readonly lists: LookLists;
  readonly style: Readonly<Partial<LookStyle>>;
  /** Which end of the box new items come in at: `data-newest` on the look's body. */
  readonly newest?: "top" | "bottom";
  /** Nothing is on show: the frame draws nothing, and nothing of what was there stays in it. */
  readonly away?: true;
  /**
   * For what runs once from a start (the end credits): these go in as it starts, or as a look comes on in the middle of it,
   * and never while it runs. With another `run`, everything the look animates by its classes starts again.
   */
  readonly start?: { readonly run: number; readonly vars: Readonly<Record<string, number>> };
}

/**
 * One alert, or the small alert of one sound, for its look: the values, and the times its moments change at, ms from its start. It is played from the top:
 * nothing of an alert before it is left. `at`: how far in it starts. `held`: it stops there, for the Studio's time line.
 */
export interface LookPlay {
  readonly state: LookState;
  readonly lengthMs: number;
  readonly inMs: number;
  readonly outMs: number;
  readonly at: number;
  readonly held: boolean;
  /** It goes out when it is told ("leave"), and not at its length. */
  readonly stays: boolean;
}

/** Pictures in a frame (lookHasPictures): what isn't within these stays as its words. */
export const LOOK_PICTURE_LIMITS = {
  /** One picture, in bytes, and its longest side in px. */
  bytes: 1024 * 1024,
  px: 512,
  /** Kept for one frame, by number and in bytes; ones no message on show has go first. */
  inFrame: 200,
  bytesInFrame: 16 * 1024 * 1024,
} as const;
/** The kinds of picture that are handed over. No SVG, which can hold a page of its own. */
export const LOOK_PICTURE_TYPES = ["image/png", "image/gif", "image/webp", "image/jpeg"] as const;

/** A font the theme uses, sent as bytes: the frame can't ask for a file of the overlay page's. */
export interface LookFont {
  readonly family: string;
  readonly bytes: ArrayBuffer;
  readonly weight?: string;
}

/** A `Blob`, which this package has no word for. */
export interface LookPictureBlob {
  readonly size: number;
  readonly type: string;
}

export type LookToFrame =
  | { readonly kind: "values"; readonly state: LookState }
  /** An alert's look: plays it from the top. Values sent after it change its words where they stand. */
  | { readonly kind: "play"; readonly play: LookPlay }
  /** To this moment of the alert it has, and on from there or not. */
  | { readonly kind: "seek"; readonly at: number; readonly held: boolean }
  /** An alert that stays until it is hidden goes out now. */
  | { readonly kind: "leave" }
  /** The alert is over: nothing of it is left, and nothing in the look moves until the next. */
  | { readonly kind: "rest" }
  | { readonly kind: "font"; readonly font: LookFont }
  /** One picture, for the pieces that name it. The frame can't ask for one itself. */
  | { readonly kind: "picture"; readonly picture: string; readonly blob: LookPictureBlob }
  | { readonly kind: "forget"; readonly pictures: readonly string[] }
  | { readonly kind: "count"; readonly id: number; readonly ms: number }
  /** S-O33's Checks: this many changes in a row, each laid out. From then on it also says what its box cuts off. */
  | { readonly kind: "try"; readonly changes: number }
  /** An alert's look is laid out as this alert, in all three of its moments, where nobody sees it. */
  | { readonly kind: "try-as"; readonly id: number; readonly play: LookPlay }
  /** Whether it still answers, once all it was told before this has been laid out. */
  | { readonly kind: "there"; readonly id: number };
export type LookFromFrame =
  | { readonly kind: "ready" }
  | { readonly kind: "failed"; readonly why: "file" | "error"; readonly file?: string }
  | { readonly kind: "counted"; readonly id: number; readonly frames: number; readonly ms: number }
  | { readonly kind: "tried"; readonly msEach: number }
  /** After each change of values: how far it goes past the frame, in px. `blank`: an alert's shows nothing half-way through. */
  | { readonly kind: "cut"; readonly px: number; readonly blank?: boolean }
  /** `blank`: nobody would see the words of this alert. */
  | { readonly kind: "tried-as"; readonly id: number; readonly blank: boolean }
  /** The alert it is playing can't be seen, though it should be by now. */
  | { readonly kind: "unseen" }
  /** It is about to change by itself, as an alert's moments do; and that is laid out. */
  | { readonly kind: "busy"; readonly on: boolean }
  | { readonly kind: "here"; readonly id: number };
/** The one window message, which hands the frame its port. Everything after it goes through the port. */
export const LOOK_HELLO = "showsteward-look";
