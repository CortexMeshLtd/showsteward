/**
 * Decisions 72 and 91: what may be in a widget's own HTML and CSS. Everything that draws is; what isn't here runs, loads,
 * sends or goes somewhere. The Core's checker (packages/protocol/src/look-check) reads these lists to say what is wrong early,
 * and the closed frame that draws a look (packages/player/src/look-frame) to leave out whatever is not here. It has an entry point of
 * its own, `@showsteward/protocol/widget-look-rules`, so the frame's small script doesn't carry the rest of the protocol.
 */
import { ALERT_LOOK_KINDS, ALERT_LOOK_VALUES, ALERT_LOOK_WORDS, type LookOwnWay } from "./alert-look-rules.js";

// For an exported theme page, whose script has this file and not the rest of the protocol.
export { ALERT_LOOK_BOX, alertCardNow, ownWayIn, type AlertMoment } from "./alert-look-rules.js";
export { SOUND_ALERT_BOX, SOUND_ALERT_WAY } from "./look-kinds/sound-alert.js";
export { NAME_TAG_BOX } from "./look-kinds/name-tag.js";
import { CHAT_HIGHLIGHT_LOOK } from "./look-kinds/chat-highlight.js";
import { GIVEAWAY_CARD_LOOK } from "./look-kinds/giveaway-card.js";
import { HEIST_CARD_LOOK } from "./look-kinds/heist-card.js";
import { HYPE_TRAIN_LOOK } from "./look-kinds/hype-train.js";
import { POLL_LOOK, PREDICTION_LOOK } from "./look-kinds/polls.js";
import { END_CREDITS_LOOK } from "./look-kinds/end-credits.js";
import { EMOTE_WALL_LOOK } from "./look-kinds/emote-wall.js";
import { EVENT_LIST_LOOK } from "./look-kinds/event-list.js";
import { IMAGE_LOOK, REPLAY_LOOK, SOUNDS_LOOK } from "./look-kinds/media.js";
import { NAME_TAG_LOOK } from "./look-kinds/name-tag.js";
import { NOW_PLAYING_LOOK } from "./look-kinds/now-playing.js";
import { SOUND_ALERT_LOOK } from "./look-kinds/sound-alert.js";
import { TEXT_LOOK } from "./look-kinds/text.js";
import { COUNTDOWN_LOOK, NEXT_STREAM_LOOK } from "./look-kinds/times.js";
import { LEADERBOARD_LOOK, STREAM_TOPS_LOOK } from "./look-kinds/tops.js";
import { WHEEL_LOOK } from "./look-kinds/wheel.js";

/**
 * The limits, in one place. Those on size keep a file from filling the PC's memory or holding the app up. Being slow is no
 * limit: it is measured, in the Studio's preview (`draw`, `move`) and on stream (`slow`), as each PC is different.
 *
 * What the counts see was tried in Electron 45 (Chrome 156) on 2026-12-28, with and without a graphics card: a page that is asked to
 * draw something in every frame is held back by what takes long to paint or put together, blurs and SVG filters too. One that
 * asks for frames and changes nothing may count 60 while nothing new reaches the screen (count-frames.ts).
 */
