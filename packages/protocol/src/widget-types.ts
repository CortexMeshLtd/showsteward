/**
 * What each type of widget is: one entry per type, which everything that treats types differently reads.
 * A type added to ADDABLE_WIDGET_TYPES (overlay-layout.ts) does not build until it has one here.
 *
 * - `settings`: what the streamer sets, as saved in the layout and sent to the page as the widget's `props`.
 *   Every one may be left out. Each is as forgiving as the code that draws it (packages/player, whose
 *   widget-types.unit.test.ts holds the two together), and a setting not named here is kept and does nothing.
 * - `live`: what the Core adds as it publishes, sent as the widget's `live` and never saved: a counter's number,
 *   the poll running now, the theme's look. On the page it wins over a setting of the same name.
 *
 * Not here: how a widget is drawn (packages/player), its settings page (the Studio), its size and usual place
 * (the Core's layout-edit.ts) and which of its words are a viewer's (the Core's on-stream/widgets.ts).
 */
import { z } from "zod";
import { ALERT_ENTRANCES, ALERT_WIDGET_LIMITS } from "./alert-widget.js";
import { ANIMATION_LANES, assetIdSchema } from "./animation.js";
import { CHAT_HIGHLIGHT_LIMITS, chatHighlightMessageSchema } from "./chat-highlight.js";
import { COUNTERS_LIMITS } from "./counters.js";
import { CHARITY_PROVIDERS } from "./donations.js";
import { END_CREDITS_SPEEDS, END_CREDITS_TEXT_LIMITS, endCreditsOnStreamSchema } from "./end-credits.js";
import { giveawayCardSettingsSchema, giveawayOnStreamSchema } from "./giveaways.js";
import { GOAL_COUNTS, GOAL_WHEN_REACHED } from "./goal-bar.js";
import { NOW_PLAYING_WIDGET_LIMITS, nowPlayingAtSchema, nowPlayingOnStreamSchema } from "./now-playing.js";
import type { AddableWidgetType } from "./overlay-layout.js";
import {
  drawnProps,
  lookFrameSchema,
  OVERLAY_THEME_IDS,
  OWN_THEME_FONTS,
  playerOwnLookSchema,
  playerThemeSchema,
  type PlayerState,
  type PlayerStateWidget,
} from "./overlay-player.js";
import {
  EMOTE_WALL_LIMITS,
  EMOTE_WALL_SPEEDS,
  EVENT_LIST_LIMITS,
  eventListItemSchema,
  eventListKindSchema,
  STREAM_TOP_LIMITS,
  streamTopKindSchema,
  streamTopLeadersSchema,
} from "./overlay-stream-widgets.js";
import { heistOnStreamSchema, leaderboardOnStreamSchema } from "./points-on-stream.js";
import { heistCardSettingsSchema, leaderboardSettingsSchema } from "./points-overlay.js";
import { hypeTrainOnStreamSchema, POLL_WIDGET_LIMITS, pollOnStreamSchema, predictionOnStreamSchema } from "./polls.js";
import { nextStreamOnStreamSchema } from "./schedule.js";
import { soundsWidgetSettingsSchema } from "./sounds-widget.js";
import { GOAL_BAR_PICKS } from "./stream-info.js";
import { LOOK_LIMITS } from "./widget-look-rules.js";
import { wheelOnStreamSchema } from "./wheels.js";

/** Every type a layout can hold: those "Add widget" offers. */
export type WidgetType = AddableWidgetType;

interface WidgetTypeFacts {
  /** What it is called. Some screens say more (its label, "Alerts" or "Effects"): overlay-parts.ts and the Studio's overlays-format.ts. */
  readonly name: string;
  /** A layout has at most one (S-O02's "one per layout"). The alerts and effects stages have a rule of their own. */
  readonly onePerLayout: boolean;
  /** One thing wherever it is: added to a second layout it is the same one to the page, so it does not start again. */
  readonly oneOfAKind: boolean;
  /** Added at its usual place, rather than in the middle of the canvas. */
  readonly addedAtHome: boolean;
  /** Draws in the overlay theme's look: the Core puts `look` in its live values. */
  readonly themed: boolean;
  readonly settings: z.ZodObject;
  readonly live: z.ZodObject;
}

