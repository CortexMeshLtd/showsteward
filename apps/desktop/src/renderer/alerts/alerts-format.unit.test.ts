import { ALERT_TYPES, alertPlays, alertSummary } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { playsSound } from "../commands/commands-format.js";
import {
  alertSoundWords,
  amountShown,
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
  rangeWords,
  readDrafts,
  readSample,
  onlyFromUnit,
  readOnlyFrom,
  ruleBlocks,
  sampleAmount,
  sampleFields,
  sampleLayout,
  secondLineHelp,
  soundChoice,
  soundOf,
  tryChipText,
  sizesWords,
  variationsHeading,
  variationsSummary,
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
    expect(variationsSummary("cheer", "bits", cheers, null)).toBe("3 sizes: 1 to 99, 100 to 999, and 1,000 or more");
    expect(variationsSummary("cheer", "bits", [], null)).toBe("None yet, so every cheer is the same");
  });

  it("says in the list how many sizes an alert has, and what by", () => {
    expect([sizesWords(3, "bits"), sizesWords(1, "tier"), sizesWords(0, "bits"), sizesWords(0, null), sizesWords(0, "per-reward")]).toEqual([
      "3 sizes, by amount",
      "1 size, by sub tier",
      null,
      null,
      "Set per reward",
    ]);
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
    expect(readDrafts([{ key: 1, min: "1,000", max: null, number: 4 }])).toEqual({ ok: true, variations: [{ min: 1000, max: null, number: 4 }] });
    expect(
      readDrafts([
        { key: 1, min: "5", max: "" },
        { key: 2, min: "lots", max: null },
      ]),
    ).toEqual({
      ok: false,
      line: 2,
      error: "Line 2: enter the lowest amount using digits only.",
    });
  });

  it("adds below the lowest line and moves lines", () => {
    expect(newVariation(cheers.slice(0, 2))).toEqual({ min: 1, max: 99 });
    expect(newVariation(cheers)).toEqual({ min: 1, max: null });
    expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moved(["a", "b"], 0, 5)).toEqual(["a", "b"]);
  });
});

describe("the editor", () => {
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
    expect(variationsSummary("shop-order", "money", [], "GBP")).toBe("None yet, so every order is the same");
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
      { withSound: false, variations: cheers.slice(2), currency: null },
    );
    expect(blocks.triggers).toEqual([{ title: "Someone cheers", detail: "Any amount of bits" }]);
    expect(blocks.checks).toEqual([
      { title: "Sizes", detail: "1 amount range, from 1 to 99 bits. The first that fits is the one that plays.", variations: true },
    ]);
    expect(blocks.actions).toEqual([{ title: "Play your theme's animation for it", detail: "In the Alerts lane, no sound, unless a size fits" }]);
  });
});

