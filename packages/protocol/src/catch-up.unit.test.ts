import { describe, expect, it } from "vitest";
import { buildCatchUp, catchUpNames, catchUpSummary, catchUpVariables, type CatchUpSource } from "./catch-up.js";

const ev = (id: string, type: string, name: string | null, more: Record<string, unknown> = {}): CatchUpSource => ({
  id,
  type,
  payload: type === "donation.received" ? { donorName: name, ...more } : { user: name ? { id, login: name.toLowerCase(), displayName: name } : null, ...more },
});

describe("catch-up (O-09, decision record 36)", () => {
  it("counts each event once in a fixed order of kinds, adds bits up, counts donations, and leaves raids and gifted subs' recipients out", () => {
    const events = [
      ev("1", "twitch.follow", "mossy_owl"),
      ev("1", "twitch.follow", "mossy_owl"), // the same event held twice (two plays)
      ev("2", "donation.received", "DeeDeeBricks", { amount: { value: 5, currency: "GBP" } }),
      ev("3", "twitch.cheer", "tin_can_tom", { bits: 250 }),
      ev("4", "twitch.cheer", null, { bits: 1000 }),
      ev("5", "twitch.raid", "BlockByBlockBea", { viewers: 42 }),
      ev("6", "twitch.sub", "LuckyViewer", { isGift: true }),
      ev("7", "twitch.gift.batch", "alexplays", { count: 5 }),
      ev("8", "twitch.gift.single", "alexplays"),
      ev("9", "twitch.resub", "Rookwood", { months: 7 }),
    ];
    const payload = buildCatchUp(events);
    expect(payload).toEqual({
      kinds: [
        { kind: "followers", count: 1 },
        { kind: "subs", count: 1 },
        { kind: "gifted-subs", count: 6 },
        { kind: "bits", count: 1250 },
        { kind: "donations", count: 1 },
      ],
      names: ["mossy_owl", "Rookwood", "alexplays", "tin_can_tom", "DeeDeeBricks"],
      more: 0,
      events: 7,
    });
    expect(catchUpSummary(payload!.kinds)).toBe("1 follower, 1 sub, 6 gifted subs, 1,250 bits and 1 donation");
    expect(catchUpSummary(payload!.kinds, "window")).toBe("1 follow, 1 sub, 6 gifted subs, 1,250 bits and 1 donation");
    expect(buildCatchUp([ev("5", "twitch.raid", "BlockByBlockBea")])).toBeNull();
  });

  it("counts memberships, shop orders and commissions with the donations, and names nobody who stayed private", () => {
    const paid = (id: string, type: string, donorName: string): CatchUpSource => ({ id, type, payload: { donorName } });
    const payload = buildCatchUp([
      paid("1", "donation.received", "Ada"),
      paid("2", "donation.membership", "Bo"),
      paid("3", "donation.shop_order", "Someone"),
      paid("4", "donation.commission", "Cy"),
    ]);
    expect(payload).toMatchObject({ kinds: [{ kind: "donations", count: 4 }], names: ["Ada", "Bo", "Cy"] });
  });

  it("names up to six, kind by kind when everyone fits and one from each kind in turn when not, then 'and N more'", () => {
    const fits = buildCatchUp([
      ev("a", "twitch.follow", "mossy_owl"),
      ev("b", "twitch.follow", "Kettle_Kat"),
      ev("c", "twitch.sub", "Rookwood", { isGift: false }),
      ev("d", "twitch.cheer", "tin_can_tom", { bits: 500 }),
    ]);
    expect(fits?.names).toEqual(["mossy_owl", "Kettle_Kat", "Rookwood", "tin_can_tom"]);
    const follows = Array.from({ length: 14 }, (_, i) => ev(`f${i}`, "twitch.follow", `follower${i}`));
    const long = buildCatchUp([...follows, ev("s", "twitch.sub", "Rookwood", { isGift: false }), ev("c", "twitch.cheer", "tin_can_tom", { bits: 1250 })]);
    expect(long?.names).toEqual(["follower0", "Rookwood", "tin_can_tom", "follower1", "follower2", "follower3"]);
    expect(catchUpNames(long!.names, long!.more)).toBe("follower0, Rookwood, tin_can_tom, follower1, follower2, follower3 and 10 more");
  });

  it("gives the alert its words and the cards' columns, centred", () => {
    const vars = catchUpVariables({
      kinds: [
        { kind: "followers", count: 3 },
        { kind: "subs", count: 1 },
        { kind: "bits", count: 1250 },
      ],
      names: ["mossy_owl", "Rookwood"],
      more: 0,
      events: 5,
    });
    expect(vars).toMatchObject({
      summary: "3 followers, 1 sub and 1,250 bits",
      names: "mossy_owl and Rookwood",
      total: "5",
      kinds: "3",
      followers: "3",
      giftedSubs: "",
    });
    expect([3, 5, 7].map((slot) => `${vars[`tally${slot}`]} ${vars[`tally${slot}Kind`]}`)).toEqual(["3 followers", "1 sub", "1,250 bits"]);
    expect([1, 2, 4, 6, 8, 9].every((slot) => vars[`tally${slot}`] === "")).toBe(true);
  });
});
