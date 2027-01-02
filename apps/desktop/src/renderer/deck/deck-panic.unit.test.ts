/** The panic key's hold, and the words on the key and the card (K-06). */
import { REMOTE_PANIC_OFF, type RemotePanic } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPanicHold, panicCard, panicKeyLook } from "./deck-panic.js";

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

  it("goes off once, however long it is held", () => {
    const { hold, did, pass } = held();
    hold.start("a");
    for (let i = 0; i < 50; i++) pass(100);
    hold.end("a");
    expect(did).toEqual(["fire"]);
  });

  it("is let go only by the finger that began it", () => {
    const { hold, did, pass } = held();
    hold.start("a");
    pass(600);
    hold.start("b");
    hold.end("b");
    pass(400);
    expect(did).toEqual(["fire"]);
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
    expect(panicKeyLook(panicOn(), false, null)).toMatchObject({ kind: "off", text: "Can't reach ShowSteward" });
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
    expect(after("left").line).toBe("What was changed since was left as it is.");
    expect(after("failed", because("ShowSteward can't reach OBS."))).toMatchObject({
      title: "Undone, except 1 step",
      line: null,
      notes: [{ title: 'Switching to "Be right back" wasn\'t put back', text: "ShowSteward can't reach OBS. The dashboard has the details." }],
    });
  });
});
