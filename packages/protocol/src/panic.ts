/**
 * The panic button (mock-ups D-36 to D-39, S-33, K-06, S-20 and D-26; decision record 45): one
 * press that makes the stream safe, and one Undo that puts back what it changed.
 *
 * - The Core runs the steps (../../core/src/panic) and words every one of them; the dashboard,
 *   compact mode, the Studio and the web deck draw `PanicState` as it comes. One topic,
 *   `panic.state`, so panic looks the same everywhere at once.
 * - `press` here means "set it off". The second it must be held for is measured where it is held: a
 *   window, a deck. The Core only counts a hotkey's two presses, because it is told of each one.
 * - The steps are the streamer's list (S-33): the six approved ones, which can be switched off and
 *   moved but not removed, and up to `PANIC_LIMITS.added` of their own.
 * - What each step found before it changed anything is kept in the Core (settings area "panic-now"),
 *   so Undo works after a restart. It is not in the state: windows need only the words.
 */
import { z } from "zod";
import { twitchFeatureSchema } from "./twitch.js";
import { MAX_FOLLOWER_MINUTES } from "./moderation.js";

export const PANIC_LIMITS = {
  /** Steps the streamer added, besides the six. */
  added: 12,
  /** Steps of an earlier panic still to be put back, that are not among this one's. */
  carried: 18,
  name: 256,
  message: 500,
} as const;

/** How long the button, or a deck's key, is held (decision record 45). */
export const PANIC_HOLD_MS = 1_000;
/** A hotkey's second press must come within this. */
export const PANIC_HOTKEY_MS = 2_000;
/** What one step is given before it is marked not done. */
export const PANIC_STEP_MS = 5_000;
/** "Undone" closes by itself after this, unless something couldn't be put back. */
export const PANIC_UNDONE_MS = 10_000;

// ---------------------------------------------------------------- the steps (S-33)

/** The approved six, in their starting order. Each is in the list once and can't be removed. */
export const PANIC_FIXED_KINDS = ["stop-alerts", "hide-overlay", "music", "scene", "followers-only", "shield-mode"] as const;
/** "Add a step", in the menu's order. */
export const PANIC_ADDED_KINDS = ["mute-source", "filter", "emotes-only", "subs-only", "pause-timers", "chat-message"] as const;
export type PanicFixedKind = (typeof PANIC_FIXED_KINDS)[number];
export type PanicAddedKind = (typeof PANIC_ADDED_KINDS)[number];
export type PanicStepKind = PanicFixedKind | PanicAddedKind;

/** A fixed step's id is its kind; an added one's starts with "x-". */
export const panicStepIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, "not a step id");
const on = z.boolean();
const obsName = z.string().min(1, "Choose one from OBS.").max(PANIC_LIMITS.name);

export const panicStepSchema = z.discriminatedUnion("kind", [
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("stop-alerts"), on }),
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("hide-overlay"), on }),
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("music"), on, how: z.enum(["mute", "pause"]) }),
  /** `scene` null: not chosen yet, so `panicScene` picks the one that looks like "Be right back". */
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("scene"), on, scene: obsName.nullable() }),
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("followers-only"), on, minutes: z.number().int().min(0).max(MAX_FOLLOWER_MINUTES) }),
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("shield-mode"), on }),
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("mute-source"), on, source: obsName }),
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("filter"), on, source: obsName, filter: obsName }),
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("emotes-only"), on }),
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("subs-only"), on }),
  z.strictObject({ id: panicStepIdSchema, kind: z.literal("pause-timers"), on }),
  z.strictObject({
    id: panicStepIdSchema,
    kind: z.literal("chat-message"),
    on,
    text: z.string().trim().min(1, "Write the chat message.").max(PANIC_LIMITS.message),
  }),
]);
export type PanicStep = z.output<typeof panicStepSchema>;

export const isFixedPanicKind = (kind: PanicStepKind): kind is PanicFixedKind => (PANIC_FIXED_KINDS as readonly string[]).includes(kind);

