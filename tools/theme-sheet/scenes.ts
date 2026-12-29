/**
 * What a theme sheet draws: every kind of widget and alert, in the states that matter, all made up. Read by the page
 * (page.ts) in a browser, with a clock that stands still, so two sheets of the same code are the same picture.
 */
import { LOOK_CHAT_LINES, LOOK_MADE_UP, NEW_LOOK_WIDGETS, type LookStepId, type LookType, type StreamEvent } from "@showsteward/protocol";
import {
  ANIMATION_FEED_EVENTS,
  BUILT_IN_ANIMATIONS,
  CATCH_UP_SAMPLE,
  catchUpVariables,
  OVERLAY_WIDGET_EVENTS,
  REPLAY_FEED_EVENTS,
  SOUNDS_FEED_EVENTS,
} from "@showsteward/protocol";

/** Sunday 27 December 2026, 19:00 UTC. */
export const NOW = Date.UTC(2026, 11, 27, 19);
const CARD = { artwork: true, artist: true, requestText: "Requested by {name}" };

export interface Scene {
  readonly id: string;
  readonly type: string;
  readonly width: number;
  readonly height: number;
  readonly props: Record<string, unknown>;
  readonly live: Record<string, unknown>;
  readonly events?: readonly StreamEvent[];
  /** What is live a moment later, so the picture has what the change does in it. */
  readonly then?: Record<string, unknown>;
  /** Another widget that has to be on the page for it, unseen. */
  readonly alongside?: { readonly type: string; readonly props: Record<string, unknown> };
  /** How long it is left to itself first, ms. */
  readonly wait?: number;
  /** What happens after that. */
  readonly after?: readonly StreamEvent[];
  /** Everything on it is held this far into its moving, ms, for a picture of something that comes or goes. */
  readonly at?: number;
}

const made = (type: LookType, name: string, props: Record<string, unknown> = {}, steps: readonly LookStepId[] = [], ago = 0): Scene => {
  const box = NEW_LOOK_WIDGETS[type];
  const all = { ...box.props, ...props };
  const now = NOW;
  const since = NOW - ago;
  const live =
    LOOK_MADE_UP[type]?.live({
      props: all,
      steps: steps.map((id, i) => ({ n: i + 1, id })),
      since,
      began: since,
      pressed: steps.map(() => since),
      now,
      card: CARD,
    }) ?? {};
  return { id: `${type}--${name}`, type, width: box.width, height: box.height, props: all, live };
};

let n = 0;
const event = (type: string, payload: unknown): StreamEvent => ({ id: `sheet-${++n}`, type, timestamp: NOW, source: "overlay", payload }) as StreamEvent;
const line = (id: keyof typeof LOOK_CHAT_LINES, more: Record<string, unknown> = {}): StreamEvent => {
  const { name, text, colour } = LOOK_CHAT_LINES[id];
  const mod = "mod" in LOOK_CHAT_LINES[id];
  return event(OVERLAY_WIDGET_EVENTS.chatMessage, {
    id: `line-${++n}`,
    userId: `made-up-${name}`,
    name,
    color: colour,
    badges: mod ? ["moderator"] : [],
    action: false,
    fragments: [{ text }],
    ...more,
  });
};
const chat = (name: string, props: Record<string, unknown> = {}): Scene => ({
  ...made("chat", name, { fadeAfterSeconds: 0, ...props }),
  events: [
    line("welcome"),
    line("creeper"),
    line("nether"),
    line("long"),
    line("gg", { action: true, fragments: [{ text: "waves at everyone" }] }),
    line("found", { badges: ["subscriber", "vip"], source: { name: "CosyCrafts" } }),
  ],
});
/** The same widget before and after one more step. */
const step = (type: LookType, name: string, id: LookStepId): Scene => ({ ...made(type, name), then: made(type, name, {}, [id]).live });
const plain = (type: string, name: string, width: number, height: number, props: Record<string, unknown>, live: Record<string, unknown> = {}): Scene => ({
  id: `${type}--${name}`,
  type,
  width,
  height,
  props,
  live,
});

