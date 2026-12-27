import { describe, expect, it } from "vitest";
import { giveawayNowSchema, newGiveaway, type GamesState, type GiveawayEntryRow, type GiveawayNow, type GiveawayWinner } from "@showsteward/protocol";
import {
  agoShort,
  ageWords,
  cancelledBanners,
  cancelQuestion,
  claimLeft,
  clockLeft,
  countWords,
  doneWords,
  entryHow,
  foldedRow,
  headChip,
  inChatUnknown,
  isFolded,
  lastMinuteNow,
  lastResultLine,
  latestWaiting,
  openProgress,
  panelPhase,
  pickWho,
  placeRows,
  raffleLine,
  restoredBanner,
  wayChips,
  wheelChoice,
  winnerFacts,
  winnerLine,
  wonTile,
} from "./giveaway-panel-format.js";

// Midday, so "earlier today" never crosses midnight (lesson 163).
const NOW = new Date(2026, 11, 22, 12, 0, 0).getTime();
const DAY = 86_400_000;
const person = (name: string, id = name.toLowerCase()) => ({ id, login: name.toLowerCase(), name });

/** A giveaway as the Core sends it, checked against the contract so a fixture can't drift from it (lesson 215). */
function giveaway(patch: Partial<GiveawayNow> = {}): GiveawayNow {
  const base: GiveawayNow = {
    run: "gr-abc123def4",
    giveaway: "gv-abc123def4",
    name: "Elden Ring key",
    prize: "Elden Ring key (Steam)",
    phase: "open",
    kind: "entries",
    openedAt: NOW - 108_000,
    endsAt: NOW + 192_000,
    ways: { command: "!join", reward: { title: "Enter the giveaway", cost: 1000 }, word: null },
    price: null,
    whoWords: "Followers of 7 days or more",
    count: 214,
    lastMinute: 12,
    recent: [],
    stillInChat: null,
    inChatAsked: true,
    winnersWanted: 1,
    mode: "oneByOne",
    claimSeconds: null,
    winners: [],
    drawingUntil: null,
    wheelNo: null,
    by: "you",
    pretend: false,
    restored: false,
    endedEarly: false,
    giveBack: { coins: 0, people: 0, rewards: 0 },
  };
  return giveawayNowSchema.parse({ ...base, ...patch });
}

function winner(name: string, patch: Partial<GiveawayWinner> = {}): GiveawayWinner {
  return {
    place: 1,
    user: person(name),
    state: "waiting",
    drawnAt: NOW - 18_000,
    inDraw: 209,
    claimUntil: null,
    answeredAt: null,
    chatSince: [],
    facts: { inChat: true, followedAt: NOW - 280 * DAY, accountCreatedAt: NOW - 3 * 366 * DAY },
    ...patch,
  };
}

const row = (name: string, at: number, refused: GiveawayEntryRow["refused"] = null, via: GiveawayEntryRow["via"] = "command"): GiveawayEntryRow => ({
  user: person(name),
  via,
  at,
  refused,
});

describe("times", () => {
  it("words time left, time ago and how long", () => {
    expect(clockLeft(192_000)).toBe("3:12");
    expect(clockLeft(4_100)).toBe("0:05");
    expect(clockLeft(-500)).toBe("0:00");
    expect(clockLeft(3_720_000)).toBe("1:02:00");
    expect(agoShort(NOW - 500, NOW)).toBe("now");
    expect(agoShort(NOW - 4_000, NOW)).toBe("4 s");
    expect(agoShort(NOW - 125_000, NOW)).toBe("2 min");
    expect(agoShort(NOW - 2 * 3_600_000, NOW)).toBe("2 h");
    expect(ageWords(NOW - 3 * 3_600_000, NOW)).toBe("under a day");
    expect(ageWords(NOW - 2 * DAY, NOW)).toBe("2 days");
    expect(ageWords(NOW - 280 * DAY, NOW)).toBe("9 months");
    expect(ageWords(NOW - 3 * 366 * DAY, NOW)).toBe("3 years");
  });
});

