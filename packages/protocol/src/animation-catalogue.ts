/**
 * The built-in animations as plain data (architecture section 5; decision record 15's four groups).
 *
 * The documents themselves are built by packages/player (animation-packs), which needs the DOM's
 * types; the Core and the windows need only what is here: each animation's id, name, group, set and
 * length, where it sits on screen, a short description, the text variables it uses, the two text
 * lines an alert can change (S-10 "Main line" and "Second line"), whether its length can change
 * (S-10 "Set a time"), the sound that comes with it and the alert it was made for. The player builds
 * its documents from these entries, and its unit test checks every document against them, so the
 * two never drift.
 *
 * What ships (mock-ups S-A01, S-09 to S-16):
 * - Themed alert sets: Marquee, Clean, Neon and Cosy (S-A01 calls them Marquee Lights, Soft Pop,
 *   Arcade and Fireside), each with one animation per S-09 alert and S-11's five variations (Big
 *   cheer, Cheer with confetti, Small cheer, Gift storm, Gift with tickets).
 * - Celebrations: S-A01's eight, and Heart shower from S-10's picker.
 * - Command reactions: S-A01's six, by the names S-12, S-13 and S-15 give them (Hype burst, GG
 *   stamp, Water break), with Stand up (S-14's Stretch break reward) and Wave (S-16's rule).
 * - Text and transitions: S-A01's five, Big headline and Curtain wipe from S-10's picker, and Ad
 *   starting and Ad playing (decision record 49).
 *
 * Sounds are the built-in sounds by id (BUILT_IN_SOUNDS). S-09 pairs the Marquee alerts with them;
 * the other sets and groups use the ones that fit best: Party pop for Confetti burst, Whoosh for the
 * scene changes, Ta-da for Big headline and Crowd cheer for Gift storm, as the mock-ups name them.
 */
import {
  allLayers,
  animationTextVariables,
  COUNTDOWN_VARIABLE,
  EXIT_MARKER,
  type ANIMATION_GROUPS,
  type AnimationDocument,
  type AnimationFootprint,
} from "./animation.js";
import { BUILT_IN_SOUNDS, type BuiltInSound } from "./assets.js";
import { CATCH_UP_LIMITS, catchUpSlotVariables } from "./catch-up.js";

export type AnimationGroup = (typeof ANIMATION_GROUPS)[number];

/** How the animation library groups are shown (S-10's animation picker tabs). */
export const ANIMATION_GROUP_LABELS: Readonly<Record<AnimationGroup, string>> = {
  celebrations: "Celebrations",
  "alert-sets": "Themed alert sets",
  "command-reactions": "Command reactions",
  "text-and-transitions": "Text and transitions",
  mine: "Mine",
};

/**
 * How a footprint is named: S-11's line details ("Full screen · 9 seconds", "Corner of the screen ·
 * 3 seconds"; one that sits on part of the screen says nothing) and S-A01's filter chips.
 */
export const ANIMATION_FOOTPRINT_LABELS: Readonly<Record<AnimationFootprint, { readonly line: string | null; readonly chip: string | null }>> = {
  "full-screen": { line: "Full screen", chip: "Full screen" },
  part: { line: null, chip: null },
  corner: { line: "Corner of the screen", chip: "Corner" },
};

/**
 * The themed alert sets (O-01: "Each theme brings its own matching alert set"). `name` is the
 * overlay theme it matches and starts each animation's name ("Clean · Cheer", S-09 and S-10);
 * `title` and `description` are S-A01's set row; `blurb` is S-10's picker line for its animations.
 */
export const ALERT_SETS = [
  {
    id: "marquee",
    name: "Marquee",
    title: "Marquee Lights",
    description: "Matches the Marquee theme. Cinema sign, pink and cyan lights.",
    blurb: "Cinema sign, bright lights",
  },
  {
    id: "clean",
    name: "Clean",
    title: "Soft Pop",
    description: "Matches the Clean theme. White text, soft shadow, works over any game.",
    blurb: "See-through, quiet",
  },
  {
    id: "neon",
    name: "Neon",
    title: "Arcade",
    description: "Matches the Neon theme. Glowing outlines, bold italics, high energy.",
    blurb: "Glow, high energy",
  },
  { id: "cosy", name: "Cosy", title: "Fireside", description: "Matches the Cosy theme. Soft pastel cards and gentle movement.", blurb: "Soft and gentle" },
] as const;
export type AlertSetId = (typeof ALERT_SETS)[number]["id"];

/**
 * The alerts S-09 lists, in its order. Each built-in alert animation is made for one of them. The
 * last, "catch-up", plays held alerts as one (D-28, O-09; decision record 36).
 */