const tag = (name: string, kind: "command" | "reward", who: string, what: string, at?: number): Scene => ({
  ...plain("animation-stage", name, 1920, 1080, { lane: "effects" }),
  id: `name-tag--${name}`,
  // An animation that is over in the first moment, so only the tag is on the picture.
  events: [
    event(ANIMATION_FEED_EVENTS.play, {
      id: `tag-${name}`,
      animation: "nothing",
      lane: "effects",
      variables: {},
      document: {
        format: "showsteward-animation",
        version: 3,
        kind: "html",
        id: "nothing",
        name: "Nothing",
        group: "mine",
        stage: { width: 1920, height: 1080 },
        durationMs: 5_000,
        html: "<i></i>",
        css: "",
      },
      tag: { kind, name: who, what },
    }),
  ],
  ...(at === undefined ? {} : { at }),
});
const soundAlert = (place: string, more: Record<string, unknown> = {}): Scene => ({
  ...plain(
    "animation-stage",
    place,
    1920,
    1080,
    { lane: "alerts" },
    { soundSample: { id: "s", user: "tin_can_tom", text: "tin_can_tom played #airhorn", name: "#airhorn", place, ...more } },
  ),
  id: `sound-alert--${place}${more.text ? "-long" : ""}`,
});
const soundsBox = (name: string, props: Record<string, unknown> = {}): Scene =>
  plain("sounds", name, 640, 420, { fit: "inside", frame: true, caption: true, ...props }, { sample: { name: "#bonk", by: "tin_can_tom" } });
const REPLAY = { id: "replay-1", asset: "replay-00000000-0000-4000-8000-000000000000", durationMs: 20_000, sound: false, test: false };
const replay = (name: string, more: Partial<Scene>): Scene => ({
  ...plain("animation-stage", name, 1920, 1080, { lane: "effects" }),
  id: `replay--${name}`,
  events: [event(REPLAY_FEED_EVENTS.play, REPLAY)],
  ...more,
});

const WHEEL = {
  id: "spin-1",
  wheel: "What next",
  by: "alexplays",
  choices: ["Nether trip", "Hydrate", "Ten press-ups", "Sing a song", "Hard mode"].map((label) => ({ label, shares: 1 })),
  landed: 1,
  turns: 5,
  spot: 0.5,
  test: false,
};

const wheel = (name: string, choices: readonly (readonly [string, number])[], ago: number): Scene =>
  plain(
    "wheel",
    name,
    900,
    900,
    {},
    { spin: { ...WHEEL, id: `spin-${name}`, choices: choices.map(([label, shares]) => ({ label, shares })), startedAt: NOW - ago } },
  );
const NUMBERED = (count: number) => Array.from({ length: count }, (_, i) => [`Choice number ${i + 1}`, (i % 3) + 1] as const);

/** Emotes in chat: Twitch's by a made-up id (shoot.mjs answers for its picture server; "gone" has none), and an emoji. */
const emoteLine = (who: string, ...emotes: readonly string[]): StreamEvent =>
  event(OVERLAY_WIDGET_EVENTS.chatMessage, {
    id: `line-${++n}`,
    userId: who,
    name: who,
    badges: [],
    action: false,
    fragments: emotes.map((text) => (/^[a-z]/i.test(text) ? { text, emote: text } : { text })),
  });
const emotes = (name: string, more: Partial<Scene>, props: Record<string, unknown> = {}): Scene => ({
  ...plain("emote-wall", name, 1920, 1080, { emoji: true, ...props }),
  ...more,
});
const VIDEO = {
  ...{ id: "video-1", asset: "sheet.png", kind: "video", startMs: 0, durationMs: 4_000, volume: 1 },
  ...{ alert: null, name: "#bonk", by: "the_one_who_builds_in_ra1n", startAtMs: 1_000 },
} as const;

