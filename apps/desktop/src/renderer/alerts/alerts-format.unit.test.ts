import { ALERT_TYPES, alertPlays, alertSummary } from "@showsteward/protocol";
import { builtInLibrary } from "@showsteward/player";
import { describe, expect, it } from "vitest";
import { playsSound } from "../commands/commands-format.js";
import {
  amountShown,
  animationFacts,
  animationSoundLabel,
  catchesEverything,
  charactersFitting,
  cutTail,
  fitGuide,
  fitNotes,
  groupAlerts,
  isBuiltInAnimationId,
  lineSample,
  listenAsset,
  missingAnimation,
  moved,
  newVariation,
  overlapNote,
  playBlocked,
  rangeInFull,
  rangeWords,
  readDrafts,
  readSample,
  ruleBlocks,
  sampleAmount,
  sampleFields,
  sampleLayout,
  secondLineHelp,
  soundChoice,
  soundOf,
  swapLines,
  tryChipText,
  variationsCell,
  variationsLine,
  variationsSummary,
  withCatalogueSound,
  type AnimationOption,
} from "./alerts-format.js";

const cheers = [
  { min: 1000, max: null },
  { min: 100, max: 999 },
  { min: 1, max: 99 },
];
const gifts = [
  { min: 20, max: null },
  { min: 5, max: null },
  { min: 1, max: null },
];

describe("variation words", () => {
  it("reads ranges and the S-10 summary smallest first", () => {
    expect(rangeWords("bits", { min: 1000, max: null }, null)).toBe("1,000 or more");
    expect(rangeWords("money", { min: 5, max: 19.99 }, "GBP")).toBe("£5 to £19.99");
    expect(rangeWords("tier", { min: 2, max: 2 }, null)).toBe("Tier 2");
    // Away from its column of amounts, with what they are of.
    expect([rangeInFull("bits", { min: 1000, max: null }, null), rangeInFull("bits", { min: 1, max: 99 }, null)]).toEqual([
      ...["1,000 bits or more", "1 to 99 bits"],
    ]);
    expect([rangeInFull("money", { min: 5, max: null }, "GBP"), rangeInFull("tier", { min: 2, max: 2 }, null)]).toEqual(["£5 or more", "Tier 2"]);
    expect(variationsSummary("cheer", "bits", cheers, null)).toBe("You have 3 variations: 1 to 99, 100 to 999, and 1,000 or more.");
    expect(variationsSummary("cheer", "bits", [], null)).toBe("None yet, so every cheer plays the main alert.");
  });

  it("fills the S-09 cell", () => {
    expect(variationsCell(3, "bits")).toEqual({ text: "3 by amount", link: true });
    expect(variationsCell(0, "bits")).toEqual({ text: "None", link: false });
    expect(variationsCell(0, "per-reward")).toEqual({ text: "Set per reward", link: false });
  });

  it("explains overlaps, the try chip, and when nothing is left for the main alert", () => {
    expect(overlapNote("gift", "gifts", gifts, 5, null, "alexplays")).toBe("alexplays gifting 5 subs fits line 2 and line 3. Line 2 is higher, so it wins.");
    expect(overlapNote("cheer", "bits", cheers, 250, null, "alexplays")).toBeNull();
    expect(tryChipText("Uses line 2: 100 to 999")).toBe("uses line 2: 100 to 999");
    expect(tryChipText("Nothing fits, so the main alert plays.")).toBe("Nothing fits, so the main alert plays.");
    expect(catchesEverything("gifts", gifts)).toBe(true);
    expect(catchesEverything("bits", cheers)).toBe(false);
  });
});

describe("editing variations", () => {
  it("reads typed lines and names the first bad one", () => {
    expect(readDrafts([{ key: 1, min: "1,000", max: null, animation: "a" }])).toEqual({ ok: true, variations: [{ min: 1000, max: null, animation: "a" }] });
    expect(
      readDrafts([
        { key: 1, min: "5", max: "", animation: "a" },
        { key: 2, min: "lots", max: null, animation: "a" },
      ]),
    ).toEqual({
      ok: false,
      line: 2,
      error: "Line 2: enter the lowest amount using digits only.",
    });
  });

  it("adds below the lowest line and moves lines", () => {
    expect(newVariation(cheers.slice(0, 2), "a")).toEqual({ min: 1, max: 99, animation: "a" });
    expect(newVariation(cheers, "a")).toEqual({ min: 1, max: null, animation: "a" });
    expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moved(["a", "b"], 0, 5)).toEqual(["a", "b"]);
  });
});

