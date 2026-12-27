/** The panic key's hold, and the words on the key and the card (K-06). */
import { PANIC_HOLD_MS, REMOTE_PANIC_OFF, type RemotePanic } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPanicHold, panicCard, panicKeyLook, panicSaid } from "./deck-panic.js";

/** A hold with a clock and frames of its own, and what it did. */
function held() {
  let now = 0;
  let frame: (() => void) | null = null;
  let filled: number | null = null;
  const did: string[] = [];
  const hold = createPanicHold({
    now: () => now,
    nextFrame: (then) => {
      frame = then;
      return () => (frame = null);
    },
    show: (filled01) => (filled = filled01),
    fire: () => did.push("fire"),
    tooSoon: () => did.push("too soon"),
  });
  return {
    hold,
    did,
    filled: () => filled,
    /** Time passes; `painted` false: with no frame in it. */
    pass: (ms: number, painted = true): void => {
      now += ms;
      if (!painted) return;
      const then = frame;
      frame = null;
      then?.();
    },
  };
}

describe("holding the panic key", () => {
  it("goes off once, after the whole second, and not again until it is pressed again", () => {
    const { hold, did, pass, filled } = held();
    hold.start("a");
    pass(PANIC_HOLD_MS - 1);
    expect(did).toEqual([]);
    expect(filled()).toBeCloseTo(0.999);
    pass(1);
    expect(did).toEqual(["fire"]);
    expect(filled()).toBeNull();
    pass(5_000);
    hold.end("a");
    expect(did).toEqual(["fire"]);
  });

  it("only says so when it is let go early, and starts from nothing the next time", () => {
    const { hold, did, pass } = held();
    hold.start("a");
    pass(900);
    hold.end("a");
    hold.start("a");
    pass(900);
    expect(did).toEqual(["too soon"]);
    // Let go after the second, before the next paint: it was held for long enough.
    pass(100, false);
    hold.end("a");
    expect(did).toEqual(["too soon", "fire"]);
  });

  it("ends quietly when cancelled, and only what began it can let go", () => {
    const { hold, did, pass } = held();
    hold.start("a");
    hold.start("b");
    hold.end("b");
    pass(500);
    hold.cancel();
    pass(5_000);
    hold.end("a");
    expect(did).toEqual([]);
  });
});

type Step = RemotePanic["steps"][number];
const step = (kind: Step["kind"], title: string, text: string): Step => ({
  id: kind,
  kind,
  title,
  text,
  status: "done",
  problem: null,
  undo: "none",
  undone: null,
});
/** The six, as the Core words them (packages/core/src/panic/steps.ts). */
const SIX: readonly Step[] = [
  step("stop-alerts", "Stop alerts and effects", "Alerts and effects stopped; new ones held"),
  step("hide-overlay", "Hide the overlay", "Overlay hidden"),
  step("music", "Mute the music", "Music muted"),
  step("scene", 'Switch to "Be right back"', 'Switched to "Be right back"'),
  step("followers-only", "Followers-only chat", "Followers-only chat on"),
  step("shield-mode", "Turn on shield mode", "Shield mode on"),
];
const panicOn = (patch: Partial<RemotePanic> = {}): RemotePanic => ({
  ...REMOTE_PANIC_OFF,
  phase: "on",
  since: 1,
  scene: "Be right back",
  steps: [...SIX],
  held: 3,
  ...patch,
});
const at = (): string => "21:04";
const because = (reason: string, fix: "open-chat" | "try-again" = "try-again"): NonNullable<Step["problem"]> => ({ reason, fix, feature: null });
const notDone = (problems: Partial<Record<Step["kind"], Step["problem"]>>): Step[] =>
  SIX.map((s) => (problems[s.kind] ? { ...s, status: "failed", text: s.title, problem: problems[s.kind]! } : s));

