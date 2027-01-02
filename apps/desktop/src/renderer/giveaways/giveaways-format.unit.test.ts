/**
 * Giveaways in the Studio (S-62, S-63; decision 68): ids the contract takes, every reason Run is greyed, and History's
 * cells. What the pages say otherwise is in tests/features/viewers.
 */
import { newGiveaway, type GiveawayHistoryRow, type GiveawaySetup, type GiveawaysState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  newGiveawayId,
  openBannerText,
  runBlockedWhy,
  saveProblem,
  winnersCell,
  chatSamples,
  dayWords,
  giveawayLine62,
  lastRunWords,
  readCommandWord,
  readCount,
  readGiveawaysRoute,
  stepChoices,
} from "./giveaways-format.js";

const elden = (patch: Partial<GiveawaySetup> = {}): GiveawaySetup => ({ ...newGiveaway("gv-elden01", "Elden Ring key", "Elden Ring key (Steam)"), ...patch });

const facts: GiveawaysState["facts"] = {
  live: true,
  channel: true,
  rewards: true,
  pointsOn: true,
  login: "comedymonkey",
  bot: null,
  currencies: [{ id: "coins", name: "Coins" }],
  cardLayouts: 2,
  pretend: false,
};
const running = (patch: Record<string, unknown>): GiveawaysState["now"] =>
  ({ giveaway: "gv-elden01", name: "Elden Ring key", phase: "open", kind: "entries", count: 214, endsAt: null, ...patch }) as unknown as GiveawaysState["now"];

describe("the routes", () => {
  it("makes ids the contract takes", () => {
    const id = newGiveawayId(() => new Uint8Array(12).fill(37));
    expect(id).toBe("gv-bbbbbbbbbbbb");
    expect(saveProblem(elden({ id: newGiveawayId() }))).toBeNull();
    // 252 to 255 would give a, b, c and d an extra chance: they are drawn again.
    const drawn = [Uint8Array.of(252, 253, 254, 255, 0, 0, 0, 0, 0, 0, 0, 251), new Uint8Array(4).fill(1)];
    expect(newGiveawayId(() => drawn.shift()!)).toBe("gv-aaaaaaa9bbbb");
  });
});

describe("why Run is greyed", () => {
  const state = (patch: Partial<Pick<GiveawaysState, "now" | "raffleRunning" | "facts">> = {}) => ({ now: null, raffleRunning: false, facts, ...patch });

  it("says what the giveaway itself lacks, and what the channel can't do", () => {
    expect(runBlockedWhy(state(), elden({ prize: " " }))).toBe("Write the prize first.");
    expect(runBlockedWhy(state({ facts: { ...facts, channel: false } }), elden())).toBe("Connect Twitch first: there is no channel signed in.");
    const reward = elden({ enter: { ...elden().enter, reward: { ...elden().enter.reward, on: true } } });
    expect(runBlockedWhy(state({ facts: { ...facts, rewards: false } }), reward)).toMatch(/^Twitch gives channel points to Affiliates and Partners only/);
    const priced = elden({ price: { amount: 100, currency: "coins" } });
    expect(runBlockedWhy(state({ facts: { ...facts, pointsOn: false, currencies: [{ id: "coins", name: "Gems" }] } }), priced)).toBe(
      "Entering costs Gems, but viewer points are off. Switch them on, or make it free.",
    );
    expect(runBlockedWhy(state({ facts: { ...facts, currencies: [] } }), priced)).toBe("The currency its price is in has been deleted. Choose another.");
    // Rehearsal and Try it are pretend: Twitch isn't asked.
    expect(runBlockedWhy(state({ facts: { ...facts, channel: false, pretend: true } }), elden())).toBeNull();
  });
});

describe("History", () => {
  const row = (patch: Partial<GiveawayHistoryRow> = {}): GiveawayHistoryRow => ({
    run: "gr-abcdef01",
    giveaway: "gv-elden01",
    prize: "Elden Ring key (Steam)",
    at: 1,
    entered: 214,
    kind: "entries",
    winners: [{ id: "1", login: "mossy_owl", name: "mossy_owl" }],
    redrawn: [],
    outcome: "done",
    givenBack: null,
    by: "You",
    entrantsKept: true,
    pretend: false,
    ...patch,
  });

  it("names the winners, who was passed over, and what a cancel gave back", () => {
    const dee = { id: "2", login: "deedeebricks", name: "DeeDeeBricks" };
    const kat = { id: "3", login: "kettle_kat", name: "Kettle_Kat" };
    const sam = { id: "4", login: "sprout_sam", name: "sprout_sam" };
    const noteOf = (redrawn: GiveawayHistoryRow["redrawn"]) => winnersCell(row({ redrawn })).note;
    expect(winnersCell(row({ redrawn: [{ ...dee, why: "noAnswer" }] }))).toEqual({ names: "mossy_owl", note: "drawn again after DeeDeeBricks didn't answer" });
    expect(noteOf([{ ...kat, why: "passedOver" }])).toBe("drawn again after Kettle_Kat was passed over");
    expect(
      noteOf([
        { ...dee, why: "noAnswer" },
        { ...sam, why: "noAnswer" },
        { ...kat, why: "passedOver" },
      ]),
    ).toBe("drawn again after DeeDeeBricks and sprout_sam didn't answer, and Kettle_Kat was passed over");
    expect(
      noteOf([
        { ...kat, why: "passedOver" },
        { ...sam, why: "passedOver" },
      ]),
    ).toBe("drawn again after Kettle_Kat and sprout_sam were passed over");
    // A row from before why was kept doesn't guess.
    expect(noteOf([dee])).toBe("drawn again after DeeDeeBricks");
    // The price in the currency it was paid in; a row from before that was kept doesn't guess either.
    const back = (givenBack: GiveawayHistoryRow["givenBack"]) => winnersCell(row({ outcome: "cancelled", winners: [], givenBack }));
    expect(back({ coins: 3, currency: "Gems", rewards: 1, refused: 0 })).toEqual({ names: "", note: "Cancelled · 3 Gems prices and 1 reward given back" });
    expect(back({ coins: 1, currency: "Gems", rewards: 0, refused: 0 }).note).toBe("Cancelled · 1 price in Gems given back");
    expect(back({ coins: 1, rewards: 0, refused: 0 }).note).toBe("Cancelled · 1 entry price given back");
    expect(winnersCell(row({ winners: [] })).note).toBe("No winner");
  });

  it("says how the open one is going over the list", () => {
    const now = running({ endsAt: 1_000 + 192_000 })!;
    expect(openBannerText(now, 1_000)).toBe("214 have entered. Entries close in 3:12. Run it from the Giveaway panel on your dashboard.");
    expect(openBannerText(running({ kind: "pick", phase: "winner", count: 1 })!, 0)).toBe(
      "1 person in chat. A winner waits for Accept. Run it from the Giveaway panel on your dashboard.",
    );
  });
});