export const ALERT_TYPE_KEYS = ["follow", "subscription", "resub", "gift", "cheer", "raid", "donation", "reward", "hype-train", "catch-up"] as const;
export type AlertTypeKey = (typeof ALERT_TYPE_KEYS)[number];

/** The alerts for what else donors pay for (decision record 51). S-09 lists them straight after Donation. */
export const DONOR_ALERT_KEYS = ["membership", "shop-order", "commission", "chat-gift"] as const;

/**
 * The alerts with no slot of their own in an alert set: decision record 51's three, which play the
 * set's Donation, decision record 38's five, which play the set's Milestone (watch streaks, mod
 * anniversaries) or borrow another alert's animation (ALERT_SET_BORROWS), and decision record 60's
 * two big wins, which play the set's Big win.
 */
export const MORE_ALERT_KEYS = [
  ...DONOR_ALERT_KEYS,
  "watch-streak",
  "sub-upgrade",
  "pay-it-forward",
  "bits-badge",
  "mod-anniversary",
  // Gap fixes 2026-12-22: Twitch's own rewards play the set's Reward, Power-ups the set's Cheer.
  "twitch-reward",
  "power-up",
  "slots-jackpot",
  "big-heist",
] as const;
export type MoreAlertKey = (typeof MORE_ALERT_KEYS)[number];
/** Every alert S-09 lists: the set alerts, then the ones that borrow. S-09's order is ALERT_TYPES (alerts.ts). */
export const ALL_ALERT_KEYS = [...ALERT_TYPE_KEYS, ...MORE_ALERT_KEYS] as const;
export type AnyAlertKey = (typeof ALL_ALERT_KEYS)[number];

/** The variant key of each set's Milestone animation (decision record 38). */
export const MILESTONE_VARIANT = "milestone";
/** The variant key of each set's Big win animation (decision record 60, S-09: "Each alert set gains one new animation, Big win"). */
export const BIG_WIN_VARIANT = "big-win";

/** What each of them plays from a set: its Milestone, its Big win, or another alert's own animation. */
export type AlertSetBorrow = { readonly milestone: true } | { readonly bigWin: true } | { readonly alert: AlertTypeKey };
export const ALERT_SET_BORROWS: Readonly<Record<MoreAlertKey, AlertSetBorrow>> = {
  membership: { alert: "donation" },
  "shop-order": { alert: "donation" },
  commission: { alert: "donation" },
  "chat-gift": { alert: "donation" },
  "watch-streak": { milestone: true },
  "sub-upgrade": { alert: "subscription" },
  "pay-it-forward": { alert: "gift" },
  "bits-badge": { alert: "cheer" },
  "mod-anniversary": { milestone: true },
  "slots-jackpot": { bigWin: true },
  "big-heist": { bigWin: true },
  "twitch-reward": { alert: "reward" },
  "power-up": { alert: "cheer" },
};

/** The set's own variant a borrowing alert plays (Milestone or Big win), or null when it plays another alert's animation. */
export const borrowedVariant = (borrow: AlertSetBorrow): typeof MILESTONE_VARIANT | typeof BIG_WIN_VARIANT | null =>
  "milestone" in borrow ? MILESTONE_VARIANT : "bigWin" in borrow ? BIG_WIN_VARIANT : null;

export const isSetAlert = (kind: string): kind is AlertTypeKey => (ALERT_TYPE_KEYS as readonly string[]).includes(kind);

/** A text layer an alert can give new words to, with the words it has on its own. */
export interface AnimationTextSlot {
  readonly layer: string;
  readonly text: string;
}

export interface BuiltInAnimation {
  readonly id: string;
  /** "Marquee · Cheer". */
  readonly name: string;
  readonly group: AnimationGroup;
  /** The themed alert set, or null. */
  readonly set: AlertSetId | null;
  /** The alert it was made for, or null. */
  readonly forAlert: AlertTypeKey | null;
  /**
   * In a set: null for the set's own animation for its alert (the one "Use whole set" picks), or
   * the variation it is ("big-cheer", ALERT_SET_VARIANTS), the same key in every set. Null outside sets.
   */
  readonly variant: string | null;
  readonly durationMs: number;
  /** Where it sits on screen. */
  readonly footprint: AnimationFootprint;
  /** One plain sentence for pickers and the library. */
  readonly description: string;
  /** Every variable its text uses, in order of first use. */
  readonly variables: readonly string[];
  /** The text layers an alert's main and second lines replace; null where it has no such layer. */
  readonly lines: { readonly main: AnimationTextSlot | null; readonly second: AnimationTextSlot | null };
  /** The big line, which an alert does not change ({user}, or the amount for a donation); "" if none. */
  readonly title: string;
  /** For one of the streamer's own: it has a card (hasAlertCard). Left out for a built-in one, whose lines are a card's or a reaction's. */
  readonly hasCard?: boolean;
  /** It has an "exit" marker, so it can be played for a set time. */
  readonly lengthAdjustable: boolean;
  /** The sound that comes with it (an id in BUILT_IN_SOUNDS), or null. */
  readonly sound: string | null;
  /**
   * It stays on screen until it is hidden (the document's `untilHidden`): played for its own
   * length, it holds at its "exit" marker until "overlay.animation.hide". Missing means false.
   */
  readonly untilHidden?: boolean;
  /** Where its "exit" marker is, ms; missing or null when it has none. */
  readonly exitMs?: number | null;
}

