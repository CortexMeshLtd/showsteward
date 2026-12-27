/** The Heist card on the overlay page (O-28): its settings, the crew joining, the last call, the result, and going. */
import { describe, expect, it } from "vitest";
import { HEIST_CARD_DEFAULTS, POINTS_SAMPLE_PEOPLE as P, type HeistOnStream } from "@showsteward/protocol";
import { widgetHarness } from "../testing/fake-dom.js";
import { heistCard, parseHeistCardProps } from "./heist-card.js";

type Heist = NonNullable<HeistOnStream>;
const harness = () => widgetHarness([heistCard]);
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
const texts = (els: { textContent: string }[]) => els.map((e) => e.textContent);

describe("the Heist card's props (S-O25)", () => {
  it("starts with the drawing's settings, and refuses a setting or a heist it can't have", () => {
    const parsed = parseHeistCardProps({});
    expect(parsed.ok && parsed.value).toEqual({ look: "marquee", settings: HEIST_CARD_DEFAULTS, heist: null });
    expect(parseHeistCardProps({ namesAtMost: 7 }).ok).toBe(false);
    expect(parseHeistCardProps({ title: "x".repeat(41) }).ok).toBe(false);
    expect(parseHeistCardProps({ heist: { phase: "gathering", id: "h1" } }).ok).toBe(false);
    expect(parseHeistCardProps({ heist: gathering(three) }).ok).toBe(true);
  });
});