describe("the panic key's words", () => {
  it("never offers a press it can't send, nor says panic is on from a state that has gone quiet", () => {
    expect(panicKeyLook(null, false, null)).toMatchObject({ kind: "off", text: "Connecting to ShowSteward…" });
    for (const panic of [REMOTE_PANIC_OFF, panicOn()]) expect(panicKeyLook(panic, false, null)).toMatchObject({ kind: "off", text: "Can't reach ShowSteward" });
    expect(panicKeyLook(REMOTE_PANIC_OFF, true, null)).toMatchObject({ kind: "ready", press: "hold", text: "Hold for panic" });
    expect(panicKeyLook({ ...REMOTE_PANIC_OFF, press: "click" }, true, null)).toMatchObject({ press: "click", text: "Tap for panic" });
  });

  it("offers Undo only while panic is on and no Undo has been sent", () => {
    expect(panicKeyLook(panicOn(), true, null)).toEqual({ kind: "on", text: "Panic on", undo: true });
    expect(panicKeyLook(panicOn(), true, "undo")).toEqual({ kind: "on", text: "Undoing…", undo: false });
    expect(panicKeyLook(REMOTE_PANIC_OFF, true, "press")).toEqual({ kind: "on", text: "Making it safe…", undo: false });
    for (const phase of ["undoing", "undone"] as const) expect(panicKeyLook(panicOn({ phase }), true, "undo")).toMatchObject({ kind: "ready" });
  });
});

describe("the panic card", () => {
  it("lists what was done in K-06's words, and reads it out", () => {
    const card = panicCard(panicOn(), true, at)!;
    expect(card).toMatchObject({
      title: "Panic on since 21:04",
      line: 'All 6 steps done. Viewers see "Be right back".',
      drop: { on: false, held: 3 },
      notes: [],
    });
    expect(card.lines.map((l) => l.text)).toEqual(["Alerts stopped", "Overlay hidden", "Music muted", "Be right back", "Followers only", "Shield mode on"]);
    expect(panicSaid(card)).toBe('Panic on since 21:04. All 6 steps done. Viewers see "Be right back".');
    expect(panicCard(panicOn({ held: null }), true, at)!.drop).toBeNull();
    expect(panicCard(REMOTE_PANIC_OFF, true, at)).toBeNull();
    expect(panicCard(panicOn(), false, at)).toMatchObject({ line: "This may have changed. The deck can't reach ShowSteward.", lines: [], drop: null });
  });

  it("puts steps stopped by the same thing in one note, and only the last points at the dashboard", () => {
    const noTwitch = because("ShowSteward isn't connected to Twitch, so it can't change your chat.", "open-chat");
    expect(panicCard(panicOn({ steps: notDone({ "followers-only": noTwitch, "shield-mode": noTwitch }) }), true, at)).toMatchObject({
      line: "4 of 6 steps done.",
      notes: [
        {
          title: "Followers-only chat and shield mode weren't done",
          text: "ShowSteward isn't connected to Twitch. A mod can turn both on in Twitch's chat. The dashboard has the details.",
        },
      ],
    });
    const steps = notDone({ music: because("It wasn't done within 5 seconds."), scene: because("OBS didn't do it.") });
    expect(panicCard(panicOn({ steps }), true, at)!.notes).toEqual([
      { title: "Muting the music wasn't done", text: "It wasn't done within 5 seconds." },
      { title: 'Switching to "Be right back" wasn\'t done', text: "OBS didn't do it. The dashboard has the details." },
    ]);
  });

  it("says everything is back only when it is", () => {
    const after = (undo: Step["undo"], problem: Step["problem"] = null) =>
      panicCard(
        panicOn({ phase: "undone", held: null, steps: SIX.map((s) => (s.kind === "scene" ? { ...s, undo, problem } : { ...s, undo: "done" })) }),
        true,
        at,
      )!;
    expect(after("done")).toMatchObject({ title: "Undone.", line: "Back as it was at 21:04.", notes: [] });
    expect(panicSaid(after("done"))).toBe("Undone. Back as it was at 21:04.");
    expect(after("left").line).toBe("What was changed since was left as it is.");
    expect(after("failed", because("ShowSteward can't reach OBS."))).toMatchObject({
      title: "Undone, except 1 step",
      line: null,
      notes: [{ title: 'Switching to "Be right back" wasn\'t put back', text: "ShowSteward can't reach OBS. The dashboard has the details." }],
    });
  });
});
