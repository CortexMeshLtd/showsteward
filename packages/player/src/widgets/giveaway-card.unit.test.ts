/** The Giveaway card on the overlay page (O-32, S-O30): its settings, each phase, the shuffle landing, names cut, and going. */
import { describe, expect, it } from "vitest";
import { GIVEAWAY_CARD_DEFAULTS, GIVEAWAY_DRAW_MS, sampleGiveawayOpen, type GiveawayOnStream } from "@showsteward/protocol";
import { drawnHarness } from "../testing/drawn.js";
import {
  agoWords,
  cardName,
  giveawayCard,
  howPieces,
  parseGiveawayCardProps,
  SHUFFLE_STEPS,
  shuffleNames,
  shuffleStep,
  shuffleStepAt,
  sizeFor,
} from "./giveaway-card.js";

type G = NonNullable<GiveawayOnStream>;
const harness = () => drawnHarness([giveawayCard]);

/** Open from 0, closing at 60 s, with `last` newest first. */
const open = (over: Partial<Extract<G, { phase: "open" }>> = {}): Extract<G, { phase: "open" }> => ({
  phase: "open",
  id: "gr-run001",
  prize: "Elden Ring key (Steam)",
  openedAt: 0,
  endsAt: 60_000,
  count: 3,
  last: [
    { name: "Peat_and_Moss", at: 0 },
    { name: "DeeDeeBricks", at: 0 },
    { name: "new_neighbour", at: 0 },
  ],
  enter: { command: "!join", reward: null, word: null },
  who: "Anyone in chat",
  test: false,
  ...over,
});
const SHUFFLE = ["Kettle_Kat", "Rookwood", "tin_can_tom", "mossy_owl", "alexplays"];
const drawing = (startedAt: number, over: Partial<Extract<G, { phase: "drawing" }>> = {}): G => ({
  phase: "drawing",
  id: "gr-run001",
  prize: "Elden Ring key (Steam)",
  count: 231,
  shuffle: SHUFFLE,
  winner: "mossy_owl",
  startedAt,
  onWheel: false,
  test: false,
  ...over,
});
const winner = (claimUntil: number | null, over: Partial<Extract<G, { phase: "winner" }>> = {}): G => ({
  phase: "winner",
  id: "gr-run001",
  prize: "Elden Ring key (Steam)",
  winner: "mossy_owl",
  claimUntil,
  place: 1,
  of: 1,
  test: false,
  ...over,
});
const accepted = (showUntil: number, over: Partial<Extract<G, { phase: "accepted" }>> = {}): G => ({
  phase: "accepted",
  id: "gr-run001",
  prize: "Elden Ring key (Steam)",
  winner: "mossy_owl",
  place: 1,
  of: 1,
  showUntil,
  test: false,
  ...over,
});

describe("the Giveaway card's props (S-O30)", () => {
  it("starts with the drawing's settings, and refuses a setting or a giveaway it can't have", () => {
    const parsed = parseGiveawayCardProps({});
    expect(parsed.ok && parsed.value).toEqual({ settings: GIVEAWAY_CARD_DEFAULTS, giveaway: null });
    expect(parseGiveawayCardProps({ names: 4 }).ok).toBe(false);
    expect(parseGiveawayCardProps({ winnerSeconds: 10 }).ok).toBe(false);
    expect(parseGiveawayCardProps({ winnerSeconds: 5 }).ok).toBe(true);
    expect(parseGiveawayCardProps({ title: "x".repeat(41) }).ok).toBe(false);
    expect(parseGiveawayCardProps({ giveaway: { phase: "open", id: "x" } }).ok).toBe(false);
    expect(parseGiveawayCardProps({ giveaway: open() }).ok).toBe(true);
  });
});

