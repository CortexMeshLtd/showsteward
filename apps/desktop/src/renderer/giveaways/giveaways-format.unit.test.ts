/**
 * Giveaways in the Studio (S-62, S-63; decision 68): the routes, S-62's line under each giveaway, why Run is greyed,
 * the editor's checks, What chat sees, History's cells and the rule step's choices.
 */
import { newGiveaway, type GiveawayHistoryRow, type GiveawaySetup, type GiveawaysState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  chatSamples,
  dayWords,
  enterWords,
  giveawayLine62,
  historyMatches,
  lastRunWords,
  newGiveawayId,
  openBannerText,
  readCommandWord,
  readCount,
  readGiveawaysRoute,
  runBlockedWhy,
  saveProblem,
  stepChoices,
  whoLine,
  winnersCell,
  winnersWords,
} from "./giveaways-format.js";

const elden = (patch: Partial<GiveawaySetup> = {}): GiveawaySetup => ({ ...newGiveaway("gv-elden01", "Elden Ring key", "Elden Ring key (Steam)"), ...patch });
const coins = (): string => "Coins";
const noRole = (): string | null => null;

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
  it("opens the tabs, a new giveaway and a saved one", () => {
    expect(readGiveawaysRoute("#giveaways")).toEqual({ tab: "yours", giveaway: null });
    expect(readGiveawaysRoute("#giveaways/history")).toEqual({ tab: "history", giveaway: null });
    expect(readGiveawaysRoute("#giveaways/settings")).toEqual({ tab: "settings", giveaway: null });
    expect(readGiveawaysRoute("#giveaways/new")).toEqual({ tab: "yours", giveaway: "new" });
    expect(readGiveawaysRoute("#giveaways/gv-elden01")).toEqual({ tab: "yours", giveaway: "gv-elden01" });
    expect(readGiveawaysRoute("#giveaways/not-an-id!")).toEqual({ tab: "yours", giveaway: null });
  });

  it("makes ids the contract takes", () => {
    const id = newGiveawayId(() => new Uint8Array(12).fill(37));
    expect(id).toBe("gv-bbbbbbbbbbbb");
    expect(saveProblem(elden({ id: newGiveawayId() }))).toBeNull();
    // 252 to 255 would give a, b, c and d an extra chance: they are drawn again.
    const drawn = [Uint8Array.of(252, 253, 254, 255, 0, 0, 0, 0, 0, 0, 0, 251), new Uint8Array(4).fill(1)];
    expect(newGiveawayId(() => drawn.shift()!)).toBe("gv-aaaaaaa9bbbb");
  });
});