describe("the editor", () => {
  it("swaps only the lines still the old animation's own", () => {
    const from = { lines: { main: "{user} cheered", second: "{message}" } } as unknown as AnimationOption;
    const to = { lines: { main: "NEW {user}", second: null } } as unknown as AnimationOption;
    expect(swapLines({ main: "{user} cheered", second: "my words" }, from, to)).toEqual({ main: "NEW {user}", second: "my words" });
    expect(swapLines({ main: "{user} cheered", second: "{message}" }, from, to)).toEqual({ main: "NEW {user}", second: "" });
  });

  it("keeps only sample values the Core can take", () => {
    expect(readSample({ user: "alexplays", amount: "250", tier: "4", currency: "gbp", months: "" })).toEqual({
      user: "alexplays",
      amount: 250,
      currency: "GBP",
    });
  });

  it("tests a watch streak line with its own streak, and gives the newer alerts' values their boxes", () => {
    expect(lineSample("streak", { min: 50, max: null })).toEqual({ streak: 50 });
    expect(lineSample("money", { min: 0, max: 2.5 })).toEqual({ amount: 2.5 });
    expect(sampleAmount("streak", { user: "mossy_owl", streak: 5 })).toBe(5);
    const streaks = [
      { min: 10, max: null },
      { min: 5, max: null },
    ];
    expect(overlapNote("watch-streak", "streak", streaks, 12, null, "mossy_owl")).toBe(
      "A streak of 12 streams fits line 1 and line 2. Line 1 is higher, so it wins.",
    );
    expect(sampleFields({ user: "Kettle_Kat", kind: "gift", tier: 1, gifter: "alexplays" }).map((f) => [f.label, f.value])).toEqual([
      ["{user}", "Kettle_Kat"],
      ["{kind}", "gifted sub"],
      ["{tier}", "1"],
      ["{gifter}", "alexplays"],
    ]);
    expect(readSample({ streak: "0", badge: "10,000", kind: "Prime sub", gifter: "Sam" })).toEqual({ badge: 10_000, kind: "prime", gifter: "Sam" });
  });

  it("gives a membership's and an order's values their boxes, named for what they fill, and speaks of each payment by name", () => {
    const boxes = sampleFields({ user: "Ada", amount: 4, currency: "GBP", tierName: "Gold", message: "hi" }, "membership");
    expect(boxes.map((f) => [f.key, f.label, f.value])).toEqual([
      ["user", "{user}", "Ada"],
      ["tierName", "{tier}", "Gold"],
      ["amount", "{amount}", "£4.00"],
      ["message", "{message}", "hi"],
    ]);
    expect(readSample(Object.fromEntries(boxes.map((f) => [f.key, f.value])))).toEqual({ user: "Ada", amount: 4, tierName: "Gold", message: "hi" });
    expect(sampleLayout(boxes, "membership")).toMatchObject({ heading: "Sample", pairs: boxes, whole: [] });
    const commission = sampleLayout(sampleFields({ user: "Ada", amount: 30, currency: "GBP", message: "a portrait" }, "commission"), "commission");
    expect([commission.pairs.map((f) => f.value), commission.whole.map((f) => f.key)]).toEqual([["Ada", "£30.00"], ["message"]]);
    expect(sampleFields({ user: "Ada", amount: 5, currency: "GBP" }, "donation").map((f) => f.value)).toEqual(["Ada", "5", "GBP"]);
    expect([secondLineHelp("shop-order"), secondLineHelp("follow")]).toEqual([
      "The big line is the amount. Use {message} to show what the buyer wrote.",
      "Left empty, the second line is hidden.",
    ]);
    expect(readSample({ items: "3" })).toEqual({ items: 3 });
    expect(readSample({ items: "0" })).toEqual({});
    expect(variationsSummary("shop-order", "money", [], "GBP")).toBe("None yet, so every order plays the main alert.");
    const lines = [
      { min: 10, max: null },
      { min: 5, max: null },
    ];
    expect(overlapNote("shop-order", "money", lines, 12, "GBP", "")).toMatch(/^An order of £12 fits/);
    expect(overlapNote("membership", "money", lines, 12, "GBP", "")).toMatch(/^A membership of £12 fits/);
  });

  it("shows the rule the Core makes of an alert", () => {
    const blocks = ruleBlocks(
      { key: "cheer", events: ["twitch.cheer"], variationBy: "bits" },
      { animationName: "Marquee · Cheer", withSound: false, variations: cheers.slice(2), currency: null },
    );
    expect(blocks.triggers).toEqual([{ title: "Someone cheers", detail: "Any amount of bits" }]);
    expect(blocks.checks).toEqual([
      { title: "Variations", detail: "1 amount range, from 1 to 99 bits. The first that fits picks the animation.", variations: true },
    ]);
    expect(blocks.actions).toEqual([{ title: 'Play "Marquee · Cheer"', detail: "In the Alerts lane, no sound, unless a variation fits" }]);
  });
});