const wholeIn = (min: number, max: number) => z.number().int().min(min).max(max);
const align = z.enum(["left", "center", "right"]);
/** A card's label (the player's CARD_LABEL_MAX). */
const cardLabel = z.string().max(60);
/** The big number or words on a countdown, a counter and Next stream. */
const bigSize = wholeIn(24, 300);
const anyTime = wholeIn(0, 8_640_000_000_000);
const nameColours = z.enum(["theme", "viewer"]);
const percent = wholeIn(POLL_WIDGET_LIMITS.minTextSize, POLL_WIDGET_LIMITS.maxTextSize);
const winnerSeconds = wholeIn(POLL_WIDGET_LIMITS.minWinnerSeconds, POLL_WIDGET_LIMITS.maxWinnerSeconds);
const goalAmount = z.number().min(0).max(1_000_000_000);
const on = z.boolean();

/** The live value every themed type has. */
const look = { look: z.enum(OVERLAY_THEME_IDS).optional() };
/** The settings every card has. Null is "not set" for these, as the player reads them. */
const card = { label: cardLabel.nullish(), align: align.nullish() };

const LATEST = {
  oneOfAKind: true,
  onePerLayout: false,
  addedAtHome: false,
  themed: true,
  settings: z.object(card),
  live: z.object({ ...look, name: z.string().optional(), amount: z.string().optional() }),
} as const;

