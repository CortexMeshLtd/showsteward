/**
 * What the Studio's screens say of each kind of widget whose preview is made of steps (S-O31 to S-O35; protocol's
 * look-made-up/): its test buttons, its settings a look may leave out, and the words for what is drawn. Goal, counter,
 * latest and chat are in looks-format.ts, and the cards that come and go in look-card-screens.ts.
 */
import { endCreditsLastCard, endCreditsShown, LEADERBOARD_PROP, leaderboardOnStreamSchema, type LookStepId, type LookType } from "@showsteward/protocol";
import { eventListRows, lookNow, parseEndCreditsProps, parseEventListProps } from "@showsteward/player";
import type { IconName } from "@showsteward/ui";
import { LOOK_CARD_SCREENS } from "./look-card-screens.js";
import type { UnusedSetting } from "./widget-rows.js";

type Props = Readonly<Record<string, unknown>>;
/** "reset": the widget as it was before any was pressed. */
type StepButton = { readonly id: LookStepId | "reset"; readonly icon: IconName; readonly label: string };

export interface LookKindScreen {
  /** Under the preview. The first is on the widget's own page too, and those that aren't "Start again" with a suggestion. */
  readonly buttons: readonly StepButton[];
  /** Each setting of the widget, and what a look can use it by: any one of them. */
  readonly settings: Readonly<Partial<Record<UnusedSetting, readonly string[]>>>;
  /** What an empty value says beside "Now". */
  readonly none: string;
  /** For a screen reader. */
  readonly words: (props: Props) => string;
  /** Values only the overlay page knows, and why. */
  readonly unknown?: { readonly names: readonly string[]; readonly why: string };
  readonly notes?: Readonly<Record<string, string>>;
  /** Under the live preview on the widget's page, where it shows a look of the streamer's own. */
  readonly note: string;
}

const RESET: StepButton = { id: "reset", icon: "refresh", label: "Start again" };
const NOTHING = "nothing to show yet";
const textsOf = (type: LookType, props: Props): Readonly<Record<string, string>> | null => lookNow(type, props)?.texts ?? null;
const listed = (type: LookType, list: string, props: Props) => lookNow(type, props)?.lists?.[list] ?? [];
const said = (...words: readonly (string | undefined)[]): string => words.filter(Boolean).join(", ");

const EVENT_LIST: LookKindScreen = {
  buttons: [
    { id: "more", icon: "plus", label: "An event" },
    { id: "donation", icon: "dollar", label: "A donation" },
    { id: "long", icon: "type", label: "A very long name" },
    RESET,
  ],
  settings: { label: ["{label}"], amounts: ["{amount}"], size: ["--ss-size"] },
  none: "nothing",
  words(props) {
    const parsed = parseEventListProps(props);
    const rows = parsed.ok ? eventListRows(parsed.value) : [];
    const newest = parsed.ok && parsed.value.newest === "bottom" ? rows.at(-1) : rows[0];
    return newest ? `${rows.length} made-up ${rows.length === 1 ? "event" : "events"}, the newest ${newest.name}: ${newest.amount}` : "no events";
  },
  note: "These events are made up: what your viewers do is never sent to this preview. On stream, it shows your real list.",
};

const LEADERBOARD: LookKindScreen = {
  buttons: [
    { id: "more", icon: "up", label: "Someone moves up" },
    { id: "long", icon: "type", label: "A very long name" },
    { id: "none", icon: "users", label: "Nobody yet" },
    RESET,
  ],
  settings: { label: ["{label}"], amounts: ["{amount}"], moves: [".up"] },
  none: "nothing",
  words(props) {
    const board = leaderboardOnStreamSchema.safeParse(props[LEADERBOARD_PROP]);
    if (!board.success) return NOTHING;
    const rows = listed("leaderboard", "viewer", props);
    return rows[0] ? `${rows.length} made-up viewers, ${rows[0].texts.name} at the top` : (textsOf("leaderboard", props)?.nobody ?? NOTHING);
  },
  notes: { ".up": 'Never while "Light up someone who moves up" is off' },
  note: "These viewers are made up: your real balances are never sent to this preview. On stream, it shows them.",
};

const STREAM_TOPS: LookKindScreen = {
  buttons: [
    { id: "more", icon: "up", label: "Someone takes the lead" },
    { id: "long", icon: "type", label: "A very long name" },
    { id: "none", icon: "users", label: "Nobody yet" },
    RESET,
  ],
  settings: { label: ["{label}"], amounts: ["{amount}"], empty: ["{name}"] },
  none: "nothing",
  words: (props) =>
    listed("stream-tops", "row", props)
      .map(({ texts }) => said(texts.kind, texts.name, texts.amount))
      .join("; ") || NOTHING,
  notes: { "{name}": '"Before anyone" says what is here until somebody leads' },
  note: "These leaders are made up: your real ones are never sent to this preview. On stream, it shows them.",
};

