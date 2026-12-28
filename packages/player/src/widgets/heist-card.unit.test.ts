/** The Heist card on the overlay page (O-28): its settings, the crew joining, the last call, the result, and going. */
import { describe, expect, it } from "vitest";
import { HEIST_CARD_DEFAULTS, POINTS_SAMPLE_PEOPLE as P, type HeistOnStream } from "@showsteward/protocol";
import { drawnHarness } from "../testing/drawn.js";
import { heistCard, parseHeistCardProps } from "./heist-card.js";

type Heist = NonNullable<HeistOnStream>;
const harness = () => drawnHarness([heistCard]);
const person = (n: number) => ({ id: `u${n}`, login: `viewer${n}`, displayName: `viewer${n}` });

/** Gathering from 0 to 60 s, with `crew` newest first. */
const gathering = (crew: { user: { id: string; login: string; displayName: string }; bet: number }[], over: Partial<Heist> = {}): Heist =>
  ({ phase: "gathering", id: "h1", currency: "Coins", startedAt: 0, endsAt: 60_000, crew, joinLine: "!heist 100", ...over }) as Heist;
const result = (showUntil: number): Heist => ({
  phase: "result",
  id: "h1",
  currency: "Coins",
  gotAway: [
    { user: P.alexplays, bet: 1000, won: 2000 },
    { user: P.rookwood, bet: 300, won: 600 },
    { user: P.mossy, bet: 200, won: 400 },
  ],
  caught: [
    { user: P.tom, bet: 500 },
    { user: P.deedee, bet: 250 },
  ],
  showUntil,
});
const three = [
  { user: P.mossy, bet: 200 },
  { user: P.alexplays, bet: 1000 },
  { user: P.tom, bet: 500 },
];

describe("the Heist card's props (S-O25)", () => {
  it("starts with the drawing's settings, and refuses a setting or a heist it can't have", () => {
    const parsed = parseHeistCardProps({});
    expect(parsed.ok && parsed.value).toEqual({ settings: HEIST_CARD_DEFAULTS, heist: null });
    expect(parseHeistCardProps({ namesAtMost: 7 }).ok).toBe(false);
    expect(parseHeistCardProps({ title: "x".repeat(41) }).ok).toBe(false);
    expect(parseHeistCardProps({ heist: { phase: "gathering", id: "h1" } }).ok).toBe(false);
    expect(parseHeistCardProps({ heist: gathering(three) }).ok).toBe(true);
  });
});

describe("the Heist card (O-28)", () => {
  it("shows nothing without a heist, and says the crew, the coins and the time left once one starts", () => {
    const h = harness();
    h.place("w", "heist-card", {});
    expect(h.shows("w")).toBeNull();
    h.timers.advance(18_000);
    h.place("w", "heist-card", { heist: gathering(three) });
    expect(h.says("w")).toMatchObject({
      texts: { label: "Heist", heading: "Gathering a crew", time: "0:42", crew: "3 in the crew · 1,700 Coins in", join: "!heist 100 to join" },
      vars: { "--percent": 70 },
      classes: ["open"],
    });
    expect(h.rows("w", "person")).toEqual(["mossy_owl 200 | newest", "alexplays 1,000 | ", "tin_can_tom 500 | "]);
  });

  it("keeps the rows there when someone joins: only the new one has just come", () => {
    const h = harness();
    h.place("w", "heist-card", { heist: gathering(three) });
    const marks = () => h.says("w").lists!.person!.map(({ key, newness }) => [key, newness]);
    const { card } = h.says("w");
    const before = marks();
    h.place("w", "heist-card", { heist: gathering([{ user: P.rookwood, bet: 300 }, ...three]) });
    const [came, ...rest] = marks();
    expect(rest).toEqual(before);
    expect(before.map(([key]) => key)).not.toContain(came![0]);
    expect(h.rows("w", "person")[0]).toBe("Rookwood 300 | newest");
    expect(h.says("w").card).toBe(card);
  });

  it("shows the newest up to the names limit and counts the rest, and follows the settings", () => {
    const h = harness();
    const crew = Array.from({ length: 20 }, (_, i) => ({ user: person(i), bet: 100 }));
    h.place("w", "heist-card", { heist: gathering(crew) });
    expect(h.rows("w", "person")).toHaveLength(6);
    expect(h.says("w").texts).toMatchObject({ more: "and 14 more", crew: "20 in the crew · 2,000 Coins in" });

    h.place("w", "heist-card", { heist: gathering(crew), namesAtMost: 4, showAmounts: false, joinText: "", title: "" });
    expect(h.rows("w", "person")).toEqual(["viewer0 | newest", "viewer1 | ", "viewer2 | ", "viewer3 | "]);
    expect(h.says("w").texts).toMatchObject({ more: "and 16 more", join: "", label: "" });

    h.place("w", "heist-card", { heist: gathering(crew), showNames: false });
    expect(h.rows("w", "person")).toEqual([]);
    expect(h.says("w").texts).toMatchObject({ more: "", crew: "20 in the crew · 2,000 Coins in" });
  });

  it("counts down once a second and says Last call for the last 10 seconds", () => {
    const h = harness();
    h.place("w", "heist-card", { heist: gathering([{ user: P.mossy, bet: 50 }]) });
    h.timers.advance(49_000);
    expect(h.says("w")).toMatchObject({ texts: { time: "0:11", heading: "Gathering a crew" }, classes: ["open"] });
    h.timers.advance(1_000);
    expect(h.says("w")).toMatchObject({ texts: { time: "0:10", heading: "Last call" }, classes: ["open", "last-call"] });
    h.timers.advance(5_000);
    expect(h.says("w").texts.time).toBe("0:05");
    expect(h.frameSource.pending()).toBe(0);
  });

  it("replaces the list with who got away, then who was caught, and goes after the result's time", () => {
    const h = harness();
    h.place("w", "heist-card", { heist: gathering(three) });
    h.timers.advance(60_000);
    h.place("w", "heist-card", { heist: result(70_000) });
    expect(h.says("w")).toMatchObject({ texts: { heading: "3 got away", amount: "3,000 Coins", time: "", crew: "", join: "" }, classes: ["ended"] });
    expect(h.rows("w", "person")).toEqual([
      "alexplays +2,000 | won",
      "Rookwood +600 | won",
      "mossy_owl +400 | won",
      "tin_can_tom caught | lost",
      "DeeDeeBricks caught | lost",
    ]);
    expect(h.host.busy()).toBe(true);

    h.timers.advance(10_000);
    expect(h.says("w").classes).toContain("going");
    h.timers.advance(400);
    expect(h.shows("w")).toBeNull();
    expect(h.host.busy()).toBe(false);
    // The same result published again does not bring it back.
    h.place("w", "heist-card", { heist: result(70_000), look: "neon" });
    expect(h.shows("w")).toBeNull();
  });

  it("says Nobody got away, and goes when the heist goes or another replaces it", () => {
    const h = harness();
    h.place("w", "heist-card", { heist: { ...result(10_000), gotAway: [] } });
    const first = h.says("w");
    expect(first.texts).toMatchObject({ heading: "Nobody got away", amount: "" });
    h.place("w", "heist-card", { heist: gathering(three, { id: "h2" }) });
    expect(h.says("w").texts.heading).toBe("Gathering a crew");
    expect(h.says("w").card).not.toBe(first.card);
    h.place("w", "heist-card", { heist: null });
    expect(h.says("w").classes).toContain("going");
    h.timers.advance(400);
    expect(h.shows("w")).toBeNull();
  });
});
