/** The panic button's words, checked against D-36 to D-39 (docs/v2/mockups/dashboard.html). */
import { PANIC_STARTING_SETTINGS, type PanicProblem, type PanicState, type PanicStepKind, type PanicStepState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  musicByPanic,
  panicButtonLook,
  panicDoneLine,
  panicFailedRows,
  panicHead,
  panicSpoken,
  panicStepLines,
  panicUndoneLines,
  shieldByPanic,
} from "./panic-format.js";

const SINCE = new Date(2026, 8, 12, 21, 4).getTime();
const ENDED = new Date(2026, 8, 12, 21, 11).getTime();

const WORDS: Readonly<Partial<Record<PanicStepKind, Partial<PanicStepState>>>> = {
  "stop-alerts": {
    title: "Stop alerts and effects",
    text: "Alerts and effects stopped; new ones held",
    putsBack: "Alerts on",
    undone: "Alerts on; 3 held for you below",
  },
  "hide-overlay": { title: "Hide the overlay", text: "Overlay hidden", putsBack: "Shows it again", undone: "Overlay showing again" },
  music: { title: "Mute the music", text: "Music muted", putsBack: "Back to 45", undone: "Music back to 45" },
  scene: { title: 'Switch to "Be right back"', text: 'Switched to "Be right back"', putsBack: 'Back to "Gameplay"', undone: 'Back on "Gameplay"' },
  "followers-only": { title: "Followers-only chat", text: "Followers-only chat on", putsBack: "Turns it off", undone: "Followers-only chat off again" },
  "shield-mode": { title: "Turn on shield mode", text: "Shield mode on", putsBack: "Turns it off", undone: "Shield mode off again" },
};

const step = (kind: PanicStepKind, over: Partial<PanicStepState> = {}): PanicStepState => {
  const words = WORDS[kind] ?? {};
  return {
    id: kind,
    kind,
    status: "done",
    title: kind,
    text: kind,
    did: kind,
    detail: null,
    putsBack: "",
    problem: null,
    undo: "none",
    canPutBack: false,
    ...words,
    undone: over.undo === "done" ? (words.undone ?? null) : null,
    ...over,
  };
};
const six = (over: Partial<Record<PanicStepKind, Partial<PanicStepState>>> = {}): PanicStepState[] =>
  (Object.keys(WORDS) as PanicStepKind[]).map((kind) => step(kind, over[kind]));
const state = (over: Partial<PanicState> = {}): PanicState => ({
  phase: "on",
  since: SINCE,
  endedAt: null,
  from: "dashboard",
  steps: six(),
  scene: "Be right back",
  dropHeld: false,
  held: 0,
  heldCommands: 0,
  pressAgainUntil: null,
  settings: PANIC_STARTING_SETTINGS,
  ...over,
});
const OFF = state({ phase: "off", since: null, from: null, steps: [], scene: null, held: null });
const problem = (reason: string, fix: PanicProblem["fix"] = "try-again"): Partial<PanicStepState> => ({
  status: "failed",
  problem: { reason, fix, feature: null },
});
const back = (over: Partial<Record<PanicStepKind, Partial<PanicStepState>>> = {}): PanicStepState[] =>
  (Object.keys(WORDS) as PanicStepKind[]).map((kind) => step(kind, { undo: "done", ...over[kind] }));

describe("the button (D-36)", () => {
  it("names only the steps that are on, and how it is pressed", () => {
    const settings = {
      ...PANIC_STARTING_SETTINGS,
      press: "click" as const,
      steps: PANIC_STARTING_SETTINGS.steps.map((s) => ({ ...s, on: s.kind === "hide-overlay" })),
    };
    expect(panicButtonLook({ ...OFF, settings }).title).toBe("Panic button: click to set it off. Hides the overlay. Undo puts it all back.");
  });
});