describe("Advanced, for every kind of alert", () => {
  const plain = { animationName: "A", withSound: true, variations: [], currency: null };

  it("has words for every event an alert starts from, never its code", () => {
    for (const type of ALERT_TYPES) for (const t of ruleBlocks(type, plain).triggers) expect(t.title, type.key).not.toMatch(/[._]/);
  });

  it("says a watch streak has to be long enough", () => {
    const streak = ALERT_TYPES.find((t) => t.key === "watch-streak")!;
    expect(ruleBlocks(streak, plain).checks[0]).toEqual({ title: "Streak is 5 or more", detail: "Anything less plays nothing" });
    expect(
      ruleBlocks(
        ALERT_TYPES.find((t) => t.key === "cheer")!,
        plain,
      ).checks,
    ).toEqual([]);
  });
});

describe("the big wins (S-09-wins, S-10-wins, decision record 60)", () => {
  const slots = ALERT_TYPES.find((t) => t.key === "slots-jackpot")!;
  const heist = ALERT_TYPES.find((t) => t.key === "big-heist")!;

  it("gives a heist's sample its own card, with who got away on a line of its own, and keeps the points name out", () => {
    const boxes = sampleFields(heist.sample, "big-heist");
    expect(boxes.map((f) => f.label)).toEqual(["{user}", "{won}", "{crew}", "{winners}"]);
    const card = sampleLayout(boxes, "big-heist");
    expect([card.heading, card.pairs.map((f) => f.key), card.whole.map((f) => f.key)]).toEqual(["Sample heist", ["user", "won", "crew"], ["winners"]]);
    const jackpot = sampleLayout(sampleFields(slots.sample, "slots-jackpot"), "slots-jackpot");
    expect([jackpot.heading, jackpot.pairs.map((f) => f.key)]).toEqual(["Sample viewer", ["user", "won", "bet"]]);
    expect(readSample({ won: "6,400", crew: "0", winners: "Ada, Sam", bet: "50" })).toEqual({ won: 6400, winners: "Ada, Sam", bet: 50 });
  });

  it("shows a heist's Only for as a check in Advanced", () => {
    const blocks = ruleBlocks(heist, { animationName: "Marquee · Big win", withSound: true, variations: [], currency: null, onlyFor: 5000 });
    expect(blocks.triggers).toEqual([{ title: "A heist crew takes home a big win", detail: null }]);
    expect(blocks.checks).toEqual([{ title: "Coins taken home is 5,000 or more", detail: "Smaller heists are said in chat without an alert" }]);
    expect(ruleBlocks(slots, { animationName: "A", withSound: true, variations: [], currency: null }).checks).toEqual([]);
  });

  it("names the heist's own currency in Only for, the S-09 summary and the S-10 line, not always Coins", () => {
    const blocks = ruleBlocks(heist, { animationName: "A", withSound: true, variations: [], currency: null, onlyFor: 8000, points: "Gems" });
    expect(blocks.checks[0]?.title).toBe("Gems taken home is 8,000 or more");
    expect(alertSummary(heist, 8000, "Gems")).toBe("A heist crew takes home 8,000 Gems or more");
    expect(alertSummary(heist, null, "Gems")).toBe("A heist crew takes home a lot of Gems");
    expect(alertPlays(heist, "Gems")).toBe("Plays when a heist crew takes home a lot of Gems between them, after the heist card shows who got away.");
    // As drawn while the streamer keeps the name a new copy starts with.
    expect(alertSummary(heist, 5000)).toBe("A heist crew takes home 5,000 Coins or more");
    expect(alertPlays(heist)).toBe(heist.plays);
    expect(alertSummary(slots, null, "Gems")).toBe("Someone hits the top prize at slots");
    expect(alertPlays(slots, "Gems")).toBe(slots.plays);
  });
});