describe("what the scenarios of Giveaways don't show", () => {
  const coins = (): string => "Coins";
  const line = (patch: Partial<GiveawaySetup>) => giveawayLine62(elden(patch), coins, (id) => (id === "r1" ? "Friend" : null));
  const { enter, who } = elden();

  it("sums one up: every way in, who can, and how many win", () => {
    expect(
      line({
        enter: { command: { on: true, word: "join" }, reward: { ...enter.reward, on: true, title: "Enter it" }, anywhere: { on: true, word: "lantern" } },
        who: { ...who, who: "followers", followDays: 7, watchMinutes: 30 },
        winners: { count: 1, mode: "oneByOne", inChat: true, claimSeconds: 60 },
      }),
    ).toBe(
      '!join, the reward "Enter it" or the word "lantern" anywhere in a message · free · followers of 7 days or more, watched 30 minutes this stream · 1 winner, 60 s to answer',
    );
    expect(
      line({
        enter: { ...enter, command: { on: false, word: "join" } },
        price: { amount: 100, currency: "coins" },
        who: { ...who, who: "only", only: { mods: true, vips: true, roles: ["r1", "gone"] } },
        winners: { count: 2, mode: "allAtOnce", inChat: true, claimSeconds: null },
      }),
    ).toBe("No way to enter yet · 100 Coins · only mods, VIPs or Friend · 2 winners, all at once");
    expect(line({ winners: { count: 3, mode: "oneByOne", inChat: true, claimSeconds: null } })).toBe(
      "!join · free · anyone in chat · 3 winners, one at a time",
    );
  });

  it("says when each was last run, and opens the one of the address", () => {
    const now = new Date(2026, 11, 22, 21, 30).getTime();
    expect([lastRunWords(null, now), lastRunWords(new Date(2026, 11, 15).getTime(), now), dayWords(new Date(2025, 11, 15).getTime(), now)]).toEqual([
      "Never run",
      "Last run 15 Dec",
      "15 Dec 2025",
    ]);
    expect(dayWords(new Date(2026, 11, 22, 21, 4).getTime(), now, true)).toBe("Today 21:04");
    expect(["#giveaways/gv-elden01", "#giveaways/not-an-id!"].map((at) => readGiveawaysRoute(at).giveaway)).toEqual(["gv-elden01", null]);
  });

  it("lists the saved ones for a rule's step, and shows a deleted one as such", () => {
    const saved = [{ id: "gv-elden01", name: "Elden Ring key" }];
    const one = { value: "gv-elden01", label: "Elden Ring key" };
    expect(stepChoices(saved, "")).toEqual([{ value: "", label: "Choose a giveaway" }, one]);
    expect(stepChoices(saved, "gv-elden01")).toEqual([one]);
    expect(stepChoices(saved, "gv-gone0001")[0]).toEqual({ value: "gv-gone0001", label: "A deleted giveaway" });
  });

  it("reads what is typed, and lets another run once the last is done", () => {
    expect([readCommandWord(" !Join "), readCommandWord("two words")]).toEqual([{ word: "join" }, { problem: "Use letters, digits or _, with no spaces." }]);
    expect([readCount("1,000", 1, 5_000), readCount("0", 1, 10)]).toEqual([{ value: 1000 }, { problem: "Write a number from 1 to 10." }]);
    const sticker = elden({ id: "gv-sticker01" });
    expect(runBlockedWhy({ now: running({ phase: "done" }), raffleRunning: false, facts }, sticker)).toBeNull();
    expect(runBlockedWhy({ now: running({}), raffleRunning: false, facts }, sticker)).toMatch(/^Elden Ring key is open\. One giveaway runs at a time/);
  });

  it("shows what chat will see: the reminder with the time left then, and the seconds to answer", () => {
    const said = (closeMinutes: number) =>
      chatSamples(
        elden({ timer: { closeMinutes, remindMinutes: 2 }, winners: { count: 1, mode: "oneByOne", inChat: true, claimSeconds: 60 } }),
        "comedymonkey",
        coins,
      ).map((l) => l.text);
    expect(said(10)).toContain("162 have entered for Elden Ring key (Steam). Type !join to join them: 8 minutes left.");
    expect(said(3)).toContain("162 have entered for Elden Ring key (Steam). Type !join to join them: 1 minute left.");
    expect(said(3)).toContain("mossy_owl wins Elden Ring key (Steam)! @mossy_owl, type anything in chat in the next 60 seconds.");
    expect(chatSamples(elden(), null, coins).some((l) => l.text.includes("have entered"))).toBe(false);
  });
});