/** Layer ids of an alert card's lines, the same in every set and in Celebrations (packages/player/src/animation-packs). */
export const ALERT_CARD_LAYERS = { main: "small-line", title: "name", second: "message" } as const;
/**
 * Whether a play may give an animation another big line: it has one, still as ShowSteward's own
 * cards start (the name, or a donation's amount). Words the streamer wrote there stay.
 */
export const takesTitle = (entry: Pick<BuiltInAnimation, "title">): boolean => entry.title === "{user}" || entry.title === "{amount}";
/** Decision 72: whether the animation has a card, which is what an alert's own HTML takes the place of: a group with the big line in it. */
export const hasAlertCard = (doc: Pick<AnimationDocument, "layers">): boolean =>
  doc.layers.some((l) => l.type === "group" && l.children.some((c) => c.type === "text" && c.id === ALERT_CARD_LAYERS.title));
export const animationHasCard = (entry: Pick<BuiltInAnimation, "lines" | "hasCard">): boolean =>
  entry.hasCard ?? entry.lines.main?.layer === ALERT_CARD_LAYERS.main;
/** The Marquee card's line ids (the same as ALERT_CARD_LAYERS). */
export const MARQUEE_LAYERS = ALERT_CARD_LAYERS;
/** Layer ids of a command reaction's or text animation's words: its main line, and the line under it. */
export const WORDS_LAYERS = { main: "words", second: "message" } as const;

interface AlertWords {
  /** The id's second part: "marquee-follow". */
  readonly key: string;
  readonly name: string;
  readonly forAlert: AlertTypeKey;
  readonly durationMs: number;
  readonly main: string;
  readonly title: string;
  readonly second: string;
  /** Words of other layers it has, for its variables (the catch-up card's columns). */
  readonly more?: readonly string[];
}

/** The catch-up card's columns (O-09): nine places, each a number over its kind's word. */
const CATCH_UP_COLUMNS = Array.from({ length: CATCH_UP_LIMITS.slots }, (_, i) => {
  const v = catchUpSlotVariables(i + 1);
  return [`{${v.count}}`, `{${v.kind}}`];
}).flat();

/**
 * Every set's words, from mock-ups O-01 and O-02: the small line, the big line, and the message
 * under it. Alerts that show no message in O-01 have an empty message line: it is hidden until an
 * alert gives it words. Every set uses the same words, so changing sets keeps an alert's lines.
 */
const ALERT_WORDS: readonly AlertWords[] = [
  { key: "follow", name: "Follow", forAlert: "follow", durationMs: 6000, main: "New follower", title: "{user}", second: "" },
  { key: "subscriber", name: "Subscriber", forAlert: "subscription", durationMs: 6000, main: "Subscribed · {tier}", title: "{user}", second: "" },
  { key: "resub", name: "Resub", forAlert: "resub", durationMs: 6000, main: "Subscribed · {months|# month|# months}", title: "{user}", second: "{message}" },
  { key: "gift", name: "Gift", forAlert: "gift", durationMs: 5000, main: "Gifted {count|a sub|# subs}", title: "{user}", second: "" },
  { key: "cheer", name: "Cheer", forAlert: "cheer", durationMs: 6000, main: "Cheered {bits|# bit|# bits}", title: "{user}", second: "{message}" },
  { key: "raid", name: "Raid", forAlert: "raid", durationMs: 6000, main: "Raid · {viewers|# viewer|# viewers}", title: "{user}", second: "" },
  { key: "donation", name: "Donation", forAlert: "donation", durationMs: 8000, main: "{user} donated", title: "{amount}", second: '"{message}"' },
  { key: "reward", name: "Reward", forAlert: "reward", durationMs: 6000, main: "Redeemed {reward}", title: "{user}", second: "{input}" },
  // O-20: "Hype Train / All aboard! / Cheer or sub to fill the bar", then "Hype Train ended / Level 4 / thank you ...".
  { key: "hype-train", name: "Hype Train", forAlert: "hype-train", durationMs: 6000, main: "{train}", title: "{train_big}", second: "{train_note}" },
  // O-09: no big name; the kinds with how many sit in columns where the name would be.
  {
    key: "catch-up",
    name: "Catch-up",
    forAlert: "catch-up",
    durationMs: 8000,
    main: "While you were away",
    title: "",
    second: "Thank you {names}",
    more: CATCH_UP_COLUMNS,
  },
];