export const LOOK_LIMITS = {
  /** HTML and CSS together, in bytes. */
  bytes: 64 * 1024,
  /** An animation's: one made of layers before may need more. Within ANIMATION_MAX_BYTES, which is all of the document. */
  animationBytes: 448 * 1024,
  /** Elements in the HTML. */
  parts: 2_000,
  /** What they come to once everything that is repeated is counted each time: a list's items, and drawings used again. */
  drawn: 50_000,
  /** How deep they may be inside each other. */
  depth: 64,
  /** Different attributes on one tag. */
  attributes: 100,
  /** Pictures and fonts one look may use. */
  files: 20,
  /** An animation's, which its sounds and videos aren't among. */
  animationFiles: 60,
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
  /** A blur wider than this may be slow to draw, which is worth saying; under the other it is quick. */
  blurWarnPx: 20,
  blurQuickPx: 12,
  draw: {
    /** "Tested with 50 changes in a row. Under 4 ms is best, and over 12 ms can slow your stream." */
    changes: 50,
    bestMs: 4,
    mostMs: 12,
  },
  /** How smoothly it moves: its frames while everything it animates runs, beside its frames while the same picture stands still. */
  move: {
    /** Once nothing has been changed for this long, so nothing starts over while somebody types. */
    afterMs: 1_000,
    countMs: 800,
    /** Before it is counted standing still: a browser that was behind is still painting what moved. */
    settleMs: 400,
    /** And this many of its frames, where they take longer than that. */
    settleFrames: 4,
    stillMs: 400,
    /** Counted again this often at most, while the browser is still behind. */
    stills: 10,
    /** Under this share of the frames it has standing still, it drops frames. */
    share: 0.85,
    /** So often in a row, before that is held against it: a busy PC's frames come unevenly. */
    pairs: 3,
    /** What may be the cause is tried without, one at a time. */
    causes: 3,
    /** The page isn't being drawn: again later. */
    againMs: 3_000,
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
    /**
     * Kept ready before an alert needs one: the looks the alerts have, in the order of how many have each. More than the kinds
     * of alert there are, as each may have its own. One waiting takes about 4 MB and nothing else (Chrome, 2026-12-29: 36 more
     * of ShowSteward's own cards took 137 MB).
     */
    ready: 40,
    /** Drawn at once on one page, by alerts that play together. One more alert has the built-in card. */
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
   * A frame is asked now and then whether it still answers, as one look can keep a browser busy for good. One of 300
   * parts answers in 17 ms, and in 300 on a PC six times slower. Counted by the page's own clock while it runs, so a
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

const words = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

/** Every HTML element that shows something. Not here: scripts, other pages, forms that send, and what holds or loads things unseen. */
export const LOOK_ELEMENTS: ReadonlySet<string> = words(`
  div span p h1 h2 h3 h4 h5 h6 hgroup ul ol li menu dir dl dt dd b strong i em u s strike del ins small big sub sup br hr wbr img picture font center tt nobr
  table caption colgroup col thead tbody tfoot tr td th section article header footer main aside nav search figure figcaption blockquote q cite code pre
  kbd samp var mark time data dfn abbr acronym address bdi bdo ruby rb rt rtc rp a details summary dialog marquee
  progress meter button input textarea select option optgroup datalist output label fieldset legend
`);

/** Everything in SVG that draws, moves or is drawn with, in lower case. */
export const LOOK_SVG_ELEMENTS: ReadonlySet<string> = words(`
  svg g defs symbol use switch a title desc path rect circle ellipse line polyline polygon text tspan textpath image foreignobject
  lineargradient radialgradient stop clippath mask pattern marker animate animatetransform animatemotion mpath set
  filter feblend fecolormatrix fecomponenttransfer fecomposite feconvolvematrix fediffuselighting fedisplacementmap fedistantlight fedropshadow feflood
  fefunca fefuncb fefuncg fefuncr fegaussianblur feimage femerge femergenode femorphology feoffset fepointlight fespecularlighting fespotlight fetile feturbulence
`);

/** Sums, as browsers draw them (MathML Core). */
export const LOOK_MATH_ELEMENTS: ReadonlySet<string> = words(`
  math mrow mi mn mo ms mspace mtext mfrac msqrt mroot mstyle merror mpadded mphantom menclose msub msup msubsup munder mover munderover mmultiscripts
  mprescripts none mtable mtr mtd semantics annotation
`);

/** Elements with no end tag. */
export const LOOK_VOID_ELEMENTS: ReadonlySet<string> = words("br hr wbr img col input");

/** Which of the browser's three sorts an element is. The same name is another thing in each. */
export type LookSpace = "html" | "svg" | "math";
const ELEMENTS: Readonly<Record<LookSpace, ReadonlySet<string>>> = { html: LOOK_ELEMENTS, svg: LOOK_SVG_ELEMENTS, math: LOOK_MATH_ELEMENTS };
/** Whether an element may stay, by its name in lower case. In HTML one may have a name of its own, `<lava-glow>`: it is a plain box. */
export const lookElementAllowed = (space: LookSpace, name: string): boolean =>
  ELEMENTS[space].has(name) || (space === "html" && /^[a-z][a-z0-9_]*-[a-z0-9_-]*$/.test(name));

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
      reached: '"Goal reached", once it is; nothing before',
    },
    vars: { "--percent": "0 to 100, for the bar's width in CSS" },
    classes: { reached: "On the widget once the goal is reached" },
    lists: {},
  },
  counter: {
    texts: { name: "The counter's name", amount: "Its number" },
    vars: {},
    classes: {
      new: "On the widget for a second after the number changes",
      "at-left": "On the widget when it is set to the left of its box",
      "at-right": "And to the right",
      "at-top": "And to the top",
      "at-bottom": "And to the bottom",
    },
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
        texts: {
          name: "Who said it",
          message: "What they said, with emotes as pictures",
          source: "The channel it came from, in Twitch's shared chat. Empty for your own",
        },
        vars: { "--name-colour": "The viewer's own colour on Twitch" },
        classes: {
          mod: "On a moderator's message",
          vip: "On a VIP's message",
          sub: "On a subscriber's message",
          host: "On your own messages",
          action: "On a message sent with /me",
          other: "On a message from another channel, in Twitch's shared chat",
          leaving: "On a message for the last 0.7 seconds, as it fades",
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
  image: IMAGE_LOOK,
  wheel: WHEEL_LOOK,
  "emote-wall": EMOTE_WALL_LOOK,
  sounds: SOUNDS_LOOK,
  alert: {
    texts: { ...ALERT_LOOK_WORDS, ...ALERT_LOOK_VALUES },
    vars: {
      "--number": "The alert's number, for sums in CSS. 0 when it has none",
      "--room": "The most room there is across, in px. 960 in HTML of your own",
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
      "variation-1": "On size 1 of the alert. The others are .variation-2, .variation-3 and so on, and each keeps its number",
      "counts-down": "When its words count the seconds down",
      big: "When the animation shows it bigger than usual, in the middle of the screen",
      small: "When the animation shows it small, in a corner",
      "at-top": "When it hangs from its top edge, so it grows downwards",
      "at-right": "When it is held at its right edge",
    },
    lists: {
      missed: {
        texts: { amount: "How many of them", what: "What they are, such as followers or bits" },
        vars: { "--from-middle": "How far this one is from the middle, in half columns, to bring them in one after another" },
        classes: {},
      },
    },
  },
  "sound-alert": SOUND_ALERT_LOOK,
  "name-tag": NAME_TAG_LOOK,
  replay: REPLAY_LOOK,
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
  "image",
  "wheel",
  "emote-wall",
  "sounds",
  "alert",
  "sound-alert",
  "name-tag",
  "replay",
] as const satisfies readonly LookType[];
export const isLookType = (type: string): type is LookType => Object.hasOwn(LOOK_KINDS, type);
export const lookKindOf = (type: LookType): LookKind => LOOK_KINDS[type];

/** The kinds that are no widget of their own but are drawn over the stream by the Alerts widget and the stage of effects, and what each is called. */
export const LOOKS_ON_STAGES = {
  alert: "Alerts",
  "sound-alert": "Sound alert",
  "name-tag": "Name tag",
  replay: "Instant replay",
} as const satisfies Partial<Record<LookType, string>>;
/** The kinds that are widgets: one of them can have HTML just for itself. */
export type LookWidgetType = Exclude<LookType, keyof typeof LOOKS_ON_STAGES>;
export const isLookWidgetType = (type: string): type is LookWidgetType => isLookType(type) && !Object.hasOwn(LOOKS_ON_STAGES, type);
/** The kinds that are played from the top each time, in three moments (LookPlay). */
export const lookIsPlayed = (type: LookType): type is "alert" | "sound-alert" => type === "alert" || type === "sound-alert";

/**
 * The kinds whose looks are handed pictures as bytes: Twitch's own in chat, a chat highlight and the emote wall, a track's cover, and the
 * image widget's own file. Only their frames may show pictures made of bytes at all (packages/core/src/overlay-server/look-page.ts).
 */
const PICTURE_KINDS: ReadonlySet<LookType> = new Set<LookType>(["chat", "chat-highlight", "now-playing", "image", "emote-wall"]);
export const lookHasPictures = (type: LookType): boolean => PICTURE_KINDS.has(type);

/**
 * The kinds that show a video ShowSteward plays (decision 96), `{video}`. A video can't be handed over as bytes and still be
 * the one the page plays, mutes and hears the end of, so the page puts its own in the HTML. That takes a frame it may reach
 * into, as an animation's is (decision 92): one that can run no script at all, not ShowSteward's own either.
 */
export const LOOK_VIDEO_KINDS = ["sounds", "replay"] as const satisfies readonly LookType[];
export const lookHasVideo = (type: LookType): boolean => (LOOK_VIDEO_KINDS as readonly LookType[]).includes(type);

/** The easy settings and the theme, as every look can read them. */
export const LOOK_STYLE_VARS = {
  "--ss-accent": "The accent colour",
  "--ss-font": "The font",
  "--ss-card": "The card's background",
  "--ss-card-text": "The colour of words on the card",
  "--ss-size": "The text size: 1 is the usual one",
  "--ss-align": "Which side the words are on: left, center or right",
  "--ss-side": "Which side of its box the card keeps to: left, center or right",
  "--ss-border": "The card's border: its width, style and colour",
  "--ss-corners": "How round the card's corners are",
  "--ss-shadow": "The card's shadow or glow",
  "--ss-text-shadow": "The words' own shadow, in a theme with no card behind them",
  "--ss-main": "The colour of borders, bars and glows",
  "--ss-card-opacity": "How see-through a picture behind the card is: 1 is solid",
  "--ss-border-width": "The border's width",
  "--ss-border-colour": "The border's colour",
  "--ss-fill-top": "The card's colour at the top",
  "--ss-fill-bottom": "The card's colour at the bottom",
} as const;
export type LookStyle = Record<keyof typeof LOOK_STYLE_VARS, string>;
/** A setting only one theme has (theme-knobs.ts): `--ss-x-paint`. */
export const isKnobVar = (name: string): boolean => /^--ss-x-[a-z][a-z0-9-]{0,23}$/.test(name);
/** What an animation's HTML has as well: a theme's second colour. */
export const ANIMATION_STYLE_VARS = { "--ss-accent-2": "The second accent colour" } as const;
export const isLookStyleVar = (name: string): boolean => Object.hasOwn(LOOK_STYLE_VARS, name) || Object.hasOwn(ANIMATION_STYLE_VARS, name) || isKnobVar(name);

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
 * come. `after`: what follows the picture once it shows, a cheer's amount. `cover`: a track's. `role`: whose badge it is.
 * `channel`: another channel's, at Twitch's own address, which only the overlay page itself may ask: a frame has its words.
 * `alone`: it is no part of a line of words (the image, an emote on the wall), so nothing is there until it is in, and its
 * words are on a tile if it can't be had. `own`: the streamer's own file, of any size the media library takes. `emoji`: the
 * words are one emoji, which stands alone as a picture does.
 */
export type LookPiece =
  | string
  | {
      readonly text: string;
      readonly picture?: string;
      readonly after?: string;
      readonly badge?: true;
      readonly role?: "host" | "mod" | "vip" | "sub";
      readonly cover?: true;
      readonly channel?: true;
      readonly alone?: true;
      readonly own?: true;
      readonly emoji?: true;
    };

/**
 * Words anybody may write any amount of, in a box of one size: where they are cut off, the look has `.tight` and the sizes
 * they fit at. `words` and `beside` are values: the ones to fit, and the short ones by them. `leastPx`: no smaller than this.
 * `share`: the words have a size of the streamer's own, so the look is told only the share of it they fit at.
 */
export interface LookFit {
  readonly words: string;
  readonly beside: string;
  readonly leastPx: number;
  readonly share?: true;
}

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
  /** What it animates is all of its life (an emote that floats up), so it is never made out to have been there a while. */
  readonly lives?: true;
}
export type LookLists = Readonly<Record<string, readonly LookItem[]>>;
export const LOOK_LEAVING_MS = 700;

