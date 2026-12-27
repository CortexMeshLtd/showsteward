/**
 * Wording for the dashboard's panic button and its bar (mock-ups D-36 to D-39, decision record 45).
 * The Core words each step (`panic.state`); this joins them into the bar's head, the line of what
 * was done, and the rows for what wasn't. Pure.
 */
import { panicCounts, type PanicFix, type PanicProblem, type PanicState, type PanicStepKind, type PanicStepState } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { timeOfDay } from "../clock.js";

/** The steps stay open this long after the last one lands, then fold away (D-37). */
export const PANIC_FOLD_MS = 4_000;
export const HOLD_TIP = "Hold for a second to set it off";

// ---------------------------------------------------------------- the button

export interface PanicButtonLook {
  state: "ready" | "busy" | "on";
  text: string;
  name: string;
  title: string;
}

export function panicButtonLook(state: PanicState): PanicButtonLook {
  if (state.phase === "running")
    return { state: "busy", text: "Making it safe…", name: "Making the stream safe", title: "The steps are running. The bar under this shows each one." };
  if (state.phase === "on") return { state: "on", text: "Panic on", name: "Panic is on. Show the details.", title: "Panic is on. Click to see what it did." };
  const hold = state.settings.press === "hold";
  return {
    state: "ready",
    text: "Panic",
    name: hold ? "Panic button. Hold for 1 second to make the stream safe." : "Panic button. Press to make the stream safe.",
    title: `Panic button: ${hold ? "hold for 1 second" : "click to set it off"}. ${whatItDoes(state)} Undo puts it all back.`,
  };
}

const DOES: Readonly<Partial<Record<PanicStepKind, string>>> = {
  "stop-alerts": "stops alerts",
  "hide-overlay": "hides the overlay",
  "mute-source": "mutes a source",
  filter: "turns on a filter",
  "pause-timers": "pauses timed messages",
  "chat-message": "posts a message",
};
const CALMS: readonly PanicStepKind[] = ["followers-only", "shield-mode", "emotes-only", "subs-only"];

/** "Stops alerts, hides the overlay, mutes the music, switches to Be right back and calms chat.": the steps that are on. */
function whatItDoes({ settings }: PanicState): string {
  const does: string[] = [];
  for (const step of settings.steps) {
    if (!step.on) continue;
    const words =
      step.kind === "music"
        ? `${step.how === "pause" ? "pauses" : "mutes"} the music`
        : step.kind === "scene"
          ? `switches to ${step.scene ?? "Be right back"}`
          : CALMS.includes(step.kind)
            ? "calms chat"
            : (DOES[step.kind] ?? "");
    if (words && !does.includes(words)) does.push(words);
  }
  return does.length === 0 ? "None of its steps are switched on." : `${upper(listed(does))}.`;
}

// ---------------------------------------------------------------- the bar

export interface PanicHead {
  title: string;
  sub: string;
  tone: "on" | "undone" | "part";
  icon: IconName;
}

/** The bar's first line. `details`: they are open, so it says how long panic has been on instead of counting the steps. */
export function panicHead(state: PanicState, now: number, details = false): PanicHead {
  const { total, done, failed, putBack, notPutBack } = panicCounts(state);
  const at = state.since === null ? "" : timeOfDay(state.since);
  if (state.phase === "running") return { title: "Making the stream safe…", sub: `${done} of ${total} done`, tone: "on", icon: "siren" };
  if (state.phase === "undoing") return { title: "Putting it back…", sub: "", tone: "on", icon: "siren" };
  if (state.phase === "undone") {
    if (notPutBack > 0)
      return {
        title: `Undone, except ${steps(notPutBack)}`,
        sub: `· ${putBack} of ${putBack + notPutBack} put back`,
        tone: "part",
        icon: "alert",
      };
    return { title: `Undone at ${timeOfDay(state.endedAt ?? now)}.`, sub: `Back as it was at ${at}.`, tone: "undone", icon: "check" };
  }
  if (failed > 0)
    return {
      title: `Panic on, but ${steps(failed)} ${failed === 1 ? "wasn't" : "weren't"} done`,
      sub: `· ${done} of ${total} done`,
      tone: "on",
      icon: "siren",
    };
  const sees = state.scene === null ? "" : ` · viewers see "${state.scene}"`;
  return {
    title: `Panic on since ${at}`,
    sub: details ? `· ${howLong(now - (state.since ?? now))}` : `· ${allDone(total)}${sees}`,
    tone: "on",
    icon: "siren",
  };
}