/**
 * The variations every set has (S-11: "Give bigger moments a bigger animation"), with S-11's
 * lengths and footprints. Each uses its alert's words, because a variation plays the alert's own lines.
 */
export const ALERT_SET_VARIANTS = [
  {
    key: "big-cheer",
    name: "Big cheer",
    forAlert: "cheer",
    durationMs: 9000,
    footprint: "full-screen",
    description: "The whole screen celebrates: a big card in the middle with fireworks and confetti.",
  },
  {
    key: "cheer-confetti",
    name: "Cheer, with confetti",
    forAlert: "cheer",
    durationMs: 6000,
    footprint: "part",
    description: "The Cheer card with confetti bursting up from the bottom corners.",
  },
  {
    key: "small-cheer",
    name: "Small cheer",
    forAlert: "cheer",
    durationMs: 3000,
    footprint: "corner",
    description: "A small card in the top-right corner, for small cheers.",
  },
  {
    key: "gift-storm",
    name: "Gift storm",
    forAlert: "gift",
    durationMs: 10_000,
    footprint: "full-screen",
    description: "Streamers and fireworks fill the screen around a big card, for a big gift.",
  },
  {
    key: "gift-tickets",
    name: "Gift, with tickets",
    forAlert: "gift",
    durationMs: 7000,
    footprint: "part",
    description: "The Gift card with tickets tumbling down around it.",
  },
] as const satisfies readonly { key: string; name: string; forAlert: AlertTypeKey; durationMs: number; footprint: AnimationFootprint; description: string }[];
export type AlertSetVariant = (typeof ALERT_SET_VARIANTS)[number]["key"];

type SetSoundKey = AlertTypeKey | AlertSetVariant | typeof MILESTONE_VARIANT | typeof BIG_WIN_VARIANT;

/**
 * The sound each set's animations bring. Marquee's are S-09's and S-11's. Clean and Cosy keep to
 * the gentle ones; Neon is the arcade: coins, tickets, the airhorn. Gift storm brings
 * Crowd cheer (S-10, S-11), except in Neon, where it is the airhorn.
 */
const SET_SOUNDS: Readonly<Record<AlertSetId, Readonly<Record<SetSoundKey, string>>>> = {
  marquee: {
    follow: "soft-chime",
    subscription: "curtain-up",
    resub: "curtain-up",
    gift: "ticket-booth",
    cheer: "coin-drop",
    raid: "crowd-arrives",
    donation: "applause",
    reward: "soft-chime",
    "hype-train": "whistle",
    "catch-up": "curtain-up",
    "big-cheer": "fanfare",
    "cheer-confetti": "coin-drop",
    "small-cheer": "soft-chime",
    "gift-storm": "crowd-cheer",
    "gift-tickets": "ticket-booth",
    milestone: "soft-chime",
    "big-win": "coin-drop",
  },
  clean: {
    follow: "soft-chime",
    subscription: "soft-chime",
    resub: "soft-chime",
    gift: "soft-chime",
    cheer: "coin-drop",
    raid: "crowd-arrives",
    donation: "applause",
    reward: "soft-chime",
    "hype-train": "whistle",
    "catch-up": "soft-chime",
    "big-cheer": "fanfare",
    "cheer-confetti": "coin-drop",
    "small-cheer": "soft-chime",
    "gift-storm": "crowd-cheer",
    "gift-tickets": "ticket-booth",
    milestone: "soft-chime",
    "big-win": "coin-drop",
  },
  neon: {
    follow: "coin-drop",
    subscription: "fanfare",
    resub: "fanfare",
    gift: "ticket-booth",
    cheer: "coin-drop",
    raid: "airhorn",
    donation: "applause",
    reward: "coin-drop",
    "hype-train": "airhorn",
    "catch-up": "fanfare",
    "big-cheer": "fanfare",
    "cheer-confetti": "coin-drop",
    "small-cheer": "coin-drop",
    "gift-storm": "airhorn",
    "gift-tickets": "ticket-booth",
    milestone: "coin-drop",
    "big-win": "coin-drop",
  },
  cosy: {
    follow: "soft-chime",
    subscription: "soft-chime",
    resub: "soft-chime",
    gift: "soft-chime",
    cheer: "coin-drop",
    raid: "crowd-arrives",
    donation: "applause",
    reward: "soft-chime",
    "hype-train": "whistle",
    "catch-up": "soft-chime",
    "big-cheer": "fanfare",
    "cheer-confetti": "coin-drop",
    "small-cheer": "soft-chime",
    "gift-storm": "crowd-cheer",
    "gift-tickets": "ticket-booth",
    milestone: "soft-chime",
    "big-win": "coin-drop",
  },
};

