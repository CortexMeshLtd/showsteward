/**
 * S-18 Taking turns: the words and choices the page shows, from the Core's queue settings and state
 * (`queues.getSettings`, `queues.state`). Pure, so it is tested alone.
 */
import type { IconName } from "@showsteward/ui";
import type { CLOSED_DONATIONS, HeldRelease, QueueSettings, WHEN_OFFLINE, WHEN_WAITED_TOO_LONG } from "@showsteward/protocol";
import { QUEUE_LIMITS, type QueueLane, type QueueLaneState } from "@showsteward/protocol";

/** S-18's lanes, in its order, with the line under each name. */
export const LANE_ROWS: readonly { id: QueueLane; icon: IconName; what: string }[] = [
  { id: "alerts", icon: "bell", what: "Follows, subs, cheers, raids, donations" },
  { id: "effects", icon: "expand", what: "Big command and reward animations" },
  { id: "sounds", icon: "volume", what: "Sound-only commands and rewards" },
  { id: "chat", icon: "chat", what: "Replies and timers ShowSteward sends" },
];

export const MODE_OPTIONS = [
  { mode: "one-at-a-time", label: "One at a time" },
  { mode: "together", label: "Together" },
] as const;

export const CHAT_LANE_NOTE = "Always in order, with a short pause so Twitch doesn't drop any.";

/** "Gap between alerts": half-second steps up to the Core's limit. */
export const GAP_STEP_MS = 500;
export const GAP_MAX_MS = QUEUE_LIMITS.maxGapMs;

/** "2 s", "1.5 s", "No gap". */
export function gapText(ms: number): string {
  if (ms <= 0) return "No gap";
  const seconds = Math.round(ms / 100) / 10;
  return `${String(seconds)} s`;
}

/** The slider's spoken value: "2 seconds", "1 second", "no gap". */
export function gapSpoken(ms: number): string {
  if (ms <= 0) return "no gap";
  const seconds = Math.round(ms / 100) / 10;
  return seconds === 1 ? "1 second" : `${String(seconds)} seconds`;
}

/** "Sounds playing together": 1 to the Core's limit. */
export const SOUNDS_TOGETHER_CHOICES: readonly number[] = Array.from({ length: QUEUE_LIMITS.maxSoundsTogether }, (_, i) => i + 1);

const MINUTE = 60_000;

/** "30 seconds", "1 minute", "5 minutes", "1 hour", "1 minute 30 seconds". */
export function waitLabel(ms: number): string {
  if (ms >= 60 * MINUTE && ms % (60 * MINUTE) === 0) {
    const hours = ms / (60 * MINUTE);
    return hours === 1 ? "1 hour" : `${String(hours)} hours`;
  }
  const minutes = Math.floor(ms / MINUTE);
  const seconds = Math.round((ms % MINUTE) / 1000);
  const parts: string[] = [];
  if (minutes > 0) parts.push(minutes === 1 ? "1 minute" : `${String(minutes)} minutes`);
  if (seconds > 0 || minutes === 0) parts.push(seconds === 1 ? "1 second" : `${String(seconds)} seconds`);
  return parts.join(" ");
}

const WAIT_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60].map((m) => m * MINUTE);

/** "Longest an alert may wait": the usual choices, inside the Core's limits, plus the saved one if it is not among them. */
export function waitChoices(current: number): { ms: number; label: string }[] {
  const steps = WAIT_STEPS.filter((ms) => ms >= QUEUE_LIMITS.minAlertWaitMs && ms <= QUEUE_LIMITS.maxAlertWaitMs);
  if (!steps.includes(current)) steps.push(current);
  return steps.sort((a, b) => a - b).map((ms) => ({ ms, label: waitLabel(ms) }));
}

/** "If one waits too long". */
export const WAITED_TOO_LONG_LABELS: Readonly<Record<(typeof WHEN_WAITED_TOO_LONG)[number], string>> = {
  skip: "Skip it and note it",
  short: "Play a short version",
  play: "Play it anyway",
};

/** "When you go offline". */
export const OFFLINE_CHOICES: readonly { value: (typeof WHEN_OFFLINE)[number]; title: string; text: string }[] = [
  { value: "clear", title: "Clear what's waiting", text: "recommended. Nothing surprises you at the start of the next stream." },
  { value: "keep", title: "Keep it for next time", text: "waiting alerts play when you next go live." },
];

/** "Donations that arrive while ShowSteward is closed". */
export const CLOSED_DONATION_LABELS: Readonly<Record<(typeof CLOSED_DONATIONS)[number], string>> = {
  list: "List them in Activity, no alert",
  "play-when-live": "Play them when I next go live",
};

/** The settings that are on or off. "Lower the music while an alert plays" was one, and is Music settings' now (decision record 50). */
export type QueueSwitch = Exclude<{ [K in keyof QueueSettings]-?: QueueSettings[K] extends boolean ? K : never }[keyof QueueSettings], "duckMusicForAlerts">;

