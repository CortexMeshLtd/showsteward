/** What the pre-show check says about itself (D-41), and the changes S-39 makes. Pure, so it is tested alone. */
import {
  PRESHOW_KINDS,
  PRESHOW_LIMITS,
  preshowVerdict,
  type PreshowCheck,
  type PreshowKind,
  type PreshowLine,
  type PreshowReminder,
  type PreshowSettings,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { agoWords, countWords } from "../music/music-format.js";
import { putBack } from "../shell/put-back.js";

export interface CheckLook {
  /** "idle": none made for this show, or so long ago that it no longer counts. */
  kind: "idle" | "running" | "ready" | "look" | "not-ready";
  icon: IconName;
  title: string;
  text: string;
}

const LOOKS_AT = "Looks at OBS, your microphone, Twitch, alerts and music. Takes about 5 seconds.";

/** S-39's "Alerts and overlay" line. `perLayout`: each layout has its own source in OBS (decision 61). */
export const alertsLookText = (perLayout: boolean): string =>
  perLayout
    ? "Each scene in the show has its layout's overlay source, answering; alerts aren't paused or muted"
    : "The overlay is in OBS and answering; alerts aren't paused or muted";

/** Red before amber, each in the check's own order. */
export const problemLines = (lines: readonly PreshowLine[]): PreshowLine[] => [
  ...lines.filter((l) => l.level === "bad"),
  ...lines.filter((l) => l.level === "look"),
];

/** The check there is for this show; null when the last one was for another, or there is none. */
export const checkFor = (check: PreshowCheck | null, showId: string | null): PreshowCheck | null => (check && check.show === showId ? check : null);

/** Everything is switched off, or what is on is nothing the streamer uses. */
export const nothingToCheck = (check: PreshowCheck | null, settings: Pick<PreshowSettings, "looksAt"> | null): boolean =>
  (settings !== null && !Object.values(settings.looksAt).some(Boolean)) || (check?.phase === "done" && check.lines.length === 0);

/** `check`: this show's (checkFor). `settings`: null until the Core has said. */
export function checkLook(check: PreshowCheck | null, settings: Pick<PreshowSettings, "looksAt"> | null, now: number): CheckLook {
  // The microphone can be listened to again on its own, after the check.
  if (check?.lines.some((l) => l.level === "listening"))
    return { kind: "running", icon: "mic", title: "Say something", text: "Listening to your microphone for 5 seconds" };
  if (check?.phase === "running") return { kind: "running", icon: "clock", title: "Checking", text: "It takes about 5 seconds" };
  if (nothingToCheck(check, settings)) return { kind: "idle", icon: "check", title: "Nothing to check", text: "Choose what the check looks at in the Studio." };
  if (!check) return { kind: "idle", icon: "check", title: "Ready to check?", text: LOOKS_AT };
  if (check.stale) return { kind: "idle", icon: "check", title: "Check again?", text: `The last check was ${agoWords(check.at, now)}, and things change.` };
  const checked = `checked ${agoWords(check.at, now)}`;
  const count = (level: PreshowLine["level"]): number => check.lines.filter((l) => l.level === level).length;
  const [bad, look, all] = [count("bad"), count("look"), check.lines.length];
  const verdict = preshowVerdict(check);
  if (verdict === "ready") return { kind: "ready", icon: "check", title: "You are ready", text: `${all} of ${all} fine · ${checked}` };
  const left = [bad > 0 && `${bad} to fix`, look > 0 && `${look} to look at`].filter(Boolean).join(", ");
  return { kind: verdict, icon: "alert", title: verdict === "look" ? "Have a look" : "Not ready yet", text: `${left} · ${checked}` };
}

export function lineIcon({ id, kind, level }: PreshowLine): IconName {
  if (level === "ok") return "check";
  if (level === "waiting") return "clock";
  if (level === "listening") return "mic";
  if (id === "obs-away") return "obs";
  return kind === "microphone" && level === "bad" ? "micoff" : "alert";
}

export const othersFine = (count: number): string => (count === 1 ? "1 other is fine" : `${count} others are fine`);

// ---------------------------------------------------------------- S-39

/** Made to the newest settings, and making it twice changes nothing more (shell/change-queue.ts). */
export type SettingsChange = (settings: PreshowSettings) => PreshowSettings;
const reminders =
  (change: (list: PreshowReminder[]) => PreshowReminder[]): SettingsChange =>
  (s) => ({ ...s, reminders: change(s.reminders) });

export const canAddReminder = (list: readonly PreshowReminder[]): boolean => list.length < PRESHOW_LIMITS.reminders;
export const addReminder = (reminder: PreshowReminder): SettingsChange =>
  reminders((list) => (list.some((r) => r.id === reminder.id) || !canAddReminder(list) ? list : [...list, reminder]));
export const REMINDERS_FULL = `There can be ${PRESHOW_LIMITS.reminders} reminders.`;
/** Undo for `removeReminder`. `order`: the reminders' order when it was taken off (shell/put-back.ts). A full list stays as it is. */
export const putReminderBack = (reminder: PreshowReminder, order: readonly string[]): SettingsChange =>
  reminders((list) => (canAddReminder(list) ? putBack(list, reminder, order) : list));
export const removeReminder = (id: string): SettingsChange => reminders((list) => list.filter((r) => r.id !== id));
export const renameReminder = (id: string, text: string): SettingsChange => reminders((list) => list.map((r) => (r.id === id ? { ...r, text } : r)));
export const moveReminder = (id: string, to: number): SettingsChange =>
  reminders((list) => {
    const moved = list.find((r) => r.id === id);
    if (!moved) return list;
    const rest = list.filter((r) => r.id !== id);
    return [...rest.slice(0, to), moved, ...rest.slice(to)];
  });
export const movedWords = (to: number, count: number): string => `Moved to ${to + 1} of ${count}`;
/** Why a reminder can't be these words; null when it can. */
export function reminderProblem(text: string): string | null {
  const length = text.trim().length;
  if (length === 0) return "Write the reminder, or remove it.";
  return length > PRESHOW_LIMITS.reminder ? `A reminder can be up to ${countWords(PRESHOW_LIMITS.reminder, "letter")}.` : null;
}

/** S-39's list of microphones: the one found in OBS first, as "Mic/Aux (found in OBS)". A chosen one stays listed when OBS no longer has it. */
export function microphoneChoices(chosen: string | null, found: string | null, list: readonly string[]): { value: string; label: string }[] {
  const gone = chosen !== null && !list.includes(chosen) ? [{ value: chosen, label: `${chosen} (not in OBS now)` }] : [];
  return [
    { value: "", label: found === null ? "The one found in OBS" : `${found} (found in OBS)` },
    ...list.filter((name) => name !== found || name === chosen).map((name) => ({ value: name, label: name })),
    ...gone,
  ];
}

// ---------------------------------------------------------------- S-37's card

/** What each kind is called in a sentence, in the check's own order. */
const KIND_WORDS: Readonly<Record<PreshowKind, string>> = {
  obs: "OBS and your scenes",
  microphone: "the microphone",
  "stream-info": "title and category",
  alerts: "alerts and overlay",
  music: "music",
  donations: "donations",
};

/**
 * S-37's Pre-show check card (UX-067): what the check looks at, in one line. "OBS and your scenes, the microphone,
 * title and category, alerts and overlay, music, donations, and 12 reminders."
 */
export function checkSummary(settings: Pick<PreshowSettings, "looksAt" | "reminders">): string {
  const parts: string[] = PRESHOW_KINDS.filter((kind) => settings.looksAt[kind]).map((kind) => KIND_WORDS[kind]);
  const count = settings.reminders.length;
  if (count > 0) parts.push(count === 1 ? "1 reminder" : `${count} reminders`);
  if (parts.length === 0) return "Nothing: everything it can look at is switched off.";
  const text = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)!}`;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
