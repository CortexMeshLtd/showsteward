// D-55 to D-57 (decision 68): what the Giveaway panel says in each phase, read from the drawn page, so a reason the
// Core gives is the one on screen (lesson 51) and viewers' words only ever go in as text.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GIVEAWAY_STARTING_SETTINGS, giveawayNowSchema, newGiveaway, type GiveawayNow, type GiveawaysState, type GiveawayWinner } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { BridgeContext } from "../bridge.js";
import type { ChattersFeed } from "../chat/chatters-feed.js";
import { GiveawayBody, type Shared } from "./giveaway-panel.js";

const NOW = new Date(2026, 11, 22, 21, 9, 0).getTime();
const person = (name: string) => ({ id: name.toLowerCase(), login: name.toLowerCase(), name });

function giveaway(patch: Partial<GiveawayNow> = {}): GiveawayNow {
  return giveawayNowSchema.parse({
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
    lastMinute: 0,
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
    ...patch,
  });
}

const winner = (name: string, patch: Partial<GiveawayWinner> = {}): GiveawayWinner => ({
  place: 1,
  user: person(name),
  state: "waiting",
  drawnAt: NOW - 18_000,
  inDraw: 209,
  claimUntil: null,
  answeredAt: null,
  chatSince: [],
  facts: { inChat: true },
  ...patch,
});

function state(now: GiveawayNow | null, patch: Partial<GiveawaysState> = {}): GiveawaysState {
  return {
    saved: [{ ...newGiveaway("gv-abc123def4", "Elden Ring key", "Elden Ring key (Steam)"), lastRun: NOW }],
    settings: GIVEAWAY_STARTING_SETTINGS,
    now,
    raffleRunning: false,
    history: [],
    historyCount: 0,
    facts: { live: true, channel: true, rewards: true, pointsOn: true, login: "comedymonkey", bot: null, currencies: [], cardLayouts: 2, pretend: false },
    ...patch,
  };
}

const feed: ChattersFeed = { answer: null, busy: false, canAsk: false, load: () => Promise.resolve() };

function draw(s: GiveawaysState, picking = false, chatters: ChattersFeed = feed, small = false): string {
  const shared: Shared = {
    state: s,
    now: s.now,
    games: null,
    nowMs: NOW,
    offline: false,
    busy: null,
    act: () => Promise.resolve(),
    askCancel: () => undefined,
    openCard: () => undefined,
    openStudio: () => undefined,
    small,
  };
  return renderToStaticMarkup(
    <BridgeContext.Provider value={{} as ShowStewardBridge}>
      <GiveawayBody shared={shared} picking={picking} setPicking={() => undefined} chatters={chatters} />
    </BridgeContext.Provider>,
  );
}