/** Compact mode's line: "Since 21:04 · all 6 done". */
export function compactPanicHead(state: PanicState, now: number): PanicHead {
  const head = panicHead(state, now);
  if (state.phase !== "on") return head;
  const { total, done, failed } = panicCounts(state);
  return {
    ...head,
    title: `Since ${state.since === null ? "" : timeOfDay(state.since)}`,
    sub: failed > 0 ? `· ${done} of ${total} done` : `· all ${total} done`,
  };
}

const steps = (n: number): string => `${n} ${n === 1 ? "step" : "steps"}`;
const allDone = (total: number): string => (total === 0 ? "none of its steps are switched on" : total === 1 ? "its step is done" : `all ${total} steps done`);

function howLong(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"}${minutes % 60 === 0 ? "" : ` ${minutes % 60} min`}`;
}

// ---------------------------------------------------------------- the steps

export interface PanicStepLine {
  id: string;
  look: "wait" | "run" | "done" | "back" | "same" | "fail";
  text: string;
}

/** D-37's list, one line for each step, while they run and for a few seconds after; and while Undo puts them back. */
export function panicStepLines(state: PanicState): PanicStepLine[] {
  return state.steps.map((s) => {
    if (s.undo === "running") return { id: s.id, look: "run", text: s.putsBack };
    if (s.undo === "done") return { id: s.id, look: "back", text: s.undone ?? s.text };
    if (s.undo === "left") return { id: s.id, look: "same", text: s.undone ?? s.text };
    if (s.undo === "failed" || s.status === "failed") return { id: s.id, look: "fail", text: `${notDoneName(s)}: not done` };
    const look = ({ waiting: "wait", running: "run", done: "done", same: "same" } as const)[s.status];
    return { id: s.id, look, text: s.text };
  });
}

/** One row for what wasn't done, or couldn't be put back: steps stopped by the same thing share it (D-39). */
export interface PanicFailedRow {
  /** The steps Try again tries. */
  ids: string[];
  title: string;
  reason: string;
  fix: PanicFix;
  feature: PanicProblem["feature"];
}

export function panicFailedRows(state: PanicState): PanicFailedRow[] {
  const rows: (PanicFailedRow & { names: string[]; key: string })[] = [];
  for (const s of state.steps) {
    const undo = s.undo === "failed";
    if (!s.problem || !(undo || (s.status === "failed" && state.phase !== "undone"))) continue;
    const key = JSON.stringify([undo, s.problem]);
    const row = rows.find((r) => r.key === key);
    const name = notDoneName(s);
    if (row) {
      row.ids.push(s.id);
      row.names.push(name);
    } else rows.push({ key, ids: [s.id], names: [name], title: "", reason: s.problem.reason, fix: s.problem.fix, feature: s.problem.feature });
  }
  return rows.map(({ ids, names, reason, fix, feature }) => ({
    ids,
    title: `${listed(names.map((name, i) => (i === 0 ? name : lower(name))))}: not done`,
    reason,
    fix,
    feature,
  }));
}

/** What a step not done, or not put back, is called: "Shield mode", 'Switch to "Be right back"', 'Back to "Gameplay"'. */
function notDoneName(s: PanicStepState): string {
  if (s.undo === "failed") {
    if (s.kind === "scene") return s.putsBack;
    if (s.kind === "music") return s.putsBack.startsWith("Back to ") ? `Music b${s.putsBack.slice(1)}` : "Music on again";
    return `Putting back ${lower(NAMES[s.kind] ?? s.title)}`;
  }
  return s.kind === "shield-mode" ? "Shield mode" : s.title;
}

const NAMES: Readonly<Partial<Record<PanicStepKind, string>>> = {
  "stop-alerts": "Alerts and effects",
  "hide-overlay": "The overlay",
  "shield-mode": "Shield mode",
};

