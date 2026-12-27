/** The Giveaway card on the overlay page (O-32, S-O30): its settings, each phase, the shuffle landing, names cut, and going. */
import { describe, expect, it } from "vitest";
import { GIVEAWAY_CARD_DEFAULTS, GIVEAWAY_DRAW_MS, sampleGiveawayOpen, type GiveawayOnStream } from "@showsteward/protocol";
import { widgetHarness } from "../testing/fake-dom.js";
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
const harness = () => widgetHarness([giveawayCard]);
const texts = (els: { textContent: string }[]) => els.map((e) => e.textContent);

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
    expect(parsed.ok && parsed.value).toEqual({ look: "marquee", settings: GIVEAWAY_CARD_DEFAULTS, giveaway: null });
    expect(parseGiveawayCardProps({ names: 4 }).ok).toBe(false);
    expect(parseGiveawayCardProps({ winnerSeconds: 10 }).ok).toBe(false);
    expect(parseGiveawayCardProps({ winnerSeconds: 5 }).ok).toBe(true);
    expect(parseGiveawayCardProps({ title: "x".repeat(41) }).ok).toBe(false);
    expect(parseGiveawayCardProps({ look: "pink" }).ok).toBe(false);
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
  it("shows nothing without a giveaway, and comes in with the drawing's open giveaway", () => {
    const h = harness();
    h.place("w", "giveaway-card", {});
    const root = h.root("w");
    expect(root.find("ss-giveaway__card")).toHaveLength(0);
    const now = 1_000_000;
    h.timers.advance(now);
    h.place("w", "giveaway-card", { giveaway: sampleGiveawayOpen(now) });
    const card = root.one("ss-giveaway__card");
    expect(card?.className).toContain("is-coming");
    expect(card?.dataset.phase).toBe("open");
    expect(root.one("ss-giveaway__label-words")?.textContent).toBe("Giveaway");
    expect(root.one("ss-giveaway__what")?.textContent).toBe("Elden Ring key (Steam)");
    expect(root.one("ss-giveaway__time")?.textContent).toBe("3:12");
    expect(root.one("ss-giveaway__fill")?.styles.get("--ss-giveaway-p")).toBe("64%");
    expect(root.one("ss-giveaway__how")?.textContent).toBe("Type !join or redeem Enter the giveaway");
    expect(root.one("ss-giveaway__code")?.textContent).toBe("!join");
    expect(root.one("ss-giveaway__reward")?.textContent).toBe("Enter the giveaway");
    expect(texts(root.find("ss-giveaway__name"))).toEqual(["Peat_and_Moss", "DeeDeeBricks", "new_neighbour"]);
    expect(texts(root.find("ss-giveaway__ago"))).toEqual(["just now", "4 s", "9 s"]);
    expect(root.find("is-new").map((r) => r.one("ss-giveaway__name")?.textContent)).toEqual(["Peat_and_Moss"]);
    expect(root.one("ss-giveaway__left")?.textContent).toBe("214 entered");
    expect(root.one("ss-giveaway__right")?.textContent).toBe("Followers only");
    expect(root.one("ss-giveaway__shuffle")?.hidden).toBe(true);
    expect(root.one("ss-giveaway__winner")?.hidden).toBe(true);
    // A test is marked as one.
    expect(root.one("ss-live__test")?.textContent).toBe("Test");
  });

  it("follows S-O30's settings, and with no timer shows no time and no bar", () => {
    const h = harness();
    const ten = Array.from({ length: 10 }, (_, i) => ({ name: `viewer${i}`, at: 0 }));
    h.place("w", "giveaway-card", { giveaway: open({ last: ten }) });
    const root = h.root("w");
    expect(root.find("ss-giveaway__name")).toHaveLength(3);
    h.place("w", "giveaway-card", { giveaway: open({ last: ten }), names: 5, showWho: false, title: "" });
    expect(texts(root.find("ss-giveaway__name"))).toEqual(["viewer0", "viewer1", "viewer2", "viewer3", "viewer4"]);
    expect(root.one("ss-giveaway__right")?.hidden).toBe(true);
    expect(root.one("ss-giveaway__label")?.hidden).toBe(true);
    h.place("w", "giveaway-card", { giveaway: open({ last: ten }), names: 0 });
    expect(root.one("ss-giveaway__list")?.hidden).toBe(true);
    expect(root.one("ss-giveaway__left")?.textContent).toBe("3 entered");

    h.place("w", "giveaway-card", { giveaway: open({ endsAt: null }) });
    expect(root.one("ss-giveaway__time")?.hidden).toBe(true);
    expect(root.one("ss-giveaway__bar")?.hidden).toBe(true);
    expect(root.one("ss-giveaway__what")?.textContent).toBe("Elden Ring key (Steam)");
    // Still ticking: how long ago each came in.
    h.timers.advance(5_000);
    expect(texts(root.find("ss-giveaway__ago"))).toEqual(["5 s", "5 s", "5 s"]);
  });

  it("keeps the names there when someone comes in: only the new one slides in and is lit", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open() });
    const root = h.root("w");
    const before = root.find("ss-giveaway__row");
    expect(root.find("is-arriving")).toHaveLength(0); // a page loaded mid-giveaway does not replay it
    h.timers.advance(2_000);
    h.place("w", "giveaway-card", { giveaway: open({ count: 4, last: [{ name: "Rookwood", at: 2_000 }, ...open().last] }) });
    const after = root.find("ss-giveaway__row");
    expect(after.slice(1, 3)).toEqual(before.slice(0, 2));
    expect(after).toHaveLength(3);
    expect(after[0]?.one("ss-giveaway__name")?.textContent).toBe("Rookwood");
    expect(root.find("is-arriving")).toEqual([after[0]]);
    expect(root.find("is-new")).toEqual([after[0]]);
    expect(root.one("ss-giveaway__left")?.textContent).toBe("4 entered");
  });

  it("counts down once a second, says Last call for the last 10 seconds, and uses no animation frames", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open() });
    const root = h.root("w");
    h.timers.advance(49_000);
    expect(root.one("ss-giveaway__time")?.textContent).toBe("0:11");
    expect(root.one("ss-giveaway__card")?.dataset.phase).toBe("open");
    h.timers.advance(1_000);
    expect(root.one("ss-giveaway__card")?.dataset.phase).toBe("last");
    expect(root.one("ss-giveaway__what")?.textContent).toBe("Last call");
    expect(root.one("ss-giveaway__time")?.textContent).toBe("0:10");
    expect(root.one("ss-giveaway__how")?.textContent).toBe("Type !join now");
    expect(root.one("ss-giveaway__list")?.hidden).toBe(true);
    expect(root.one("ss-giveaway__left")?.textContent).toBe("Elden Ring key (Steam)");
    expect(root.one("ss-giveaway__right")?.textContent).toBe("3 entered");
    h.timers.advance(5_000);
    expect(root.one("ss-giveaway__time")?.textContent).toBe("0:05");
    expect(root.one("ss-giveaway__fill")?.styles.get("--ss-giveaway-p")).toBe("8.33%");
    expect(h.frameSource.pending()).toBe(0);
  });

  it("says entries are closed, then shuffles for the draw's time and lands on the winner", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open() });
    const root = h.root("w");
    h.timers.advance(60_000);
    h.place("w", "giveaway-card", { giveaway: { phase: "closed", id: "gr-run001", prize: "Elden Ring key (Steam)", count: 231, test: false } });
    expect(root.one("ss-giveaway__card")?.dataset.phase).toBe("closed");
    expect(root.one("ss-giveaway__what")?.textContent).toBe("Entries closed");
    expect(root.one("ss-giveaway__time")?.textContent).toBe("231 in");
    expect(texts([root.one("ss-giveaway__left")!, root.one("ss-giveaway__right")!])).toEqual(["Elden Ring key (Steam)", "Drawing soon"]);
    expect(root.one("ss-giveaway__how")?.hidden).toBe(true);

    h.place("w", "giveaway-card", { giveaway: drawing(60_000) });
    const card = root.one("ss-giveaway__card");
    expect(card?.dataset.phase).toBe("drawing");
    expect(root.one("ss-giveaway__what")?.textContent).toBe("Drawing a winner");
    expect(root.one("ss-giveaway__time")?.textContent).toBe("231 in");
    expect(texts([root.one("ss-giveaway__left")!, root.one("ss-giveaway__right")!])).toEqual(["Elden Ring key (Steam)", "Good luck!"]);
    const shuffle = root.one("ss-giveaway__shuffle")!;
    expect(shuffle.hidden).toBe(false);
    const seen = new Set<string>();
    let landedEarly = false;
    for (let t = 0; t < GIVEAWAY_DRAW_MS; t += 50) {
      seen.add(root.one("ss-giveaway__pick")!.textContent);
      if (shuffle.classList.contains("is-landed")) landedEarly = true;
      h.timers.advance(50);
    }
    expect(landedEarly).toBe(false);
    expect(seen.size).toBe(SHUFFLE.length);
    expect(root.one("ss-giveaway__pick")?.textContent).toBe("mossy_owl");
    expect(shuffle.classList.contains("is-landed")).toBe(true);
    expect(texts(root.find("ss-giveaway__near"))).toEqual(["tin_can_tom", "alexplays"]);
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
    const shown = (h: ReturnType<typeof harness>) => [h.root("w").one("ss-giveaway__pick")?.textContent, ...texts(h.root("w").find("ss-giveaway__near"))];
    expect(shown(loaded)).toEqual(shown(watched));
    expect(loaded.root("w").one("ss-giveaway__card")?.className).not.toContain("is-coming");
    loaded.timers.advance(GIVEAWAY_DRAW_MS);
    expect(loaded.root("w").one("ss-giveaway__pick")?.textContent).toBe("mossy_owl");
  });

  it("steps aside into a small tag while the names spin on the Wheel (O-33)", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: drawing(0, { onWheel: true, count: 31 }) });
    const root = h.root("w");
    expect(root.one("ss-giveaway__card")?.dataset.phase).toBe("aside");
    expect(root.one("ss-giveaway__what")?.textContent).toBe("Elden Ring key (Steam)");
    expect(root.one("ss-giveaway__left")?.textContent).toBe("31 entered");
    expect(root.one("ss-giveaway__shuffle")?.hidden).toBe(true);
    expect(root.one("ss-giveaway__time")?.hidden).toBe(true);
    expect(h.timers.pending()).toBe(0);
    // The wheel lands; the card shows the winner after.
    h.place("w", "giveaway-card", { giveaway: winner(null) });
    expect(root.one("ss-giveaway__card")?.dataset.phase).toBe("winner");
    expect(root.one("ss-giveaway__winner")?.textContent).toBe("mossy_owl");
  });

  it("shows the winner with the claim countdown, and nothing over the name", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: winner(42_000) });
    const root = h.root("w");
    const card = root.one("ss-giveaway__card")!;
    expect(card.dataset.phase).toBe("winner");
    expect(root.one("ss-giveaway__label-words")?.textContent).toBe("Giveaway winner");
    const name = root.one("ss-giveaway__winner")!;
    expect(name.textContent).toBe("mossy_owl");
    expect(name.children).toHaveLength(1); // the name as text, and nothing else in it
    expect(name.className).toContain("is-revealed");
    expect(root.one("ss-giveaway__prize")?.textContent).toBe("wins Elden Ring key (Steam)");
    expect(texts([root.one("ss-giveaway__left")!, root.one("ss-giveaway__right")!])).toEqual(["Type in chat to claim", "0:42"]);
    expect(root.one("ss-giveaway__head")?.hidden).toBe(true);
    expect(root.one("ss-giveaway__list")?.hidden).toBe(true);
    h.timers.advance(2_000);
    expect(root.one("ss-giveaway__right")?.textContent).toBe("0:40");
    h.timers.advance(40_000);
    expect(root.one("ss-giveaway__foot")?.hidden).toBe(true);
    expect(h.timers.pending()).toBe(0);

    h.place("w", "giveaway-card", { giveaway: winner(100_000), showClaim: false });
    expect(root.one("ss-giveaway__foot")?.hidden).toBe(true);
    h.place("w", "giveaway-card", { giveaway: winner(null) });
    expect(root.one("ss-giveaway__foot")?.hidden).toBe(true);
  });

  it("shows several winners one after another, each with its own reveal, and goes after the last is accepted", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: winner(null, { place: 1, of: 2 }) });
    const root = h.root("w");
    expect(root.one("ss-giveaway__label-words")?.textContent).toBe("Giveaway winner 1 of 2");
    h.timers.advance(1_000);
    h.place("w", "giveaway-card", { giveaway: accepted(16_000, { place: 1, of: 2 }) });
    const card = root.one("ss-giveaway__card")!;
    expect(card.dataset.phase).toBe("accepted");
    expect(root.one("ss-giveaway__left")?.textContent).toBe("Congratulations!");
    h.timers.advance(15_000);
    expect(card.className).toContain("is-going");
    h.timers.advance(400);
    expect(root.find("ss-giveaway__card")).toHaveLength(0);
    // The same accepted winner published again does not bring the card back.
    h.place("w", "giveaway-card", { giveaway: accepted(16_000, { place: 1, of: 2 }), look: "neon" });
    expect(root.find("ss-giveaway__card")).toHaveLength(0);
    expect(h.host.busy()).toBe(false);

    // The second winner of the same giveaway comes in for its own reveal.
    h.place("w", "giveaway-card", { giveaway: winner(null, { place: 2, of: 2, winner: "Rookwood" }) });
    expect(root.one("ss-giveaway__label-words")?.textContent).toBe("Giveaway winner 2 of 2");
    expect(root.one("ss-giveaway__winner")?.textContent).toBe("Rookwood");
    expect(h.host.busy()).toBe(true);
  });

  it("goes when the giveaway is cancelled, and another giveaway replaces it at once", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open() });
    const root = h.root("w");
    h.place("w", "giveaway-card", { giveaway: open({ id: "gr-run002", prize: "Sticker pack" }) });
    expect(root.find("ss-giveaway__card")).toHaveLength(1);
    expect(root.one("ss-giveaway__what")?.textContent).toBe("Sticker pack");
    h.place("w", "giveaway-card", { giveaway: null });
    expect(root.one("ss-giveaway__card")?.className).toContain("is-going");
    h.timers.advance(400);
    expect(root.find("ss-giveaway__card")).toHaveLength(0);
  });

  it("puts names in as text and cuts them at 25 characters, wherever they show", () => {
    const h = harness();
    const long = "A_very_long_name_from_elsewhere_123";
    const markup = "<img src=x onerror=alert(1)>";
    h.place("w", "giveaway-card", {
      giveaway: open({
        last: [
          { name: long, at: 0 },
          { name: markup, at: 0 },
        ],
      }),
    });
    const root = h.root("w");
    expect(texts(root.find("ss-giveaway__name"))).toEqual([`${long.slice(0, 24)}…`, `${markup.slice(0, 24)}…`]);
    expect(root.all().some((e) => e.tagName === "img")).toBe(false);
    h.place("w", "giveaway-card", { giveaway: drawing(0, { shuffle: [long, "b"], winner: long }) });
    h.timers.advance(GIVEAWAY_DRAW_MS);
    expect(root.one("ss-giveaway__pick")?.textContent).toBe(`${long.slice(0, 24)}…`);
    h.place("w", "giveaway-card", { giveaway: winner(null, { winner: long }) });
    expect(root.one("ss-giveaway__winner")?.textContent).toBe(`${long.slice(0, 24)}…`);
    expect(root.one("ss-giveaway__winner")?.dataset.size).toBe("s");
  });

  it("gives a long prize a smaller size so it keeps to two lines", () => {
    const h = harness();
    h.place("w", "giveaway-card", { giveaway: open({ prize: "A".repeat(60) }) });
    expect(h.root("w").one("ss-giveaway__what")?.dataset.size).toBe("s");
    h.place("w", "giveaway-card", { giveaway: open({ prize: "Sticker pack" }) });
    expect(h.root("w").one("ss-giveaway__what")?.dataset.size).toBe("l");
    h.place("w", "giveaway-card", { giveaway: winner(null, { prize: "A".repeat(60) }) });
    expect(h.root("w").one("ss-giveaway__prize")?.dataset.size).toBe("s");
  });
});