interface QueueSwitchWords {
  part: "timing" | "long";
  title: string;
  text: string;
}
/** Each of them, with the part of the page it is in, in the page's order. A setting without a switch breaks the build: approving had none. */
export const QUEUE_SWITCHES: Readonly<Record<QueueSwitch, QueueSwitchWords>> = {
  approveAlerts: {
    part: "timing",
    title: "Approve each alert",
    text: "Each one waits in Activity on the dashboard until you press Accept or Reject. One left longer than an alert may wait doesn't play. Your tests don't ask.",
  },
  shareScreen: { part: "timing", title: "Alerts and full-screen effects share the screen", text: "When off, an effect waits until the alert has finished." },
  bundleFollows: { part: "long", title: "Bundle a burst of follows", text: "Five or more in ten seconds become one alert." },
};

export const queueSwitches = (part: QueueSwitchWords["part"]): (QueueSwitchWords & { key: QueueSwitch })[] =>
  (Object.keys(QUEUE_SWITCHES) as QueueSwitch[]).map((key) => ({ key, ...QUEUE_SWITCHES[key] })).filter((row) => row.part === part);

/** "Letting held alerts play" (D-28, decision record 36): which button is the main one in the held strip. */
export const HELD_RELEASE_LABELS: Readonly<Record<HeldRelease, string>> = {
  "catch-up": "Catch up in one when 3 or more are held (recommended)",
  "one-by-one": "Play them one by one",
};

/** One lane's "Right now": what is playing, everything waiting in order, and any hold or pause. */
export interface LaneNow {
  playing: string[];
  /** All of them: the page shows as many as fit on the line (waitingThatFit) and counts the rest. */
  waiting: string[];
  /** "Paused", "Held", or null. */
  status: string | null;
  /** False while the lane has not been read, or the background service is gone: never "Nothing waiting". */
  known: boolean;
}

/** How many waiting plays the screen reader's sentence names before "and N more". */
export const WAITING_SPOKEN = 3;

export function laneNow(lane: QueueLaneState | undefined, connected: boolean): LaneNow {
  if (!lane || !connected) return { playing: [], waiting: [], status: null, known: false };
  const label = (item: { label: string; test: boolean; replay?: boolean | undefined }): string =>
    item.test ? `${item.label} (${item.replay ? "replay" : "test"})` : item.label;
  const waiting = [...lane.queued].sort((a, b) => a.position - b.position);
  return {
    playing: lane.running.map(label),
    waiting: waiting.map(label),
    status: lane.held ? "Held" : lane.paused ? "Paused" : null,
    known: true,
  };
}

/** Two or more plays at once in a lane that runs them together: shown side by side, "playing together". */
export const playingTogether = (now: LaneNow, together: boolean): boolean => together && now.playing.length > 1;

/** "+6 waiting": the chip that counts the waiting plays not shown. */
export const waitingMoreText = (hidden: number): string => `+${String(hidden)} waiting`;

/**
 * The lane's "Right now" in words, for a screen reader: "Playing: !hype. Next: Confetti burst."
 * It names the first few waiting whatever fits on the screen.
 */
export function laneNowSpoken(now: LaneNow, together = false): string {
  if (!now.known) return "Not known.";
  const parts: string[] = [];
  if (now.status) parts.push(`${now.status}.`);
  if (now.playing.length) parts.push(`${playingTogether(now, together) ? "Playing together" : "Playing"}: ${now.playing.join(", ")}.`);
  const more = now.waiting.length - WAITING_SPOKEN;
  if (now.waiting.length) parts.push(`Next: ${now.waiting.slice(0, WAITING_SPOKEN).join(", ")}${more > 0 ? `, and ${String(more)} more` : ""}.`);
  if (!now.playing.length && !now.waiting.length) parts.push("Nothing waiting.");
  return parts.join(" ");
}

/**
 * How many waiting chips fit on the lane's one line (UX-061), in pixels as drawn: `fixed` are the
 * widths always shown (status, what plays, the arrow), `waiting` each waiting chip's in order, and
 * `more` the "+N waiting" chip's, which is added whenever some are left out. `gap` sits between
 * any two neighbours. At least none; never more than there are.
 */
export function waitingThatFit({
  room,
  gap,
  fixed,
  waiting,
  more,
}: {
  room: number;
  gap: number;
  fixed: readonly number[];
  waiting: readonly number[];
  more: number;
}): number {
  const line = (widths: readonly number[]): number => widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, widths.length - 1);
  for (let n = waiting.length; n > 0; n--) {
    const shown = [...fixed, ...waiting.slice(0, n), ...(n < waiting.length ? [more] : [])];
    if (line(shown) <= room) return n;
  }
  return 0;
}
