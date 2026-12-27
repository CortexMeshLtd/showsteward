/** Who is to blame when a look never answers again (decision 72): each frame made up, as they are in OBS, with one process for all of them. */
import { LOOK_LIMITS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { fakeTimers } from "../testing/fakes.js";
import { createAnswers, type Asking } from "./answers.js";

const { lateMs, stuckMs, everyMs, messages } = LOOK_LIMITS.answer;
const LIGHT_MS = 2;

function page() {
  const timers = fakeTimers(0);
  const answers = createAnswers(timers);
  /** Until when the one process they share is at work. */
  let busyUntil = 0;
  let asked = 0;
  const said: string[] = [];
  const frame = (look: string) => {
    let closed = false;
    const asking: Asking = answers.watch({
      look,
      ask(id) {
        asked++;
        const at = Math.max(busyUntil, timers.now()) + LIGHT_MS;
        if (Number.isFinite(at)) timers.set(() => closed || asking.heard({ kind: "here", id }), at - timers.now());
      },
      late: (on) => said.push(`${look} ${on ? "late" : "back"}`),
      silent(how) {
        closed = true;
        said.push(`${look} ${how}`);
      },
    });
    return {
      asking,
      /** Something it is told, which keeps the process at work for so long. */
      tell: (ms = 0) => asking.tell(() => void (busyUntil = Math.max(busyUntil, timers.now()) + LIGHT_MS + ms)),
      time: (ms: number) => asking.time(() => void (busyUntil = Math.max(busyUntil, timers.now()) + LIGHT_MS + ms)),
      close() {
        closed = true;
        asking.end();
      },
    };
  };
  return { timers, answers, frame, said, asked: () => asked, work: (ms: number) => (busyUntil = timers.now() + ms) };
}

describe("a look that never answers again", () => {
  it("is late after a second and gone after five, and is the one to blame though the others are silent too", () => {
    const p = page();
    const [quiet, bad, other] = [p.frame("quiet"), p.frame("bad"), p.frame("other")];
    quiet.asking.playing(true);
    p.timers.advance(2_000);
    other.tell();
    p.timers.advance(100);
    bad.tell(Infinity);
    p.timers.advance(lateMs - 200);
    expect(p.said).toEqual([]);
    p.timers.advance(400);
    expect(p.said).toContain("bad late");
    expect(p.answers.shaken()).toBe(false);
    p.timers.advance(stuckMs);
    expect(p.said.filter((s) => !s.endsWith("late")).sort()).toEqual(["bad stuck", "other beside", "quiet beside"]);
    // The next one opened may land in the process that is going.
    expect(p.answers.shaken()).toBe(true);
    p.timers.advance(60_000);
    expect(p.answers.shaken()).toBe(false);
  });

  it("is never one that is only slow: on a PC that takes four seconds over it, it is back", () => {
    const p = page();
    const slow = p.frame("slow");
    slow.tell(4_000);
    p.timers.advance(20_000);
    expect(p.said).toEqual(["slow late", "slow back"]);
    slow.tell(900);
    p.timers.advance(20_000);
    expect(p.said).toHaveLength(2);
  });

  it("is the one to blame when it was told that while it still had something else to answer", () => {
    const p = page();
    const [bad, other] = [p.frame("bad"), p.frame("other")];
    other.asking.playing(true);
    p.timers.advance(2_010);
    bad.tell();
    bad.tell();
    bad.tell(Infinity);
    p.timers.advance(lateMs + stuckMs);
    expect(p.said.filter((s) => !s.endsWith("late")).sort()).toEqual(["bad stuck", "other beside"]);
  });

  it("is found though it is to be timed next, and while it is", () => {
    const p = page();
    const bad = p.frame("bad");
    // As in the Studio's preview: the alert it never finishes is on show, and then come the changes in a row.
    bad.tell(Infinity);
    bad.time(100);
    p.timers.advance(stuckMs + 200);
    expect(p.said).toEqual(["bad late", "bad stuck"]);
    const q = page();
    q.frame("timed").time(Infinity);
    q.timers.advance(5 * stuckMs);
    expect(q.said).toEqual(["timed late", "timed stuck"]);
  });

  it("isn't blamed for a PC that stood still: one long wait is one short one", () => {
    const p = page();
    const own = p.frame("own");
    own.asking.playing(true);
    const waits: (() => void)[] = [];
    const late = createAnswers({ now: () => 0, set: (run) => waits.push(run), clear: () => undefined });
    const said: string[] = [];
    late.watch({ look: "x", ask: () => undefined, late: () => said.push("late"), silent: () => said.push("silent") }).playing(true);
    // However long each took, only this many of them make a second.
    for (let i = 0; i < everyMs / 100 + lateMs / 100 - 1; i++) waits.shift()!();
    expect(said).toEqual([]);
    waits.shift()!();
    expect(said).toEqual(["late"]);
  });

  it("is found in the middle of an alert, when a moment of it is what hangs, and only the second time where that can't be told", () => {
    const p = page();
    const [one, two] = [p.frame("one"), p.frame("two")];
    for (const f of [one, two]) f.asking.playing(true);
    // All it was asked before has been answered.
    p.timers.advance(3_010);
    // It said it was about to change, and never that it had.
    two.asking.heard({ kind: "busy", on: true });
    p.work(Infinity);
    p.timers.advance(10_000);
    expect(p.said.filter((s) => !s.endsWith("late")).sort()).toEqual(["one beside", "two stuck"]);

    const q = page();
    const again = () => [q.frame("one"), q.frame("two")] as const;
    const [a, b] = again();
    a.asking.playing(true);
    q.timers.advance(3_000);
    q.work(Infinity);
    q.timers.advance(10_000);
    expect(q.said.filter((s) => !s.endsWith("late")).sort()).toEqual(["one beside", "two beside"]);
    b.close();
    q.work(0);
    const [c] = again();
    c.asking.playing(true);
    q.timers.advance(3_000);
    q.work(Infinity);
    q.timers.advance(10_000);
    expect(
      q.said
        .filter((s) => !s.endsWith("late"))
        .slice(2)
        .sort(),
    ).toEqual(["one stuck", "two beside"]);
  });

  it("has longer to be timed over many changes, and costs nothing between alerts", () => {
    const p = page();
    const own = p.frame("own");
    own.tell();
    p.timers.advance(1_000);
    expect([p.asked(), p.timers.pending()]).toEqual([2, 0]);
    own.time(3_500);
    p.timers.advance(9_500);
    expect(p.said).toEqual([]);
    // While an alert plays: once every half second.
    const before = p.asked();
    own.asking.playing(true);
    p.timers.advance(10_000);
    expect(p.asked() - before).toBeLessThanOrEqual(10_000 / everyMs);
  });

  it("may say only so much: far more than there is to say, and it is closed", () => {
    const p = page();
    const { asking } = p.frame("own");
    const say = (times: number) => Array.from({ length: times }, () => asking.heard({ kind: "cut" })).every(Boolean);
    expect(say(messages)).toBe(true);
    expect(say(1)).toBe(false);
    p.timers.advance(1_001);
    expect(say(messages)).toBe(true);
    // An answer nobody asked for is no answer.
    expect(asking.heard({ kind: "here", id: 1e9 })).toBe(false);
  });
});