/**
 * Each set's Milestone (decision record 38, S-09: "Each alert set gains one new animation,
 * Milestone, for streaks and anniversaries"), on the set's card, after the set's variations. Its own
 * words are the watch streak's; the mod anniversary alert gives it its own lines.
 */
const MILESTONE_WORDS = {
  name: "Milestone",
  durationMs: 6000,
  main: "Watch streak · {streak|# stream|# streams}",
  title: "{user}",
  second: "{message}",
  description: "A card for a milestone a viewer shares in chat, such as a watch streak or a mod anniversary.",
} as const;

/**
 * Each set's Big win (decision record 60, S-09: "Each alert set gains one new animation, Big win, used by
 * both"): a big card with gold falling round it, for a slots jackpot and a big heist. Its own words are
 * a generic big win's; the two alerts give it their own lines (alerts.ts).
 */
const BIG_WIN_WORDS = {
  name: "Big win",
  durationMs: 5000,
  main: "Big win",
  title: "{user}",
  second: "won {won} {currency}",
  description: "A big card with gold falling round it, for a slots jackpot or a big heist.",
} as const;

/** An animation outside the sets: its words by layer, where it sits, what it is and its sound. */
interface OtherAnimation {
  readonly key: string;
  readonly name: string;
  readonly durationMs: number;
  readonly footprint: AnimationFootprint;
  readonly description: string;
  readonly main: AnimationTextSlot | null;
  readonly title: string;
  readonly second: AnimationTextSlot | null;
  /** Has an "exit" marker: can stay for a set time. */
  readonly holds: boolean;
  readonly sound: string | null;
  /** Stays until it is hidden, from this "exit" marker, ms. */
  readonly staysFrom?: number;
}

const card = (main: string, second: string) => ({
  main: { layer: ALERT_CARD_LAYERS.main, text: main },
  second: { layer: ALERT_CARD_LAYERS.second, text: second },
});
const words = (text: string): AnimationTextSlot => ({ layer: WORDS_LAYERS.main, text });
const under = (text: string): AnimationTextSlot => ({ layer: WORDS_LAYERS.second, text });

/**
 * Celebrations (S-A01's eight, and S-10's Heart shower): full-screen effects with a big {user} in
 * the middle, a small line above it and a message line under it, both empty (hidden) until an alert
 * or command gives them words, so each one works for an alert (S-10's picker offers them).
 */
const CELEBRATIONS: readonly OtherAnimation[] = (
  [
    ["confetti-burst", "Confetti burst", 4000, "Confetti bursts up from both bottom corners, with a name in the middle.", "party-pop"],
    ["fireworks", "Fireworks", 6500, "Fireworks across the whole screen, with a name in the middle.", "fanfare"],
    ["balloon-rise", "Balloon rise", 7000, "Balloons float up from the bottom of the screen past a name.", "soft-chime"],
    ["spotlight-sweep", "Spotlight sweep", 3500, "Two spotlights sweep the stage and meet on a name.", "curtain-up"],
    ["streamer-cannons", "Streamer cannons", 5000, "Cannons in the bottom corners fire streamers across the screen.", "airhorn"],
    ["gold-rain", "Gold rain", 4500, "Gold confetti and glints fall over a name in gold.", "coin-drop"],
    ["heart-flood", "Heart flood", 4000, "Hearts rise from the bottom and fill the screen.", "soft-chime"],
    ["grand-finale", "Grand finale", 9000, "Fireworks, streamers and confetti all at once, for the biggest moments.", "fanfare"],
    ["heart-shower", "Heart shower", 4500, "Hearts fall gently from the top of the screen over a name.", "soft-chime"],
  ] as const
).map(([key, name, durationMs, description, sound]): OtherAnimation => ({
  key,
  name,
  durationMs,
  footprint: "full-screen",
  description,
  ...card("", ""),
  title: "{user}",
  holds: false,
  sound,
}));

/**
 * Command reactions (S-A01's six, by the names S-12, S-13 and S-15 give them: Hype burst, GG stamp
 * and Water break; plus S-14's Stand up and S-16's Wave). The words each shows are its main line
 * ("words"), so a command or alert can change them, except Hype burst, whose three stacked copies
 * of HYPE are one picture. S-12: Hype burst and Water break come "with sound", GG stamp without.
 */