describe("the sound list (S-10 and S-13 Sound)", () => {
  const coin = { builtIn: true, sound: { id: "coin-drop", name: "Coin drop" } } as unknown as AnimationOption;
  const mine = { builtIn: false, sound: null } as unknown as AnimationOption;

  it("writes every kind of sound as one value and reads it back, with the file Listen plays and the first line's words", () => {
    const sounds = [{ source: "animation" }, { source: "none" }, { source: "library", id: "soft-chime" }, { source: "file", asset: "my-horn.mp3" }] as const;
    expect(sounds.map((s) => soundChoice(s))).toEqual(["animation", "none", "library:soft-chime", "file:my-horn.mp3"]);
    expect(sounds.map((s) => soundOf(soundChoice(s)))).toEqual(sounds);
    expect([soundOf("choose-file"), soundOf("file:"), soundOf("library:")]).toEqual([null, null, null]);
    expect([
      listenAsset("animation", coin),
      listenAsset("library:soft-chime", mine),
      listenAsset("file:my-horn.mp3", coin),
      listenAsset("animation", mine),
      listenAsset("none", coin),
    ]).toEqual(["coin-drop.ogg", "soft-chime.ogg", "my-horn.mp3", null, null]);
    expect([animationSoundLabel(coin), animationSoundLabel(mine), animationSoundLabel({ builtIn: true, sound: null } as unknown as AnimationOption)]).toEqual([
      "Coin drop (comes with the animation)",
      "Comes with the animation",
      "The animation's own sound (it has none)",
    ]);
    // A command's animation plays with a sound when one is chosen, or when it comes with one and that is kept.
    expect([
      playsSound({ source: "animation" }, true),
      playsSound({ source: "none" }, true),
      playsSound({ source: "library", id: "x" }, false),
      playsSound({ source: "animation" }, false),
    ]).toEqual([true, false, true, false]);
  });

  it("gives a copy of a built-in the sound that came with it, as a layer of its own", () => {
    const cheer = builtInLibrary().get("marquee-cheer");
    if (!cheer) throw new Error("no Marquee cheer");
    const copy = withCatalogueSound(cheer, coin, "alerts", 0.7);
    expect(copy.layers.slice(0, -1)).toEqual(cheer.layers);
    expect(copy.layers.at(-1)).toMatchObject({ type: "sound", asset: "coin-drop.ogg", name: "Coin drop", volume: 0.7, bus: "alerts", whenMuted: "silent" });
    expect(withCatalogueSound(copy, coin, "alerts", 0.7)).toBe(copy);
    expect(withCatalogueSound(cheer, mine, "alerts", 1)).toBe(cheer);
  });
});