const NOW_PLAYING: LookKindScreen = {
  buttons: [
    { id: "more", icon: "music", label: "Another track" },
    { id: "long", icon: "type", label: "A very long title" },
    { id: "away", icon: "eyeoff", label: "It tucks away" },
    RESET,
  ],
  settings: { size: ["--ss-size"] },
  none: "nothing",
  words(props) {
    const texts = textsOf("now-playing", props);
    return texts ? `a made-up track, ${said(texts.artist ? `${texts.title} by ${texts.artist}` : texts.title, texts.requested)}` : "tucked away";
  },
  unknown: { names: [".leaving"], why: "Only while it goes" },
  notes: { "{cover}": 'A picture, while "Show artwork" is on in Now-playing display' },
  note: "A made-up track. On stream, it shows what is playing to your viewers, and nothing while no music is.",
};

const NEXT_STREAM: LookKindScreen = {
  buttons: [
    { id: "more", icon: "calendar", label: "Another stream" },
    { id: "holiday", icon: "sun", label: "On holiday" },
    { id: "long", icon: "type", label: "A very long title" },
    RESET,
  ],
  settings: { label: ["{label}"], title: ["{title}", "{what}"], category: ["{category}", "{what}"], zone: ["{when}"], size: ["--ss-size"] },
  none: "nothing",
  words(props) {
    const texts = textsOf("next-stream", props);
    return texts ? said(texts.label, texts.when, texts.what) : NOTHING;
  },
  note: "A made-up stream. On stream the widget shows the next one on your own schedule.",
};

const COUNTDOWN: LookKindScreen = {
  buttons: [
    { id: "soon", icon: "clock", label: "10 seconds left" },
    { id: "over", icon: "flag", label: "Time is up" },
    { id: "long", icon: "type", label: "A very long label" },
    { id: "start", icon: "refresh", label: "Start again" },
  ],
  settings: { label: ["{label}"], done: ["{time}"], size: ["--ss-size"], align: ["--ss-align"] },
  none: "nothing",
  words(props) {
    const now = lookNow("countdown", props);
    // Never the time itself, which would be read out each second.
    return now ? said(now.texts.label, now.classes.includes("over") ? "the time is up" : "counting down") : NOTHING;
  },
  note: "It is not running, so nothing shows on stream. This is a sample time.",
};

const TEXT: LookKindScreen = {
  buttons: [{ id: "more", icon: "type", label: "The words change" }, { id: "long", icon: "list", label: "A lot of words" }, RESET],
  settings: { label: ["{label}"], size: ["--ss-size"], colour: ["--ss-card-text"], align: ["--ss-align"], card: [".on-card"] },
  none: "nothing",
  words: (props) => {
    const texts = textsOf("text-label", props);
    return texts ? said(texts.label, texts.text) : NOTHING;
  },
  note: "It says nothing yet, so these are sample words.",
};

const END_CREDITS: LookKindScreen = {
  buttons: [
    { id: "start", icon: "play", label: "From the top" },
    { id: "over", icon: "flag", label: "The last card" },
    { id: "many", icon: "users", label: "A lot of names" },
    { id: "long", icon: "type", label: "A very long name" },
  ],
  settings: { first: ["{first}"], last: ["{last}", "{time}"], speed: ["--length"], groups: ['each="group"'] },
  none: "nothing",
  words(props) {
    const parsed = parseEndCreditsProps(props);
    const now = lookNow("end-credits", props);
    if (!parsed.ok || !now) return NOTHING;
    if (now.classes.includes("over")) return `the last card, ${endCreditsLastCard(parsed.value.lastCard, parsed.value.next, Date.now()).big}`;
    return `${endCreditsShown(parsed.value.credits, parsed.value).reduce((n, g) => n + g.entries.length, 0)} made-up names, rolling`;
  },
  unknown: { names: ["--passed", ".rolling", ".still", ".over"], why: "Changes as the names roll" },
  note: "These names are made up: your viewers' are never sent to this preview. On stream, it rolls everybody who was there.",
};

const SOUND_ALERT: LookKindScreen = {
  buttons: [
    { id: "more", icon: "play", label: "Another sound" },
    { id: "long", icon: "type", label: "A very long name" },
    { id: "away", icon: "eyeoff", label: "It goes and comes back" },
    RESET,
  ],
  settings: {},
  none: "nothing now",
  words: (props) => textsOf("sound-alert", props)?.line ?? "nothing on show just now",
  unknown: { names: ["--alert-length", "--alert-in", "--alert-out", ".coming-in", ".on-show", ".going-out"], why: "Changes as it plays" },
  notes: { "{line}": "Each sound can have its own words, in Sounds" },
  note: "Who played it is made up. On stream, it shows for each sound a viewer plays.",
};

export const LOOK_KIND_SCREENS: Readonly<Partial<Record<LookType, LookKindScreen>>> = {
  ...LOOK_CARD_SCREENS,
  "event-list": EVENT_LIST,
  leaderboard: LEADERBOARD,
  "stream-tops": STREAM_TOPS,
  "now-playing": NOW_PLAYING,
  "next-stream": NEXT_STREAM,
  countdown: COUNTDOWN,
  "text-label": TEXT,
  "end-credits": END_CREDITS,
  "sound-alert": SOUND_ALERT,
};
