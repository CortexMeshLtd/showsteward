/** S-06, S-07 and S-08: the donation screens' words and choices. */
import { describe, expect, it } from "vitest";
import { RELAY_URL, type DonationCampaign, type DonationRecord } from "@showsteward/protocol";
import {
  agoWords,
  campaignShare,
  currencyChoices,
  isRelaySignIn,
  isTiltifySignIn,
  recentlyUnpaused,
  momentWords,
  readMoney,
  recentLines,
  type ServiceOf,
  campaignLine,
  choiceLine,
  kofiLast,
  recordDetail,
  refusalWords,
  relayAwayWords,
  sharedReasons,
  statusChip,
  supporterLast,
  supporterPage,
  supporterPlace,
  tiltifyPage,
  troubleWords,
} from "./donations-format.js";

const NOW = new Date(2026, 11, 20, 20, 50).getTime();
const MIN = 60_000;
const record = (over: Partial<DonationRecord> = {}): DonationRecord => ({
  id: "d1",
  provider: "kofi",
  kind: "donation",
  donorName: "DeeDeeBricks",
  amount: { value: 5, currency: "GBP" },
  message: "for the nether fund",
  at: NOW - 9 * MIN,
  outcome: "played",
  reason: null,
  test: false,
  ...over,
});
const shared = {
  changes: 0,
  problem: null,
  account: "",
  checkedAt: NOW - 8000,
  connectedAt: null,
  last: null,
  thisMonth: 0,
  smallest: 0,
  playAlerts: true,
  hideNames: false,
};
const campaign: DonationCampaign = {
  id: "c1",
  name: "Build for SpecialEffect",
  charity: "SpecialEffect",
  raised: { value: 340, currency: "GBP" },
  goal: { value: 500, currency: "GBP" },
  milestones: [],
  url: null,
  updatedAt: NOW,
};

describe("routes", () => {
  it("opens Tiltify's sign-in only at ShowSteward's own relay", () => {
    expect(isTiltifySignIn(`${RELAY_URL}/oauth/tiltify/start?x=1`)).toBe(true);
    for (const url of [
      "https://example.com/oauth/tiltify/start",
      RELAY_URL.replace("https:", "http:") + "/oauth/tiltify/start",
      `${RELAY_URL}/in/abc`,
      "javascript:alert(1)",
      "",
    ])
      expect(isTiltifySignIn(url)).toBe(false);
  });
});

describe("words", () => {
  it("fills a campaign's bar by its share of the goal, and no further than full", () => {
    expect([
      campaignShare(campaign),
      campaignShare({ ...campaign, goal: null }),
      campaignShare({ ...campaign, raised: { value: 900, currency: "GBP" } }),
    ]).toEqual([0.68, null, 1]);
  });

  it("puts when it was connected among the events, at the end only when that is the whole list", () => {
    const events = [record({ id: "a", at: NOW - MIN }), record({ id: "b", at: NOW - 60 * MIN })];
    const kinds = (at: number | null, more = false) => recentLines(events, at, NOW, more).map((l) => (l.kind === "record" ? l.record.id : "connected"));
    expect(kinds(NOW - 30 * MIN)).toEqual(["a", "connected", "b"]);
    expect(kinds(NOW - 120 * MIN)).toEqual(["a", "b", "connected"]);
    expect(kinds(NOW - 120 * MIN, true)).toEqual(["a", "b"]);
    expect(kinds(null)).toEqual(["a", "b"]);
  });

  it("counts time in plain words", () => {
    expect([0, 8000, 61_000, 3 * 60 * MIN].map((ago) => agoWords(NOW - ago, NOW))).toEqual(["just now", "8 seconds ago", "1 minute ago", "3 hours ago"]);
    expect(momentWords(NOW - 24 * 60 * MIN, NOW)).toBe("yesterday 20:50");
    expect(momentWords(new Date(2026, 11, 2, 18, 14).getTime(), NOW)).toBe("2 December 18:14");
  });

  it("reads an amount as people type it, and refuses what is not one", () => {
    expect(["£1.00", "1", "1,50", "1,250", "1.234,50", " 5.5 ", ".5", "0"].map(readMoney)).toEqual([1, 1, 1.5, 1250, 1234.5, 5.5, 0.5, 0]);
    expect(["", "abc", "-5", "1.2.3", "999999999999"].map(readMoney)).toEqual([null, null, null, null, null]);
  });

  it("offers the currencies the goal bar has, and keeps another that is in use", () => {
    expect(currencyChoices("USD").map((c) => c.value)).toEqual(["GBP", "USD", "EUR", "CAD", "AUD"]);
    expect(currencyChoices("NOK").map((c) => c.value)).toEqual(["GBP", "USD", "EUR", "CAD", "AUD", "NOK"]);
  });
});

describe("Patreon and Fourthwall (S-08-patreon, S-08-fourthwall, decision record 65)", () => {
  const supporter = { ...shared, relay: "online" as const, relayReady: true, page: "", signingIn: false, linked: 0, notes: [] };
  const patreon = (over: Partial<ServiceOf<"patreon">> = {}): ServiceOf<"patreon"> => ({
    ...supporter,
    provider: "patreon",
    status: "on",
    account: "bonesjones",
    page: "Bones Builds",
    unpausedAt: null,
    ...over,
  });

  it("opens each sign-in only at ShowSteward's own relay, for that service", () => {
    expect(isRelaySignIn(`${RELAY_URL}/oauth/patreon/start?x=1`, "patreon")).toBe(true);
    expect(isRelaySignIn(`${RELAY_URL}/oauth/patreon/start`, "fourthwall")).toBe(false);
    expect(isRelaySignIn("https://www.patreon.com/oauth2/authorize", "patreon")).toBe(false);
  });

  it("keeps notes among the events by time", () => {
    const note = { id: "n1", at: NOW - 5 * MIN, text: "Rookwood moved up to Gold", icon: "up" } as const;
    expect(recentLines([record()], null, NOW, false, [note]).map((l) => l.kind)).toEqual(["note", "record"]);
    // With more to show, a note older than the oldest event shown waits for it.
    expect(recentLines([record()], null, NOW, true, [{ ...note, at: NOW - 60 * MIN }]).map((l) => l.kind)).toEqual(["record"]);
  });

  it("says Patreon is sending again for a day after it was paused", () => {
    expect(recentlyUnpaused(patreon({ unpausedAt: NOW - 60 * MIN }), NOW)).toBe(true);
    expect(recentlyUnpaused(patreon({ unpausedAt: NOW - 25 * 60 * MIN }), NOW)).toBe(false);
    expect(recentlyUnpaused(patreon(), NOW)).toBe(false);
  });
});