describe("S-62's line under each giveaway", () => {
  it("says how to enter, the price, who and the winners, as the mock-up does", () => {
    const g = elden({
      enter: {
        command: { on: true, word: "join" },
        reward: { on: true, title: "Enter the giveaway", cost: 1000, id: null },
        anywhere: { on: false, word: "x" },
      },
      who: { ...elden().who, who: "followers", followDays: 7 },
      winners: { count: 1, mode: "oneByOne", inChat: true, claimSeconds: 60 },
    });
    expect(giveawayLine62(g, coins, noRole)).toBe('!join or the reward "Enter the giveaway" · free · followers of 7 days or more · 1 winner, 60 s to answer');
    const sticker = elden({ price: { amount: 100, currency: "coins" }, winners: { count: 3, mode: "oneByOne", inChat: true, claimSeconds: null } });
    expect(giveawayLine62(sticker, coins, noRole)).toBe("!join · 100 Coins · anyone in chat · 3 winners, one at a time");
  });

  it("words each way to enter and each Who", () => {
    const word = elden({ enter: { ...elden().enter, command: { on: false, word: "join" }, anywhere: { on: true, word: "lantern" } } });
    expect(enterWords(word)).toBe('The word "lantern" anywhere in a message');
    expect(enterWords(elden({ enter: { ...elden().enter, command: { on: false, word: "join" } } }))).toBe("No way to enter yet");
    const only = { ...elden().who, who: "only" as const, only: { mods: true, vips: true, roles: ["r1", "gone"] } };
    expect(whoLine(only, (id) => (id === "r1" ? "Friend" : null))).toBe("only mods, VIPs or Friend");
    expect(whoLine({ ...elden().who, watchMinutes: 30 }, noRole)).toBe("watched 30 minutes this stream");
    expect(whoLine({ ...elden().who, who: "only" }, noRole)).toBe("nobody yet: choose who");
    expect(winnersWords({ count: 2, mode: "allAtOnce", inChat: true, claimSeconds: null })).toBe("2 winners, all at once");
  });

  it("says when each was last run", () => {
    const now = new Date(2026, 11, 22, 21, 30).getTime();
    expect(lastRunWords(null, now)).toBe("Never run");
    expect(lastRunWords(new Date(2026, 11, 15, 20, 0).getTime(), now)).toBe("Last run 15 Dec");
    expect(dayWords(new Date(2025, 11, 15).getTime(), now)).toBe("15 Dec 2025");
    expect(dayWords(new Date(2026, 11, 22, 21, 4).getTime(), now, true)).toBe("Today 21:04");
  });
});

describe("why Run is greyed", () => {
  const state = (patch: Partial<Pick<GiveawaysState, "now" | "raffleRunning" | "facts">> = {}) => ({ now: null, raffleRunning: false, facts, ...patch });

  it("uses the Core's words while another giveaway or a raffle runs", () => {
    const sticker = elden({ id: "gv-sticker01", name: "Sticker pack" });
    expect(runBlockedWhy(state({ now: running({}) }), sticker)).toBe(
      "Elden Ring key is open. One giveaway runs at a time: end or cancel it on the dashboard first.",
    );
    expect(runBlockedWhy(state({ now: running({}) }), elden())).toBe("Elden Ring key is open already.");
    // One that is done doesn't hold the others back.
    expect(runBlockedWhy(state({ now: running({ phase: "done" }) }), sticker)).toBeNull();
    expect(runBlockedWhy(state({ raffleRunning: true }), sticker)).toBe("A Coins raffle is running. Run the giveaway once it has ended.");
  });

  it("says what the giveaway itself lacks, and what the channel can't do", () => {
    expect(runBlockedWhy(state(), elden({ prize: " " }))).toBe("Write the prize first.");
    expect(runBlockedWhy(state({ facts: { ...facts, channel: false } }), elden())).toBe("Connect Twitch first: there is no channel signed in.");
    const reward = elden({ enter: { ...elden().enter, reward: { ...elden().enter.reward, on: true } } });
    expect(runBlockedWhy(state({ facts: { ...facts, rewards: false } }), reward)).toMatch(/^Twitch gives channel points to Affiliates and Partners only/);
    const priced = elden({ price: { amount: 100, currency: "coins" } });
    expect(runBlockedWhy(state({ facts: { ...facts, pointsOn: false } }), priced)).toMatch(/viewer points are off/);
    expect(runBlockedWhy(state({ facts: { ...facts, currencies: [] } }), priced)).toBe("The currency its price is in has been deleted. Choose another.");
    // Rehearsal and Try it are pretend: Twitch isn't asked.
    expect(runBlockedWhy(state({ facts: { ...facts, channel: false, pretend: true } }), elden())).toBeNull();
  });
});

describe("the editor's checks", () => {
  it("reads the entry command and numbers as typed", () => {
    expect(readCommandWord(" !Join ")).toEqual({ word: "join" });
    expect(readCommandWord("two words")).toEqual({ problem: "Use letters, digits or _, with no spaces." });
    expect(readCount("1,000", 1, 1_000_000)).toEqual({ value: 1000 });
    expect(readCount("0", 1, 10)).toEqual({ problem: "Write a number from 1 to 10." });
  });

  it("won't save a new giveaway until it has a prize", () => {
    expect(saveProblem(newGiveaway("gv-new0000001"))).not.toBeNull();
    expect(saveProblem(elden())).toBeNull();
  });
});