/** The one step nobody can take back: what was said in chat was said. */
export const panicStepUndoable = (kind: PanicStepKind): boolean => kind !== "chat-message";

/** S-33's follow ages: Twitch's own. */
export const PANIC_FOLLOW_AGES: readonly { minutes: number; label: string }[] = [
  { minutes: 0, label: "Any follow age" },
  { minutes: 10, label: "10 minutes" },
  { minutes: 30, label: "30 minutes" },
  { minutes: 1_440, label: "1 day" },
  { minutes: 10_080, label: "1 week" },
  { minutes: 43_200, label: "1 month" },
];

export const PANIC_STARTING_STEPS: readonly PanicStep[] = [
  { id: "stop-alerts", kind: "stop-alerts", on: true },
  { id: "hide-overlay", kind: "hide-overlay", on: true },
  { id: "music", kind: "music", on: true, how: "mute" },
  { id: "scene", kind: "scene", on: true, scene: null },
  { id: "followers-only", kind: "followers-only", on: true, minutes: 0 },
  { id: "shield-mode", kind: "shield-mode", on: true },
];

const BRB = [/^be right back$/i, /\bbe right back\b/i, /\bbrb\b/i];
/**
 * The scene the "Switch scene" step uses: the one chosen, or, until one is, the first of OBS's that
 * is called something like "Be right back". Null: nothing to switch to.
 */
export function panicScene(chosen: string | null, scenes: readonly string[]): string | null {
  if (chosen !== null) return chosen;
  for (const like of BRB) {
    const found = scenes.find((name) => like.test(name));
    if (found !== undefined) return found;
  }
  return null;
}

// ---------------------------------------------------------------- settings (S-33)

export const panicSettingsSchema = z
  .strictObject({
    /** "Show the panic button": the top bar and compact mode only. Hotkeys and decks still work. */
    shown: z.boolean(),
    /** "To set it off": on the dashboard, compact mode and decks. */
    press: z.enum(["hold", "click"]),
    steps: z.array(panicStepSchema).max(PANIC_FIXED_KINDS.length + PANIC_LIMITS.added),
    /** "Alerts, read aloud, effects and chat commands that arrive while panic is on": how "Drop everything held" starts each time. */
    dropHeld: z.boolean(),
    hotkey: z.enum(["twice", "once"]),
  })
  .refine((s) => new Set(s.steps.map((step) => step.id)).size === s.steps.length, "two steps have the same id")
  .refine(
    (s) => PANIC_FIXED_KINDS.every((kind) => s.steps.filter((step) => step.kind === kind).length === 1),
    "each of the six steps is in the list once; switch one off instead of removing it",
  );
export type PanicSettings = z.output<typeof panicSettingsSchema>;

export const PANIC_STARTING_SETTINGS: PanicSettings = {
  shown: true,
  press: "hold",
  steps: PANIC_STARTING_STEPS.map((step) => ({ ...step })),
  dropHeld: false,
  hotkey: "twice",
};

// ---------------------------------------------------------------- the state

/** Where it was set off, or undone, for Activity: "pressed on the dashboard". */
export const PANIC_FROM = ["dashboard", "studio", "hotkey", "deck", "tray"] as const;
export const panicFromSchema = z.enum(PANIC_FROM);
export type PanicFrom = z.output<typeof panicFromSchema>;

/**
 * The one thing to do about a step that wasn't done (D-39). "open-chat": Twitch isn't connected, so
 * do it in Twitch's own chat; it becomes "try-again" by itself once Twitch is back. "allow": Twitch's
 * permission is missing (X-03, `feature`). "choose-scene", "choose-step": put it right on S-33.
 */
export const PANIC_FIXES = ["try-again", "open-chat", "allow", "choose-scene", "choose-step"] as const;
export type PanicFix = (typeof PANIC_FIXES)[number];