export const WIDGET_TYPES = {
  "animation-stage": {
    name: "Alerts",
    onePerLayout: false,
    oneOfAKind: true,
    addedAtHome: false,
    themed: true,
    settings: z.object({
      lane: z.enum(ANIMATION_LANES).nullish(),
      nameTag: on.nullish(),
      durationMs: wholeIn(ALERT_WIDGET_LIMITS.minDurationMs, ALERT_WIDGET_LIMITS.maxDurationMs).nullish(),
      entrance: z.enum(ALERT_ENTRANCES).nullish(),
    }),
    live: z.object({
      ...look,
      /** Decision 72: the looks alerts have now, the ones most have first, for the page to make ready before an alert needs one. */
      cardLooks: z
        .array(lookFrameSchema.omit({ measure: true, trial: true }))
        .max(LOOK_LIMITS.alerts.ready)
        .optional(),
      /** The same for the look a sound's small alert has now (O-30). */
      soundLook: lookFrameSchema.omit({ measure: true, trial: true }).optional(),
      /** A theme of the streamer's own: its Alerts part (OWN_CARD_PROP). */
      ownCard: z
        .object({ text: z.string(), accent: z.string(), font: z.enum(OWN_THEME_FONTS), size: z.number().int(), ownFont: playerOwnLookSchema.shape.font })
        .optional(),
    }),
  },
  "text-label": {
    name: "Text",
    onePerLayout: false,
    oneOfAKind: false,
    addedAtHome: false,
    themed: true,
    settings: z.object({
      ...card,
      text: z.string().max(1000).nullish(),
      size: z.number().min(4).max(1000).nullish(),
      color: z
        .string()
        .max(64)
        .regex(/^(#[0-9a-f]{3,8}|[a-z]+|(rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\))$/i)
        .nullish(),
      card: on.nullish(),
    }),
    /** The words with {top_cheerer}, {next_stream} and the like filled in. */
    live: z.object({ ...look, text: z.string().optional(), label: z.string().optional() }),
  },
  image: {
    name: "Image",
    onePerLayout: false,
    oneOfAKind: false,
    addedAtHome: false,
    themed: true,
    settings: z.object({ ...card, asset: z.union([z.literal(""), assetIdSchema]).nullish(), frame: on.nullish() }),
    live: z.object(look),
  },
  countdown: {
    name: "Countdown",
    onePerLayout: false,
    oneOfAKind: false,
    addedAtHome: false,
    themed: true,
    // The end is saved, so a countdown carries on after ShowSteward starts again, and its beginning, for how much is left.
    settings: z.object({ ...card, endsAt: anyTime.nullish(), startedAt: anyTime.nullish(), doneText: cardLabel.nullish(), fontSize: bigSize.nullish() }),
    live: z.object(look),
  },
  counter: {
    name: "Counter",
    onePerLayout: false,
    oneOfAKind: false,
    addedAtHome: false,
    themed: true,
    settings: z.object({
      /** The counter's id. */
      counter: z.string().optional(),
      align: align.optional(),
      valign: z.enum(["top", "middle", "bottom"]).optional(),
      textAlign: align.optional(),
      fontSize: bigSize.optional(),
    }),
    live: z.object({
      ...look,
      label: z.string().max(COUNTERS_LIMITS.label).optional(),
      value: wholeIn(COUNTERS_LIMITS.minValue, COUNTERS_LIMITS.maxValue).optional(),
    }),
  },
  goal: {
    name: "Goal bar",
    onePerLayout: false,
    oneOfAKind: false,
    addedAtHome: false,
    themed: true,
    // What each means: goal-bar.ts, and the Core's stream-info/goals.ts and donations/charity-goals.ts.
    settings: z.object({
      ...card,
      current: goalAmount.optional(),
      target: goalAmount.gt(0).optional(),
      currency: z
        .string()
        .regex(/^([A-Z]{3})?$/)
        .optional(),
      unit: z.string().max(20).optional(),
      reachedLabel: z.string().max(40).optional(),
      noTarget: on.optional(),
      counts: z.enum(GOAL_COUNTS).optional(),
      counter: z.string().optional(),
      whenReached: z.enum(GOAL_WHEN_REACHED).optional(),
      follows: z.enum(["own", "twitch", "charity"]).optional(),
      pick: z.enum(GOAL_BAR_PICKS).optional(),
      service: z.enum(CHARITY_PROVIDERS).optional(),
      nameFrom: z.enum(["own", "twitch"]).optional(),
      whenNone: z.enum(["hide", "keep"]).optional(),
    }),
    /** What the bar shows: its own, or Twitch's goal's or a charity campaign's. */
    live: z.object({
      ...look,
      label: z.string().optional(),
      current: z.number().optional(),
      target: z.number().optional(),
      currency: z.string().optional(),
      unit: z.string().optional(),
      reachedLabel: z.string().optional(),
      noTarget: on.optional(),
      hidden: on.optional(),
    }),
  },
  "latest-follower": { ...LATEST, name: "Latest follower" },
  "latest-donation": { ...LATEST, name: "Latest donation" },
  "event-list": {
    name: "Event list",
    onePerLayout: false,
    oneOfAKind: true,
    addedAtHome: false,
    themed: true,
    settings: z.object({
      title: z.string().max(EVENT_LIST_LIMITS.title).nullish(),
      count: wholeIn(EVENT_LIST_LIMITS.minShown, EVENT_LIST_LIMITS.maxShown).optional(),
      newest: z.enum(["top", "bottom"]).optional(),
      amounts: on.optional(),
      kinds: z.array(eventListKindSchema).nullish(),
      startEmpty: on.optional(),
      fontSize: wholeIn(12, 96).optional(),
    }),
    live: z.object({
      ...look,
      events: z
        .array(eventListItemSchema.omit({ at: true }))
        .max(EVENT_LIST_LIMITS.kept)
        .optional(),
    }),
  },
  "stream-tops": {
    name: "Top of the stream",
    onePerLayout: false,
    oneOfAKind: true,
    addedAtHome: false,
    themed: true,
    settings: z.object({
      rows: z
        .array(z.object({ kind: streamTopKindSchema, label: z.string().max(STREAM_TOP_LIMITS.label).nullish() }))
        .max(STREAM_TOP_LIMITS.rows)
        .refine((rows) => new Set(rows.map((r) => r.kind)).size === rows.length)
        .optional(),
      title: z.string().max(STREAM_TOP_LIMITS.title).nullish(),
      emptyText: z.string().max(STREAM_TOP_LIMITS.emptyText).nullish(),
      emptyRows: z.enum(["show", "hide"]).optional(),
      amounts: on.optional(),
    }),
    live: z.object({ ...look, leaders: streamTopLeadersSchema.optional() }),
  },
  "emote-wall": {
    name: "Emote wall",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: false,
    themed: true,
    settings: z.object({
      on: on.optional(),
      max: wholeIn(EMOTE_WALL_LIMITS.minOnScreen, EMOTE_WALL_LIMITS.maxOnScreen).optional(),
      perMessage: wholeIn(EMOTE_WALL_LIMITS.minPerMessage, EMOTE_WALL_LIMITS.maxPerMessage).optional(),
      speed: z.enum(EMOTE_WALL_SPEEDS).optional(),
      size: wholeIn(EMOTE_WALL_LIMITS.minSize, EMOTE_WALL_LIMITS.maxSize).optional(),
      emoji: on.optional(),
      combo: on.optional(),
      comboAt: wholeIn(EMOTE_WALL_LIMITS.minComboAt, EMOTE_WALL_LIMITS.maxComboAt).optional(),
      comboLabel: on.optional(),
    }),
    /** The chat boxes' Hidden names: their emotes are left out too. */
    live: z.object({ ...look, hiddenNames: z.array(z.string().max(64)).max(200).optional() }),
  },
  chat: {
    name: "Chat",
    onePerLayout: false,
    oneOfAKind: true,
    addedAtHome: false,
    themed: true,
    settings: z.object({
      maxLines: wholeIn(1, 50).optional(),
      /** 0: they stay. */
      fadeAfterSeconds: z.union([z.literal(0), wholeIn(3, 3600)]).optional(),
      fontSize: wholeIn(12, 96).optional(),
      align: align.optional(),
      surface: z.enum(["dark", "light"]).nullish(),
      hideCommands: on.optional(),
      hiddenNames: z.array(z.string().max(64)).max(50).optional(),
      /** The names kept while hiding them is switched off (the Studio only). */
      hiddenNamesOff: z.array(z.unknown()).optional(),
      showBadges: on.optional(),
      showEmotes: on.optional(),
      newest: z.enum(["bottom", "top"]).optional(),
      nameColours: nameColours.optional(),
    }),
    // Its lines come as events.
    live: z.object(look),
  },
  "chat-highlight": {
    name: "Chat highlight",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: false,
    themed: true,
    settings: z.object({
      autoHide: on.optional(),
      autoHideSeconds: wholeIn(CHAT_HIGHLIGHT_LIMITS.minHideSeconds, CHAT_HIGHLIGHT_LIMITS.maxHideSeconds).optional(),
      showBadges: on.optional(),
      showEmotes: on.optional(),
      nameColours: nameColours.optional(),
      fontSize: wholeIn(CHAT_HIGHLIGHT_LIMITS.minFontSize, CHAT_HIGHLIGHT_LIMITS.maxFontSize).optional(),
    }),
    live: z.object({ ...look, message: chatHighlightMessageSchema.optional() }),
  },
  // Decision record 40: shown only while one runs on Twitch (O-17, O-18, O-19).
  poll: {
    name: "Poll",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: true,
    themed: true,
    settings: z.object({
      label: z.string().max(POLL_WIDGET_LIMITS.label).optional(),
      share: z.enum(["percent", "votes", "both"]).optional(),
      showTimeLeft: on.optional(),
      showTotal: on.optional(),
      winnerSeconds: winnerSeconds.optional(),
      twitchToo: on.optional(),
      textSize: percent.optional(),
    }),
    live: z.object({ ...look, poll: pollOnStreamSchema.optional() }),
  },
  prediction: {
    name: "Prediction",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: true,
    themed: true,
    settings: z.object({
      label: z.string().max(POLL_WIDGET_LIMITS.label).optional(),
      showPoints: on.optional(),
      showPeople: on.optional(),
      colours: z.enum(["theme", "twitch"]).optional(),
      showLockTime: on.optional(),
      winnerSeconds: winnerSeconds.optional(),
      whenCancelled: z.enum(["say", "hide"]).optional(),
      textSize: percent.optional(),
    }),
    live: z.object({ ...look, prediction: predictionOnStreamSchema.optional() }),
  },
  "hype-train": {
    name: "Hype train bar",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: true,
    themed: true,
    settings: z.object({
      showTimeLeft: on.optional(),
      under: z.enum(["tops", "progress", "nothing"]).optional(),
      sayShared: on.optional(),
      labelSpecial: on.optional(),
      textSize: percent.optional(),
    }),
    live: z.object({ ...look, train: hypeTrainOnStreamSchema.optional() }),
  },
  // O-31 (decision record 66): one place for a sound's video, which comes as an event.
  sounds: {
    name: "Sounds",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: true,
    themed: true,
    settings: z.object({
      fit: soundsWidgetSettingsSchema.shape.fit.nullish(),
      frame: soundsWidgetSettingsSchema.shape.frame.nullish(),
      caption: soundsWidgetSettingsSchema.shape.caption.nullish(),
    }),
    live: z.object(look),
  },
  // O-32 (decision 68): one giveaway runs at a time, and carries on when the layout changes.
  "giveaway-card": {
    name: "Giveaway card",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: true,
    themed: true,
    settings: z.object({
      title: giveawayCardSettingsSchema.shape.title.nullish(),
      names: giveawayCardSettingsSchema.shape.names.nullish(),
      showWho: giveawayCardSettingsSchema.shape.showWho.nullish(),
      showClaim: giveawayCardSettingsSchema.shape.showClaim.nullish(),
      winnerSeconds: giveawayCardSettingsSchema.shape.winnerSeconds.nullish(),
    }),
    /** GIVEAWAY_CARD_PROP. */
    live: z.object({ ...look, giveaway: giveawayOnStreamSchema.optional() }),
  },
  // O-04. It draws in the theme picked for its card (S-M11), so it has a theme of its own rather than the overlay's look.
  "now-playing": {
    name: "Now playing",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: true,
    themed: false,
    settings: z.object({
      textSize: wholeIn(NOW_PLAYING_WIDGET_LIMITS.minTextSize, NOW_PLAYING_WIDGET_LIMITS.maxTextSize).nullish(),
      look: z.enum(OVERLAY_THEME_IDS).nullish(),
    }),
    /** `at`: the preview's alone. */
    live: z.object({ playing: nowPlayingOnStreamSchema.optional(), theme: playerThemeSchema.optional(), at: nowPlayingAtSchema.optional() }),
  },
  // O-24 (decision record 56): from the Twitch schedule.
  "next-stream": {
    name: "Next stream",
    onePerLayout: false,
    oneOfAKind: true,
    addedAtHome: false,
    themed: true,
    settings: z.object({ ...card, streamTitle: on.optional(), category: on.optional(), timeZone: on.optional(), fontSize: bigSize.optional() }),
    live: z.object({ ...look, next: nextStreamOnStreamSchema.nullable().optional() }),
  },
  // O-26 (decision record 58): this stream's people, and the next stream for the last card.
  "end-credits": {
    name: "End credits",
    onePerLayout: false,
    oneOfAKind: true,
    addedAtHome: false,
    themed: true,
    settings: z.object({
      // Groups it doesn't know are passed over one by one (endCreditsSettings), so only something that is no list is wrong.
      order: z.array(z.unknown()).optional(),
      groups: z.array(z.unknown()).optional(),
      firstLine: z.string().max(END_CREDITS_TEXT_LIMITS.firstLine).optional(),
      lastCard: z.string().max(END_CREDITS_TEXT_LIMITS.lastCard).optional(),
      speed: z.literal(END_CREDITS_SPEEDS).optional(),
      loop: on.optional(),
    }),
    /** `run` and `from`: the preview's alone (the widget's own file). */
    live: z.object({
      ...look,
      credits: endCreditsOnStreamSchema.optional(),
      next: nextStreamOnStreamSchema.nullable().optional(),
      run: z.number().optional(),
      from: z.number().optional(),
    }),
  },
  // O-25 (decision record 58): the same wheel in every layout, so a spin carries on when the layout changes. The wheels themselves are S-44's.
  wheel: {
    name: "Wheel",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: false,
    themed: true,
    settings: z.object({}),
    live: z.object({ ...look, spin: wheelOnStreamSchema.nullable().optional() }),
  },
  // O-28 (decision record 60): two heists never run at once.
  "heist-card": {
    name: "Heist card",
    onePerLayout: true,
    oneOfAKind: true,
    addedAtHome: true,
    themed: true,
    settings: z.object({
      title: heistCardSettingsSchema.shape.title.nullish(),
      showNames: heistCardSettingsSchema.shape.showNames.nullish(),
      namesAtMost: heistCardSettingsSchema.shape.namesAtMost.nullish(),
      showAmounts: heistCardSettingsSchema.shape.showAmounts.nullish(),
      joinText: heistCardSettingsSchema.shape.joinText.nullish(),
      resultSeconds: heistCardSettingsSchema.shape.resultSeconds.nullish(),
    }),
    /** HEIST_CARD_PROP. */
    live: z.object({ ...look, heist: heistOnStreamSchema.optional() }),
  },
  // O-29. Not one of a kind: "With a second currency, add a second leaderboard" (S-O26).
  leaderboard: {
    name: "Leaderboard",
    onePerLayout: false,
    oneOfAKind: false,
    addedAtHome: true,
    themed: true,
    settings: z.object({
      currency: leaderboardSettingsSchema.shape.currency.optional(),
      howMany: leaderboardSettingsSchema.shape.howMany.nullish(),
      title: leaderboardSettingsSchema.shape.title.optional(),
      showAmounts: leaderboardSettingsSchema.shape.showAmounts.nullish(),
      leaveOutMods: leaderboardSettingsSchema.shape.leaveOutMods.nullish(),
      lightUpMoves: leaderboardSettingsSchema.shape.lightUpMoves.nullish(),
    }),
    /** LEADERBOARD_PROP. */
    live: z.object({ ...look, board: leaderboardOnStreamSchema.nullable().optional() }),
  },
} satisfies Readonly<Record<WidgetType, WidgetTypeFacts>>;

/** What the Core may add to a widget of this type as it publishes. */
export type WidgetLive<T extends WidgetType> = z.output<(typeof WIDGET_TYPES)[T]["live"]>;

export const isWidgetType = (type: string): type is WidgetType => Object.hasOwn(WIDGET_TYPES, type);

/** The type's facts; null for one this ShowSteward doesn't know. */
export const widgetTypeOf = (type: string): WidgetTypeFacts | null => (isWidgetType(type) ? WIDGET_TYPES[type] : null);

type Props = Readonly<Record<string, unknown>>;

/**
 * The widget's own settings: `props` without what the Core fills in, which is never saved from a screen. A name
 * that is a setting as well as a live value (a goal's target) is the streamer's.
 */
export function ownProps(type: string, props: Props): Record<string, unknown> {
  const facts = widgetTypeOf(type);
  if (!facts) return { ...props };
  return Object.fromEntries(Object.entries(props).filter(([key]) => !Object.hasOwn(facts.live.shape, key) || Object.hasOwn(facts.settings.shape, key)));
}

/** The settings in `props` that this type can't use, by name. A setting it doesn't know is no fault: it does nothing. */
export function unfitSettings(type: string, props: Props): string[] {
  const shape = widgetTypeOf(type)?.settings.shape ?? {};
  return Object.entries(props).flatMap(([key, value]) => (Object.hasOwn(shape, key) && !z.safeParse(shape[key], value).success ? [key] : []));
}

/** The state with `live` values for each widget of one type; null leaves a widget as it is. The same state when there are none. */
export function withLive<T extends WidgetType>(state: PlayerState, type: T, live: (widget: PlayerStateWidget) => WidgetLive<T> | null): PlayerState {
  let changed = false;
  const widgets = state.layout.widgets.map((w): PlayerStateWidget => {
    if (w.type !== type) return w;
    // A live value saved among the settings (an old or hand-edited file) never stands in for the real one.
    const props = ownProps(type, w.props);
    const added = live({ ...w, props });
    if (!added && Object.keys(props).length === Object.keys(w.props).length) return w;
    changed = true;
    return { ...w, props, ...(added ? { live: { ...w.live, ...added } } : {}) };
  });
  return changed ? { ...state, layout: { ...state.layout, widgets } } : state;
}

/** The state with `fill` run over the text widgets whose words or label hold `mark` ("{next_stream}"), on what an earlier fill made of them. */
export function withFilledText(state: PlayerState, mark: string, fill: (text: string) => string): PlayerState {
  return withLive(state, "text-label", (widget) => {
    const { text, label } = drawnProps(widget);
    const has = (t: unknown): t is string => typeof t === "string" && t.includes(mark);
    return has(text) || has(label) ? { ...(has(text) ? { text: fill(text) } : {}), ...(has(label) ? { label: fill(label) } : {}) } : null;
  });
}