describe("what each phase shows (D-55 to D-57)", () => {
  it("names the phase, and the head's chip says it", () => {
    expect(panelPhase(null)).toBe("idle");
    expect(headChip(null)).toBeNull();
    expect(headChip(giveaway())).toEqual({ text: "Open", tone: "accent", live: true });
    expect(headChip(giveaway({ phase: "closed", endsAt: null }))?.text).toBe("Closed");
    expect(headChip(giveaway({ phase: "closed", kind: "pick", endsAt: null }))?.text).toBe("Pick from chat");
    expect(headChip(giveaway({ phase: "drawing", endsAt: null, drawingUntil: NOW + 3000 }))?.text).toBe("Drawing");

    const waiting = giveaway({ phase: "winner", endsAt: null, winners: [winner("mossy_owl")] });
    expect(panelPhase(waiting)).toBe("winner");
    expect(headChip(waiting)?.text).toBe("Winner drawn");
    expect(headChip({ ...waiting, winners: [winner("mossy_owl", { state: "answered", answeredAt: NOW })] })).toMatchObject({ text: "Answered", tone: "good" });
    expect(headChip({ ...waiting, winners: [winner("DeeDeeBricks", { state: "timedOut" })] })).toMatchObject({ text: "No answer", tone: "warn" });

    // Several, one at a time, between draws: "2 of 3 drawn", with Draw another.
    const between = giveaway({
      phase: "closed",
      endsAt: null,
      winnersWanted: 3,
      winners: [winner("mossy_owl", { state: "accepted" }), winner("Rookwood", { place: 2, state: "accepted" })],
    });
    expect(panelPhase(between)).toBe("between");
    expect(headChip(between)?.text).toBe("2 of 3 drawn");

    const allAtOnce = giveaway({
      phase: "winner",
      endsAt: null,
      winnersWanted: 3,
      mode: "allAtOnce",
      winners: [winner("mossy_owl"), winner("Rookwood", { place: 2 }), winner("tin_can_tom", { place: 3 })],
    });
    expect(headChip(allAtOnce)?.text).toBe("3 drawn");

    expect(headChip(giveaway({ phase: "done", endsAt: null, winners: [winner("mossy_owl", { state: "accepted" })] }))).toMatchObject({
      text: "Done",
      tone: "good",
    });
    const cancelled = giveaway({ phase: "done", endsAt: null, cancelled: { coins: 3800, people: 38, rewards: 12, refused: [] } });
    expect(panelPhase(cancelled)).toBe("cancelled");
    expect(headChip(cancelled)?.text).toBe("Cancelled");
  });

  it("shows the ways in, the price and who can enter as chips", () => {
    expect(wayChips(giveaway()).map((c) => c.text)).toEqual(["!join", "Enter the giveaway · 1,000", "Followers of 7 days or more"]);
    const all = giveaway({ ways: { command: null, reward: null, word: "giveaway" }, price: { amount: 50, currency: "Coins" }, whoWords: "Anyone in chat" });
    expect(wayChips(all).map((c) => c.text)).toEqual(['"giveaway" in a message', "Costs 50 Coins", "Anyone in chat"]);
  });

  it("counts the last minute again as time passes, since the Core sends nothing while nobody enters (lesson 53)", () => {
    const g = giveaway({
      lastMinute: 3,
      recent: [row("a", NOW - 10_000), row("b", NOW - 50_000), row("c", NOW - 70_000), row("d", NOW - 5_000, { kind: "followAge", why: "follows 2 days" })],
    });
    // Those let in during the last minute: a and b; d was refused.
    expect(lastMinuteNow(g, NOW)).toBe(2);
    expect(lastMinuteNow(g, NOW + 60_000)).toBe(0);
    expect(countWords(g, NOW)).toBe("entered · 2 in the last minute");
    expect(countWords(g, NOW + 60_000)).toBe("entered");
    // A full list of 50 all inside the minute: more may have come in, so the Core's count stands when higher.
    const busy = giveaway({ lastMinute: 80, recent: Array.from({ length: 50 }, (_, i) => row(`v${i}`, NOW - i * 100)) });
    expect(lastMinuteNow(busy, NOW)).toBe(80);
    expect(countWords(giveaway({ phase: "closed", endsAt: null, stillInChat: 209 }), NOW)).toBe("entered · 209 still in chat");
    expect(countWords(giveaway({ phase: "closed", kind: "pick", endsAt: null }), NOW)).toBe("in your chat now, lurkers too");
  });

  it("fills the bar with the time gone, and has none with no timer", () => {
    expect(openProgress(giveaway(), NOW)).toBeCloseTo(0.36, 2);
    expect(openProgress(giveaway({ endsAt: null }), NOW)).toBeNull();
    expect(openProgress(giveaway(), NOW + 999_000)).toBe(1);
  });

  it("says how each one came in, and the Core's own reason for anyone not let in (lesson 51)", () => {
    const g = giveaway({ ways: { command: "!enter", reward: null, word: "pizza" } });
    expect(entryHow(row("a", NOW), g)).toEqual({ text: "!enter", refused: false });
    expect(entryHow(row("a", NOW, null, "reward"), g)).toEqual({ text: "reward", icon: "award", refused: false });
    expect(entryHow(row("a", NOW, null, "word"), g).text).toBe('said "pizza"');
    expect(entryHow(row("a", NOW, null, "pretend"), g).text).toBe("pretend");
    expect(entryHow(row("sprout_sam", NOW, { kind: "followAge", why: "follows 2 days" }), g)).toEqual({ text: "not let in: follows 2 days", refused: true });
  });
});