export const panicProblemSchema = z.object({
  /** Plain words, ending with a full stop. Steps stopped by the same thing have the same words, so they can be listed together. */
  reason: z.string().max(500),
  fix: z.enum(PANIC_FIXES),
  feature: twitchFeatureSchema.nullable(),
});
export type PanicProblem = z.output<typeof panicProblemSchema>;

const words = z.string().max(400);

export const panicStepStateSchema = z.object({
  id: panicStepIdSchema,
  kind: z.enum([...PANIC_FIXED_KINDS, ...PANIC_ADDED_KINDS]),
  /** waiting: its turn hasn't come. same: it was already like that, so it and Undo leave it alone. failed: not done, `problem` says why. */
  status: z.enum(["waiting", "running", "done", "same", "failed"]),
  /** The step's name: "Mute the music", 'Switch to "Be right back"'. What a step not done is called. */
  title: words,
  /** Its line while the steps run (D-37): "Mute the music", "Muting the music…", "Music muted". A step not done: its name. */
  text: words,
  /** The details' first column (D-38): "Muted the music", and under it "Was at 45 on stream". */
  did: words,
  detail: words.nullable(),
  /** The details' second column: "Back to 45"; "Leaves it on" for one that was already like that. */
  putsBack: words,
  problem: panicProblemSchema.nullable(),
  /** none: not put back yet. left: changed since, or never changed, so it was left alone. failed: `problem` says why. */
  undo: z.enum(["none", "running", "done", "left", "failed"]),
  /** What putting it back did: "Music back to 45", "Shield mode: left off, as PixelWarden turned it off at 21:10". */
  undone: words.nullable(),
  /** "Put back" is offered on its row: it changed something that can be put back and hasn't been. */
  canPutBack: z.boolean(),
});
export type PanicStepState = z.output<typeof panicStepStateSchema>;

const MOST_STEPS = PANIC_FIXED_KINDS.length + PANIC_LIMITS.added + PANIC_LIMITS.carried;

export const panicStateSchema = z.object({
  /** undone: over; the bar says what was put back until it closes (PANIC_UNDONE_MS, or by hand when a step couldn't be). */
  phase: z.enum(["off", "running", "on", "undoing", "undone"]),
  /** When it was set off; null while off. */
  since: z.number().int().nonnegative().nullable(),
  /** When it was undone. */
  endedAt: z.number().int().nonnegative().nullable(),
  from: panicFromSchema.nullable(),
  /** The steps that were on when it was set off, in order, then what a panic before it changed and is still to be put back. Empty while off. */
  steps: z.array(panicStepStateSchema).max(MOST_STEPS),
  /** 'viewers see "Be right back"': the scene it switched to, or that was already on; null when it isn't known to be showing. */
  scene: z.string().max(PANIC_LIMITS.name).nullable(),
  /** "Drop everything held". Nothing is dropped until Undo. */
  dropHeld: z.boolean(),
  /** Alerts, readings and effects held since; null when nothing is being held (the step is off, wasn't done, or was put back). */
  held: z.number().int().nonnegative().nullable(),
  /** Chat commands held since: they run after Undo, or are dropped with the rest (decision record 69). */
  heldCommands: z.number().int().nonnegative(),
  /** A hotkey was pressed once: "Press again for panic" until then. */
  pressAgainUntil: z.number().int().nonnegative().nullable(),
  settings: panicSettingsSchema,
});
export type PanicState = z.output<typeof panicStateSchema>;

/** D-37 and D-39's counts: how many steps there are, how many are done (or were already like that) and how many weren't. */
export function panicCounts(state: { steps: readonly Pick<PanicStepState, "status" | "undo">[] }): {
  total: number;
  done: number;
  failed: number;
  changed: number;
  putBack: number;
  notPutBack: number;
} {
  const is = (...statuses: PanicStepState["status"][]) => state.steps.filter((s) => statuses.includes(s.status)).length;
  const undoable = state.steps.filter((s) => s.undo !== "none" && s.status !== "failed" && s.status !== "same");
  return {
    total: state.steps.length,
    done: is("done", "same"),
    failed: is("failed"),
    changed: is("done"),
    putBack: undoable.filter((s) => s.undo === "done" || s.undo === "left").length,
    notPutBack: undoable.filter((s) => s.undo === "failed").length,
  };
}

