/**
 * Words for the recording question (D-31, decision record 38). Pure, so they are unit tested. What
 * happened afterwards is worded by the Core and listed in the dashboard's Activity panel (D-19).
 */
import type { ObsRecordingQuestion } from "@showsteward/protocol";
import { stopwatch } from "./obs-format.js";

/** The question's heading, a whole question (UX-112): "Start recording in OBS?" / "Stop recording in OBS?". */
export function questionWhat(question: ObsRecordingQuestion): string {
  return question.start ? "Start recording in OBS?" : "Stop recording in OBS?";
}

/** The line under it: 'Your rule "Going live" asks to.' */
export const questionAsks = (question: ObsRecordingQuestion): string => `Your rule "${question.ruleName}" asks to.`;

/** `It runs when the stream starts. OBS has been recording for 3:12:40. Nothing happens unless you allow it.` */
export function questionWhy(question: ObsRecordingQuestion): string {
  const parts = [`It ${question.ruleWhen}.`];
  if (!question.start && question.recordingForMs !== null) parts.push(`OBS has been recording for ${stopwatch(question.recordingForMs)}.`);
  parts.push("Nothing happens unless you allow it.");
  return parts.join(" ");
}

/** The line under the question: how long it waits, and how many wait behind it. */
export function questionWait(question: ObsRecordingQuestion, more: number, now: number): string {
  const expiresAt = question.expiresAt ?? now;
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const wait =
    left > 0 ? `It waits ${left} more second${left === 1 ? "" : "s"} for your answer. With no answer, it is not done.` : "Out of time: it is not done.";
  return more > 0 ? `${wait} ${more} more ${more === 1 ? "question waits" : "questions wait"} after this one.` : wait;
}

/** The toast after an answer: "Recording started", "Not done: recording wasn't started". */
export function answerToast(question: ObsRecordingQuestion, allow: boolean): string {
  if (allow) return question.start ? "Recording started" : "Recording stopped";
  return question.start ? "Not done: recording wasn't started" : "Not done: recording wasn't stopped";
}