export interface LookState extends LookValues {
  readonly lists: LookLists;
  readonly style: Readonly<Partial<LookStyle>> & Readonly<Record<`--ss-x-${string}`, string>>;
  /** Which end of the box new items come in at: `data-newest` on the look's body. */
  readonly newest?: "top" | "bottom";
  /** Nothing is on show: the frame draws nothing, and nothing of what was there stays in it. */
  readonly away?: true;
  /** Another card than the one before, which goes out as this one comes in. */
  readonly came?: true;
  readonly fit?: LookFit;
  /** How long until it goes, for what has to have been read by then. Left out: not known. */
  readonly staysMs?: number;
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
  /** The streamer's own (LookPiece "own"), which isn't counted among those: the media library's limits on one, and there is one at a time. */
  own: { bytes: 50 * 1024 * 1024, px: 8_192 },
} as const;
/** The kinds of picture that are handed over. No SVG, which can hold a page of its own. */
export const LOOK_PICTURE_TYPES = ["image/png", "image/gif", "image/webp", "image/jpeg"] as const;

/** A font the theme uses, sent as bytes: the frame can't ask for a file of the overlay page's. */
export interface LookFont {
  readonly family: string;
  readonly bytes: ArrayBuffer;
  readonly weight?: string;
  readonly style?: "normal" | "italic";
  /** The letters this file holds, as CSS's unicode-range has them. */
  readonly range?: string;
}