describe("closed: names on the wheel and who was in chat", () => {
  it("offers the wheel with the giveaway's own choice, or gives the Core's reason why not", () => {
    const setup = { ...newGiveaway("gv-abc123def4"), drawLook: "wheel" as const };
    expect(wheelChoice(giveaway({ phase: "closed", endsAt: null, count: 31 }), setup)).toEqual({
      usable: true,
      on: true,
      text: "31 entered. Spins on the Wheel in your layout on air.",
    });
    expect(wheelChoice(giveaway({ phase: "closed", endsAt: null, wheelNo: "the layout on air has no Wheel" }), setup)).toEqual({
      usable: false,
      on: false,
      text: "For 50 or fewer. The card shows the winner: the layout on air has no Wheel.",
    });
  });

  it("says nobody was left out for being away only when Twitch couldn't say and the giveaway asked", () => {
    const unknown = giveaway({ phase: "winner", endsAt: null, inChatAsked: true, winners: [winner("mossy_owl", { facts: { inChat: null } })] });
    expect(inChatUnknown(unknown)).toBe(true);
    expect(inChatUnknown({ ...unknown, inChatAsked: false })).toBe(false);
    expect(inChatUnknown({ ...unknown, pretend: true })).toBe(false);
    expect(inChatUnknown(giveaway({ phase: "winner", endsAt: null, inChatAsked: true, winners: [winner("mossy_owl")] }))).toBe(false);
  });
});

describe("the winner (D-56)", () => {
  it("lists what Twitch said, and leaves out what it couldn't say", () => {
    expect(winnerFacts(winner("mossy_owl"), NOW).map((f) => f.text)).toEqual(["In chat", "Follows · 9 months", "Account · 3 years"]);
    expect(winnerFacts(winner("DeeDeeBricks", { facts: { inChat: false, followedAt: null } }), NOW).map((f) => f.text)).toEqual([
      "Not in chat any more",
      "Doesn't follow",
    ]);
    expect(winnerFacts(winner("x", { facts: { inChat: null } }), NOW)).toEqual([]);
  });

  it("counts the claim down, and says when time ran out without drawing again", () => {
    const w = winner("mossy_owl", { claimUntil: NOW + 42_000 });
    expect(claimLeft(w, 60, NOW)).toEqual({ text: "0:42", fraction: 0.7, out: false });
    expect(claimLeft({ ...w, state: "timedOut" }, 60, NOW)).toEqual({ text: "0:00", fraction: 0, out: true });
    expect(claimLeft(winner("x"), null, NOW)).toBeNull();
    expect(winnerLine(w, 60)).toEqual({ text: "1 of 209 in the draw", tone: null });
    expect(winnerLine({ ...w, state: "answered", answeredAt: w.drawnAt + 18_000 }, 60)).toEqual({ text: "Answered after 18 seconds", tone: "good" });
    expect(winnerLine({ ...w, state: "timedOut" }, 60)).toEqual({ text: "No word in chat in 60 seconds", tone: "warn" });
  });

  it("shows each place: accepted, answered, the countdown or not drawn yet; a passed-over winner is replaced", () => {
    const g = giveaway({
      phase: "winner",
      endsAt: null,
      winnersWanted: 3,
      claimSeconds: 60,
      winners: [
        winner("DeeDeeBricks", { state: "redrawn" }),
        winner("mossy_owl", { state: "accepted" }),
        winner("Rookwood", { place: 2, claimUntil: NOW + 31_000 }),
      ],
    });
    expect(placeRows(g, NOW).map((r) => [r.place, r.winner?.user.name ?? null, r.status])).toEqual([
      [1, "mossy_owl", "accepted"],
      [2, "Rookwood", "0:31"],
      [3, null, "Not drawn yet"],
    ]);
    expect(latestWaiting(g)?.user.name).toBe("Rookwood");
  });
});