/** The row above what wasn't done: "Alerts stopped, overlay hidden, music muted, switched to "Be right back"". Null when nothing was. */
export function panicDoneLine(state: PanicState): string | null {
  const undone = state.phase === "undone";
  const done = state.steps.filter((s) => (undone ? s.undo === "done" : (s.status === "done" || s.status === "same") && s.undo !== "failed"));
  const parts: { text: string; mode: string | null }[] = done.map((s) => {
    const text = shortText(undone ? (s.undone ?? s.text) : s.text, s.kind);
    return { text, mode: CALMS.includes(s.kind) ? (/ (on|off)$/.exec(text)?.[0] ?? null) : null };
  });
  // "followers-only chat on", "shield mode on" -> "followers-only chat and shield mode on".
  const joined: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const first = parts[i]!;
    const names = [first.text];
    while (first.mode !== null && s(i + 1) === first.mode) names.push(parts[++i]!.text);
    joined.push(names.length === 1 ? first.text : `${listed(names.map((t, n) => (n === 0 ? t : lower(t)).slice(0, -first.mode!.length)))}${first.mode}`);
  }
  return joined.length === 0 ? null : joined.map((t, i) => (i === 0 ? t : lower(t))).join(", ");

  function s(i: number): string | null | undefined {
    return parts[i]?.mode;
  }
}

const shortText = (text: string, kind: PanicStepKind): string => {
  const short = text.split(";")[0]!.replace(/ again$/, "");
  return kind === "stop-alerts" && short === "Alerts and effects stopped" ? "Alerts stopped" : short;
};

/** D-38's "After Undo": a line for alerts, one for the overlay and music, then one for each of the rest. */
export function panicUndoneLines(state: PanicState): PanicStepLine[] {
  const lines: PanicStepLine[] = [];
  let own: PanicStepLine | null = null;
  for (const s of state.steps) {
    const text = s.undone;
    if (text === null || s.undo === "failed") continue;
    if (s.undo === "left") {
      lines.push({ id: s.id, look: "same", text });
      continue;
    }
    if (s.undo !== "done") continue;
    if (s.kind === "hide-overlay" || s.kind === "music") {
      const short = s.kind === "hide-overlay" ? text.replace(/ again$/, "") : text;
      if (own) {
        own.text += `, ${lower(short)}`;
        continue;
      }
      own = { id: s.id, look: "back", text: short };
      lines.push(own);
      continue;
    }
    lines.push({ id: s.id, look: "back", text });
  }
  return lines;
}

/** What a screen reader hears as it happens: each step's result as it lands, then how it ended. */
export function panicSpoken(before: PanicState | null, state: PanicState): string | null {
  if (state.phase === "off") return null;
  if (state.phase === "running") {
    const landed = state.steps.filter((s, i) => s.status !== before?.steps[i]?.status && (s.status === "done" || s.status === "same" || s.status === "failed"));
    if (landed.length === 0) return before?.phase === "running" ? null : "Making the stream safe…";
    return landed.map((s) => (s.status === "failed" ? `${notDoneName(s)}: not done` : s.text)).join(". ");
  }
  if (before?.phase === state.phase) return null;
  const { title, sub } = panicHead(state, state.endedAt ?? state.since ?? 0);
  return [title, sub.replace(/^· /, "")].filter(Boolean).join(" ");
}

// ---------------------------------------------------------------- what else on the dashboard says it was panic

/** "turned on by the panic button at 21:04" (D-38), while shield mode is on because of it; null otherwise. */
export function shieldByPanic(state: PanicState | null): string | null {
  if (!state || state.since === null || state.phase === "off" || state.phase === "undone") return null;
  const step = state.steps.find((s) => s.kind === "shield-mode");
  return step?.status === "done" && step.undo === "none" ? `turned on by the panic button at ${timeOfDay(state.since)}` : null;
}

/** The Music panel's chip (D-38): "Muted by the panic button". */
export function musicByPanic(state: PanicState | null): string | null {
  if (!state || state.phase === "off" || state.phase === "undone") return null;
  const step = state.steps.find((s) => s.kind === "music");
  if (step?.status !== "done" || step.undo !== "none") return null;
  return step.text === "Music paused" ? "Paused by the panic button" : "Muted by the panic button";
}

// ---------------------------------------------------------------- words

const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
/** "a, b and c". */
const listed = (items: readonly string[]): string => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