/** A `Blob`, which this package has no word for. */
export interface LookPictureBlob {
  readonly size: number;
  readonly type: string;
}

/** What slows a look down while it moves. `moves`: animating what the browser has to lay out or paint again. */
export const LOOK_CAUSES = ["blur", "filter", "backdrop", "shadow", "moves"] as const;
export type LookCause = (typeof LOOK_CAUSES)[number];
/**
 * How a look runs while everything in it moves: frames a second, and how many the same page has while it stands still.
 * `cause`: only what was tried without, and it ran better: `on` is the largest it is on, as its CSS has it (".glow::after").
 */
export interface LookMoves {
  readonly fps: number;
  readonly still: number;
  readonly cause?: { readonly what: LookCause; readonly on: string } | undefined;
}
export const LOOK_CAUSE_NAME = /^[\w.#:-]{1,60}$/;
/** Whether it drops frames. */
export const lookDrops = ({ fps, still }: Pick<LookMoves, "fps" | "still">): boolean => fps < still * LOOK_LIMITS.move.share;

export type LookToFrame =
  | { readonly kind: "values"; readonly state: LookState }
  /** Only these numbers have changed, as they do on every frame while a wheel turns. */
  | { readonly kind: "vars"; readonly vars: Readonly<Record<string, number>> }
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
  | { readonly kind: "picture"; readonly picture: string; readonly blob: LookPictureBlob; readonly own?: true; readonly density?: number }
  /** It can't be had just now, for one that stands alone. */
  | { readonly kind: "no-picture"; readonly picture: string }
  | { readonly kind: "forget"; readonly pictures: readonly string[] }
  | { readonly kind: "count"; readonly id: number; readonly ms: number }
  /** S-O33's Checks: this many changes in a row, each laid out. From then on it also says what its box cuts off. */
  | { readonly kind: "try"; readonly changes: number }
  /** How smoothly it moves: everything it animates starts over, once. */
  | { readonly kind: "move" }
  /** An alert's look is laid out as this alert, in all three of its moments, where nobody sees it. */
  | { readonly kind: "try-as"; readonly id: number; readonly play: LookPlay }
  /** Whether it still answers, once all it was told before this has been laid out. */
  | { readonly kind: "there"; readonly id: number };
export type LookFromFrame =
  | { readonly kind: "ready" }
  | { readonly kind: "failed"; readonly why: "file" | "error"; readonly file?: string }
  | { readonly kind: "counted"; readonly id: number; readonly frames: number; readonly ms: number }
  | { readonly kind: "tried"; readonly msEach: number }
  /** Null: it isn't being drawn, or was told something else meanwhile, so there is nothing to say. */
  | { readonly kind: "moved"; readonly moves: LookMoves | null }
  /** After each change of values: how far it goes past the frame, in px. `blank`: an alert's shows nothing half-way through. */
  | { readonly kind: "cut"; readonly px: number; readonly blank?: boolean }
  /** `blank`: nothing of it is seen around its middle. `never`: nor at any other moment. */
  | { readonly kind: "tried-as"; readonly id: number; readonly blank: boolean; readonly never: boolean }
  /** The alert it is playing can't be seen, though it should be by now. */
  | { readonly kind: "unseen" }
  /** It is about to change by itself, as an alert's moments do; and that is laid out. */
  | { readonly kind: "busy"; readonly on: boolean }
  | { readonly kind: "here"; readonly id: number };
/** The one window message, which hands the frame its port. Everything after it goes through the port. */
export const LOOK_HELLO = "showsteward-look";