describe("What chat sees", () => {
  it("fills the giveaway's own lines, leaving out what isn't there", () => {
    const lines = chatSamples(elden(), "comedymonkey", coins);
    expect(lines[0]).toMatchObject({ from: "you", name: "comedymonkey" });
    expect(lines[0]!.text).toMatch(/^Giveaway: Elden Ring key \(Steam\)! Type !join to enter\. Closes in 5 minutes\. /);
    // No claim timer: the winner's "type anything in the next {seconds} seconds" goes.
    const winner = lines.find((l) => l.text.startsWith("mossy_owl wins"));
    expect(winner?.text).toBe("mossy_owl wins Elden Ring key (Steam)!");
    // No reminders by default.
    expect(lines.some((l) => l.text.includes("have entered"))).toBe(false);
    expect(lines.at(-1)?.text).toBe("Congratulations mossy_owl!");
  });

  it("says a timer's minutes and the claim seconds when they are on", () => {
    const g = elden({
      timer: { closeMinutes: 10, remindMinutes: 2 },
      winners: { count: 1, mode: "oneByOne", inChat: true, claimSeconds: 60 },
      how: "I'll whisper the key.",
    });
    const text = chatSamples(g, null, coins).map((l) => l.text);
    expect(text).toContain("162 have entered for Elden Ring key (Steam). Type !join to join them: 8 minutes left.");
    expect(text).toContain("mossy_owl wins Elden Ring key (Steam)! @mossy_owl, type anything in chat in the next 60 seconds.");
    expect(text).toContain("Congratulations mossy_owl! I'll whisper the key.");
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
    expect(winnersCell(row({ redrawn: [{ id: "2", login: "deedeebricks", name: "DeeDeeBricks" }] }))).toEqual({
      names: "mossy_owl",
      note: "drawn again after DeeDeeBricks didn't answer",
    });
    expect(winnersCell(row({ outcome: "cancelled", winners: [], givenBack: { coins: 3, rewards: 1, refused: 0 } }))).toEqual({
      names: "",
      note: "Cancelled · 3 Coins prices and 1 reward given back",
    });
    expect(winnersCell(row({ winners: [] })).note).toBe("No winner");
  });

  it("finds a prize or a winner", () => {
    expect(historyMatches(row(), "elden")).toBe(true);
    expect(historyMatches(row(), "MOSSY")).toBe(true);
    expect(historyMatches(row(), "sticker")).toBe(false);
  });

  it("says how the open one is going over the list", () => {
    const now = running({ endsAt: 1_000 + 192_000 })!;
    expect(openBannerText(now, 1_000)).toBe("214 have entered. Entries close in 3:12. Run it from the Giveaway panel on your dashboard.");
    expect(openBannerText(running({ kind: "pick", phase: "winner", count: 1 })!, 0)).toBe(
      "1 person in chat. A winner waits for Accept. Run it from the Giveaway panel on your dashboard.",
    );
  });
});

describe("the rule step's choices", () => {
  const saved = [{ id: "gv-elden01", name: "Elden Ring key" }];
  it("asks to choose, lists the saved ones, and shows a deleted one as such", () => {
    expect(stepChoices(saved, "")).toEqual([
      { value: "", label: "Choose a giveaway" },
      { value: "gv-elden01", label: "Elden Ring key" },
    ]);
    expect(stepChoices(saved, "gv-elden01")).toEqual([{ value: "gv-elden01", label: "Elden Ring key" }]);
    expect(stepChoices(saved, "gv-gone0001")[0]).toEqual({ value: "gv-gone0001", label: "A deleted giveaway" });
  });
});