const COMMAND_REACTIONS: readonly OtherAnimation[] = [
  {
    key: "hype-burst",
    name: "Hype burst",
    durationMs: 4000,
    footprint: "full-screen",
    description: "A huge HYPE across the screen, with light rays and confetti.",
    main: null,
    title: "HYPE",
    second: null,
    holds: false,
    sound: "airhorn",
  },
  {
    key: "gg-stamp",
    name: "GG stamp",
    durationMs: 2500,
    footprint: "corner",
    description: "A GG stamp slams down in the top-right corner.",
    main: words("GG"),
    title: "",
    second: null,
    holds: false,
    sound: null,
  },
  {
    key: "lurk",
    name: "Lurk",
    durationMs: 4000,
    footprint: "corner",
    description: "A pair of eyes peeks out of a bush in the bottom-left corner, with the lurker's name.",
    main: words("{user} is lurking"),
    title: "",
    second: null,
    holds: false,
    sound: null,
  },
  {
    key: "water-break",
    name: "Water break",
    durationMs: 5000,
    footprint: "full-screen",
    description: "Water rises up the screen with a drop and a reminder to drink.",
    main: words("Time for a drink"),
    title: "",
    second: under("Courtesy of {user}"),
    holds: false,
    sound: "whistle",
  },
  {
    key: "fail",
    name: "Fail",
    durationMs: 2000,
    footprint: "part",
    description: "A big red FAIL drops in and shakes.",
    main: words("FAIL"),
    title: "",
    second: null,
    holds: false,
    sound: "whistle",
  },
  {
    key: "clap",
    name: "Clap",
    durationMs: 3000,
    footprint: "part",
    description: "A round of applause: CLAP pulses three times with rings of light.",
    main: words("CLAP"),
    title: "",
    second: null,
    holds: false,
    sound: "applause",
  },
  {
    key: "stand-up",
    name: "Stand up",
    durationMs: 5000,
    footprint: "part",
    description: "A stretching figure and a reminder to stand up rise up the middle of the screen.",
    main: words("Stand up and stretch"),
    title: "",
    second: under("Thanks, {user}"),
    holds: false,
    sound: "whistle",
  },
  {
    key: "wave",
    name: "Wave",
    durationMs: 4000,
    footprint: "corner",
    description: "A hello that waves in from the bottom-left corner, with the viewer's name.",
    main: words("Hi {user}, welcome in"),
    title: "",
    second: null,
    holds: false,
    sound: "soft-chime",
  },
];

/** Text and transitions (S-A01's five, S-10's Big headline and Curtain wipe, and decision record 49's two for ad breaks). */
const TEXT_AND_TRANSITIONS: readonly OtherAnimation[] = [
  {
    key: "name-pop",
    name: "Name pop",
    durationMs: 3000,
    footprint: "part",
    description: "A name that pops in, holds and fades.",
    main: words("{user}"),
    title: "",
    second: null,
    holds: true,
    sound: "soft-chime",
  },
  {
    key: "ticker",
    name: "Ticker",
    durationMs: 30_000,
    footprint: "part",
    description: "A strip along the bottom with your words scrolling past, twice.",
    main: words("Back in five minutes · !mods for the mod list · Thanks for watching"),
    title: "",
    second: null,
    holds: false,
    sound: null,
  },
  {
    key: "wipe",
    name: "Wipe",
    durationMs: 1000,
    footprint: "full-screen",
    description: "A bright band sweeps across the whole screen, for scene changes.",
    main: null,
    title: "",
    second: null,
    holds: false,
    sound: "whoosh",
  },
  {
    key: "stinger",
    name: "Stinger",
    durationMs: 1500,
    footprint: "full-screen",
    description: "Your name zooms through with streaks of light, for scene changes.",
    main: words("SHOWSTEWARD"),
    title: "",
    second: null,
    holds: false,
    sound: "whoosh",
  },
  {
    key: "lower-third",
    name: "Lower third",
    durationMs: 6000,
    footprint: "corner",
    description: "A name bar slides in at the bottom left; it can stay as long as you like.",
    main: words("{user}"),
    title: "",
    second: under(""),
    holds: true,
    sound: null,
  },
  {
    key: "big-headline",
    name: "Big headline",
    durationMs: 4000,
    footprint: "part",
    description: "A big headline in the middle of the screen, with a line under it.",
    main: words("Big news"),
    title: "",
    second: under("{user}"),
    holds: true,
    sound: "ta-da",
  },
  {
    key: "curtain-wipe",
    name: "Curtain wipe",
    durationMs: 2500,
    footprint: "full-screen",
    description: "Cinema curtains close across the screen and open again, for scene changes.",
    main: null,
    title: "",
    second: null,
    holds: false,
    sound: "curtain-up",
  },
  {
    key: "ad-starting",
    name: "Ad starting",
    durationMs: 5000,
    footprint: "corner",
    description: "Flies in from the right and counts down to the ad, then flies off.",
    main: words(`Ad starting in {${COUNTDOWN_VARIABLE}|# second|# seconds}`),
    title: "",
    second: under(""),
    holds: true,
    sound: null,
    staysFrom: 4400,
  },
  {
    key: "ad-playing",
    name: "Ad playing",
    durationMs: 5000,
    footprint: "corner",
    description: "Flies in from the right and counts down while the ad plays, then flies off.",
    main: words(`Ad playing · {${COUNTDOWN_VARIABLE}}s left`),
    title: "",
    second: under(""),
    holds: true,
    sound: null,
    staysFrom: 4400,
  },
];

