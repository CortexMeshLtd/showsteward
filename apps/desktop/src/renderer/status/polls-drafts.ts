/**
 * The poll and the prediction being written in the dashboard's "Poll and prediction" panel (D-32,
 * D-33), and which of the two it shows. The window keeps one of these above its layout, as it keeps
 * the chat lines (chat/chat-store.ts), so a half-written question is still there after switching
 * between Poll and Prediction, moving or folding the panel, or going to compact mode and back.
 */
import type { PollDraft, PredictionDraft } from "@showsteward/protocol";
import { clockText, POLL_TIMES, PREDICTION_TIMES, readDuration, readWhole } from "./polls-format.js";

/** A length of time: one of the form's buttons, or "Other…" with a typed length. */
export interface TimeDraft {
  /** Null while what is typed is not a length. */
  seconds: number | null;
  other: boolean;
  text: string;
}

export interface PollFormDraft {
  question: string;
  choices: string[];
  time: TimeDraft;
  pointsOn: boolean;
  points: string;
}

export interface PredictionFormDraft {
  question: string;
  outcomes: string[];
  time: TimeDraft;
}

export interface PollsDraftState {
  /** The side picked; null follows what is running. */
  side: "poll" | "prediction" | null;
  /** Null: no form is open. */
  poll: PollFormDraft | null;
  prediction: PredictionFormDraft | null;
}

function timeDraft(seconds: number, times: readonly { seconds: number }[]): TimeDraft {
  const other = !times.some((t) => t.seconds === seconds);
  return { seconds, other, text: other ? clockText(seconds * 1000) : "" };
}

const atLeastTwo = (values: readonly string[]): string[] => (values.length >= 2 ? [...values] : [...values, "", ""].slice(0, 2));

export const pollForm = (d: PollDraft): PollFormDraft => ({
  question: d.question,
  choices: atLeastTwo(d.choices),
  time: timeDraft(d.seconds, POLL_TIMES),
  pointsOn: d.pointsPerVote !== null,
  points: String(d.pointsPerVote ?? 100),
});

export const predictionForm = (d: PredictionDraft): PredictionFormDraft => ({
  question: d.question,
  outcomes: atLeastTwo(d.outcomes),
  time: timeDraft(d.seconds, PREDICTION_TIMES),
});

/** One of the form's buttons pressed, or "Other…" (`seconds` null), which keeps what was typed there. */
export const chooseTime = (time: TimeDraft, seconds: number | null): TimeDraft =>
  seconds === null ? { seconds: readDuration(time.text), other: true, text: time.text } : { seconds, other: false, text: time.text };

export const typeTime = (text: string): TimeDraft => ({ seconds: readDuration(text), other: true, text });

/** Channel points for each extra vote: null when off, "wrong" when what is typed is not a number. */
export const pollPoints = (form: PollFormDraft): number | null | "wrong" => (form.pointsOn ? (readWhole(form.points) ?? "wrong") : null);

export class PollsDrafts {
  private state: PollsDraftState = { side: null, poll: null, prediction: null };
  private readonly listeners = new Set<() => void>();

  get = (): PollsDraftState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(change: Partial<PollsDraftState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  /** Changes to the open form; nothing once it is closed. */
  editPoll = (change: Partial<PollFormDraft>): void => {
    if (this.state.poll) this.set({ poll: { ...this.state.poll, ...change } });
  };
  editPrediction = (change: Partial<PredictionFormDraft>): void => {
    if (this.state.prediction) this.set({ prediction: { ...this.state.prediction, ...change } });
  };
}
