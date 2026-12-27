/**
 * Words and samples for the Poll, Prediction and Hype train bar widget pages (S-O17, S-O18;
 * decision record 40), shown by widgets-view.tsx for those widgets. Pure, so it is tested alone.
 *
 * The previews draw the mock-ups' samples ("Where do we build next?", "Do we beat the wither first
 * try?", a level 3 train) in the widget's live prop, as the Core would fill it in on stream.
 */
import {
  ALERT_SETS,
  type AlertsList,
  type HypeTrainOnStream,
  type PlayerState,
  type PlayerTheme,
  type PlayerWidget,
  type PollOnStream,
  type PredictionOnStream,
  type TwitchAuthState,
} from "@showsteward/protocol";

export const LIVE_WIDGET_TYPES = ["poll", "prediction", "hype-train"] as const;
export type LiveWidgetType = (typeof LIVE_WIDGET_TYPES)[number];

export const isLiveWidget = (type: string): type is LiveWidgetType => (LIVE_WIDGET_TYPES as readonly string[]).includes(type);

/** The prop the Core fills in on stream for each. */
export const LIVE_PROP: Readonly<Record<LiveWidgetType, "poll" | "prediction" | "train">> = { poll: "poll", prediction: "prediction", "hype-train": "train" };

// ---------------------------------------------------------------- samples (O-17 to O-19)

/** O-17's sample: 126 votes, 1:12 left. */
export function samplePoll(now: number, phase: PollOnStream["phase"] = "live"): PollOnStream {
  return {
    id: "sample-poll",
    question: "Where do we build next?",
    choices: [
      { title: "The nether fortress", votes: 58 },
      { title: "A copper lighthouse", votes: 39 },
      { title: "An underwater dome", votes: 29 },
    ],
    endsAt: now + 72_000,
    phase,
  };
}

/** O-18's sample: 19,300 points, locks in 0:48. */
export function samplePrediction(now: number, phase: PredictionOnStream["phase"] = "open"): PredictionOnStream {
  return {
    id: "sample-prediction",
    question: "Do we beat the wither first try?",
    outcomes: [
      { title: "Yes, first try", points: 12_400, people: 41 },
      { title: "No chance", points: 6_900, people: 27 },
    ],
    locksAt: now + 48_000,
    phase,
    winner: phase === "result" ? 0 : null,
  };
}

/** O-19's sample: level 3, 62% of the way to level 4, 3:42 left. */
export function sampleTrain(now: number): HypeTrainOnStream {
  return {
    id: "sample-train",
    level: 3,
    progress: 1240,
    goal: 2000,
    endsAt: now + 222_000,
    topBits: "tin_can_tom",
    topSubs: "alexplays",
    sharedWith: [],
    kind: "regular",
    levelUpAt: null,
  };
}

/** The live prop a widget's preview gets. */
export function sampleFor(type: LiveWidgetType, now: number): Record<string, unknown> {
  if (type === "poll") return { poll: samplePoll(now) };
  if (type === "prediction") return { prediction: samplePrediction(now) };
  return { train: sampleTrain(now) };
}

/** Each page's small canvas, and where the widget sits on it (as S-O17 and S-O18 draw it). */
const STAGES: Readonly<Record<LiveWidgetType, { canvas: { width: number; height: number }; box: { x: number; y: number; width: number; height: number } }>> = {
  poll: { canvas: { width: 1152, height: 648 }, box: { x: 250, y: 40, width: 652, height: 560 } },
  prediction: { canvas: { width: 1152, height: 648 }, box: { x: 250, y: 40, width: 652, height: 560 } },
  "hype-train": { canvas: { width: 1152, height: 648 }, box: { x: 46, y: 160, width: 1060, height: 320 } },
};

/** The page's preview: just this widget, in the theme, with the sample filled in. */
export function liveWidgetPreviewState(widget: PlayerWidget, theme: PlayerTheme, filled: Record<string, unknown>): PlayerState {
  const type: LiveWidgetType = isLiveWidget(widget.type) ? widget.type : "poll";
  const stage = STAGES[type];
  const { locked: _locked, anchor: _anchor, ...rest } = widget;
  return {
    layout: {
      canvas: stage.canvas,
      widgets: [{ ...rest, ...stage.box, layer: 1, visible: true, live: { ...filled, look: theme.look } }],
    },
    theme,
  };
}

// ---------------------------------------------------------------- words

/** "Test in OBS"'s toast (S-O17, S-O18). */
export const TEST_TOASTS: Readonly<Record<LiveWidgetType, string>> = {
  poll: "A sample poll is showing on your overlay for 20 seconds",
  prediction: "A sample prediction is showing on your overlay for 20 seconds",
  "hype-train": "A sample hype train is running on your overlay for 30 seconds",
};

/** What may stop the widget showing: the permission it needs, and whether the channel can run polls at all. */
export interface LiveWidgetNeeds {
  /**
   * False when the signed-in channel account has not given the permission. With nobody signed in it
   * is true: the page shows its settings so the widget can be set up first (the dashboard's card
   * asks to connect Twitch).
   */
  permission: boolean;
  /** False only when Twitch says the channel is neither an Affiliate nor a Partner. */
  affiliate: boolean;
}

export function liveWidgetNeeds(type: LiveWidgetType, auth: TwitchAuthState | null): LiveWidgetNeeds {
  const b = auth?.broadcaster;
  const signedIn = b?.status === "signed-in";
  const feature = type === "hype-train" ? "alerts" : "polls";
  const permission = !signedIn || b.granted.includes(feature);
  // Only a channel Twitch says is a plain broadcaster gets the Affiliates banner; unknown stays quiet.
  const affiliate = type === "hype-train" || !signedIn || b.broadcasterType === undefined || b.broadcasterType === null || b.broadcasterType !== "";
  return { permission, affiliate };
}

/** S-O18's "Start and end alerts" line: "Both on · Marquee · Hype Train · Whistle". `ownSets` gives the streamer's own sets their names. */
export function hypeAlertSummary(list: AlertsList | null, ownSets: readonly { id: string; name: string }[] = []): string {
  if (!list) return "Not known yet";
  const row = list.alerts.find((a) => a.type === "hype-train");
  if (!row) return "No Hype Train alert. Add it in Alerts.";
  const parts = [row.enabled ? "Both on" : "Off"];
  const set = ALERT_SETS.find((s) => s.id === list.set)?.name ?? ownSets.find((s) => s.id === list.set)?.name ?? null;
  if (set) parts.push(set);
  // A set's animations are named "Marquee · Hype Train"; the set is already said.
  const name = row.animation?.name ?? "No animation";
  parts.push(set && name.startsWith(`${set} · `) ? name.slice(set.length + 3) : name);
  parts.push(row.sound?.name ?? "No sound");
  return parts.join(" · ");
}

/** The text size as the slider shows it: "100%". */
export const percent = (n: number): string => `${n}%`;