describe("the Giveaway panel", () => {
  it("nothing running: Run, Pick someone in chat now, New giveaway; Run greyed with the reason while a raffle runs", () => {
    const html = draw(state(null));
    expect(html).toContain("Elden Ring key");
    expect(html).toContain(">Run<");
    expect(html).toContain("Pick someone in chat now");
    expect(html).toContain("New giveaway");
    const raffle = draw(state(null, { raffleRunning: true }));
    expect(raffle).toContain("A Coins raffle is running. Run a giveaway once it has ended.");
    expect(raffle).toMatch(/<button[^>]*disabled=""[^>]*title="A Coins raffle is running/);
  });

  it("open: the chips, the count, the time left, and who wasn't let in with the Core's reason, as text", () => {
    const html = draw(
      state(
        giveaway({
          recent: [
            { user: person("Peat_and_Moss"), via: "command", at: NOW - 1000, refused: null },
            { user: person("<i>sprout_sam</i>"), via: "command", at: NOW - 11_000, refused: { kind: "followAge", why: "follows 2 days" } },
          ],
        }),
      ),
    );
    expect(html).toContain("!join");
    expect(html).toContain("Enter the giveaway · 1,000");
    expect(html).toContain("214");
    expect(html).toContain("3:12");
    expect(html).toContain("not let in: follows 2 days");
    expect(html).toContain("&lt;i&gt;sprout_sam&lt;/i&gt;");
    expect(html).not.toContain("<i>sprout_sam");
    expect(html).toContain("Close entries");
    expect(html).toContain("Card in 2 layouts");
    // The actions come first for the keyboard (D-55).
    expect(html.indexOf("Close entries")).toBeLessThan(html.indexOf("Find someone who entered"));
  });

  it("closed: the wheel's reason from the Core, Draw a winner, Open again", () => {
    const html = draw(state(giveaway({ phase: "closed", endsAt: null, wheelNo: "more than 50 are in the draw" })));
    expect(html).toContain("The card shows the winner: more than 50 are in the draw.");
    expect(html).toContain("Draw a winner");
    expect(html).toContain("Open again");
  });

  it("drawing: the winner stays hidden", () => {
    const html = draw(state(giveaway({ phase: "drawing", endsAt: null, drawingUntil: NOW + 3000 })));
    expect(html).toContain("You see the winner when viewers do.");
  });

  it("the winner: the countdown, their chat as text, Accept, Draw again, Their card; after time ran out, Accept anyway", () => {
    const w = winner("mossy_owl", { claimUntil: NOW + 42_000, chatSince: [{ at: NOW - 5000, text: "omg me?? <script>x</script>" }] });
    const html = draw(state(giveaway({ phase: "winner", endsAt: null, claimSeconds: 60, winners: [w] })));
    expect(html).toContain("mossy_owl");
    expect(html).toContain("0:42");
    expect(html).toContain("omg me?? &lt;script&gt;x&lt;/script&gt;");
    expect(html).toContain(">Accept<");
    expect(html).toContain("Draw again");
    expect(html).toContain("Their card");
    const out = draw(state(giveaway({ phase: "winner", endsAt: null, claimSeconds: 60, winners: [{ ...w, state: "timedOut" }] })));
    expect(out).toContain("No word in chat in 60 seconds");
    expect(out).toContain("Accept anyway");
    expect(out).toContain("Nothing happens until you choose.");
  });

  it("all at once: each winner its own Draw again, and Accept all", () => {
    const html = draw(
      state(
        giveaway({
          phase: "winner",
          endsAt: null,
          winnersWanted: 3,
          mode: "allAtOnce",
          winners: [winner("mossy_owl"), winner("Rookwood", { place: 2 }), winner("tin_can_tom", { place: 3 })],
        }),
      ),
    );
    expect(html.match(/Draw again for /g)).toHaveLength(3);
    expect(html).toContain("Accept all 3");
  });

  it("cancelled: what was given back and the refunds Twitch refused, by name", () => {
    const html = draw(state(giveaway({ phase: "done", endsAt: null, cancelled: { coins: 3800, people: 38, rewards: 12, refused: ["Kettle_Kat"] } })));
    expect(html).toContain("3,800 Coins to 38 people and 12 channel point redemptions refunded on Twitch.");
    expect(html).toContain("1 redemption couldn&#x27;t be refunded");
    expect(html).toContain("Kettle_Kat.");
    expect(html).toContain("Run another");
  });

  it("accepted: stored locally on your computer", () => {
    const html = draw(state(giveaway({ phase: "done", endsAt: null, winners: [winner("mossy_owl", { state: "accepted" })] })));
    expect(html).toContain("mossy_owl won");
    expect(html).toContain("stored locally on your computer; we have no access to it.");
  });

  it("Pick someone in chat now: followers only on to start, the optional prize, Draw and Back", () => {
    const html = draw(state(null), true);
    expect(html).toContain("Followers only");
    expect(html).toMatch(/aria-label="Followers only"[^>]*checked=""|checked=""[^>]*aria-label="Followers only"/);
    expect(html).toContain("Watched at least 10 minutes");
    expect(html).toContain('placeholder="A shout-out"');
    expect(html).toContain(">Draw<");
    expect(html).toContain(">Back<");
    // Before Twitch's list is read there is no count, and nothing is said about followers.
    expect(html).not.toContain("follow you");
  });

  it("Pick someone in chat now: says how many follow isn't shown, never a made-up number", () => {
    const counted: ChattersFeed = { ...feed, answer: { ok: true, total: 142, chatters: [], at: NOW } };
    const html = draw(state(null), true, counted);
    expect(html).toContain("142");
    expect(html).toContain(
      "How many of them follow you isn&#x27;t shown: Twitch would have to be asked about each person. You, your bot account and known bots are left out.",
    );
  });

  it("in the small panel of its icon says how many entered and the time left, with the same buttons and no list (D-70)", () => {
    const now = giveaway({ recent: [{ user: person("Mossy_Owl"), at: NOW - 4_000, via: "command", refused: null }] });
    const small = draw(state(now), false, feed, true);
    expect(small).toContain("Entered");
    expect(small).toContain("214");
    expect(small).toContain("Close entries");
    expect(small).not.toContain("Mossy_Owl");
    expect(draw(state(now))).toContain("Mossy_Owl");
  });
});