describe("done, cancelled and restarted", () => {
  it("says who won and that it is stored locally", () => {
    const setup = { ...newGiveaway("gv-abc123def4"), how: "Message me on Discord after stream and I'll send the key." };
    const done = giveaway({ phase: "done", endsAt: null, winners: [winner("mossy_owl", { state: "accepted" })] });
    expect(doneWords(done, setup)).toEqual({
      title: "mossy_owl won",
      line: '"Message me on Discord after stream and…" said in chat',
      stored: "In History and on mossy_owl's card, stored locally on your computer; we have no access to it.",
    });
    expect(doneWords({ ...done, pretend: true }, setup).line).toBe("Pretend: nothing was said in chat.");
  });

  it("asks before cancelling and says how much is given back: the Coins, to how many people, and the redemptions (lesson 99)", () => {
    const priced = { price: { amount: 100, currency: "Coins" } };
    expect(cancelQuestion(giveaway({ ...priced, giveBack: { coins: 1200, people: 12, rewards: 31 } }))).toEqual({
      title: "Cancel Elden Ring key?",
      body: 'Nobody wins. 1,200 Coins go back to 12 people, the 31 channel point redemptions are refunded on Twitch, and the line "Cancelled" is said in chat.',
    });
    // D-55's own question: only redemptions to refund.
    expect(cancelQuestion(giveaway({ giveBack: { coins: 0, people: 0, rewards: 31 } })).body).toBe(
      'Nobody wins. The 31 channel point redemptions are refunded on Twitch, and the line "Cancelled" is said in chat.',
    );
    expect(cancelQuestion(giveaway({ ...priced, giveBack: { coins: 100, people: 1, rewards: 1 } })).body).toBe(
      'Nobody wins. 100 Coins go back to 1 person, 1 channel point redemption is refunded on Twitch, and the line "Cancelled" is said in chat.',
    );
    // A price and a reward with nobody who paid or redeemed yet: nothing to give back, so nothing is named.
    expect(cancelQuestion(giveaway(priced)).body).toBe('Nobody wins. The line "Cancelled" is said in chat.');
    expect(cancelQuestion(giveaway({ pretend: true, giveBack: { coins: 0, people: 0, rewards: 0 } })).body).toBe("Nobody wins. Nothing is said in chat.");
  });

  it("says what was given back, and names the refunds Twitch refused", () => {
    const c = cancelledBanners(giveaway({ phase: "done", endsAt: null, cancelled: { coins: 3800, people: 38, rewards: 12, refused: [] } }));
    expect(c).toEqual({
      given: { title: "Everything given back", text: "3,800 Coins to 38 people and 12 channel point redemptions refunded on Twitch." },
      refused: null,
    });
    const r = cancelledBanners(
      giveaway({ phase: "done", endsAt: null, cancelled: { coins: 0, people: 0, rewards: 3, refused: ["Kettle_Kat", "sprout_sam"] } }),
    );
    expect(r?.refused).toEqual({
      title: "2 redemptions couldn't be refunded",
      text: "Twitch refused to refund them, so their points can't come back. Kettle_Kat and sprout_sam.",
    });
    expect(r?.given.title).toBe("Given back");
  });

  it("says a giveaway open at the last close is open again, with its entries and the time left", () => {
    expect(restoredBanner(giveaway({ restored: true, count: 96, name: "Sticker pack", endsAt: NOW + 130_000 }), NOW)).toEqual({
      title: "Sticker pack is still open",
      text: "It was open when ShowSteward closed. The 96 entries are kept and entries close in 2:10.",
    });
    expect(restoredBanner(giveaway(), NOW)).toBeNull();
  });
});