/** Everything held for Undo, chat commands with the rest; null when nothing is being held. */
export const panicHeldInAll = ({ held, heldCommands = 0 }: Pick<RemotePanic, "held" | "heldCommands">): number | null =>
  held === null && heldCommands === 0 ? null : (held ?? 0) + heldCommands;

/** It has been set off, so a press does nothing more. While an Undo is on its way, and after it, a press sets it off again. */
export const panicIsSetOff = (state: Pick<PanicState, "phase">): boolean => state.phase === "running" || state.phase === "on";
/** Panic is on, or on its way on or off: the button is red and the bar is showing. */
export const panicIsOn = (state: Pick<PanicState, "phase">): boolean => panicIsSetOff(state) || state.phase === "undoing";

// ---------------------------------------------------------------- what is kept for Undo

/** What a step found before it changed anything, and what it left. Read again by the step that wrote it, and by nothing else. */
export const panicFoundSchema = z.record(z.string().max(32), z.union([z.string().max(1_000), z.number(), z.boolean(), z.null()]));
export type PanicFound = z.output<typeof panicFoundSchema>;

/**
 * The settings area "panic-now": the panic that is on, or one that is over with a step that couldn't
 * be put back; or null. Only on this PC: never part of a set-up file.
 */
export const panicNowSchema = z.object({
  panic: z
    .object({
      phase: z.enum(["running", "on", "undoing", "undone"]),
      since: z.number().int().nonnegative(),
      endedAt: z.number().int().nonnegative().nullable().optional(),
      from: panicFromSchema,
      dropHeld: z.boolean(),
      steps: z
        .array(
          z.object({
            step: panicStepSchema,
            state: panicStepStateSchema,
            found: panicFoundSchema.nullable(),
            /** What an earlier panic found, when its Undo didn't put it back. */
            carried: panicFoundSchema.nullable().optional(),
          }),
        )
        .max(MOST_STEPS),
    })
    .nullable(),
});
export type PanicNow = z.output<typeof panicNowSchema>;

// ---------------------------------------------------------------- calls

export const panicPressParamsSchema = z.object({ from: panicFromSchema });
export const panicStepParamsSchema = z.object({ id: panicStepIdSchema });
export const panicDropHeldParamsSchema = z.object({ on: z.boolean() });

// ---------------------------------------------------------------- on a deck (K-06)

/** What the web deck and the plugins show of it, inside the Remote API's state. */
export const remotePanicSchema = z.object({
  phase: panicStateSchema.shape.phase,
  since: z.number().int().nonnegative().nullable(),
  /** Hold the key for PANIC_HOLD_MS, or one click. */
  press: z.enum(["hold", "click"]),
  scene: z.string().max(PANIC_LIMITS.name).nullable(),
  steps: z.array(panicStepStateSchema.pick({ id: true, kind: true, status: true, title: true, text: true, problem: true, undo: true, undone: true })),
  dropHeld: z.boolean(),
  held: z.number().int().nonnegative().nullable(),
  /** Chat commands held with them. */
  heldCommands: z.number().int().nonnegative().optional(),
});
export type RemotePanic = z.output<typeof remotePanicSchema>;

export function remotePanic(state: PanicState): RemotePanic {
  return {
    phase: state.phase,
    since: state.since,
    press: state.settings.press,
    scene: state.scene,
    steps: state.steps.map(({ id, kind, status, title, text, problem, undo, undone }) => ({ id, kind, status, title, text, problem, undo, undone })),
    dropHeld: state.dropHeld,
    held: state.held,
    heldCommands: state.heldCommands,
  };
}

/** Panic off, as a deck hears it. */
export const REMOTE_PANIC_OFF: RemotePanic = { phase: "off", since: null, press: "hold", scene: null, steps: [], dropHeld: false, held: null };
