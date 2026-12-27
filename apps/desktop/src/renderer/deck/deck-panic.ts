/**
 * The web deck's panic key without React or a page (K-06, decision record 45): the hold that sets it
 * off, what the key says, and the result card's words from the state feed's `panic`. Run alone by
 * deck-panic.unit.test.ts. The Core words each step; the deck only shortens them to fit a phone.
 */
import { PANIC_HOLD_MS, panicCounts, panicHeldInAll, type PanicStepKind, type RemotePanic } from "@showsteward/protocol";

// ---------------------------------------------------------------- the hold

export interface PanicHoldParts {
  now(): number;
  /** Calls back before the next paint; answers how to call that off. */
  nextFrame(then: () => void): () => void;
  /** How full the key is, 0 to 1; null when it isn't held. */
  show(filled01: number | null): void;
  /** Held for long enough: it goes off, once. */
  fire(): void;
  /** Let go too soon. */
  tooSoon(): void;
}

export interface PanicHold {
  /** `by` is the finger, the mouse or the key that is down: only that one can let go. */
  start(by: string): void;
  end(by: string): void;
  /** Anything that isn't letting go: a second finger, the page hidden, the link lost. Nothing is said. */
  cancel(): void;
}

/** The second the key is held for, counted here because the Core only hears that it was (PANIC_HOLD_MS). */
export function createPanicHold(parts: PanicHoldParts): PanicHold {
  let held: { by: string; since: number; stopFrame: () => void } | null = null;
  const stop = (): void => {
    held?.stopFrame();
    held = null;
    parts.show(null);
  };
  /** Moves the fill on, or sets it off. Answers whether it went off. */
  const tick = (): boolean => {
    if (!held) return false;
    const filled = (parts.now() - held.since) / PANIC_HOLD_MS;
    if (filled >= 1) {
      stop();
      parts.fire();
      return true;
    }
    parts.show(filled);
    held.stopFrame();
    held.stopFrame = parts.nextFrame(() => void tick());
    return false;
  };
  return {
    start(by) {
      if (held) return;
      held = { by, since: parts.now(), stopFrame: () => undefined };
      tick();
    },
    end(by) {
      // The second may have passed since the last paint.
      if (held?.by !== by || tick()) return;
      stop();
      parts.tooSoon();
    },
    cancel() {
      if (held) stop();
    },
  };
}

// ---------------------------------------------------------------- the key

export type PanicKeyLook =
  | { kind: "off"; text: string; label: string }
  | { kind: "ready"; press: RemotePanic["press"]; text: string; label: string }
  | { kind: "on"; text: string; undo: boolean };

/** What the pinned key shows. `sent`: what this device has asked for and the feed hasn't shown yet. */
export function panicKeyLook(panic: RemotePanic | null, connected: boolean, sent: "press" | "undo" | null): PanicKeyLook {
  if (!panic) return { kind: "off", text: "Connecting to ShowSteward…", label: "Panic button. Connecting to ShowSteward" };
  if (!connected) return { kind: "off", text: "Can't reach ShowSteward", label: "Panic button. Can't reach ShowSteward" };
  if (sent === "undo" && panic.phase === "on") return { kind: "on", text: "Undoing…", undo: false };
  if (panic.phase === "on") return { kind: "on", text: "Panic on", undo: true };
  if (panic.phase === "running" || sent === "press") return { kind: "on", text: "Making it safe…", undo: false };
  return panic.press === "click"
    ? { kind: "ready", press: "click", text: "Tap for panic", label: "Panic button. Tap to make the stream safe" }
    : { kind: "ready", press: "hold", text: "Hold for panic", label: "Panic button. Hold for 1 second to make the stream safe" };
}

// ---------------------------------------------------------------- the result card

type Step = RemotePanic["steps"][number];

export interface PanicLine {
  id: string;
  mark: "done" | "running" | "waiting" | "failed" | "back";
  text: string;
}

export interface PanicNote {
  title: string;
  text: string;
}

export interface PanicCardWords {
  tone: "on" | "undone";
  title: string;
  line: string | null;
  lines: PanicLine[];
  /** "Drop everything held", and how many are; null when nothing is being held. */
  drop: { on: boolean; held: number } | null;
  /** What wasn't done, or wasn't put back: one for each reason. */
  notes: PanicNote[];
}

/** K-06's short words for a step that is done; null: the Core's own ("Music muted") are short enough. */
const SHORT: Readonly<Record<PanicStepKind, string | null>> = {
  "stop-alerts": "Alerts stopped",
  "hide-overlay": null,
  music: null,
  scene: null,
  "followers-only": "Followers only",
  "shield-mode": "Shield mode on",
  "mute-source": null,
  filter: null,
  "emotes-only": "Emotes only",
  "subs-only": "Subs only",
  "pause-timers": null,
  "chat-message": null,
};

/** The steps a mod can do in Twitch's own chat by turning something on. */
const TURNS_ON: ReadonlySet<PanicStepKind> = new Set(["followers-only", "subs-only", "emotes-only", "shield-mode"]);