export const WIDGET_SCENES: readonly Scene[] = [
  { ...made("goal", "part"), live: { current: 64 } },
  { ...made("goal", "reached", { label: "New microphone" }), live: { current: 120, reachedLabel: "Goal reached" } },
  { ...made("goal", "subs", { label: "Subs", counts: "subs", currency: "", align: "center" }), live: { current: 38, target: 50, unit: "subs" } },
  { ...made("counter", "small"), live: { label: "Deaths", value: 12 } },
  { ...made("counter", "big", { fontSize: 60, textAlign: "center" }), live: { label: "Blocks placed", value: 12345 } },
  { ...plain("counter", "nine", 900, 320, {}, { label: "Blocks placed", value: 123456789 }) },
  { ...made("latest-follower", "one"), live: { name: "mossy_owl" } },
  { ...made("latest-follower", "long", { align: "right" }), live: { name: "the_one_who_builds_in_ra1n" } },
  { ...made("latest-donation", "one"), live: { name: "DeeDeeBricks", amount: "£5.00" } },
  chat("usual"),
  chat("top-right", { newest: "top", align: "right", nameColours: "viewer" }),
  chat("big", { fontSize: 44, showBadges: false }),
  made("poll", "usual"),
  made("poll", "ended", {}, ["ended"]),
  made("poll", "long", {}, ["long"]),
  made("poll", "bare", { label: "", share: "both", showTotal: false, textSize: 130 }),
  made("prediction", "usual"),
  made("prediction", "locked", {}, ["locked"]),
  made("prediction", "ended", {}, ["ended"]),
  made("prediction", "long", {}, ["long"]),
  made("prediction", "cancelled", { whenCancelled: "say", colours: "twitch", showPoints: false }, ["cancelled"]),
  made("hype-train", "usual"),
  made("hype-train", "golden", {}, ["golden"]),
  made("hype-train", "shared", {}, ["shared"]),
  made("hype-train", "level", {}, ["level"], 1_500),
  made("chat-highlight", "usual"),
  made("chat-highlight", "mod", {}, ["mod"]),
  made("chat-highlight", "long", {}, ["long"]),
  made("chat-highlight", "cut", { fontSize: 80, nameColours: "viewer" }, ["long"]),
  made("giveaway-card", "open"),
  made("giveaway-card", "long", {}, ["long"]),
  made("giveaway-card", "last", {}, ["last"]),
  made("giveaway-card", "closed", {}, ["draw"], 500),
  made("giveaway-card", "drawing", {}, ["draw"], 3_000),
  made("giveaway-card", "wheel", {}, ["wheel"]),
  made("giveaway-card", "winner", {}, ["draw"], 8_000),
  made("giveaway-card", "accepted", {}, ["accepted"]),
  made("heist-card", "open"),
  made("heist-card", "last", {}, ["last"]),
  made("heist-card", "ended", {}, ["ended"]),
  made("heist-card", "nobody", {}, ["nobody"]),
  made("event-list", "usual"),
  made("event-list", "big", { fontSize: 44, newest: "bottom" }),
  step("event-list", "new", "more"),
  made("event-list", "few", { newest: "bottom", count: 3, title: "Lately" }, ["long", "donation"]),
  made("leaderboard", "usual"),
  { ...made("leaderboard", "ten", { howMany: 10 }, ["more"]), height: 760 },
  made("leaderboard", "up", { howMany: 3, title: "Rich list" }, ["more"]),
  made("leaderboard", "none", {}, ["none"]),
  made("stream-tops", "usual"),
  step("stream-tops", "new-lead", "more"),
  made("stream-tops", "none", { emptyText: "Is it you?" }, ["none"]),
  made("now-playing", "usual"),
  { ...made("now-playing", "long", {}, ["more"]), width: 860 },
  made("now-playing", "asked", { textSize: 150 }, ["more"]),
  { ...made("now-playing", "no-cover"), id: "now-playing--no-cover" },
  made("next-stream", "usual"),
  made("next-stream", "long", { align: "left" }, ["long"]),
  made("next-stream", "small", { fontSize: 44 }),
  made("next-stream", "holiday", {}, ["holiday"]),
  made("countdown", "usual", { label: "Back in" }),
  made("countdown", "over", { label: "", doneText: "Here we go" }, ["over"]),
  made("countdown", "big", { label: "Back in", fontSize: 130, align: "center" }),
  made("text-label", "plain", { text: "Building a hat shop" }),
  made("text-label", "card", { text: "Building a hat shop", card: true, label: "Tonight", size: 60, align: "center" }),
  made("end-credits", "rolling", {}, [], 9_000),
  made("end-credits", "over", { lastCard: "Bye until {next_stream}" }, ["over"]),
  plain("image", "framed", 480, 360, { asset: "sheet.png", label: "Tonight's prize", frame: true }),
  plain("image", "alone", 480, 360, { asset: "sheet.png", label: "", frame: false }),
  plain("image", "long-label", 480, 360, { asset: "sheet.png", label: "Tonight's prize, signed by everyone at the winter build", frame: true }),
  plain("wheel", "spinning", 900, 900, {}, { spin: { ...WHEEL, startedAt: NOW - 2_000 } }),
  plain("wheel", "landed", 900, 900, {}, { spin: { ...WHEEL, startedAt: NOW - 7_000 } }),
  {
    ...plain("emote-wall", "combo", 1920, 1080, { emoji: true, max: 5 }),
    events: ["mossy_owl", "alexplays", "Rookwood", "tin_can_tom"].map((name) =>
      event(OVERLAY_WIDGET_EVENTS.chatMessage, { id: `line-${++n}`, userId: name, name, badges: [], action: false, fragments: [{ text: "🎉" }] }),
    ),
  },
  wheel(
    "two",
    [
      ["Yes", 1],
      ["No", 1],
    ],
    2_300,
  ),
  wheel("coming", NUMBERED(3), 150),
  wheel("fourteen", NUMBERED(14), 3_000),
  wheel("fifty", NUMBERED(50), 7_000),
  wheel("going", NUMBERED(9), 9_395),
  emotes("rising", {
    events: [
      emoteLine("mossy_owl", "creepHug", "🎉", "gone"),
      emoteLine("alexplays", "creepWave", "gone", "🎉"),
      emoteLine("Rookwood", "👩‍🚀", "creepLove", "creepHug"),
    ],
    wait: 300,
    at: 2_600,
  }),
  emotes("few-left", { events: [emoteLine("mossy_owl", "creepHug", "🎉", "gone")], wait: 300, at: 1_900 }, { size: 180, speed: "fast" }),
  emotes("gathering", {
    events: [emoteLine("mossy_owl", "creepHug", "🎉"), emoteLine("alexplays", "creepHug")],
    after: [emoteLine("Rookwood", "creepHug")],
    wait: 300,
  }),
  emotes("combo-picture", { events: ["mossy_owl", "alexplays", "Rookwood"].map((who) => emoteLine(who, "creepHug")), wait: 300 }),
  emotes("combo-gone", { events: ["mossy_owl", "alexplays", "Rookwood"].map((who) => emoteLine(who, "gone")), wait: 300 }, { comboLabel: false }),
  tag("command", "command", "alexplays", "!hype"),
  tag("reward", "reward", "the_one_who_builds_in_ra1n", "Hydrate!"),
  tag("coming", "command", "alexplays", "!hype", 100),
  soundAlert("top-left"),
  soundAlert("top"),
  soundAlert("bottom-right"),
  soundAlert("top-right", {
    user: "the_one_who_builds_in_ra1n",
    text: "the_one_who_builds_in_ra1n played the very best sound there has ever been here, #airhorn",
  }),
  soundsBox("usual"),
  soundsBox("fill", { fit: "fill", caption: false }),
  soundsBox("no-frame", { frame: false }),
  { ...soundsBox("video"), live: {}, alongside: { type: "animation-stage", props: { lane: "alerts" } }, events: [event(SOUNDS_FEED_EVENTS.play, VIDEO)] },
  replay("coming", { wait: 60, at: 250 }),
  replay("playing", { wait: 700 }),
  replay("going", { wait: 700, after: [event(REPLAY_FEED_EVENTS.stop, { id: REPLAY.id })], at: 250 }),
];

