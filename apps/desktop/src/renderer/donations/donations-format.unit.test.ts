/** S-06, S-07 and S-08: the donation screens' words and choices. */
import { describe, expect, it } from "vitest";
import { RELAY_URL, type DonationCampaign, type DonationProviderId, type DonationRecord, type DonationsState } from "@showsteward/protocol";
import { studioRouteOf, studioTitle } from "../studio/studio-routes.js";
import {
  agoWords,
  campaignLine,
  campaignShare,
  cardLine,
  choiceLine,
  currencyChoices,
  isComingSoon,
  isConnected,
  isRelaySignIn,
  isTiltifySignIn,
  kofiLast,
  linkedWords,
  NEEDS_WORDS,
  PLANNED_SERVICES,
  recentlyUnpaused,
  settingsWords,
  supporterLast,
  supporterPage,
  supporterPlace,
  TEST_KINDS,
  momentWords,
  readMoney,
  recentLines,
  recordDetail,
  recordLook,
  recordTitle,
  refusalWords,
  relayAwayWords,
  serviceOf,
  sharedReasons,
  statusChip,
  tiltifyPage,
  troubleWords,
  twitchCharityPage,
  waitsForRelay,
  type ServiceOf,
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
const kofi = (over: Partial<ServiceOf<"kofi">> = {}): ServiceOf<"kofi"> => ({
  ...shared,
  provider: "kofi",
  status: "on",
  relay: "online",
  relayReady: true,
  heardFrom: true,
  ...over,
});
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
const tiltify = (over: Partial<ServiceOf<"tiltify">> = {}): ServiceOf<"tiltify"> => ({
  ...shared,
  provider: "tiltify",
  status: "on",
  relayReady: true,
  account: "bonesjones",
  campaign,
  campaigns: null,
  ...over,
});
const twitch = (over: Partial<ServiceOf<"twitch-charity">> = {}): ServiceOf<"twitch-charity"> => ({
  ...shared,
  provider: "twitch-charity",
  status: "on",
  allowed: true,
  campaign: null,
  ...over,
});

describe("routes", () => {
  it("has a page for each service, and the list for anything else", () => {
    expect(["#integrations", "#integrations/kofi", "#integrations/nothing", "#decks/kofi"].map(serviceOf)).toEqual([null, "kofi", null, null]);
    expect(studioRouteOf("#integrations/tiltify")).toBe("integrations");
    const named = { alertLabel: () => undefined, commandName: () => undefined };
    expect(["#integrations", "#integrations/tiltify", "#integrations/kofi"].map((hash) => studioTitle(hash, named))).toEqual([
      "Studio · Integrations",
      "Studio · Integrations · Tiltify",
      "Studio · Integrations · Ko-fi",
    ]);
  });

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

describe("where a service stands", () => {
  it("is connected once it has what it follows; half set up stays under Available", () => {
    expect(isConnected(kofi())).toBe(true);
    expect(isConnected(kofi({ status: "connecting", heardFrom: false }))).toBe(false);
    expect(isConnected(kofi({ status: "needs-you" }))).toBe(true);
    expect(isConnected(tiltify())).toBe(true);
    expect(isConnected(tiltify({ campaign: null, status: "connecting" }))).toBe(false);
    // Signing in again: the campaign is kept.
    expect(isConnected(tiltify({ status: "connecting" }))).toBe(true);
    expect(isConnected(twitch())).toBe(true);
    expect(isConnected(twitch({ status: "off" }))).toBe(false);
  });

  it("names each status in the drawings' words", () => {
    expect(
      [kofi(), kofi({ status: "connecting" }), kofi({ status: "trouble" }), tiltify({ status: "needs-you" }), tiltify({ status: "off" })].map(
        (s) => statusChip(s).text,
      ),
    ).toEqual(["Connected", "Waiting for Ko-fi", "Trying again", "Needs you", "Not connected"]);
  });

  it("picks the page: sign in, pick, connected, sign in again", () => {
    const none = { campaign: null, account: "" } as const;
    expect(tiltifyPage(tiltify({ ...none, status: "off" }), false)).toBe("sign-in");
    expect(tiltifyPage(tiltify({ campaign: null, status: "connecting" }), false)).toBe("pick");
    expect(tiltifyPage(tiltify(), false)).toBe("connected");
    expect(tiltifyPage(tiltify(), true)).toBe("pick");
    expect(tiltifyPage(tiltify({ status: "needs-you", needs: "sign-in" }), true)).toBe("again");
    expect([twitch({ status: "off", allowed: false }), twitch({ status: "off" }), twitch()].map(twitchCharityPage)).toEqual(["allow", "connect", "connected"]);
  });

  it("says since when it has been trying, and why", () => {
    const problem = "Tiltify is not answering at the moment.";
    expect(troubleWords(tiltify({ status: "trouble", problem, checkedAt: NOW - 3 * MIN }), NOW)).toEqual({
      title: "Trying Tiltify again",
      text: `Since 20:47. ${problem}`,
    });
    expect(relayAwayWords(NOW - 3 * MIN, NOW)).toContain("Since 20:47. If other sites work on this PC, the relay is down for now");
    expect(relayAwayWords(null, NOW)).toMatch(/^If other sites work on this PC/);
    expect(cardLine(tiltify({ status: "needs-you", problem }), NOW)).toBe(problem);
  });
  it("is greyed while coming soon, which the relay's wait doesn't change (decision 65)", () => {
    const state: Pick<DonationsState, "comingSoon"> = { comingSoon: ["tiltify", "streamlabs"] };
    const providers: DonationProviderId[] = ["kofi", "tiltify", "streamlabs", "streamelements"];
    expect(providers.map((provider) => isComingSoon(state, provider))).toEqual([false, true, true, false]);
    expect(waitsForRelay(kofi({ status: "off", relayReady: false }))).toBe(true);
    expect(waitsForRelay(kofi({ status: "off", relayReady: true }))).toBe(false);
    expect(waitsForRelay(twitch({ status: "off" }))).toBe(false);
  });
});

describe("words", () => {
  it("writes the lines of the cards and campaigns as drawn", () => {
    expect(cardLine(kofi({ last: record() }), NOW)).toBe("Last event received 9 minutes ago · £5.00 from DeeDeeBricks");
    expect(cardLine(tiltify({ last: record({ provider: "tiltify", at: NOW - 22 * MIN }) }), NOW)).toBe(
      "£340.00 raised of £500.00 · last donation 22 minutes ago",
    );
    expect(cardLine(twitch(), NOW)).toBe("No donations yet");
    expect(campaignLine(tiltify(), NOW)).toBe("Signed in as bonesjones · checked 8 seconds ago");
    expect(choiceLine({ id: "1", name: "x", live: true, team: true, raised: { value: 12, currency: "GBP" }, goal: null } as never)).toBe(
      "£12.00 raised · running now · team",
    );
    expect([
      campaignShare(campaign),
      campaignShare({ ...campaign, goal: null }),
      campaignShare({ ...campaign, raised: { value: 900, currency: "GBP" } }),
    ]).toEqual([0.68, null, 1]);
  });

  it("says what Ko-fi sent last, and what was lost", () => {
    expect(kofiLast(kofi({ last: record(), thisMonth: 14 }), NOW)).toEqual({
      title: "Last event received 9 minutes ago",
      text: '£5.00 from DeeDeeBricks, "for the nether fund". 14 events this month.',
    });
    expect(kofiLast(kofi({ last: record({ test: true, at: NOW }), thisMonth: 1, missedThisMonth: 2 }), NOW)).toEqual({
      title: "Last event received just now",
      text: "A test of £5.00. 1 event this month. 2 were lost before ShowSteward could collect them.",
    });
  });

  it("writes each kind of event, with why it was only listed", () => {
    expect(recordTitle(record())).toBe("DeeDeeBricks donated £5.00");
    expect(recordTitle(record({ kind: "membership", first: true, tier: "Gold" }))).toBe("DeeDeeBricks became a member, £5.00");
    expect(recordTitle(record({ kind: "membership", first: false }))).toBe("DeeDeeBricks renewed their membership, £5.00");
    expect(recordTitle(record({ kind: "shop-order", items: 2 }))).toBe("DeeDeeBricks bought 2 things, £5.00");
    expect(recordTitle(record({ kind: "commission" }))).toBe("DeeDeeBricks commissioned you, £5.00");
    expect(recordTitle(record({ test: true }))).toBe("Test from Ko-fi, £5.00");
    expect(recordDetail(record(), NOW)).toBe('"for the nether fund" · today 20:41');
    expect(recordDetail(record({ outcome: "listed", reason: "Under your £1.00 minimum" }), NOW)).toBe("Under your £1.00 minimum · today 20:41");
    expect(recordDetail(record({ anonymous: true, message: "" }), NOW)).toBe("Asked to stay private · today 20:41");
    expect(recordDetail(record({ message: "" }), NOW)).toBe("Today 20:41");
    expect((["played", "listed", "queued", "waiting"] as const).map((outcome) => recordLook(record({ outcome }))).map((l) => [l.chip.text, l.replay])).toEqual([
      ["Alert played", true],
      ["Listed only", true],
      ["Waiting its turn", false],
      ["Plays when you go live", false],
    ]);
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

  it("splits a refusal into its heading and what to do", () => {
    expect(refusalWords("That isn't a fundraising page. Open your own page.")).toEqual({ title: "That isn't a fundraising page", text: "Open your own page." });
    expect(refusalWords("Not now.")).toEqual({ title: "Not now", text: "" });
  });
});

describe("S-08's recent events: a reason several share is said once (UX-150)", () => {
  const why =
    "It did not show on stream: no overlay page was open in OBS. Check that OBS is open and the scene on air holds its layout's source, then replay it from Activity.";
  it("puts a shared reason above the list and keeps it off the rows", () => {
    const events = [
      record({ id: "a", outcome: "listed", reason: why }),
      record({ id: "b", outcome: "listed", reason: why }),
      record({ id: "c", outcome: "listed", reason: "Played as a test" }),
      record({ id: "d" }),
    ];
    const [one, ...more] = sharedReasons(events);
    expect(more).toEqual([]);
    expect(one).toMatchObject({ title: "2 donations didn't show on stream", replay: ["a", "b"] });
    expect(one!.text).toMatch(/^No overlay page was open in OBS\. .*its layout's source/);
    expect(one!.text).not.toContain("ShowSteward Overlay");
    const above = new Set([why]);
    const when = recordDetail(record({ message: "" }), NOW);
    expect(recordDetail(events[0]!, NOW, above)).toBe(when);
    expect(recordDetail(events[2]!, NOW, above)).toBe(`Played as a test · ${when.toLowerCase()}`);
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
  const fourthwall = (over: Partial<ServiceOf<"fourthwall">> = {}): ServiceOf<"fourthwall"> => ({
    ...supporter,
    provider: "fourthwall",
    status: "on",
    noteSeen: false,
    ...over,
  });

  it("waits for the relay, then offers the sign-in, waits for the streamer, and sets up", () => {
    expect(supporterPage(patreon({ status: "off", relayReady: false }))).toBe("relay");
    expect(waitsForRelay(patreon({ status: "off", relayReady: false }))).toBe(true);
    expect(supporterPage(patreon({ status: "off" }))).toBe("sign-in");
    expect(waitsForRelay(patreon({ status: "off" }))).toBe(false);
    expect(supporterPage(patreon({ status: "connecting", signingIn: true }))).toBe("waiting");
    expect(supporterPage(fourthwall({ status: "connecting" }))).toBe("setting-up");
    expect(supporterPage(fourthwall({ status: "trouble", relayReady: false }))).toBe("connected");
    expect(
      [
        statusChip(patreon({ status: "off", relayReady: false })),
        statusChip(patreon({ status: "connecting", signingIn: true })),
        statusChip(fourthwall({ status: "connecting" })),
      ].map((c) => c.text),
    ).toEqual(["Not connected", "Waiting for you", "Setting up"]);
    // Nothing is planned once Patreon and Fourthwall are services: S-06 shows no "Later".
    expect(PLANNED_SERVICES).toEqual([]);
  });

  it("opens each sign-in only at ShowSteward's own relay, for that service", () => {
    expect(isRelaySignIn(`${RELAY_URL}/oauth/patreon/start?x=1`, "patreon")).toBe(true);
    expect(isRelaySignIn(`${RELAY_URL}/oauth/patreon/start`, "fourthwall")).toBe(false);
    expect(isRelaySignIn("https://www.patreon.com/oauth2/authorize", "patreon")).toBe(false);
  });

  it("writes the campaign's card, the last event and the linked viewers as drawn", () => {
    expect(supporterPlace(patreon({ checkedAt: NOW - 2 * MIN }), NOW)).toEqual({
      name: "Bones Builds",
      line: "Signed in as bonesjones · checked 2 minutes ago",
    });
    expect(supporterPlace(fourthwall({ account: "", checkedAt: null }), NOW)).toEqual({ name: "Your Fourthwall shop", line: "Signed in" });
    const joined = record({ provider: "patreon", kind: "membership", donorName: "Rookwood", tier: "Gold", first: true, amount: { value: 4, currency: "GBP" } });
    expect(supporterLast(patreon({ last: joined, thisMonth: 3 }), NOW)).toEqual({
      title: "Last event received 9 minutes ago",
      text: "Rookwood became a Gold patron, £4.00. 3 events this month.",
    });
    expect(supporterLast(fourthwall(), NOW).title).toBe("Fourthwall is connected");
    expect(linkedWords(patreon({ linked: 2 }))).toBe(
      "2 patrons are linked to viewers. Link more from a viewer's card. A linked viewer has the Patron role while they pay.",
    );
    expect(linkedWords(fourthwall({ linked: 1 }))).toMatch(/^1 member is linked to a viewer\./);
    expect(NEEDS_WORDS["sign-in"].title("Patreon")).toBe("Sign in to Patreon again");
  });

  it("says renewals and gifts to chat in words, and keeps notes among the events by time", () => {
    expect(recordTitle(record({ provider: "patreon", kind: "membership", first: false, donorName: "Rookwood" }))).toBe("Rookwood paid again, £5.00");
    expect(recordTitle(record({ kind: "membership", first: false }))).toBe("DeeDeeBricks renewed their membership, £5.00");
    expect(recordTitle(record({ provider: "fourthwall", kind: "chat-gift", items: 5 }))).toBe("DeeDeeBricks gifted 5 gifts to chat, £5.00");
    expect(recordTitle(record({ provider: "fourthwall", kind: "chat-gift", items: 1 }))).toBe("DeeDeeBricks gifted a gift to chat, £5.00");
    const note = { id: "n1", at: NOW - 5 * MIN, text: "Rookwood moved up to Gold", icon: "up" } as const;
    const lines = recentLines([record()], null, NOW, false, [note]);
    expect(lines.map((l) => l.kind)).toEqual(["note", "record"]);
    // With more to show, a note older than the oldest event shown waits for it.
    expect(recentLines([record()], null, NOW, true, [{ ...note, at: NOW - 60 * MIN }]).map((l) => l.kind)).toEqual(["record"]);
  });

  it("tests what each service sends, and words its settings for it", () => {
    expect(TEST_KINDS.patreon.map((k) => k.value)).toEqual(["membership"]);
    expect(TEST_KINDS.fourthwall.map((k) => k.label)).toEqual(["Donation", "Membership", "Shop order", "Gift to chat"]);
    expect(settingsWords("patreon").play).toBe("Play the Membership alert for new patrons");
    expect(settingsWords("fourthwall").play).toBe("Play alerts for what Fourthwall sends");
  });

  it("says Patreon is sending again for a day after it was paused", () => {
    expect(recentlyUnpaused(patreon({ unpausedAt: NOW - 60 * MIN }), NOW)).toBe(true);
    expect(recentlyUnpaused(patreon({ unpausedAt: NOW - 25 * 60 * MIN }), NOW)).toBe(false);
    expect(recentlyUnpaused(patreon(), NOW)).toBe(false);
  });
});