const DOING: Readonly<Record<string, string>> = {
  Stop: "Stopping",
  Hide: "Hiding",
  Mute: "Muting",
  Pause: "Pausing",
  Switch: "Switching",
  Turn: "Turning",
  Send: "Sending",
};

/** A step as the start of a sentence: "Muting the music", "Followers-only chat". */
const named = (step: Step): string => (step.kind === "shield-mode" ? "Shield mode" : step.title.replace(/^[A-Z][a-z]+(?= )/, (verb) => DOING[verb] ?? verb));

/** "Followers-only chat and shield mode". */
function listed(steps: readonly Step[]): string {
  const names = steps.map((step, i) => (i === 0 ? named(step) : named(step).replace(/^[A-Z]/, (c) => c.toLowerCase())));
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`;
}

/** Steps stopped by the same thing together. The last note says where to find out more. */
function notesFor(steps: readonly Step[], ending: "done" | "put back"): PanicNote[] {
  const byReason = new Map<string, Step[]>();
  for (const step of steps) {
    const reason = step.problem?.reason ?? "";
    byReason.set(reason, [...(byReason.get(reason) ?? []), step]);
  }
  return [...byReason].map(([reason, group], i) => {
    const inChat = ending === "done" && group.every((step) => step.problem?.fix === "open-chat" && TURNS_ON.has(step.kind));
    const what = group.length === 1 ? "it" : group.length === 2 ? "both" : "them all";
    const why = inChat ? `ShowSteward isn't connected to Twitch. A mod can turn ${what} on in Twitch's chat.` : reason;
    return {
      title: `${listed(group)} ${group.length === 1 ? "wasn't" : "weren't"} ${ending}`,
      text: [why, i === byReason.size - 1 ? "The dashboard has the details." : ""].filter(Boolean).join(" "),
    };
  });
}

function lineFor(step: Step, scene: string | null): PanicLine {
  // Put back one at a time on the dashboard, with panic still on.
  if (step.undo === "done" || step.undo === "left") return { id: step.id, mark: "back", text: step.undone ?? step.title };
  if (step.status === "done" || step.status === "same") {
    // The Core's "Shield mode was already on" says more than the short words do.
    const short = step.status === "same" ? null : step.kind === "scene" ? scene : SHORT[step.kind];
    return { id: step.id, mark: "done", text: short ?? step.text };
  }
  return { id: step.id, mark: step.status, text: step.text };
}

/**
 * The card at the top of every page, while panic is on and for the moment after Undo; null otherwise.
 * `time` words a moment as the rest of the deck does. Not connected, it says that it may have changed.
 */
export function panicCard(panic: RemotePanic | null, connected: boolean, time: (at: number) => string): PanicCardWords | null {
  if (!panic || panic.phase === "off" || (!connected && panic.phase === "undone")) return null;
  const at = panic.since === null ? null : time(panic.since);
  const card: PanicCardWords = { tone: "on", title: at ? `Panic on since ${at}` : "Panic on", line: null, lines: [], drop: null, notes: [] };
  if (!connected) return { ...card, line: "This may have changed. The deck can't reach ShowSteward." };
  const { total, done } = panicCounts(panic);
  const missed = panic.steps.filter((step) => step.status === "failed");
  const lines = panic.steps.map((step) => lineFor(step, panic.scene));
  const held = panicHeldInAll(panic);
  const drop = held === null ? null : { on: panic.dropHeld, held };
  switch (panic.phase) {
    case "running":
      return { ...card, title: "Making the stream safe…", line: `${done} of ${total} done.`, lines, drop };
    case "on": {
      if (missed.length > 0) return { ...card, line: `${done} of ${total} steps done.`, notes: notesFor(missed, "done"), drop };
      const all = total === 0 ? "Every step is switched off in the Studio, so nothing changed." : total === 1 ? "1 step done." : `All ${total} steps done.`;
      return { ...card, line: panic.scene === null ? all : `${all} Viewers see "${panic.scene}".`, lines, drop };
    }
    case "undoing":
      return { ...card, title: "Undoing…", line: "Putting back what the panic button changed." };
    case "undone": {
      const undone: PanicCardWords = { ...card, tone: "undone", title: "Undone." };
      const still = panic.steps.filter((step) => step.undo === "failed");
      if (still.length > 0)
        return { ...undone, title: `Undone, except ${still.length} ${still.length === 1 ? "step" : "steps"}`, notes: notesFor(still, "put back") };
      if (panic.steps.some((step) => step.undo === "left")) return { ...undone, line: "What was changed since was left as it is." };
      return { ...undone, line: at ? `Back as it was at ${at}.` : null };
    }
  }
}

/** The card, read out when it lands. */
export const panicSaid = (card: PanicCardWords): string =>
  [/[.…]$/.test(card.title) ? card.title : `${card.title}.`, card.line, ...card.notes.map((note) => `${note.title}. ${note.text}`)].filter(Boolean).join(" ");