describe("the Heist card (O-28)", () => {
  it("shows nothing without a heist, and comes in when one starts", () => {
    const h = harness();
    h.place("w", "heist-card", {});
    const root = h.root("w");
    expect(root.find("ss-heist__card")).toHaveLength(0);
    h.timers.advance(18_000);
    h.place("w", "heist-card", { heist: gathering(three) });
    const card = root.one("ss-heist__card");
    expect(card?.className).toContain("is-coming");
    expect(card?.dataset.phase).toBe("gathering");
    expect(root.one("ss-card__label")?.textContent).toBe("Heist");
    expect(root.one("ss-heist__what")?.textContent).toBe("Gathering a crew");
    expect(root.one("ss-heist__time")?.textContent).toBe("0:42");
    expect(root.one("ss-heist__fill")?.styles.get("--ss-heist-p")).toBe("70%");
    expect(texts(root.find("ss-heist__name"))).toEqual(["mossy_owl", "alexplays", "tin_can_tom"]);
    expect(texts(root.find("ss-heist__amount"))).toEqual(["200", "1,000", "500"]);
    expect(root.find("is-new").map((r) => r.one("ss-heist__name")?.textContent)).toEqual(["mossy_owl"]);
    expect(root.one("ss-heist__count")?.textContent).toBe("3 in the crew · 1,700 Coins in");
    expect(root.one("ss-heist__join")?.textContent).toBe("!heist 100 to join");
  });

  it("keeps the rows there when someone joins: only the new one slides in and is lit", () => {
    const h = harness();
    h.place("w", "heist-card", { heist: gathering(three) });
    const root = h.root("w");
    const before = root.find("ss-heist__row");
    expect(root.find("is-arriving")).toHaveLength(0); // a page loaded mid-heist does not replay it
    h.place("w", "heist-card", { heist: gathering([{ user: P.rookwood, bet: 300 }, ...three]) });
    const after = root.find("ss-heist__row");
    expect(after.slice(1)).toEqual(before);
    expect(after[0]?.one("ss-heist__name")?.textContent).toBe("Rookwood");
    expect(root.find("is-arriving")).toEqual([after[0]]);
    expect(root.find("is-new")).toEqual([after[0]]);
    expect(root.find("ss-heist__card")[0]?.className).not.toContain("is-coming");
  });

  it("shows the newest up to the names limit and counts the rest, and follows the settings", () => {
    const h = harness();
    const crew = Array.from({ length: 20 }, (_, i) => ({ user: person(i), bet: 100 }));
    h.place("w", "heist-card", { heist: gathering(crew) });
    const root = h.root("w");
    expect(texts(root.find("ss-heist__name"))).toEqual(["viewer0", "viewer1", "viewer2", "viewer3", "viewer4", "viewer5"]);
    expect(root.one("is-more")?.textContent).toBe("and 14 more");
    expect(root.one("ss-heist__count")?.textContent).toBe("20 in the crew · 2,000 Coins in");

    h.place("w", "heist-card", { heist: gathering(crew), namesAtMost: 4, showAmounts: false, joinText: "", title: "" });
    expect(root.find("ss-heist__name")).toHaveLength(4);
    expect(root.one("is-more")?.textContent).toBe("and 16 more");
    expect(root.find("ss-heist__amount").every((a) => a.hidden)).toBe(true);
    expect(root.one("ss-heist__join")?.hidden).toBe(true);
    expect(root.one("ss-card__label")?.hidden).toBe(true);

    h.place("w", "heist-card", { heist: gathering(crew), showNames: false });
    expect(root.one("ss-heist__list")?.hidden).toBe(true);
    expect(root.one("ss-heist__count")?.textContent).toBe("20 in the crew · 2,000 Coins in");
  });

  it("counts down once a second and says Last call for the last 10 seconds", () => {
    const h = harness();
    h.place("w", "heist-card", { heist: gathering([{ user: P.mossy, bet: 50 }]) });
    const root = h.root("w");
    expect(root.one("ss-heist__count")?.textContent).toBe("1 in the crew · 50 Coins in");
    h.timers.advance(49_000);
    expect(root.one("ss-heist__time")?.textContent).toBe("0:11");
    expect(root.one("ss-heist__card")?.dataset.phase).toBe("gathering");
    h.timers.advance(1_000);
    expect(root.one("ss-heist__what")?.textContent).toBe("Last call");
    expect(root.one("ss-heist__card")?.dataset.phase).toBe("last");
    expect(root.one("ss-heist__time")?.textContent).toBe("0:10");
    h.timers.advance(5_000);
    expect(root.one("ss-heist__time")?.textContent).toBe("0:05");
    expect(h.frameSource.pending()).toBe(0);
  });

  it("replaces the list with who got away, then who was caught, and goes after the result's time", () => {
    const h = harness();
    h.place("w", "heist-card", { heist: gathering(three) });
    const root = h.root("w");
    h.timers.advance(60_000);
    h.place("w", "heist-card", { heist: result(70_000) });
    const card = root.one("ss-heist__card");
    expect(card?.dataset.phase).toBe("result");
    expect(root.one("ss-heist__what")?.textContent).toBe("3 got away");
    expect(root.one("ss-heist__time")?.textContent).toBe("3,000 Coins");
    expect(root.one("ss-heist__bar")?.hidden).toBe(true);
    expect(root.one("ss-heist__foot")?.hidden).toBe(true);
    expect(texts(root.find("ss-heist__name"))).toEqual(["alexplays", "Rookwood", "mossy_owl", "tin_can_tom", "DeeDeeBricks"]);
    expect(texts(root.find("ss-heist__amount"))).toEqual(["+2,000", "+600", "+400", "caught", "caught"]);
    expect(root.find("is-ok")).toHaveLength(3);
    expect(root.find("is-no")).toHaveLength(2);
    // Ticks and crosses (an svg takes its class as an attribute).
    expect(root.all().filter((e) => e.attributes.get("class") === "ss-heist__icon")).toHaveLength(5);
    expect(h.host.busy()).toBe(true);

    h.timers.advance(10_000);
    expect(card?.className).toContain("is-going");
    h.timers.advance(400);
    expect(root.find("ss-heist__card")).toHaveLength(0);
    expect(h.host.busy()).toBe(false);
    // The same result published again does not bring it back.
    h.place("w", "heist-card", { heist: result(70_000), look: "neon" });
    expect(root.find("ss-heist__card")).toHaveLength(0);
  });

  it("says Nobody got away, and goes when the heist goes or another replaces it", () => {
    const h = harness();
    h.place("w", "heist-card", { heist: { ...result(10_000), gotAway: [] } });
    const root = h.root("w");
    expect(root.one("ss-heist__what")?.textContent).toBe("Nobody got away");
    expect(root.one("ss-heist__time")?.hidden).toBe(true);

    h.place("w", "heist-card", { heist: gathering(three, { id: "h2" }) });
    expect(root.find("ss-heist__card")).toHaveLength(1);
    expect(root.one("ss-heist__what")?.textContent).toBe("Gathering a crew");
    h.place("w", "heist-card", { heist: null });
    expect(root.one("ss-heist__card")?.className).toContain("is-going");
    h.timers.advance(400);
    expect(root.find("ss-heist__card")).toHaveLength(0);
  });
});
