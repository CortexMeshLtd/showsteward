/** The Heist card on the overlay page (O-28): its settings, the crew joining, the last call, the result, and going. */
import { describe, expect, it } from "vitest";
import { HEIST_CARD_DEFAULTS, POINTS_SAMPLE_PEOPLE as P, type HeistOnStream } from "@showsteward/protocol";
import { drawnHarness } from "../testing/drawn.js";
import { heistCard, parseHeistCardProps } from "./heist-card.js";

type Heist = NonNullable<HeistOnStream>;

/** Gathering from 0 to 60 s, with `crew` newest first. */
const gathering = (crew: { user: { id: string; login: string; displayName: string }; bet: number }[], over: Partial<Heist> = {}): Heist =>
  ({ phase: "gathering", id: "h1", currency: "Coins", startedAt: 0, endsAt: 60_000, crew, joinLine: "!heist 100", ...over }) as Heist;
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
  it("stays where it is when somebody joins, and doesn't come in all over again", () => {
    const h = drawnHarness([heistCard]);
    h.place("w", "heist-card", { heist: gathering(three) });
    const before = h.says("w").card;
    h.place("w", "heist-card", { heist: gathering([{ user: P.rookwood, bet: 300 }, ...three]) });
    expect(h.says("w").card).toBe(before);
  });
});