describe("the Giveaway card's words", () => {
  it("cuts a name past 25 characters with …, counting characters, not halves of an emoji", () => {
    expect(cardName("x".repeat(25))).toBe("x".repeat(25));
    expect(cardName("x".repeat(26))).toBe(`${"x".repeat(24)}…`);
    const emoji = "🎁".repeat(26);
    expect(Array.from(cardName(emoji))).toHaveLength(25);
    expect(cardName(emoji)).toBe(`${"🎁".repeat(24)}…`);
  });

  it("says how long ago: just now, seconds, then minutes", () => {
    expect([agoWords(0), agoWords(1_999), agoWords(4_000), agoWords(59_999), agoWords(125_000)]).toEqual(["just now", "just now", "4 s", "59 s", "2 min"]);
  });

  it("says every way in, with the command and the word in type and the reward lit", () => {
    const words = (pieces: ReturnType<typeof howPieces>) => pieces.map((p) => p.text).join("");
    expect(words(howPieces({ command: "!join", reward: "Enter the giveaway", word: null }, false))).toBe("Type !join or redeem Enter the giveaway");
    expect(words(howPieces({ command: "!join", reward: null, word: null }, true))).toBe("Type !join now");
    expect(words(howPieces({ command: null, reward: "Enter the giveaway", word: null }, false))).toBe("Redeem Enter the giveaway");
    expect(words(howPieces({ command: "!join", reward: "Enter", word: "giveaway" }, false))).toBe("Type !join, redeem Enter or say giveaway in chat");
    expect(howPieces({ command: null, reward: null, word: null }, false)).toEqual([]);
    expect(howPieces({ command: "!join", reward: "Enter", word: null }, false).filter((p) => p.kind !== "words")).toEqual([
      { text: "!join", kind: "code" },
      { text: "Enter", kind: "reward" },
    ]);
  });

  it("sizes a prize and a name by their length", () => {
    expect([sizeFor("x".repeat(24), 24, 40), sizeFor("x".repeat(25), 24, 40), sizeFor("x".repeat(60), 24, 40)]).toEqual(["l", "m", "s"]);
  });
});

describe("the draw's shuffle", () => {
  it("steps fast at first and slower to the end, and its last step is at the end of the draw", () => {
    const at = Array.from({ length: SHUFFLE_STEPS }, (_, i) => shuffleStepAt(i + 1));
    expect(at[SHUFFLE_STEPS - 1]).toBe(GIVEAWAY_DRAW_MS);
    const gaps = at.map((t, i) => t - (at[i - 1] ?? 0));
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThan(gaps[i - 1]!);
    expect(shuffleStep(0)).toBe(0);
    expect(shuffleStep(GIVEAWAY_DRAW_MS - 1)).toBe(SHUFFLE_STEPS - 1);
    expect(shuffleStep(GIVEAWAY_DRAW_MS)).toBe(SHUFFLE_STEPS);
    expect(shuffleStep(60_000)).toBe(SHUFFLE_STEPS);
  });

  it("lands on the winner it is given, from whatever names it has", () => {
    expect(shuffleNames(SHUFFLE, "mossy_owl", SHUFFLE_STEPS).pick).toBe("mossy_owl");
    expect(shuffleNames(SHUFFLE, "Kettle_Kat", SHUFFLE_STEPS).pick).toBe("Kettle_Kat");
    // The step before shows another name; the names around the winner are its neighbours in the list.
    expect(shuffleNames(SHUFFLE, "mossy_owl", SHUFFLE_STEPS - 1).pick).toBe("tin_can_tom");
    expect(shuffleNames(SHUFFLE, "mossy_owl", SHUFFLE_STEPS)).toEqual({ before: "tin_can_tom", pick: "mossy_owl", after: "alexplays" });
    // A winner missing from the list (it never is) is still where it lands.
    expect(shuffleNames(["a", "b"], "c", SHUFFLE_STEPS).pick).toBe("c");
    expect(shuffleNames(["solo"], "solo", 3).pick).toBe("solo");
  });
});

