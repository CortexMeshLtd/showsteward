/**
 * The whole-overlay preview's samples and the state it shows (S-O04), pure so they are tested alone.
 *
 * The preview runs the real overlay player (preview-player.ts) on the real layout. What the Core
 * fills in just before it publishes (a counter's number, the latest follower and donation, the event
 * list's events and the tops) is not in the saved layout, so the preview fills in samples, as a page
 * would show them. The Theme control shows every widget in another look without changing the saved
 * one, and a built-in alert from one of the four sets is shown from that theme's set. It offers the
 * streamer's own themes too (decision 37): the widgets keep the shapes of the look the theme was
 * made from, its parts' styles go on the stage as they do on stream, and a built-in alert plays from
 * the set the theme brings, its card drawn in the theme's Alerts part.
 */
import {
  ANIMATION_FEED_EVENTS,
  END_CREDITS_SAMPLE,
  END_CREDITS_WIDGET,
  GIVEAWAY_CARD_PROP,
  GIVEAWAY_CARD_WIDGET,
  HEIST_CARD_PROP,
  HEIST_CARD_WIDGET,
  LEADERBOARD_PROP,
  LEADERBOARD_WIDGET,
  NEXT_STREAM_WIDGET,
  NOW_PLAYING_WIDGET,
  SOUNDS_WIDGET,
  OVERLAY_WIDGET_EVENTS,
  OWN_CARD_PROP,
  PRETEND_TWITCH_BADGES,
  leaderboardSettings,
  ownAlertCard,
  ownThemeLook,
  sampleHeistGathering,
  sampleLeaderboard,
  type AlertPreview,
  type AlertTypeKey,
  type AnimationDocument,
  type AnimationPlayPayload,
  type AnimationPlayTag,
  type OwnTheme,
  type PlayerLayout,
  type PlayerState,
  type PlayerStateWidget,
  type StreamEvent,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { SAMPLE_EVENTS, SAMPLE_LEADERS, sampleNextStream } from "./stream-widgets-format.js";
import { sampleProps } from "../music/display-format.js";
import { isLiveWidget, LIVE_PROP, sampleFor } from "./live-widgets-format.js";
import { leaderboardCurrency, type LeaderboardCurrency } from "./points-widgets-format.js";
import { SAMPLE_SOUND, SAMPLE_VIEWER } from "./sounds-widget-format.js";
import { stillOpen } from "./giveaway-widget-format.js";

/** Viewer points' names, for the heist card's and the leaderboards' samples (decision record 60). */
export interface PreviewPoints {
  /** The heist's currency (S-51). */
  heist: string;
  /** Every currency, first first: a leaderboard shows its own. */
  currencies: readonly LeaderboardCurrency[];
}

export const PREVIEW_LOOKS = ["marquee", "clean", "neon", "cosy"] as const;
export type PreviewLook = (typeof PREVIEW_LOOKS)[number];
export const LOOK_NAMES: Readonly<Record<PreviewLook, string>> = { marquee: "Marquee", clean: "Clean", neon: "Neon", cosy: "Cosy" };

/** The Theme control's choice: one of the four looks, or a theme of the streamer's own (decision 37). */
export type PreviewChoice = PreviewLook | OwnTheme;
/** The look whose shapes the widgets keep. */
export const choiceLook = (choice: PreviewChoice): PreviewLook => (typeof choice === "string" ? choice : choice.look);
export const choiceName = (choice: PreviewChoice): string => (typeof choice === "string" ? LOOK_NAMES[choice] : choice.name);
/**
 * The set a built-in alert from one of the four sets plays from: the look's, or the one an own theme
 * brings. Null when the theme brings a set of the streamer's own: their alerts play as they are.
 */
export const choiceAlertSet = (choice: PreviewChoice): PreviewLook | null => (typeof choice === "string" ? choice : choice.ownSet ? null : choice.alertSet);

export const isPreviewLook = (value: unknown): value is PreviewLook => typeof value === "string" && (PREVIEW_LOOKS as readonly string[]).includes(value);

/**
 * What the Theme control starts on, as an id: a theme of the streamer's own when it is the one in
 * use, else the look of their alert set, else their chat's, else Marquee.
 */
export function startChoice(themeInUse: string | null, own: readonly OwnTheme[], alertSet: string | null, chatLook: unknown): string {
  if (themeInUse !== null && own.some((t) => t.id === themeInUse)) return themeInUse;
  if (isPreviewLook(alertSet)) return alertSet;
  return isPreviewLook(chatLook) ? chatLook : "marquee";
}

/** The choice an id from startChoice or the control names; a theme of their own since deleted is Marquee. */
export const choiceOf = (id: string, own: readonly OwnTheme[]): PreviewChoice => (isPreviewLook(id) ? id : (own.find((t) => t.id === id) ?? "marquee"));

export const BACKGROUNDS = ["game", "checker", "solid"] as const;
export type PreviewBackground = (typeof BACKGROUNDS)[number];
export const BACKGROUND_NAMES: Readonly<Record<PreviewBackground, string>> = { game: "Game stand-in", checker: "Checkerboard", solid: "Solid" };

export interface ChatSample {
  name: string;
  text: string;
  badges?: ("moderator" | "subscriber" | "vip" | "broadcaster")[];
}

/** The chat on show when the preview opens (the mock-up's three lines). */
export const CHAT_AT_REST: readonly ChatSample[] = [
  { name: "PixelWarden", text: "welcome in everyone", badges: ["moderator"] },
  { name: "mossy_owl", text: "this is the cosiest stream" },
  { name: "DeeDeeBricks", text: "are we doing the nether tonight?", badges: ["subscriber"] },
];

/** "Chat burst": a run of quick lines. */
export const CHAT_BURST: readonly ChatSample[] = [
  { name: "quietlurker22", text: "let's goooo" },
  { name: "tin_can_tom", text: "HYPE", badges: ["subscriber"] },
  { name: "teacup_dragon", text: "Kreygasm Kreygasm Kreygasm" },
  { name: "alexplays", text: "what a save", badges: ["vip"] },
  { name: "quiet_harbour", text: "no way" },
];

/** The name tag sample (O-05): a command reaction on the effects stage, naming who used it. */
export const NAME_TAG: { animation: string; tag: AnimationPlayTag } = { animation: "hype-burst", tag: { kind: "command", name: "tin_can_tom", what: "!hype" } };

export type SampleId = "follow" | "sub" | "gift" | "cheer" | "raid" | "donation" | "long" | "burst" | "counter" | "name-tag";

export interface Sample {
  id: SampleId;
  label: string;
  icon: IconName;
  /** An alert sample: which alert types to play (the first the streamer has), with these words. */
  alert?: { types: readonly AlertTypeKey[]; sample: Record<string, string | number> };
}

/** S-O04's "Play a sample" row, in its order, then a counter change and a name tag. */
export const SAMPLES: readonly Sample[] = [
  { id: "follow", label: "Follow", icon: "heart", alert: { types: ["follow"], sample: { user: "mossy_owl" } } },
  {
    id: "sub",
    label: "Sub",
    icon: "star",
    alert: { types: ["resub", "subscription"], sample: { user: "Rookwood", months: 7, tier: 1, message: "seven months of cosy builds" } },
  },
  { id: "gift", label: "Gift ×5", icon: "gift", alert: { types: ["gift"], sample: { user: "alexplays", amount: 5, tier: 1 } } },
  { id: "cheer", label: "Cheer 500", icon: "zap", alert: { types: ["cheer"], sample: { user: "tin_can_tom", amount: 500, message: "for the creeper fund" } } },
  { id: "raid", label: "Raid 42", icon: "send", alert: { types: ["raid"], sample: { user: "BlockByBlockBea", viewers: 42 } } },
  {
    id: "donation",
    label: "Donation £5",
    icon: "dollar",
    alert: { types: ["donation"], sample: { user: "DeeDeeBricks", amount: 5, currency: "GBP", message: "for the nether fund" } },
  },
  { id: "long", label: "Long name", icon: "type", alert: { types: ["follow"], sample: { user: "xX_TheLegendaryCreeperWhisperer_2009_Xx" } } },
  { id: "burst", label: "Chat burst", icon: "chat" },
  { id: "counter", label: "Counter +1", icon: "plus" },
  { id: "name-tag", label: "Name tag", icon: "command" },
];

const LOOK_PREFIX = /^(marquee|clean|neon|cosy)-/;

/** A built-in alert from one of the four sets, from `look`'s set instead ("marquee-follow" in Neon is "neon-follow"). */
export const themedAnimation = (id: string, look: PreviewLook): string => (LOOK_PREFIX.test(id) ? id.replace(LOOK_PREFIX, `${look}-`) : id);

let counter = 0;
const nextId = (what: string): string => `preview-${what}-${++counter}`;

/**
 * A chat line as the overlay's chat widget gets it. The sample chatters wear Twitch's badges for their roles
 * (Stage 2), so the preview draws Twitch's pictures when the Core has them, and the words until then.
 */
export function chatEvent(line: ChatSample, at: number): StreamEvent {
  const badges = line.badges ?? [];
  return {
    id: nextId("event"),
    type: OVERLAY_WIDGET_EVENTS.chatMessage,
    timestamp: at,
    source: "overlay",
    payload: {
      id: nextId("chat"),
      userId: `sample-${line.name}`,
      name: line.name,
      badges,
      ...(badges.length > 0 ? { badgePictures: badges.map((badge) => ({ badge, ...PRETEND_TWITCH_BADGES[badge] })) } : {}),
      action: false,
      fragments: [{ text: line.text }],
    },
  };
}

/** An alert's sample play, as the Core would send it to the page (the document goes with it when it is the streamer's own). */
export function alertPlayEvent(preview: AlertPreview, animation: string, document: AnimationDocument | null, at: number): StreamEvent {
  const payload: AnimationPlayPayload = {
    id: nextId("play"),
    animation,
    document,
    first: true,
    together: false,
    lane: preview.lane,
    variables: preview.variables,
    countdownTo: null,
    text: preview.text,
    durationMs: preview.durationMs,
    sound: null,
    test: true,
    tag: null,
    startAtMs: 0,
  };
  return { id: nextId("event"), type: ANIMATION_FEED_EVENTS.play, timestamp: at, source: "overlay", payload };
}

/** The name tag sample: a built-in command reaction on the effects stage, with its tag. */
export function nameTagEvent(at: number): StreamEvent {
  const payload: AnimationPlayPayload = {
    id: nextId("play"),
    animation: NAME_TAG.animation,
    document: null,
    first: true,
    together: false,
    lane: "effects",
    variables: { user: NAME_TAG.tag.name },
    countdownTo: null,
    text: {},
    durationMs: null,
    sound: null,
    test: true,
    tag: NAME_TAG.tag,
    startAtMs: 0,
  };
  return { id: nextId("event"), type: ANIMATION_FEED_EVENTS.play, timestamp: at, source: "overlay", payload };
}

/** Takes a sample off its stage, so the next one plays at once instead of waiting its turn (as alerts on stream do). */
export function stopEvent(playId: string, at: number): StreamEvent {
  return { id: nextId("event"), type: ANIMATION_FEED_EVENTS.stop, timestamp: at, source: "overlay", payload: { id: playId } };
}

/** What a sample counter shows when the layout has none (O-08's "Deaths"). */
export const SAMPLE_COUNTER = { label: "Deaths", value: 12 } as const;
const SAMPLE_COUNTER_ID = "preview-sample-counter";

/** A counter as the preview needs it (CounterView, S-27). */
export interface PreviewCounter {
  id: string;
  name: string;
  label: string;
  value: number;
}

/**
 * The counter "Counter +1" changes: the first counter widget on the layout whose counter still
 * exists. Null when the overlay shows none, and the sample stays in the preview.
 */
export function counterTarget(layout: PlayerLayout, counters: readonly PreviewCounter[] | null): PreviewCounter | null {
  for (const w of layout.widgets) {
    if (w.type !== "counter") continue;
    const counter = counters?.find((c) => c.id === w.props.counter);
    if (counter) return counter;
  }
  return null;
}

/**
 * The state the preview shows: the saved layout with every widget in `look`, and samples where the
 * Core would fill in live values. A counter widget shows its counter's text and real count, as the
 * Core fills them in; `bumps` is how many times "Counter +1" was pressed, added to the counter it
 * changes (counterTarget). With no counter on the layout, a sample counter shows in the top right
 * while a counter change is on show. A theme of the streamer's own goes on the stage as the Core
 * publishes it (theme.ts withTheme): its look on every widget, its parts as the state's theme, and its
 * Alerts part on the animation stages.
 */
export function previewState(
  layout: PlayerLayout,
  choice: PreviewChoice,
  bumps: number,
  showSampleCounter: boolean,
  counters: readonly PreviewCounter[] | null = null,
  /** For the time left on the poll, prediction and hype train samples. */
  now: number = Date.now(),
  /** The streamer's names for their points; null: the samples' own, Coins. */
  points: PreviewPoints | null = null,
): PlayerState {
  const target = counterTarget(layout, counters);
  const look = choiceLook(choice);
  const own = typeof choice === "string" ? null : ownThemeLook(choice);
  const card = own ? ownAlertCard(own) : null;
  const widgets = layout.widgets.map((w): PlayerStateWidget => {
    const live: Record<string, unknown> = { look };
    if (card && w.type === "animation-stage") live[OWN_CARD_PROP] = card;
    if (w.type === "counter") {
      const counter = counters?.find((c) => c.id === w.props.counter);
      live.label = counter ? counter.label : typeof w.props.label === "string" ? w.props.label : SAMPLE_COUNTER.label;
      const value = counter ? counter.value : typeof w.props.value === "number" ? w.props.value : SAMPLE_COUNTER.value;
      live.value = value + (target === null || counter === target ? bumps : 0);
    }
    if (w.type === "latest-follower" && typeof w.props.name !== "string") live.name = "mossy_owl";
    if (w.type === "latest-donation" && typeof w.props.name !== "string") {
      live.name = "DeeDeeBricks";
      live.amount = "£5.00";
    }
    // O-10 and O-13: the mock-up's events and tops.
    if (w.type === "event-list" && !Array.isArray(w.props.events)) live.events = SAMPLE_EVENTS;
    if (w.type === "stream-tops" && typeof w.props.leaders !== "object") live.leaders = SAMPLE_LEADERS;
    // O-17 to O-19 (decision record 40): on stream they show only while one runs; here the mock-ups' samples show.
    if (isLiveWidget(w.type) && typeof w.props[LIVE_PROP[w.type]] !== "object") Object.assign(live, sampleFor(w.type, now));
    // O-24: on stream it shows nothing while nothing is on the schedule.
    if (w.type === NEXT_STREAM_WIDGET && !w.props.next) live.next = sampleNextStream(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
    // O-26: the drawing's made-up people, and its next stream for the last card.
    if (w.type === END_CREDITS_WIDGET && typeof w.props.credits !== "object") {
      live.credits = END_CREDITS_SAMPLE;
      live.next = w.props.next ?? sampleNextStream(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
    }
    // O-28, O-29 (decision record 60): on stream the heist card shows only while a heist runs; here the drawings' crew and board show.
    // Each in the streamer's own currency: the heist's, and the board's own.
    if (w.type === HEIST_CARD_WIDGET && typeof w.props[HEIST_CARD_PROP] !== "object") live[HEIST_CARD_PROP] = sampleHeistGathering(now, points?.heist);
    if (w.type === LEADERBOARD_WIDGET && typeof w.props[LEADERBOARD_PROP] !== "object") {
      const own = points ? leaderboardCurrency(points.currencies, leaderboardSettings(w.props)?.currency ?? null) : null;
      live[LEADERBOARD_PROP] = sampleLeaderboard(own?.name);
    }
    // O-32 (decision 68): on stream the giveaway card shows only while a giveaway runs; here the drawing's open giveaway.
    if (w.type === GIVEAWAY_CARD_WIDGET && typeof w.props[GIVEAWAY_CARD_PROP] !== "object") live[GIVEAWAY_CARD_PROP] = stillOpen(now);
    // O-04: the mock-up's track.
    if (w.type === NOW_PLAYING_WIDGET && typeof w.props.playing !== "object") Object.assign(live, sampleProps());
    // O-31 (decision record 66): on stream it shows only while a video sound plays; here S-O29's made-up one.
    if (w.type === SOUNDS_WIDGET && typeof w.props.sample !== "object") live.sample = { name: SAMPLE_SOUND, by: SAMPLE_VIEWER };
    // The editor's own fields never reach a page.
    const { locked: _locked, anchor: _anchor, ...rest } = w;
    const { [OWN_CARD_PROP]: _card, ...props } = w.props;
    return { ...rest, props, live };
  });
  if (showSampleCounter && !layout.widgets.some((w) => w.type === "counter")) {
    const { width, height } = layout.canvas;
    widgets.push({
      id: SAMPLE_COUNTER_ID,
      type: "counter",
      x: Math.round(width * 0.975 - 260),
      y: Math.round(height * 0.2),
      width: 260,
      height: 170,
      layer: 9,
      visible: true,
      props: {},
      live: { label: SAMPLE_COUNTER.label, value: SAMPLE_COUNTER.value + bumps, look },
    });
  }
  return own ? { layout: { ...layout, widgets }, theme: { look, accent: null, font: "theme", own } } : { layout: { ...layout, widgets } };
}

const shows = (layout: PlayerLayout, has: (w: PlayerLayout["widgets"][number]) => boolean): boolean => layout.widgets.some((w) => w.visible && has(w));

/** What a sample plays on that this layout does not have or has hidden ("no Alerts element"); null when it would show. */
export function missingFor(sample: Sample, layout: PlayerLayout): string | null {
  if (sample.alert) return shows(layout, (w) => w.type === "animation-stage" && w.props.lane !== "effects") ? null : "no Alerts element";
  if (sample.id === "burst") return shows(layout, (w) => w.type === "chat") ? null : "no chat";
  if (sample.id === "name-tag") return shows(layout, (w) => w.type === "animation-stage" && w.props.lane === "effects") ? null : "its effects hidden";
  return null;
}

/**
 * The send dialog's words, and the toast after: what "Send this test to OBS" will do for the sample
 * on show. It goes to the layout showing in OBS now (`on`; null when that is not known), which may
 * not be the one in the preview, and may have nothing to play it on. "Counter +1" really changes
 * `counter` (counterTarget), as its + button on the Counters page would; with no counter in the
 * previewed layout the test stays in the preview.
 */
export function sendWords(
  sample: Sample,
  counter: PreviewCounter | null = null,
  on: { name: string; layout: PlayerLayout } | null = null,
  /** The scene on air and the source it plays through (layout-obs-format.ts testTarget); null when not known. */
  target: { scene: string; source: string; shared: boolean } | null = null,
): { body: string; possible: boolean } {
  if (sample.id === "counter") {
    if (!counter)
      return {
        body: "There is no counter in this layout, so this test stays in the preview. Add one in Overlay layouts with Add widget, Counter, or on the Counters page.",
        possible: false,
      };
    const unseen =
      on && !shows(on.layout, (w) => w.type === "counter" && w.props.counter === counter.id)
        ? ` ${on.name}, the layout showing in OBS now, doesn't show it, so you won't see it change there.`
        : "";
    return {
      body: `This really adds one to "${counter.name}" (now ${counter.value.toLocaleString("en-GB")}): the count goes up in OBS and everywhere it shows, such as its chat command.${unseen} You can take it back from the message afterwards. Nothing is sent to Twitch.`,
      possible: true,
    };
  }
  const missing = on && missingFor(sample, on.layout);
  if (on && missing)
    return {
      body: `This test will not show in OBS: ${on.name}, the layout showing there now, has ${missing}. Switch to a scene with another layout first. Nothing is sent to Twitch.`,
      possible: true,
    };
  // S-O04 (decision record 61): it plays only in the scene on air, through the source of that scene's layout.
  const where = target ? `in the scene on air, ${target.scene},` : "in the scene on air,";
  const via = !target ? "its layout's source" : target.shared ? `the "${target.source}" source` : `its layout's source, "${target.source}"`;
  const what =
    sample.id === "burst"
      ? `The sample chat lines show in the chat ${where} through ${via}, so you can check them in OBS.`
      : sample.id === "name-tag"
        ? `The sample command reaction and its name tag play ${where} through ${via}, with its sound, so you can check them in OBS.`
        : `The sample plays ${where} through ${via}, with its sound, so you can check it in OBS.`;
  return { body: `${what} If you are live, viewers will see and hear it. Nothing is sent to Twitch.`, possible: true };
}

/** The toast after a send: how many overlay pages got it. */
export function sentToast(pages: number | null): { kind: "done" | "warning"; title: string; text?: string } {
  if (pages === 0)
    return {
      kind: "warning",
      title: "No overlay page is open",
      text: "Nothing showed: OBS is not showing an overlay in the scene on air right now. Give that scene a layout, or open OBS, then try again.",
    };
  return { kind: "done", title: "Test sent. Look at the preview in OBS." };
}