const unique = (names: string[]): string[] => [...new Set(names)];
const variablesOf = (...texts: (string | undefined)[]): string[] => unique(texts.flatMap((t) => (t ? animationTextVariables(t) : [])));

/** Each set's own nine in S-09's order, then its variations; Marquee first. */
function setAnimations(): BuiltInAnimation[] {
  return ALERT_SETS.flatMap((set) => {
    const own = ALERT_WORDS.map((w): BuiltInAnimation => ({
      id: `${set.id}-${w.key}`,
      name: `${set.name} · ${w.name}`,
      group: "alert-sets",
      set: set.id,
      forAlert: w.forAlert,
      variant: null,
      durationMs: w.durationMs,
      footprint: "part",
      description: set.blurb,
      variables: variablesOf(w.main, w.title, ...(w.more ?? []), w.second),
      lines: card(w.main, w.second),
      title: w.title,
      lengthAdjustable: true,
      sound: SET_SOUNDS[set.id][w.forAlert],
    }));
    const variants = ALERT_SET_VARIANTS.map((v): BuiltInAnimation => {
      const w = ALERT_WORDS.find((a) => a.forAlert === v.forAlert)!;
      return {
        id: `${set.id}-${v.key}`,
        name: `${set.name} · ${v.name}`,
        group: "alert-sets",
        set: set.id,
        forAlert: v.forAlert,
        variant: v.key,
        durationMs: v.durationMs,
        footprint: v.footprint,
        description: v.description,
        variables: variablesOf(w.main, w.title, w.second),
        lines: card(w.main, w.second),
        title: w.title,
        lengthAdjustable: true,
        sound: SET_SOUNDS[set.id][v.key],
      };
    });
    const milestone: BuiltInAnimation = {
      id: `${set.id}-${MILESTONE_VARIANT}`,
      name: `${set.name} · ${MILESTONE_WORDS.name}`,
      group: "alert-sets",
      set: set.id,
      forAlert: null,
      variant: MILESTONE_VARIANT,
      durationMs: MILESTONE_WORDS.durationMs,
      footprint: "part",
      description: MILESTONE_WORDS.description,
      variables: variablesOf(MILESTONE_WORDS.main, MILESTONE_WORDS.title, MILESTONE_WORDS.second),
      lines: card(MILESTONE_WORDS.main, MILESTONE_WORDS.second),
      title: MILESTONE_WORDS.title,
      lengthAdjustable: true,
      sound: SET_SOUNDS[set.id][MILESTONE_VARIANT],
    };
    const bigWin: BuiltInAnimation = {
      id: `${set.id}-${BIG_WIN_VARIANT}`,
      name: `${set.name} · ${BIG_WIN_WORDS.name}`,
      group: "alert-sets",
      set: set.id,
      forAlert: null,
      variant: BIG_WIN_VARIANT,
      durationMs: BIG_WIN_WORDS.durationMs,
      footprint: "full-screen",
      description: BIG_WIN_WORDS.description,
      variables: variablesOf(BIG_WIN_WORDS.main, BIG_WIN_WORDS.title, BIG_WIN_WORDS.second),
      lines: card(BIG_WIN_WORDS.main, BIG_WIN_WORDS.second),
      title: BIG_WIN_WORDS.title,
      lengthAdjustable: true,
      sound: SET_SOUNDS[set.id][BIG_WIN_VARIANT],
    };
    return [...own, ...variants, milestone, bigWin];
  });
}

