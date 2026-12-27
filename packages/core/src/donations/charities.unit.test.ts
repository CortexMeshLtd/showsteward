import { drawnProps, type DonationCampaign, type PlayerState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createFakeTime } from "../twitch-fake/index.js";
import { CHARITIES_DEFAULTS, parseCharities } from "./charities-area.js";
import { withCharityGoals, type CharitySources } from "./charity-goals.js";
import { readDonorDriveAddress } from "./donordrive-address.js";
import { donorDriveTime, readDonorDriveDonation, readDonorDrivePage } from "./donordrive.js";
import { serviceFrom } from "./service-environment.js";
import { createPoller } from "./poller.js";
import { callService, donorNameOf, retryAfterMs, ServiceCallError, textOf } from "./service-http.js";
import { nextPage, readTiltifyCampaign, readTiltifyDonation, tiltifyMoney } from "./tiltify-answers.js";
import { readServiceTokens } from "./service-session.js";

const campaign = (from: Partial<DonationCampaign> = {}): DonationCampaign => ({
  id: "c-1",
  name: "Cats in hats",
  charity: "Cats Protection",
  raised: { value: 412, currency: "GBP" },
  goal: { value: 1000, currency: "GBP" },
  milestones: [],
  url: null,
  updatedAt: 5,
  ...from,
});

describe("a fundraising page's address", () => {
  const read = (typed: string): string => {
    const r = readDonorDriveAddress(typed);
    return r.ok ? `${r.address.host} ${r.address.kind ?? "either"} ${r.address.id}` : r.message;
  };
  it.each([
    ["https://www.extra-life.org/index.cfm?fuseaction=donordrive.participant&participantID=19265", "www.extra-life.org participant 19265"],
    ["https://www.extra-life.org/index.cfm?fuseaction=donorDrive.team&teamID=77&eventID=581", "www.extra-life.org team 77"],
    ["https://www.extra-life.org/participant/19265", "www.extra-life.org participant 19265"],
    ["https://www.extra-life.org/participants/Some-Body/donate", "www.extra-life.org participant Some-Body"],
    ["https://give.site.org/teams/12/", "give.site.org team 12"],
    ["extra-life.org/mining-crew", "extra-life.org either mining-crew"],
    ["  http://www.extra-life.org/mining-crew  ", "www.extra-life.org either mining-crew"],
  ])("%s", (typed, meant) => expect(read(typed)).toBe(meant));
  it.each([
    ["https://127.0.0.1/participant/1", "public website"],
    ["https://2130706433/participant/1", "public website"], // 127.0.0.1 written as one number
    ["https://[::1]/participant/1", "public website"],
    ["https://localhost/participant/1", "public website"],
    ["https://nas.local/participant/1", "public website"],
    ["https://site.org:8443/participant/1", "port number"],
    ["https://me:secret@site.org/participant/1", "port number"],
    ["file:///C:/page", "https://"],
    ["https://www.extra-life.org/", "isn't a fundraising page"],
    ["https://www.extra-life.org/event/581", "whole event"],
    ["my page", "isn't a fundraising page"],
  ])("%s is refused in plain words", (typed, why) => expect(read(typed)).toContain(why));
});

describe("DonorDrive's answers", () => {
  const page = { host: "www.extra-life.org", kind: "participant", id: "1" } as const;
  it("reads a time with its offset and any number of decimals", () => {
    const at = Date.UTC(2019, 9, 30, 18, 1, 18);
    expect(donorDriveTime("2019-10-30T18:01:18.513+0000")).toBe(at + 513);
    expect(donorDriveTime("2019-10-30T18:01:18.5+0000")).toBe(at + 500);
    expect(donorDriveTime("2019-10-30T18:01:18.51399+00:00")).toBe(at + 513);
    expect(donorDriveTime("2019-10-30T14:01:18-0400")).toBe(at);
    for (const odd of ["yesterday", "", null, 1572458478513]) expect(donorDriveTime(odd)).toBeNull();
  });
  it("knows a page of theirs from something else, and leaves out fees and hidden amounts", () => {
    expect(readDonorDrivePage({ displayName: "A", sumDonations: 12.5, fundraisingGoal: 0, eventName: "E" }, page, 1)?.campaign).toMatchObject({
      raised: { value: 12.5 },
      goal: null,
    });
    for (const odd of [null, [], { displayName: "A" }, { sumDonations: 5 }, { displayName: "A", sumDonations: 5 }])
      expect(readDonorDrivePage(odd, page, 1)).toBeNull();
    const row = { donationID: "X", displayName: "Tom", amount: 5, message: null, createdDateUTC: "2019-10-30T18:01:18.513+0000" };
    expect(readDonorDriveDonation(row, page, "")).toMatchObject({ key: "www.extra-life.org:X", message: "", currency: null });
    expect(readDonorDriveDonation({ ...row, isRegFee: true }, page, "")).toBe("skip");
    expect(readDonorDriveDonation({ ...row, amount: undefined }, page, "")).toBe("skip");
    expect(readDonorDriveDonation({ ...row, createdDateUTC: "soon" }, page, "")).toBeNull();
  });
});