describe("the bar (D-37, D-38)", () => {
  it("counts the steps while they run, then says for how long", () => {
    const running = state({
      phase: "running",
      steps: six({ scene: { status: "running" }, "followers-only": { status: "running" }, "shield-mode": { status: "waiting" } }),
    });
    expect(panicHead(running, SINCE)).toMatchObject({ title: "Making the stream safe…", sub: "3 of 6 done" });
    expect(panicStepLines(running).map((l) => l.look)).toEqual(["done", "done", "done", "run", "run", "wait"]);
    expect(panicHead(state(), SINCE + 7 * 60_000, true).sub).toBe("· 7 minutes");
    expect(panicHead(state(), SINCE + 130 * 60_000, true).sub).toBe("· 2 hours 10 min");
  });

  it("says it was undone, on one line for the overlay and the music", () => {
    const undone = state({
      phase: "undone",
      endedAt: ENDED,
      steps: back({ "shield-mode": { undo: "left", undone: "Shield mode: left off, as PixelWarden turned it off at 21:10" } }),
    });
    expect(panicHead(undone, ENDED)).toMatchObject({ title: "Undone at 21:11.", sub: "Back as it was at 21:04.", tone: "undone" });
    expect(panicUndoneLines(undone)).toMatchObject([
      { text: "Alerts on; 3 held for you below", look: "back" },
      { text: "Overlay showing, music back to 45", look: "back" },
      { text: 'Back on "Gameplay"', look: "back" },
      { text: "Followers-only chat off again", look: "back" },
      { text: "Shield mode: left off, as PixelWarden turned it off at 21:10", look: "same" },
    ]);
  });
});

describe("a step that can't be done (D-39)", () => {
  it("joins the chat steps that are on, and counts one step in the singular", () => {
    const s = state({ steps: six({ scene: problem("ShowSteward can't reach OBS.") }) });
    expect(panicHead(s, SINCE).title).toBe("Panic on, but 1 step wasn't done");
    expect(panicDoneLine(s)).toBe("Alerts stopped, overlay hidden, music muted, followers-only chat and shield mode on");
    expect(panicFailedRows(s)[0]?.title).toBe('Switch to "Be right back": not done');
  });

  it("doesn't ask again, once it is over, for a step that was never done", () => {
    const s = state({ phase: "undone", endedAt: ENDED, steps: back({ scene: { ...problem("ShowSteward can't reach OBS."), undo: "none" } }) });
    expect(panicFailedRows(s)).toEqual([]);
    expect(panicHead(s, ENDED).title).toBe("Undone at 21:11.");
  });
});

describe("the bar after Undo", () => {
  it("doesn't count what couldn't be put back among what is back", () => {
    const s = state({
      phase: "undone",
      endedAt: ENDED,
      steps: back({ scene: { undo: "failed", problem: { reason: "ShowSteward can't reach OBS.", fix: "try-again", feature: null } } }),
    });
    expect(panicDoneLine(s)).toBe("Alerts on, overlay showing, music back to 45, followers-only chat and shield mode off");
    expect(panicFailedRows(s)[0]?.title).toBe('Back to "Gameplay": not done');
  });
});

describe("what a screen reader hears", () => {
  it("each result as it lands, then how it ended, and nothing twice", () => {
    const waiting = state({ phase: "running", steps: six({ music: { status: "running" }, scene: { status: "waiting" } }) });
    expect(panicSpoken(OFF, { ...waiting, steps: waiting.steps.map((s) => ({ ...s, status: "waiting" })) })).toBe("Making the stream safe…");
    const landed = { ...waiting, steps: six({ scene: { status: "waiting" } }) };
    expect(panicSpoken(waiting, landed)).toBe("Music muted");
    expect(panicSpoken(landed, landed)).toBeNull();
    expect(panicSpoken(landed, state())).toBe('Panic on since 21:04 all 6 steps done · viewers see "Be right back"');
    expect(panicSpoken(state(), state({ held: 3 }))).toBeNull();
  });
});

describe("elsewhere on the dashboard (D-38)", () => {
  it("doesn't call shield mode or the mute the panic button's when they were on before, or are put back", () => {
    expect(shieldByPanic(state({ steps: six({ "shield-mode": { status: "same" } }) }))).toBeNull();
    expect(musicByPanic(state({ steps: six({ music: { undo: "done" } }) }))).toBeNull();
    expect(shieldByPanic(OFF)).toBeNull();
    expect(musicByPanic(null)).toBeNull();
  });
});