describe("an animation the catalogue does not have, and the preview's Play", () => {
  it("says one of the streamer's own was deleted, and keeps the old words for a built-in this copy lacks", () => {
    // Built-in ids: this copy's, and a built-in set's that a later version may have.
    expect(["marquee-cheer", "hype-burst", "neon-big-cheer-later", "cosy-follow"].map(isBuiltInAnimationId)).toEqual([true, true, true, true]);
    // The streamer's own, copies of built-ins included.
    expect(["party-card", "marquee-follow-mine", "neon-cheer-mine-2", "marquee-cheer-copy"].map(isBuiltInAnimationId)).toEqual([false, false, false, false]);
    expect(missingAnimation("party-card")).toEqual({
      name: "Deleted animation",
      facts: "This animation was deleted. Press Change to pick another.",
      deleted: true,
    });
    expect(missingAnimation("neon-big-cheer-later")).toEqual({ name: "neon-big-cheer-later", facts: "Not in this copy of ShowSteward", deleted: false });
    expect(animationFacts(undefined, undefined, "marquee-follow-mine")).toBe("This animation was deleted. Press Change to pick another.");
    expect(animationFacts({ builtIn: true, durationMs: 6000 } as unknown as AnimationOption, "Themed alert sets", "marquee-cheer")).toBe(
      "Built in · Themed alert sets · 6 seconds",
    );
  });

  it("disables Play with a reason while there is nothing to play", () => {
    const ready = { preview: true, note: null, status: "ready" } as const;
    expect(playBlocked(ready)).toBeNull();
    expect(playBlocked({ ...ready, status: "missing" })).toBe("The animation could not be loaded, so there is nothing to play.");
    expect(playBlocked({ ...ready, status: "loading" })).toBe("The animation is still loading.");
    expect(playBlocked({ ...ready, preview: false })).toBe("There is nothing to play yet.");
    expect(playBlocked({ preview: false, note: "This command plays no animation.", status: "ready" })).toBe("This command plays no animation.");
  });
});

describe("decision 62: alerts", () => {
  it("puts every alert under its group, in the groups' order (UX-123)", () => {
    const rows = ["raid", "donation", "catch-up", "follow", "big-heist"].map((type) => ({ type: type as (typeof ALERT_TYPES)[number]["key"] }));
    expect(groupAlerts(rows).map((g) => [g.label, g.rows.map((r) => r.type)])).toEqual([
      ["Twitch", ["raid", "follow"]],
      ["Donations and Ko-fi", ["donation"]],
      ["Big wins", ["big-heist"]],
      ["Catch-up", ["catch-up"]],
    ]);
  });

  it("says the variations in one line, with the span they cover (UX-124, UX-065)", () => {
    expect(variationsLine("cheer", "bits", cheers, null)).toBe("3 variations for bigger cheers, from 1 to 1,000 bits or more");
    const blocks = ruleBlocks(
      { key: "cheer", events: ["twitch.cheer"], variationBy: "bits" },
      { animationName: "A", withSound: false, variations: cheers, currency: null },
    );
    expect(blocks.checks).toHaveLength(1);
    expect(blocks.checks[0]?.title).toBe("Variations");
  });

  it("shows amounts with separators when not being typed (UX-066)", () => {
    expect(amountShown("100000")).toBe("100,000");
    expect(amountShown("2.5")).toBe("2.5");
    expect(amountShown("")).toBe("");
    expect(amountShown("abc")).toBe("abc");
  });

  it("guides a line's length and warns when the card cuts it (UX-062)", () => {
    expect(charactersFitting(138, 300, 690)).toBe(60);
    expect(charactersFitting(10, undefined, 100)).toBeNull();
    const fit = { line: "main" as const, chars: 138, shrink: 0.3, cut: true, shown: "alexplays just cheered 250 bits! Thank y", fits: 60 };
    expect(fitGuide("main", "x".repeat(138), fit, "the Marquee card")).toEqual({
      text: "138 characters. About 60 fit the Marquee card; longer lines get smaller.",
      warn: true,
    });
    expect(fitGuide("second", "", undefined, "the card")).toEqual({ text: "", warn: false });
    expect(cutTail(fit.shown)).toBe("Thank y");
    expect(fitNotes([fit])).toEqual([
      {
        title: "The main line is too long to read on stream",
        text: 'The card makes it smaller and cuts it after "Thank y". Shorten it, or move part of it to the second line.',
      },
    ]);
    expect(fitNotes([{ ...fit, cut: false, shrink: 0.8, shown: null }])).toEqual([]);
  });
});