describe("the Giveaway card (O-32)", () => {
  it("shows nothing without a giveaway, and says the drawing's open giveaway once there is one", () => {
    const h = harness();
    h.place("w", "giveaway-card", {});
    expect(h.shows("w")).toBeNull();
    const now = 1_000_000;
    h.timers.advance(now);
    h.place("w", "giveaway-card", { giveaway: sampleGiveawayOpen(now) });
    expect(h.says("w")).toMatchObject({
      texts: {
        ...{ label: "Giveaway", heading: "Elden Ring key (Steam)", time: "3:12", how: "Type !join or redeem Enter the giveaway" },
        ...{ count: "214", who: "Followers only", name: "", test: "Test" },
      },
      vars: { "--percent": 64 },
      classes: ["open", "timed"],
    });
    expect(h.rows("w", "piece").filter((piece) => !piece.endsWith("| "))).toEqual(["!join | code", "Enter the giveaway | reward"]);
    expect(h.rows("w", "entry")).toEqual(["Peat_and_Moss just now | newest", "DeeDeeBricks 4 s | ", "new_neighbour 9 s | "]);
  });

  it("follows S-O30's settings, and with no timer says no time", () => {
    const h = harness();
    const ten = Array.from({ length: 10 }, (_, i) => ({ name: `viewer${i}`, at: 0 }));
    h.place("w", "giveaway-card", { giveaway: open({ last: ten }) });
    expect(h.rows("w", "entry")).toHaveLength(3);
    h.place("w", "giveaway-card", { giveaway: open({ last: ten }), names: 5, showWho: false, title: "" });
    expect(h.rows("w", "entry")).toHaveLength(5);
    expect(h.says("w").texts).toMatchObject({ who: "", label: "" });
    h.place("w", "giveaway-card", { giveaway: open({ last: ten }), names: 0 });
    expect(h.rows("w", "entry")).toEqual([]);

    h.place("w", "giveaway-card", { giveaway: open({ endsAt: null }) });
    expect(h.says("w")).toMatchObject({ texts: { time: "", heading: "Elden Ring key (Steam)" }, classes: ["open"] });
    // Still ticking: how long ago each came in.
    h.timers.advance(5_000);
    expect(h.says("w").lists!.entry!.map((entry) => entry.texts.ago)).toEqual(["5 s", "5 s", "5 s"]);
  });

  it("keeps the names there when someone comes in: only the new one has just come", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open() });
    const marks = () => h.says("w").lists!.entry!.map(({ key, newness }) => [key, newness]);
    const before = marks();
    h.timers.advance(2_000);
    h.place("w", "giveaway-card", { giveaway: open({ count: 4, last: [{ name: "Rookwood", at: 2_000 }, ...open().last] }) });
    const [came, ...rest] = marks();
    expect(rest).toEqual(before.slice(0, 2));
    expect(before.map(([key]) => key)).not.toContain(came![0]);
    expect(h.rows("w", "entry")[0]).toBe("Rookwood just now | newest");
    expect(h.says("w").texts.count).toBe("4");
  });

  it("counts down once a second, says Last call for the last 10 seconds, and uses no animation frames", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open() });
    h.timers.advance(49_000);
    expect(h.says("w")).toMatchObject({ texts: { time: "0:11" }, classes: ["open", "timed"] });
    h.timers.advance(1_000);
    expect(h.says("w")).toMatchObject({
      texts: { heading: "Last call", time: "0:10", how: "Type !join now", prize: "Elden Ring key (Steam)", who: "" },
      classes: ["open", "last-call", "timed"],
    });
    expect(h.rows("w", "entry")).toEqual([]);
    h.timers.advance(5_000);
    expect(h.says("w")).toMatchObject({ texts: { time: "0:05" }, vars: { "--percent": 8.33 } });
    expect(h.frameSource.pending()).toBe(0);
  });

  it("says entries are closed, then shuffles for the draw's time and lands on the winner", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open() });
    h.timers.advance(60_000);
    h.place("w", "giveaway-card", { giveaway: { phase: "closed", id: "gr-run001", prize: "Elden Ring key (Steam)", count: 231, test: false } });
    expect(h.says("w")).toMatchObject({ texts: { heading: "Entries closed", count: "231", status: "Drawing soon", how: "" }, classes: ["closed"] });

    h.place("w", "giveaway-card", { giveaway: drawing(60_000) });
    expect(h.says("w").texts).toMatchObject({ heading: "Drawing a winner", count: "231", status: "Good luck!" });
    const seen = new Set<string>();
    for (let t = 0; t < GIVEAWAY_DRAW_MS; t += 50) {
      seen.add(h.says("w").texts.name!);
      expect(h.says("w").classes).not.toContain("landed");
      h.timers.advance(50);
    }
    expect(seen.size).toBe(SHUFFLE.length);
    expect(h.says("w")).toMatchObject({ texts: { name: "mossy_owl", before: "tin_can_tom", after: "alexplays" }, classes: ["drawing", "landed"] });
    // Landed, it waits for the Core's winner: no more steps.
    expect(h.timers.pending()).toBe(0);
    expect(h.frameSource.pending()).toBe(0);
  });

  it("draws a page loaded mid-draw where the draw is, the same as one that watched it all", () => {
    const watched = harness();
    watched.place("w", "giveaway-card", { giveaway: drawing(0) });
    watched.timers.advance(3_100);
    const loaded = harness();
    loaded.timers.advance(3_100);
    loaded.place("w", "giveaway-card", { giveaway: drawing(0) });
    expect(loaded.says("w").texts).toEqual(watched.says("w").texts);
    loaded.timers.advance(GIVEAWAY_DRAW_MS);
    expect(loaded.says("w").texts.name).toBe("mossy_owl");
  });

  it("steps aside into a small tag while the names spin on the Wheel (O-33)", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: drawing(0, { onWheel: true, count: 31 }) });
    expect(h.says("w")).toMatchObject({ texts: { heading: "Elden Ring key (Steam)", count: "31", name: "", time: "" }, classes: ["on-wheel"] });
    expect(h.timers.pending()).toBe(0);
    // The wheel lands; the card shows the winner after.
    h.place("w", "giveaway-card", { giveaway: winner(null) });
    expect(h.says("w")).toMatchObject({ texts: { name: "mossy_owl" }, classes: ["won"] });
  });

  it("says the winner with the claim countdown, and stops when that is over", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: winner(42_000) });
    expect(h.says("w")).toMatchObject({
      texts: { label: "Giveaway winner", name: "mossy_owl", prize: "Elden Ring key (Steam)", status: "Type in chat to claim", time: "0:42" },
      classes: ["won", "timed"],
    });
    h.timers.advance(2_000);
    expect(h.says("w").texts.time).toBe("0:40");
    h.timers.advance(40_000);
    expect(h.says("w")).toMatchObject({ texts: { status: "", time: "" }, classes: ["won"] });
    expect(h.timers.pending()).toBe(0);

    h.place("w", "giveaway-card", { giveaway: winner(100_000), showClaim: false });
    expect(h.says("w").texts).toMatchObject({ status: "", time: "" });
  });

  it("shows several winners one after another, each with its own reveal, and goes after the last is accepted", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: winner(null, { place: 1, of: 2 }) });
    const first = h.says("w");
    expect(first.texts.label).toBe("Giveaway winner 1 of 2");
    h.timers.advance(1_000);
    h.place("w", "giveaway-card", { giveaway: accepted(16_000, { place: 1, of: 2 }) });
    expect(h.says("w")).toMatchObject({ texts: { status: "Congratulations!" }, classes: ["won", "accepted"], newness: first.newness });
    h.timers.advance(15_000);
    expect(h.says("w").classes).toContain("going");
    h.timers.advance(400);
    expect(h.shows("w")).toBeNull();
    // The same accepted winner published again does not bring the card back.
    h.place("w", "giveaway-card", { giveaway: accepted(16_000, { place: 1, of: 2 }), look: "neon" });
    expect(h.shows("w")).toBeNull();
    expect(h.host.busy()).toBe(false);

    // The second winner of the same giveaway comes in for its own reveal.
    h.place("w", "giveaway-card", { giveaway: winner(null, { place: 2, of: 2, winner: "Rookwood" }) });
    expect(h.says("w").texts).toMatchObject({ label: "Giveaway winner 2 of 2", name: "Rookwood" });
    expect(h.says("w").newness).not.toBe(first.newness);
    expect(h.host.busy()).toBe(true);
  });

  it("goes when the giveaway is cancelled, and another giveaway is another card", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open() });
    const { card } = h.says("w");
    h.place("w", "giveaway-card", { giveaway: open({ id: "gr-run002", prize: "Sticker pack" }) });
    expect(h.says("w").card).not.toBe(card);
    expect(h.says("w").texts.heading).toBe("Sticker pack");
    h.place("w", "giveaway-card", { giveaway: null });
    expect(h.says("w").classes).toContain("going");
    h.timers.advance(400);
    expect(h.shows("w")).toBeNull();
  });

  it("cuts names at 25 characters, wherever they show, and has the winner's smaller", () => {
    const h = harness();
    const long = "A_very_long_name_from_elsewhere_123";
    const cut = `${long.slice(0, 24)}…`;
    h.place("w", "giveaway-card", { giveaway: open({ last: [{ name: long, at: 0 }] }) });
    expect(h.says("w").lists!.entry![0]!.texts.name).toBe(cut);
    h.place("w", "giveaway-card", { giveaway: drawing(0, { shuffle: [long, "b"], winner: long }) });
    h.timers.advance(GIVEAWAY_DRAW_MS);
    expect(h.says("w").texts.name).toBe(cut);
    h.place("w", "giveaway-card", { giveaway: winner(null, { winner: long }) });
    expect(h.says("w")).toMatchObject({ texts: { name: cut }, classes: ["won", "longer"] });
  });

  it("has a long prize smaller so it keeps to two lines, whether it is the heading or by the winner", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open({ prize: "A".repeat(60) }) });
    expect(h.says("w").classes).toEqual(["open", "timed", "longer", "longer-prize"]);
    h.place("w", "giveaway-card", { giveaway: winner(null, { prize: "A".repeat(30) }) });
    expect(h.says("w").classes).toEqual(["won", "long-prize"]);
  });
});