describe("Tiltify's answers", () => {
  it("reads money written as text, and nothing that is not money", () => {
    expect(tiltifyMoney({ currency: "GBP", value: "12.50" })).toEqual({ value: 12.5, currency: "GBP" });
    expect(tiltifyMoney({ currency: "USD", value: "1000" })).toEqual({ value: 1000, currency: "USD" });
    for (const odd of [null, "5", { currency: "GBP" }, { currency: "GBP", value: "-5" }, { currency: "GBP", value: "1e9" }, { currency: "pounds", value: "5" }])
      expect(tiltifyMoney(odd)).toBeNull();
  });
  it("reads a donation, one still being paid, a campaign without its extras, and the next page", () => {
    const row = { id: "d", amount: { currency: "GBP", value: "5" }, donor_name: "Anonymous", donor_comment: null, completed_at: "2026-12-20T10:00:00Z" };
    expect(readTiltifyDonation(row, "")).toMatchObject({ donorName: null, message: "", at: Date.UTC(2026, 11, 20, 10) });
    expect(readTiltifyDonation({ ...row, completed_at: null }, "")).toBe("unfinished");
    expect(readTiltifyDonation({ ...row, amount: null }, "")).toBeNull();
    expect(readTiltifyCampaign({ id: "c", name: "X", status: "something new" }, 1, "GBP")).toMatchObject({
      phase: null,
      campaign: { raised: { value: 0, currency: "GBP" }, goal: null, charity: "", url: null },
    });
    expect(nextPage({ metadata: { after: "abc" } })).toBe("abc");
    for (const last of [{ metadata: { after: null } }, { metadata: {} }, {}, null]) expect(nextPage(last)).toBeNull();
  });
  it("keeps the old refresh token when no new one is given, and takes nothing without an access token", () => {
    expect(readServiceTokens({ access_token: "a", refresh_token: "r", expires_in: 60 }, 1000)).toEqual({ access: "a", refresh: "r", expiresAt: 61_000 });
    expect(readServiceTokens({ access_token: "a" }, 0, "before")).toEqual({ access: "a", refresh: "before", expiresAt: 7_200_000 });
    expect(readServiceTokens({ refresh_token: "r" }, 0)).toBeNull();
  });
});

describe("somebody else's words", () => {
  it("are cut on a whole character, and a donor who gave no name has none", () => {
    expect(textOf(`ab${"\u{1F63A}"}`, 3)).toBe("ab");
    expect(textOf(12, 3)).toBe("");
    for (const none of ["", "  ", "Anonymous", "anonymous", null, undefined]) expect(donorNameOf(none)).toBeNull();
    expect(donorNameOf(" Anonymous Owl ")).toBe("Anonymous Owl");
  });
});

describe("calls to a service", () => {
  const signal = new AbortController().signal;
  it("follow no redirect, read no more than the limit, and fail without saying where or what was sent", async () => {
    const said: RequestInit[] = [];
    const moved = await callService(
      (_url, init) => (said.push(init), Promise.resolve(new Response(null, { status: 302, headers: { location: "http://10.0.0.1/" } }))),
      "https://x",
      { signal },
    );
    expect([moved.status, said[0]?.redirect]).toEqual([302, "manual"]);
    const big = callService(() => Promise.resolve(new Response("x".repeat(2000))), "https://x/secret", { signal, maxBytes: 1000 });
    await expect(big).rejects.toEqual(new ServiceCallError("unreadable"));
    const away = callService(() => Promise.reject(new Error("connect https://x/secret")), "https://x/secret", { signal });
    await expect(away).rejects.toThrow("call failed: network");
  });
  it("wait as long as they are asked to, within reason", () => {
    const now = Date.UTC(2026, 11, 20);
    expect(retryAfterMs("120", now, 5)).toBe(120_000);
    expect(retryAfterMs(new Date(now + 30_000).toUTCString(), now, 5)).toBe(30_000);
    expect(retryAfterMs("0", now, 5)).toBe(1_000);
    expect(retryAfterMs("999999", now, 5)).toBe(3_600_000);
    for (const none of [null, "", "soon"]) expect(retryAfterMs(none, now, 5)).toBe(5);
  });
});

describe("the poller", () => {
  it("does one round at a time, starts the next when it is due, and runs none after it is stopped", async () => {
    const time = createFakeTime();
    const rounds: (() => void)[] = [];
    const poller = createPoller({ ...time, run: () => new Promise((done) => rounds.push(() => done(40_000))), onFault: () => undefined });
    poller.start();
    await time.advance(0);
    poller.now(); // during a round: another follows it at once
    await time.advance(100_000);
    expect(rounds).toHaveLength(1);
    rounds[0]!();
    await time.advance(0);
    expect(rounds).toHaveLength(2);
    rounds[1]!();
    await time.advance(39_000);
    expect(rounds).toHaveLength(2);
    await time.advance(1_000);
    expect(rounds).toHaveLength(3);
    poller.stop();
    rounds[2]!();
    await time.advance(3_600_000);
    expect(rounds).toHaveLength(3);
  });
});