describe("what the scenarios of Integrations don't show", () => {
  const service = (over: Record<string, unknown>) => ({ ...shared, relay: "online", relayReady: true, heardFrom: true, status: "on", ...over }) as never;
  const supporter = (over: Record<string, unknown>) => service({ provider: "patreon", page: "", signingIn: false, linked: 0, notes: [], ...over });
  const tiltify = (over: Record<string, unknown>) => service({ provider: "tiltify", account: "bonesjones", campaign, campaigns: null, ...over });

  it("shows the page and the chip of the step a service is at", () => {
    const off = { status: "off", relayReady: false };
    const waiting = { status: "connecting", signingIn: true };
    expect(
      [off, { status: "off" }, waiting, { status: "connecting" }, { status: "trouble", relayReady: false }].map((s) => supporterPage(supporter(s))),
    ).toEqual(["relay", "sign-in", "waiting", "setting-up", "connected"]);
    expect([off, waiting, { status: "connecting" }].map((s) => statusChip(supporter(s)).text)).toEqual(["Not connected", "Waiting for you", "Setting up"]);
    expect([service({ provider: "kofi", status: "connecting" }), service({ provider: "streamlabs", ...waiting })].map((s) => statusChip(s).text)).toEqual([
      "Waiting for Ko-fi",
      "Waiting for Streamlabs",
    ]);
    expect(tiltifyPage(tiltify({ status: "off", campaign: null, account: "" }), false)).toBe("sign-in");
    expect(tiltifyPage(tiltify({ status: "needs-you", needs: "sign-in" }), true)).toBe("again");
  });

  it("says since when it has been trying, and splits a refusal into its heading and what to do", () => {
    const problem = "Tiltify is not answering at the moment.";
    expect(troubleWords(tiltify({ status: "trouble", problem, checkedAt: NOW - 3 * MIN }), NOW).text).toBe(`Since 20:47. ${problem}`);
    expect([relayAwayWords(NOW - 3 * MIN, NOW), relayAwayWords(null, NOW)].map((t) => t.split(". ")[0])).toEqual([
      "Since 20:47",
      "If other sites work on this PC, the relay is down for now and there is nothing to fix on your side",
    ]);
    expect(refusalWords("That isn't a fundraising page. Open your own page.")).toEqual({ title: "That isn't a fundraising page", text: "Open your own page." });
    expect(refusalWords("Not now.")).toEqual({ title: "Not now", text: "" });
  });

  it("says what came last, and how many were lost", () => {
    const last = (over: Parameters<typeof record>[0], more: object) => service({ provider: "kofi", last: record(over), ...more });
    expect(kofiLast(last({}, { thisMonth: 14 }), NOW).text).toBe('£5.00 from DeeDeeBricks, "for the nether fund". 14 events this month.');
    expect(kofiLast(last({ test: true, at: NOW }, { thisMonth: 1, missedThisMonth: 2 }), NOW)).toEqual({
      title: "Last event received just now",
      text: "A test of £5.00. 1 event this month. 2 were lost before ShowSteward could collect them.",
    });
    const joined = record({ provider: "patreon", kind: "membership", donorName: "Rookwood", tier: "Gold", first: true });
    expect(supporterLast(supporter({ last: joined, thisMonth: 3 }), NOW).text).toBe("Rookwood became a Gold patron, £5.00. 3 events this month.");
  });

  it("says whose campaign it is, as whom it is signed in and when it was last asked", () => {
    expect(campaignLine(tiltify({}), NOW)).toBe("Signed in as bonesjones · checked 8 seconds ago");
    expect(supporterPlace(supporter({ account: "bonesjones", page: "Bones Builds" }), NOW).line).toBe("Signed in as bonesjones · checked 8 seconds ago");
    expect(supporterPlace(supporter({ provider: "fourthwall", checkedAt: null }), NOW)).toEqual({ name: "Your Fourthwall shop", line: "Signed in" });
    expect(choiceLine({ id: "1", name: "x", live: true, team: true, raised: { value: 12, currency: "GBP" }, goal: null } as never)).toBe(
      "£12.00 raised · running now · team",
    );
  });

  it("puts a reason several share above the list, and keeps any other on its row", () => {
    const why = "It did not show on stream: no overlay page was open in OBS. Check that OBS is open.";
    const events = [why, why, "Played as a test"].map((reason, i) => record({ id: `${i}`, outcome: "listed", reason, message: "" }));
    expect(sharedReasons(events)).toMatchObject([
      { title: "2 donations didn't show on stream", text: expect.stringMatching(/^No overlay page/) as string, replay: ["0", "1"] },
    ]);
    expect([0, 2].map((i) => recordDetail(events[i]!, NOW, new Set([why])))).toEqual(["Today 20:41", "Played as a test · today 20:41"]);
  });
});