describe("Advanced, for every kind of alert", () => {
  const plain = { withSound: true, variations: [], currency: null };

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

  it("shows Only from as a check in Advanced, in what each alert counts", () => {
    const blocks = ruleBlocks(heist, { withSound: true, variations: [], currency: null, onlyFor: 5000 });
    expect(blocks.triggers).toEqual([{ title: "A heist crew takes home a big win", detail: null }]);
    expect(blocks.checks).toEqual([{ title: "5,000 Coins or more", detail: "Smaller heists are said in chat without an alert" }]);
    const only = (key: string, onlyFor: number, currency: string | null = null) =>
      ruleBlocks(
        ALERT_TYPES.find((t) => t.key === key)!,
        { withSound: true, variations: [], currency, onlyFor },
      ).checks[0];
    expect(only("raid", 2)).toEqual({ title: "2 viewers or more", detail: "Anything less plays nothing" });
    expect(only("cheer", 100)?.title).toBe("100 bits or more");
    expect(only("donation", 2.5, "GBP")).toEqual({ title: "£2.50 or more", detail: "Anything less plays nothing. Money in another currency always plays" });
    expect(ruleBlocks(slots, { withSound: true, variations: [], currency: null }).checks).toEqual([]);
  });

  it("names the heist's own currency in Only for, the S-09 summary and the S-10 line, not always Coins", () => {
    const blocks = ruleBlocks(heist, { withSound: true, variations: [], currency: null, onlyFor: 8000, points: "Gems" });
    expect(blocks.checks[0]?.title).toBe("8,000 Gems or more");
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

describe("Only from (S-10)", () => {
  const only = (key: string) => ALERT_TYPES.find((t) => t.key === key)!.onlyFor!;

  it("is empty for any amount, except a heist's", () => {
    for (const key of ["raid", "cheer", "donation"]) expect(readOnlyFrom(" ", only(key), "x"), key).toEqual({ ok: true, value: null });
    expect(readOnlyFrom("", only("big-heist"), "Gems taken home")).toEqual({
      ok: false,
      error: "Only from: enter the Gems taken home as a whole number, 100 or more, using digits only.",
    });
  });

  it("takes pence for money only, and says what each counts", () => {
    expect(readOnlyFrom("£2.50", only("donation"), "x")).toEqual({ ok: true, value: 2.5 });
    expect(readOnlyFrom("2.505", only("donation"), "x").ok).toBe(false);
    expect(readOnlyFrom("0", only("donation"), "British pounds")).toEqual({
      ok: false,
      error: "Only from: enter the British pounds as an amount, 0.01 or more, using digits only, or leave it empty for any.",
    });
    expect(readOnlyFrom("1.5", only("raid"), "viewers")).toEqual({
      ok: false,
      error: "Only from: enter the viewers as a whole number, 1 or more, using digits only, or leave it empty for any.",
    });
    expect(["raid", "cheer", "donation", "big-heist"].map((key) => onlyFromUnit(only(key).field, "GBP", "Gems"))).toEqual([
      "viewers",
      "bits",
      "British pounds",
      "Gems taken home",
    ]);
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
    // An alert's own page says whose it is instead.
    const names = [{ value: "library:soft-chime", name: "Soft chime" }];
    expect(["animation", "library:soft-chime", "none", "library:gone"].map((c) => alertSoundWords(c, coin, names))).toEqual([
      { title: "The theme's sound", text: "Coin drop now. Changes when your theme does" },
      { title: "Soft chime", text: "The same in every theme" },
      { title: "No sound", text: "In every theme" },
      { title: "A sound that isn't here any more", text: "The same in every theme" },
    ]);
    expect(alertSoundWords("animation", mine, names).text).toBe("Changes when your theme does");
    // A command's animation plays with a sound when one is chosen, or when it comes with one and that is kept.
    expect([
      playsSound({ source: "animation" }, true),
      playsSound({ source: "none" }, true),
      playsSound({ source: "library", id: "x" }, false),
      playsSound({ source: "animation" }, false),
    ]).toEqual([true, false, true, false]);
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
      ["Donations", ["donation"]],
      ["Big wins", ["big-heist"]],
      ["Catch-up", ["catch-up"]],
    ]);
  });

  it("says many sizes by the span they cover, and shows them as one check (UX-124, UX-065)", () => {
    const many = [{ min: 10_000, max: null }, { min: 5_000, max: 9_999 }, ...cheers];
    expect(variationsHeading("cheer", "bits")).toBe("Sizes for bigger cheers");
    expect(variationsSummary("cheer", "bits", many, null)).toBe("5 sizes, from 1 to 10,000 bits or more");
    const blocks = ruleBlocks({ key: "cheer", events: ["twitch.cheer"], variationBy: "bits" }, { withSound: false, variations: cheers, currency: null });
    expect(blocks.checks).toHaveLength(1);
    expect(blocks.checks[0]?.title).toBe("Sizes");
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
        title: "The first line is too long to read on stream",
        text: 'The card makes it smaller and cuts it after "Thank y". Shorten it, or move part of it to the second line.',
      },
    ]);
    expect(fitNotes([{ ...fit, cut: false, shrink: 0.8, shown: null }])).toEqual([]);
  });
});
