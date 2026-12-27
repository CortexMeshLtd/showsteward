/** What the raid welcome's parts draw (D-46, S-43), worked out from what the Core sends. */
import { clipTime, type RaidClip, type RaidOffer, type RaidStepView, type RaidWelcomeState } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { dateLocale } from "../language.js";

/** The raid on this line still has its Welcome them button. */
export function offerFor(state: RaidWelcomeState | null, eventId: string | null, now: number): RaidOffer | null {
  if (!state || !eventId) return null;
  return state.offers.find((offer) => offer.eventId === eventId && !offer.welcomed && offer.until > now) ?? null;
}

/** "0:24 · watched 1,204 times · 9 December" (the year too when it isn't this one). */
export function clipMeta(clip: RaidClip, now: number): string {
  const made = new Date(clip.madeAt);
  const thisYear = made.getFullYear() === new Date(now).getFullYear();
  const day = made.toLocaleDateString(dateLocale(), thisYear ? { day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" });
  const watched = clip.views === 1 ? "watched once" : `watched ${clip.views.toLocaleString("en-GB")} times`;
  return `${clipTime(clip.seconds)} · ${watched} · ${day}`;
}

/** A line of "While it happens": its title with the countdown, and the line under it with how far the clip has got. */
export function stepWords(step: RaidStepView, now: number): { title: string; detail: string | null } {
  const title = step.waitUntil !== null ? `${step.title} ${clipTime(Math.ceil(Math.max(0, step.waitUntil - now) / 1000))}` : step.title;
  if (step.playing) {
    const gone = Math.min(step.playing.seconds, Math.max(0, (now - step.playing.startedAt) / 1000));
    return { title, detail: `${clipTime(gone)} of ${clipTime(step.playing.seconds)}` };
  }
  return { title, detail: step.detail };
}

/** D-46: a tick for what was done, a clock for what waits, a warning for what went wrong. */
export function stepLook(step: RaidStepView): { icon: IconName; tone: "ok" | "no" | null; plain: boolean } {
  switch (step.status) {
    case "done":
      return { icon: "check", tone: "ok", plain: true };
    case "waiting":
      return { icon: "clock", tone: "no", plain: false };
    case "failed":
      return { icon: "alert", tone: "no", plain: false };
    case "stopped":
      return { icon: "stop", tone: null, plain: false };
    case "skipped":
      return { icon: "min", tone: null, plain: false };
    case "working":
      return { icon: step.playing ? "play" : "clock", tone: null, plain: false };
  }
}

/** Something on the panel still counts down or plays, so it is drawn again each second. */
export function stepsMoving(steps: readonly RaidStepView[], shoutouts: readonly unknown[] = []): boolean {
  return shoutouts.length > 0 || steps.some((s) => s.waitUntil !== null || s.playing !== null);
}

/** A shoutout of an earlier welcome still waiting its turn: "Kettle_Kat's shoutout goes out in 0:48". */
export function waitingWords(shoutout: RaidWelcomeState["shoutouts"][number], now: number): string {
  return `${shoutout.raider.name}'s shoutout goes out in ${clipTime(Math.ceil(Math.max(0, shoutout.waitUntil - now) / 1000))}`;
}

/** The numbers on S-43: a whole number in range, or why not. */
export function readWhole(text: string, range: { min: number; max: number }, what: string): number | string {
  const trimmed = text.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return `Type a number of ${what}.`;
  const n = Number(trimmed);
  if (n < range.min || n > range.max) return `Choose from ${range.min} to ${range.max.toLocaleString("en-GB")} ${what}.`;
  return n;
}

/** S-43 "Where it plays": the chip. */
export function sourceChip(status: RaidWelcomeState["clips"]["source"]): { text: string; tone: "good" | "warn" | null; icon: IconName } {
  switch (status) {
    case "in-obs":
      return { text: "In OBS", tone: "good", icon: "check" };
    case "missing":
      return { text: "Not in OBS", tone: "warn", icon: "alert" };
    case "not-everywhere":
      return { text: "Not in every scene", tone: "warn", icon: "alert" };
    case "name-taken":
      return { text: "Name taken", tone: "warn", icon: "alert" };
    case "no-obs":
      return { text: "OBS isn't connected", tone: null, icon: "obs" };
    case "unknown":
      return { text: "Looking", tone: null, icon: "clock" };
  }
}
