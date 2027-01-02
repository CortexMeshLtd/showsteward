import { describe, expect, it } from "vitest";
import { drawnHarness } from "../testing/drawn.js";
import { emoteWall, emotesOf } from "./emote-wall.js";
import { eventList } from "./event-list.js";
import { streamTops } from "./stream-tops.js";

const harness = () => drawnHarness([eventList, streamTops, emoteWall]);

describe("emote wall (O-12)", () => {
  let seq = 0;
  const line = (userId: string, fragments: unknown[], name = `viewer${userId}`) => ({ id: `m${++seq}`, userId, name, badges: [], action: false, fragments });
  const kappa = { emote: "25", text: "Kappa" };
  const wall = () => {
    const h = harness();
    return { ...h, floating: () => h.items("wall", "emote").length, combo: () => h.items("wall", "combo")[0] };
  };

  it("keeps each emote inside the widget and its time, and takes an emoji of several parts as one", () => {
    const h = wall();
    h.place("wall", "emote-wall", { combo: false });
    h.emit("overlay.chat.message", line("1", [kappa, { text: " " }, kappa, kappa, kappa, kappa]));
    const ways = h.items("wall", "emote");
    expect(ways).toHaveLength(3);
    for (const { vars } of ways) {
      expect(vars["--left"]).toBeGreaterThanOrEqual(0);
      expect(vars["--left"]).toBeLessThanOrEqual(92);
      expect(vars["--seconds"]).toBeGreaterThanOrEqual(4.25);
      expect(vars["--seconds"]).toBeLessThanOrEqual(5.75);
    }
    // HTML that comes on meanwhile is told how far each has got.
    h.timers.advance(1_000);
    h.emit("overlay.chat.message", line("2", [kappa]));
    expect(h.items("wall", "emote").map((e) => e.vars["--passed"])).toEqual([1, 1, 1, 0]);
    const emoji = (text: string) => emotesOf({ id: "m", userId: "1", name: "a", badges: [], action: false, fragments: [{ text }] }, true).map((e) => e.text);
    expect([emoji("👍🏽 ok"), emoji("hello 🎉👩‍🚀")]).toEqual([["👍🏽"], ["🎉", "👩‍🚀"]]);
  });

  it("starts a combo at 3 different people, and has it until 3 seconds after the last", () => {
    const h = wall();
    h.place("wall", "emote-wall", {});
    const say = (person: string) => h.emit("overlay.chat.message", line(person, [kappa]));
    for (const person of ["1", "1", "2"]) say(person);
    expect(h.combo()).toBeUndefined();
    say("3");
    expect(h.combo()?.texts.times).toBe("×3");
    expect(h.items("wall", "emote").map((e) => e.classes)).toEqual([["gathering"], ["gathering"], ["gathering"]]);
    h.timers.advance(2_000);
    say("4");
    h.timers.advance(2_900);
    expect(h.combo()).toMatchObject({ texts: { times: "×4" }, classes: [] });
    h.timers.advance(100);
    expect(h.combo()?.classes).toEqual(["going"]);
  });
});

describe("event list (O-10)", () => {
  it("has as many as I chose of the kinds I chose, and lights none that the page loads with", () => {
    const h = harness();
    const events = [
      { id: "e3", kind: "follow", name: "mossy_owl", amount: "followed" },
      { id: "e2", kind: "gift", name: "alexplays", amount: "5 gift subs" },
      { id: "e1", kind: "cheer", name: "tin_can_tom", amount: "500 bits" },
    ];
    h.place("ev", "event-list", { events, kinds: ["gift", "cheer"], count: 2 });
    expect(h.rows("ev", "event")).toEqual(["alexplays 5 gift subs | gift", "tin_can_tom 500 bits | cheer"]);
  });
});
