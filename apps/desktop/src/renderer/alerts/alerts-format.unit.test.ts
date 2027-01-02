import { ALERT_TYPES } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  isBuiltInAnimationId,
  missingAnimation,
  readDrafts,
  readSample,
  onlyFromUnit,
  readOnlyFrom,
  ruleBlocks,
  alertSoundWords,
  amountShown,
  type AnimationOption,
  catchesEverything,
  fitGuide,
  listenAsset,
  overlapNote,
  playBlocked,
  sampleFields,
  sampleLayout,
  sizesWords,
  soundChoice,
  soundOf,
  variationsSummary,
} from "./alerts-format.js";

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
});

describe("the editor", () => {
  it("keeps only sample values the Core can take", () => {
    expect(readSample({ user: "alexplays", amount: "250", tier: "4", currency: "gbp", months: "" })).toEqual({
      user: "alexplays",
      amount: 250,
      currency: "GBP",
    });
  });
});

describe("Advanced, for every kind of alert", () => {
  const plain = { withSound: true, variations: [], currency: null };

  it("has words for every event an alert starts from, never its code", () => {
    for (const type of ALERT_TYPES) for (const t of ruleBlocks(type, plain).triggers) expect(t.title, type.key).not.toMatch(/[._]/);
  });
});

describe("Only from (S-10)", () => {
  const only = (key: string) => ALERT_TYPES.find((t) => t.key === key)!.onlyFor!;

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
});

describe("what the scenarios of an alert's own page don't show", () => {
  const coin = { builtIn: true, sound: { id: "coin-drop", name: "Coin drop" } } as unknown as AnimationOption;
  const mine = { builtIn: false, sound: null } as unknown as AnimationOption;

  it("keeps each choice of sound, the streamer's own file too, and plays that one with Listen", () => {
    const sounds = [{ source: "animation" }, { source: "none" }, { source: "library", id: "soft-chime" }, { source: "file", asset: "my-horn.mp3" }] as const;
    const choices = ["animation", "none", "library:soft-chime", "file:my-horn.mp3"];
    expect(sounds.map((s) => soundChoice(s))).toEqual(choices);
    expect(choices.map(soundOf)).toEqual(sounds);
    expect([soundOf("choose-file"), soundOf("file:")]).toEqual([null, null]);
    expect(choices.map((c) => listenAsset(c, coin))).toEqual(["coin-drop.ogg", null, "soft-chime.ogg", "my-horn.mp3"]);
    expect([listenAsset("animation", mine), alertSoundWords("none", coin, []).title]).toEqual([null, "No sound"]);
  });

  it("says which of the sizes a try fits, in what it counts, and when nothing is left for the main alert", () => {
    const two = [
      { min: 10, max: null },
      { min: 5, max: null },
    ];
    const note = (type: Parameters<typeof overlapNote>[0], basis: Parameters<typeof overlapNote>[1], amount: number) =>
      overlapNote(type, basis, two, amount, "GBP", "Ada");
    expect(note("gift", "gifts", 12)).toBe("Ada gifting 12 subs fits line 1 and line 2. Line 1 is higher, so it wins.");
    expect(note("watch-streak", "streak", 12)).toMatch(/^A streak of 12 streams fits/);
    expect(note("shop-order", "money", 12)).toMatch(/^An order of £12 fits/);
    expect(note("membership", "money", 12.5)).toMatch(/^A membership of £12\.50 fits/);
    expect(note("cheer", "bits", 7)).toBeNull();
    expect([catchesEverything("bits", [{ min: 1, max: null }]), catchesEverything("bits", two), catchesEverything("bits", [{ min: 1, max: 99 }])]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("sums the sizes up by the span they cover, and says none for none", () => {
    const five = [10_000, 5_000, 1_000, 100, 1].map((min, i) => ({ min, max: i === 0 ? null : min * 2 }));
    expect(variationsSummary("cheer", "bits", five, null)).toBe("5 sizes, from 1 to 10,000 bits or more");
    expect([sizesWords(3, "bits"), sizesWords(1, "tier"), sizesWords(0, "bits")]).toEqual(["3 sizes, by amount", "1 size, by sub tier", null]);
  });

  it("shows in Advanced the least an alert plays for, its sizes and whether it has a sound", () => {
    const of = (key: string, alert: Parameters<typeof ruleBlocks>[1]) =>
      ruleBlocks(
        ALERT_TYPES.find((t) => t.key === key)!,
        alert,
      );
    const plain = { withSound: true, variations: [], currency: null };
    expect(of("watch-streak", plain).checks).toEqual([{ title: "Streak is 5 or more", detail: "Anything less plays nothing" }]);
    expect(of("cheer", plain).checks).toEqual([]);
    expect(of("raid", { ...plain, onlyFor: 2 }).checks[0]?.title).toBe("2 viewers or more");
    const sized = of("cheer", { ...plain, withSound: false, variations: [{ min: 1, max: 99 }] });
    expect(sized.checks.map((c) => c.title)).toEqual(["Sizes"]);
    expect(sized.actions[0]?.detail).toBe("In the Alerts lane, no sound, unless a size fits");
  });

  it("sends what is typed in the sample as the Core takes it, in the boxes of its kind of alert", () => {
    expect(readSample({ won: "6,400", crew: "0", kind: "Prime sub" })).toEqual({ won: 6400, kind: "prime" });
    const keys = (type: string, sample: Parameters<typeof sampleFields>[0]) => {
      const { heading, pairs, whole } = sampleLayout(sampleFields(sample, type), type);
      return [heading, pairs.map((f) => f.key), whole.map((f) => f.key)];
    };
    expect(keys("big-heist", ALERT_TYPES.find((t) => t.key === "big-heist")!.sample)).toEqual(["Sample heist", ["user", "won", "crew"], ["winners"]]);
    expect(keys("commission", { user: "Ada", amount: 30, currency: "GBP", message: "a portrait" })).toEqual(["Sample", ["user", "amount"], ["message"]]);
  });

  it("says why Play is greyed, and how much of a line fits", () => {
    const ready = { preview: true, note: null, status: "ready" } as const;
    expect([ready, { ...ready, status: "missing" as const }, { ...ready, preview: false }, { ...ready, note: "Why." }].map((s) => playBlocked(s))).toEqual([
      null,
      "The animation could not be loaded, so there is nothing to play.",
      "There is nothing to play yet.",
      "Why.",
    ]);
    const fit = { line: "main" as const, chars: 138, shrink: 0.3, cut: true, shown: null, fits: 60 };
    expect(fitGuide("main", "x".repeat(138), fit, "the Marquee card").text).toBe("138 characters. About 60 fit the Marquee card; longer lines get smaller.");
    expect(amountShown("100000")).toBe("100,000");
  });
});