const other =
  (group: Exclude<AnimationGroup, "alert-sets" | "mine">) =>
  (a: OtherAnimation): BuiltInAnimation => ({
    id: a.key,
    name: a.name,
    group,
    set: null,
    forAlert: null,
    variant: null,
    durationMs: a.durationMs,
    footprint: a.footprint,
    description: a.description,
    variables: variablesOf(a.main?.text, a.title, a.second?.text),
    lines: { main: a.main, second: a.second },
    title: a.title,
    lengthAdjustable: a.holds,
    sound: a.sound,
    ...(a.staysFrom === undefined ? {} : { untilHidden: true, exitMs: a.staysFrom }),
  });

/**
 * Every built-in animation: each set's own nine in S-09's order and its variations (Marquee, Clean,
 * Neon, Cosy), then Celebrations, Command reactions, and Text and transitions.
 */
export const BUILT_IN_ANIMATIONS: readonly BuiltInAnimation[] = [
  ...setAnimations(),
  ...CELEBRATIONS.map(other("celebrations")),
  ...COMMAND_REACTIONS.map(other("command-reactions")),
  ...TEXT_AND_TRANSITIONS.map(other("text-and-transitions")),
];

export function builtInAnimation(id: string): BuiltInAnimation | undefined {
  return BUILT_IN_ANIMATIONS.find((a) => a.id === id);
}

export function builtInSound(id: string): BuiltInSound | undefined {
  return BUILT_IN_SOUNDS.find((s) => s.id === id);
}

const isAlertSet = (set: string | undefined): set is AlertSetId => ALERT_SETS.some((s) => s.id === set);

/**
 * The catalogue entry for any document, such as the streamer's own (a copy of a built-in keeps
 * its layer ids, so an alert's main and second lines still find their layers, ALERT_CARD_LAYERS
 * or WORDS_LAYERS). What the Core needs to play it and to check it against an alert: its length,
 * the variables its words use, its alert lines, whether its length can change. It was made for no
 * alert and brings no sound of its own: a sound layer in it plays as part of it.
 */
export function catalogueEntryFor(doc: AnimationDocument): BuiltInAnimation {
  const texts = allLayers(doc).flatMap((l) => (l.type === "text" ? [l] : []));
  const slot = (...ids: string[]): AnimationTextSlot | null => {
    for (const id of ids) {
      const layer = texts.find((t) => t.id === id);
      if (layer) return { layer: layer.id, text: layer.text };
    }
    return null;
  };
  return {
    id: doc.id,
    name: doc.name,
    group: doc.group,
    set: isAlertSet(doc.set) ? doc.set : null,
    forAlert: null,
    variant: null,
    durationMs: doc.durationMs,
    footprint: doc.footprint ?? "part",
    description: "",
    variables: unique(texts.flatMap((t) => animationTextVariables(t.text))),
    lines: { main: slot(ALERT_CARD_LAYERS.main, WORDS_LAYERS.main), second: slot(ALERT_CARD_LAYERS.second, WORDS_LAYERS.second) },
    title: texts.find((t) => t.id === ALERT_CARD_LAYERS.title)?.text ?? "",
    hasCard: hasAlertCard(doc),
    lengthAdjustable: doc.markers.some((m) => m.name === EXIT_MARKER),
    sound: null,
    untilHidden: doc.untilHidden,
    exitMs: doc.markers.find((m) => m.name === EXIT_MARKER)?.t ?? null,
  };
}

/**
 * The set's own animation for an alert (not a variation), if the set has one. Decision record 38's
 * alerts get the set's Milestone, decision record 60's its Big win, or the animation of the alert they
 * borrow from (ALERT_SET_BORROWS).
 */
export function setAnimationFor(set: string, alert: AnyAlertKey): BuiltInAnimation | undefined {
  if (!isSetAlert(alert)) {
    const borrow = ALERT_SET_BORROWS[alert];
    const variant = borrowedVariant(borrow);
    if (variant) return BUILT_IN_ANIMATIONS.find((a) => a.set === set && a.variant === variant);
    if ("alert" in borrow) return setAnimationFor(set, borrow.alert);
    return undefined;
  }
  return BUILT_IN_ANIMATIONS.find((a) => a.set === set && a.forAlert === alert && a.variant === null);
}

/** The same animation in another set: its own one for the alert, or the same variation. */
export function setEquivalent(set: string, id: string): BuiltInAnimation | undefined {
  const from = builtInAnimation(id);
  if (from?.set && (from.variant === MILESTONE_VARIANT || from.variant === BIG_WIN_VARIANT))
    return BUILT_IN_ANIMATIONS.find((a) => a.set === set && a.variant === from.variant);
  if (!from?.set || !from.forAlert) return undefined;
  return BUILT_IN_ANIMATIONS.find((a) => a.set === set && a.forAlert === from.forAlert && a.variant === from.variant);
}