describe("the charities area", () => {
  it("keeps what is sound, and drops a page on a computer ShowSteward would not have taken", () => {
    const saved = {
      tiltify: { account: { id: "u", name: "Bones" }, follow: { id: "c-1", team: true, phase: "live", campaign: campaign(), from: 1, seenTo: 2 } },
      donordrive: { page: { host: "www.extra-life.org", kind: "team", id: "7" }, campaign: campaign(), from: 1, seenTo: 2 },
      twitch: { off: false, channel: "1001", campaign: campaign(), running: true },
    };
    expect(parseCharities(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(parseCharities({})).toEqual(CHARITIES_DEFAULTS);
    const at = (host: string) => parseCharities({ ...saved, donordrive: { ...saved.donordrive, page: { ...saved.donordrive.page, host } } });
    for (const host of ["127.0.0.1", "router.lan", "localhost", "a.org:80", "a.org/x"])
      expect(at(host)).toMatchObject({ donordrive: null, tiltify: saved.tiltify });
    expect(parseCharities({ ...saved, tiltify: { account: null, follow: saved.tiltify.follow } }).tiltify).toEqual(CHARITIES_DEFAULTS.tiltify);
    expect(() => parseCharities([])).toThrow();
  });
});

describe("a goal bar that follows a charity campaign", () => {
  const bar = (props: Record<string, unknown>): PlayerState => ({
    layout: {
      canvas: { width: 1920, height: 1080 },
      widgets: [
        {
          id: "goal",
          type: "goal",
          x: 0,
          y: 0,
          width: 600,
          height: 120,
          layer: 1,
          visible: true,
          props: { label: "My bar", target: 100, follows: "charity", ...props },
        },
      ],
    },
  });
  const sources = (from: Partial<Record<keyof CharitySources, DonationCampaign>>, last: DonationCampaign | null = null): CharitySources => ({
    tiltify: { campaign: () => from.tiltify ?? null },
    donordrive: { campaign: () => from.donordrive ?? null },
    "twitch-charity": { campaign: () => from["twitch-charity"] ?? null, lastCampaign: () => last },
  });
  const shown = (props: Record<string, unknown>, from: CharitySources) => drawnProps(withCharityGoals(bar(props), from).layout.widgets[0]!);

  it("shows the campaign's name, total and goal, from the service chosen or the first that has one", () => {
    const both = sources({ tiltify: campaign(), donordrive: campaign({ name: "Extra Life", raised: { value: 10, currency: "USD" } }) });
    expect(shown({}, both)).toMatchObject({ label: "Cats in hats", current: 412, target: 1000, currency: "GBP", noTarget: false, hidden: false });
    expect(shown({ service: "donordrive", nameFrom: "own" }, both)).toMatchObject({ label: "My bar", current: 10, currency: "USD" });
    expect(shown({ service: "nonsense" }, both)).toMatchObject({ label: "Cats in hats" });
    // The one chosen has no campaign: another service's is not shown in its place.
    expect(shown({ service: "twitch-charity" }, both)).toMatchObject({ hidden: true });
  });
  it("without a goal it has the total alone; with no campaign it is hidden, or keeps Twitch's last one", () => {
    expect(shown({}, sources({ tiltify: campaign({ goal: null }) }))).toMatchObject({ current: 412, noTarget: true, hidden: false });
    expect(shown({}, sources({}))).toMatchObject({ hidden: true });
    expect(shown({ whenNone: "keep" }, sources({}, campaign({ name: "Last week" })))).toMatchObject({ label: "Last week", hidden: false });
    const other = bar({ follows: "twitch" });
    expect(withCharityGoals(other, sources({ tiltify: campaign() }))).toBe(other);
  });
});

describe("SHOWSTEWARD_TILTIFY, SHOWSTEWARD_DONORDRIVE and SHOWSTEWARD_RELAY", () => {
  it("take a fake only with a data folder of its own and its secrets in memory, and only on this computer", () => {
    const own = { SHOWSTEWARD_DATA_DIR: "C:/temp/x", SHOWSTEWARD_SECRET_STORE: "memory" };
    for (const name of ["SHOWSTEWARD_TILTIFY", "SHOWSTEWARD_DONORDRIVE", "SHOWSTEWARD_RELAY"] as const) {
      const fake = { [name]: "http://127.0.0.1:5000" };
      expect(serviceFrom({ ...own, ...fake }, name)).toEqual({ fake: "http://127.0.0.1:5000" });
      expect(serviceFrom(fake, name)).toBe("on");
      expect(serviceFrom({ ...own, [name]: "http://evil.example" }, name)).toBe("off");
      expect(serviceFrom({ [name]: "off" }, name)).toBe("off");
      expect(serviceFrom({}, name)).toBe("on");
    }
  });
});