describe("nothing running", () => {
  it("words the last result", () => {
    const at = NOW - 7 * DAY;
    const base = {
      run: "gr-abc123def4",
      giveaway: null,
      prize: "Sticker pack from my shop",
      at,
      entered: 96,
      kind: "entries" as const,
      redrawn: [],
      givenBack: null,
      by: "You",
      entrantsKept: true,
      pretend: false,
    };
    expect(lastResultLine({ ...base, outcome: "done", winners: [person("mossy_owl"), person("Rookwood"), person("tin_can_tom")] }, NOW)).toBe(
      "Last: 15 Dec, Sticker pack from my shop. mossy_owl, Rookwood and tin_can_tom won.",
    );
    expect(lastResultLine({ ...base, outcome: "cancelled", winners: [] }, NOW)).toBe("Last: 15 Dec, Sticker pack from my shop. Cancelled.");
    expect(lastResultLine(undefined, NOW)).toBe("No giveaways yet. Run one and it shows here and in History.");
  });

  it("shows a Coins raffle running, and builds Pick someone in chat now's checks", () => {
    const games = { raffle: { pot: 1000, endsAt: NOW + 18_000, joined: 12, by: "you", pretend: false } } as unknown as GamesState;
    expect(raffleLine(games, NOW)).toEqual({ text: "Coins raffle for 1,000: 12 joined, 0:18 left", pretend: null });
    expect(raffleLine(null, NOW)).toBeNull();
    // A rehearsal's raffle says it is pretend, and what that means, as a pretend giveaway does.
    const pretend = { raffle: { ...games.raffle!, pretend: true } } as unknown as GamesState;
    expect(raffleLine(pretend, NOW)).toEqual({
      text: "Pretend Coins raffle for 1,000: 12 joined, 0:18 left",
      pretend: "A rehearsal: pretend viewers, no Coins move and nothing goes to Twitch chat.",
    });
    expect(pickWho(true, 10)).toMatchObject({ who: "followers", watchMinutes: 10, leaveOutPastWinners: false });
    expect(pickWho(false, null)).toMatchObject({ who: "anyone", watchMinutes: null });
  });
});

describe("folded to one row (D-57, lesson 188)", () => {
  it("folds by the panel's own width", () => {
    expect(isFolded(0)).toBe(false);
    expect(isFolded(260)).toBe(true);
    expect(isFolded(300)).toBe(false);
  });

  it("keeps the count, the time left and the one button that moves it on", () => {
    expect(foldedRow(giveaway(), null, NOW)).toEqual({ chip: { text: "214 · 3:12", tone: "accent", live: true }, action: "close" });
    expect(foldedRow(giveaway({ phase: "closed", endsAt: null }), null, NOW)).toMatchObject({ chip: { text: "Closed · 214" }, action: "draw" });
    expect(foldedRow(giveaway({ phase: "drawing", endsAt: null, drawingUntil: NOW + 1000 }), null, NOW)).toMatchObject({ action: null });
    const w = giveaway({ phase: "winner", endsAt: null, claimSeconds: 60, winners: [winner("mossy_owl", { claimUntil: NOW + 42_000 })] });
    expect(foldedRow(w, null, NOW)).toMatchObject({ chip: { text: "Winner drawn · 0:42" }, action: "accept" });
    expect(foldedRow(null, null, NOW)).toEqual({ chip: null, action: null });
    const games = { raffle: { pot: 1000, endsAt: NOW + 18_000, joined: 12, by: "you", pretend: false } } as unknown as GamesState;
    expect(foldedRow(null, games, NOW).chip?.text).toBe("Raffle · 0:18");
    expect(foldedRow(null, { raffle: { ...games.raffle!, pretend: true } } as unknown as GamesState, NOW).chip?.text).toBe("Pretend raffle · 0:18");
  });
});

describe("the viewer card's Won line (D-09-won)", () => {
  it("lists wins newest first with the count entered, the count alone, or nothing", () => {
    expect(
      wonTile(
        {
          entered: 6,
          won: [
            { prize: "Elden Ring key (Steam)", at: NOW },
            { prize: "Sticker pack from my shop", at: NOW - 7 * DAY },
          ],
        },
        NOW,
      ),
    ).toEqual({ label: "Won", value: "Elden Ring key (Steam), 22 Dec", note: "Sticker pack from my shop, 15 Dec · entered 6 giveaways" });
    expect(wonTile({ entered: 3, won: [] }, NOW)).toEqual({ label: "Giveaways", value: "Entered 3 giveaways", note: null });
    expect(wonTile({ entered: 0, won: [] }, NOW)).toBeNull();
    expect(wonTile(null, NOW)).toBeNull();
    expect(wonTile({ entered: 1, won: [{ prize: "A key", at: new Date(2025, 2, 3).getTime() }] }, NOW)?.value).toBe("A key, 3 Mar 2025");
  });
});