/** A usual stream: eight widgets at once, each in a box as "Add widget" makes it, for how much of the picture they cover. */
export const USUAL_LAYOUT: readonly (Scene & { readonly x: number; readonly y: number })[] = [
  { ...chat("layout"), x: 48, y: 486, width: 900, height: 540, events: [line("cosiest"), line("pinned"), line("nether"), line("found")] },
  { ...made("latest-follower", "layout"), live: { name: "quiet_harbour" }, x: 2, y: 8 },
  { ...made("latest-donation", "layout"), live: { name: "Oakley", amount: "£10.00" }, x: 2, y: 150 },
  { ...made("event-list", "layout", { count: 3 }), x: 2, y: 300 },
  { ...made("goal", "layout", { label: "New microphone" }), live: { current: 64 }, x: 1358, y: 8 },
  { ...made("counter", "layout"), live: { label: "Wins", value: 12 }, x: 936, y: 440 },
  { ...made("poll", "layout"), x: 1221, y: 138 },
  { ...made("now-playing", "layout"), x: 1058, y: 772 },
];

/** One of each: what every set draws in a card of its own way. */
const ANIMATIONS = [
  "follow",
  "subscriber",
  "resub",
  "gift",
  "cheer",
  "raid",
  "donation",
  "reward",
  "hype-train",
  "catch-up",
  "big-cheer",
  "small-cheer",
  "milestone",
  "big-win",
] as const;
const WORDS: Record<string, string> = {
  user: "DeeDeeBricks",
  tier: "Tier 1",
  months: "7",
  message: "seven months already, here's to the next seven",
  amount: "500",
  bits: "500",
  viewers: "42",
  count: "5",
  level: "3",
  top: "Kim and Lee",
  train: "Hype Train",
  train_big: "All aboard!",
  train_note: "Cheer or sub to fill the bar",
  summary: "3 followers, 2 subs and 500 bits",
  names: "mossy_owl, Rookwood and tin_can_tom",
  total: "6",
  followers: "3",
  subs: "2",
  giftedSubs: "0",
  donations: "£5.00",
  reward: "Hydrate",
  input: "time for a drink",
  won: "5,000",
  streak: "10",
  currency: "Coins",
};
export interface AlertScene {
  readonly id: string;
  readonly animation: string;
  readonly alert: string;
  readonly variables: Record<string, string>;
  /** The share of it that has gone by. */
  readonly at: number;
  readonly lengthMs: number;
}
export function alertScenes(set: string): AlertScene[] {
  return ANIMATIONS.flatMap((key) => {
    const entry = BUILT_IN_ANIMATIONS.find((a) => a.id === `${set}-${key}`);
    if (!entry) return [];
    const alert = entry.forAlert ?? "watch-streak";
    const one = (name: string, at: number, more: Record<string, string> = {}): AlertScene => ({
      id: `alert--${key}--${name}`,
      animation: entry.id,
      alert,
      // A play carries so many values at most, and the catch-up has plenty of its own.
      variables: key === "catch-up" ? more : { ...WORDS, ...more },
      at,
      lengthMs: entry.durationMs,
    });
    /** So many ms from its start, or before its end. */
    const from = (ms: number): number => ms / entry.durationMs;
    if (key === "follow" || key === "big-cheer")
      return [
        one("mid", 0.5),
        one("coming", from(key === "follow" ? 420 : 800)),
        one("landing", from(key === "follow" ? 620 : 1_000)),
        one("going", 1 - from(280)),
      ];
    if (key === "catch-up") return [one("mid", 0.5, catchUpVariables(CATCH_UP_SAMPLE)), one("coming", from(560), catchUpVariables(CATCH_UP_SAMPLE))];
    return key === "resub"
      ? [
          one("mid", 0.5),
          one("long", 0.5, {
            user: "the_one_who_builds_in_ra1n",
            message: "I have been watching since the very first dirt house and I still can't believe that you moved the whole village one block to the left",
          }),
        ]
      : [one("mid", 0.5)];
  });
}
