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
});
