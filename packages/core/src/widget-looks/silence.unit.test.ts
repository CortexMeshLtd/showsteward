/** An overlay page that falls silent while a look draws an alert (decision 72, O-35). */
import { LOOK_LIMITS, type AlertLookReport } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createFakeTime } from "../twitch-fake/index.js";
import { createLookSilence } from "./silence.js";
import type { LookPage } from "./widget-looks.js";

const { beatMs, silentMs } = LOOK_LIMITS.answer;
const report = (look: string, playing: boolean): AlertLookReport => ({ look, hash: "a".repeat(64), turn: 0, state: "ready", ...(playing ? { playing } : {}) });

function core() {
  const time = createFakeTime();
  const now = () => time.clock.now().getTime();
  let pages: LookPage[] = [];
  const froze: string[][] = [];
  const silence = createLookSilence({ pages: () => pages, now, schedule: time.schedule, froze: (looks) => froze.push(looks.map((l) => l.look)) });
  /** One page says how it is; the others are as they were. */
  const says = (looks: AlertLookReport[], obs = true, at = 0) => {
    const page: LookPage = { obs, lastStatus: { at: new Date(now()).toISOString(), alertLooks: { cards: [], looks } } };
    pages = [...pages];
    pages[at] = page;
    silence.heard();
  };
  return { time, froze, silence, says, close: () => ((pages = []), silence.heard()) };
}

describe("a page that stands still", () => {
  it("is found within about fifteen seconds of its last word, once, by the look that was drawing an alert then", async () => {
    const c = core();
    c.says([report("bad", true), report("idle", false)]);
    await c.time.advance(silentMs - 100);
    expect(c.froze).toEqual([]);
    await c.time.advance(5_000);
    expect(c.froze).toEqual([["bad"]]);
    await c.time.advance(10 * 60_000);
    expect(c.froze).toHaveLength(1);
    // Refreshed, and the same again.
    c.says([report("bad", true)]);
    await c.time.advance(20_000);
    expect(c.froze).toHaveLength(2);
  });

  it("is no page that still says so, whose alert is over, that was closed, or that isn't in OBS", async () => {
    const c = core();
    for (let ms = 0; ms < 60_000; ms += beatMs) {
      c.says([report("long", true)]);
      await c.time.advance(beatMs);
    }
    c.says([report("long", false)]);
    await c.time.advance(60_000);
    c.says([report("long", true)]);
    c.close();
    await c.time.advance(60_000);
    c.says([report("tab", true)], false);
    await c.time.advance(60_000);
    expect(c.froze).toEqual([]);
  });

  it("isn't blamed for ShowSteward's own standstill: what it said meanwhile is read first", async () => {
    const c = core();
    c.says([report("fine", true)]);
    // Another page is heard much later, before this one's words are read: it is doubted, and no more.
    await c.time.advance(silentMs - 1);
    c.says([report("other", true)], true, 1);
    await c.time.advance(1_000);
    expect(c.froze).toEqual([]);
    c.says([report("fine", true)]);
    await c.time.advance(4_000);
    expect(c.froze).toEqual([]);
    c.silence.stop();
  });
});
