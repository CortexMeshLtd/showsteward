import { describe, expect, it } from "vitest";
import {
  TWITCH_FEATURES,
  type AppStatus,
  type ObsSourceCheck,
  type ObsWindowState,
  type TwitchAuthState,
  type TwitchConnectionState,
  type TwitchSlotState,
} from "@showsteward/protocol";
import { studioRouteOf, studioTitle } from "../studio/studio-routes.js";
import {
  askFor,
  broadcasterLabel,
  countdownWords,
  FEATURE_GROUP,
  missingLook,
  movedLook,
  obsDownLook,
  obsAttention,
  obsConnectedLine,
  obsVersionLook,
  overlayChip,
  permissionRows,
  permissionsLine,
  secondsUntil,
  signedInWords,
  signInLook,
  twitchDownLook,
} from "./connections-format.js";

const slot = (over: Partial<TwitchSlotState> = {}): TwitchSlotState => ({
  slot: "broadcaster",
  status: "signed-in",
  account: { userId: "1", login: "comedymonkey", displayName: "comedymonkey" },
  signIn: null,
  reason: null,
  granted: ["chat-read", "chat-send", "alerts", "chatters"],
  missing: ["moderation", "vips", "raids", "ads", "rewards", "shoutouts", "automod", "shield-mode"],
  validatedAt: 0,
  ...over,
});
const auth = (b: Partial<TwitchSlotState> = {}, bot: Partial<TwitchSlotState> = {}): TwitchAuthState => ({
  available: true,
  unavailableReason: null,
  broadcaster: slot(b),
  bot: slot({ slot: "bot", status: "signed-out", account: null, granted: [], missing: ["chat-send"], ...bot }),
});
const obsState = (over: Partial<ObsWindowState>): ObsWindowState => ({
  available: true,
  unavailableReason: null,
  status: "connected",
  problem: null,
  versionWarning: null,
  version: { obs: "33.0.3", webSocket: "5.6.0", rpc: 1 },
  connection: { port: 4455, passwordSource: "obs", settingsFound: true, install: "standard" },
  nextAttemptAt: null,
  scenes: [],
  currentScene: null,
  readings: null,
  mics: [],
  warnings: [],
  ...over,
});
const check = (over: Partial<ObsSourceCheck>): ObsSourceCheck => ({
  checkedAt: 1,
  connected: true,
  overlay: { status: "ok", name: "ShowSteward Overlay", changes: [], message: null },
  inScenes: [{ sceneName: "Gameplay", sceneUuid: "g" }],
  missing: [],
  repaired: null,
  error: null,
  ...over,
});

describe("S-03 Twitch", () => {
  it("is a page of its own, and so is OBS (S-04, S-05)", () => {
    expect(["#twitch", "#obs"].map(studioRouteOf)).toEqual(["twitch", "obs"]);
    expect(studioTitle("#twitch", { alertLabel: () => undefined, commandName: () => undefined })).toBe("Studio · Twitch");
  });

  it("lists every permission in a row by what it is for, with Ask now for the rows not granted, and an X-03 ask for each", () => {
    for (const feature of TWITCH_FEATURES) expect(FEATURE_GROUP[feature]).toBeDefined();
    const rows = permissionRows(slot());
    expect(rows.map((r) => [r.title, r.status, r.ask])).toEqual([
      ["Chat", "granted", []],
      ["Alerts", "granted", []],
      ["Moderation", "missing", ["moderation"]],
      ["AutoMod's held messages", "missing", ["automod"]],
      ["Shield mode", "missing", ["shield-mode"]],
      ["Shout-outs", "missing", ["shoutouts"]],
      ["Polls and predictions", "granted", []],
      ["Channel rewards", "missing", ["rewards"]],
      ["Ads", "missing", ["ads"]],
      ["Raids", "missing", ["raids"]],
      ["Stream info", "granted", []],
      ["Clips", "granted", []],
      ["Creator goals", "granted", []],
      ["VIPs and moderators", "missing", ["vips"]],
      ["Blocked terms", "granted", []],
      ["Blocked words and AutoMod", "granted", []],
      ["Twitch charity", "granted", []],
      ["Schedule", "granted", []],
      ["Mod view", "granted", []],
    ]);
    // A chat feature missing makes the whole Chat row ask for it.
    expect(permissionRows(slot({ missing: ["chatters"] }))[0]).toMatchObject({ status: "missing", ask: ["chatters"] });
    expect(askFor("ads")).toMatchObject({ title: "ShowSteward needs permission to manage ads", done: "Done. ShowSteward can manage ads" });
    expect(askFor("ads").can).toContain("Start an ad break when you press Run ad");
    // S-03 draws VIPs and moderators as its own row: Moderation no longer claims them.
    expect(rows.find((r) => r.key === "moderation")?.text).not.toMatch(/VIP|moderators/);
    expect(askFor("moderation").can.join(" ")).not.toMatch(/VIP/);
    expect(askFor("vips")).toMatchObject({ title: "ShowSteward needs permission to add and remove VIPs and moderators", icon: "users" });
  });

  it("X-03 after you approve: each permission says in its own words what works now", () => {
    const ready = new Set<string>();
    for (const feature of TWITCH_FEATURES) {
      const ask = askFor(feature);
      expect(ask.ready, feature).toMatch(/^\S.*\.$/);
      expect(ask.ready, feature).not.toMatch(/\u2014|carry on where you were/);
      ready.add(ask.ready);
    }
    // One sentence a row: as many as there are rows.
    expect(ready.size).toBe(new Set(TWITCH_FEATURES.map((f) => FEATURE_GROUP[f])).size);
    expect(askFor("ads").ready).toBe("The ad timer on the dashboard is now live, and you can run or snooze an ad from it.");
  });

  it("names the account's type and the day it was signed in", () => {
    expect([broadcasterLabel("affiliate"), broadcasterLabel("partner"), broadcasterLabel(""), broadcasterLabel(null)]).toEqual([
      "Affiliate",
      "Partner",
      null,
      null,
    ]);
    const now = new Date(2026, 11, 18).getTime();
    expect(signedInWords(new Date(2026, 11, 2).getTime(), now)).toBe("Signed in on 2 December.");
    expect(signedInWords(new Date(2025, 10, 17).getTime(), now)).toBe("Signed in on 17 November 2025.");
    expect(signedInWords(null, now)).toBeNull();
  });
});

describe("X-01 and X-02 in the main window", () => {
  it("asks to sign in again when Twitch ended the sign-in, and keeps showing a sign-in it started until it finishes", () => {
    expect(signInLook(auth(), new Set())).toBeNull();
    const lapsed = signInLook(auth({ status: "needs-sign-in", reason: "Twitch ended this sign-in." }), new Set());
    expect(lapsed).toMatchObject({ key: "twitch-signin", title: "Twitch needs you to sign in again", details: "Twitch ended this sign-in." });
    expect(signInLook(auth({ status: "awaiting-approval" }), new Set())).toBeNull(); // a sign-in started elsewhere (S-03)
    expect(signInLook(auth({ status: "awaiting-approval" }), new Set(["broadcaster"]))?.key).toBe("twitch-signin");
    expect(signInLook(auth({}, { status: "needs-sign-in", account: { userId: "2", login: "bot", displayName: "Bot" } }), new Set())?.key).toBe("bot-signin");
    expect(signInLook({ ...auth({ status: "needs-sign-in" }), available: false }, new Set())).toBeNull();
  });

  it("shows Twitch unreachable only after reconnecting has failed twice, with the countdown to the next try", () => {
    const live: TwitchConnectionState = {
      state: "reconnecting",
      since: 0,
      reason: "The connection dropped.",
      active: [],
      skipped: [],
      lastEventAt: null,
      nextAttemptAt: 12_000,
    };
    expect(twitchDownLook({ ...live, attempts: 1 }, auth())).toBeNull();
    expect(twitchDownLook({ ...live, attempts: 2 }, auth())).toMatchObject({ key: "twitch-down", title: "ShowSteward can't reach Twitch right now" });
    expect(twitchDownLook({ ...live, attempts: 4 }, auth({ status: "signed-out" }))).toBeNull();
    expect(secondsUntil(12_000, 0)).toBe(12);
    expect(secondsUntil(500, 1_000)).toBe(0);
    expect([countdownWords(12), countdownWords(65)]).toEqual(["12s", "1m 05s"]);
  });

  it("says OBS is closed with Open OBS, and gives OBS's own words for its other problems", () => {
    expect(obsDownLook(obsState({}))).toBeNull();
    const closed = obsDownLook(obsState({ status: "waiting", problem: { code: "not-running", message: "OBS is not open.", fix: "Open OBS." } }));
    expect(closed).toMatchObject({ title: "ShowSteward can't find OBS", closed: true, works: ["Chat", "Commands", "Moderation"] });
    const password = obsDownLook(
      obsState({ status: "waiting", problem: { code: "wrong-password", message: "OBS refused the password.", fix: "Type it again." } }),
    );
    expect(password).toMatchObject({ title: "OBS refused the password.", text: "Type it again.", closed: false });
    expect(obsDownLook(obsState({ available: false, status: "off" }))).toBeNull();
  });
});

describe("X-16", () => {
  const on = (obs: string, over: Partial<ObsWindowState> = {}): ObsWindowState => obsState({ version: { obs, webSocket: "5.7.6", rpc: 1 }, ...over });
  it("warns about OBS 32 until Carry on, then keeps the reminder; refuses anything older; says nothing about OBS 33", () => {
    const on32 = on("32.0.4", { versionWarning: "You are on OBS 32." });
    expect(obsVersionLook(on32, null)).toEqual({ kind: "older", major: 32, version: "32.0.4", asked: true });
    expect(obsVersionLook(on32, 32)).toMatchObject({ asked: false });
    expect(obsVersionLook(on("33.0.3"), null)).toBeNull();
    const old = on("30.2.3", { status: "waiting", problem: { code: "too-old", message: "Your OBS is too old.", fix: "Update it." } });
    expect(obsVersionLook(old, 32)).toEqual({ kind: "too-old", version: "30.2.3" });
    expect(obsDownLook(old)).toMatchObject({ title: "Your OBS is too old.", tooOld: true });
    // Closed, or a remote control ShowSteward can't read: the usual messages say it.
    expect(obsVersionLook({ ...on32, status: "waiting", versionWarning: null }, null)).toBeNull();
    expect(obsVersionLook({ ...old, version: null }, null)).toBeNull();
    expect(obsVersionLook(null, null)).toBeNull();
  });
});

describe("X-05 and X-13", () => {
  it("names the scenes the overlay went missing from, and says when it is gone from OBS altogether", () => {
    expect(missingLook(check({}))).toBeNull();
    expect(missingLook(check({ missing: [{ sceneName: "BRB", sceneUuid: "b" }] }))).toMatchObject({
      title: 'ShowSteward Overlay is missing from the scene "BRB"',
      scenes: ["BRB"],
    });
    expect(
      missingLook(
        check({ overlay: { status: "missing", name: "ShowSteward Overlay", changes: [], message: null }, missing: [{ sceneName: "BRB", sceneUuid: "b" }] }),
      )?.title,
    ).toBe("ShowSteward Overlay is missing from OBS");
    expect(overlayChip(check({ missing: [{ sceneName: "BRB", sceneUuid: "b" }] }))).toEqual({ tone: "warn", label: "Missing from 1 scene" });
    expect(overlayChip(check({}))).toEqual({ tone: "good", label: "Healthy" });
    expect(overlayChip(check({ hidden: [{ sceneName: "Gameplay", sceneUuid: "g" }] }))).toEqual({ tone: "warn", label: "Hidden in OBS" });
    // The count beside OBS in the Studio's sidebar.
    expect(obsAttention(check({ missing: [{ sceneName: "BRB", sceneUuid: "b" }] }))).toBe(1);
    expect(obsAttention(check({}))).toBe(0);
    expect(obsAttention(check({ connected: false, overlay: null }))).toBe(0);
  });

  it("says the address moved and was fixed by itself, or offers Fix it while OBS is closed", () => {
    const status = { overlay: { host: "127.0.0.1", port: 8318, requestedPort: 8317, moved: true } } as unknown as AppStatus;
    expect(movedLook({ overlay: { ...status.overlay!, moved: false } } as AppStatus, null, obsState({}))).toBeNull();
    expect(movedLook(status, check({ repaired: { at: 1, fromUrl: "a", toUrl: "b" } }), obsState({}))).toMatchObject({ kind: "fixed" });
    expect(movedLook(status, check({}), obsState({}))).toBeNull(); // connected and already pointing at the new address
    expect(movedLook(status, check({ connected: false, overlay: null }), obsState({ status: "waiting" }))).toMatchObject({
      kind: "not-fixed",
      obsClosed: true,
    });
  });

  it("with a source for each layout, leaves a missing one to X-20 and names every source an address change updates", () => {
    expect(missingLook(check({ missing: [{ sceneName: "BRB", sceneUuid: "b" }] }), true)).toBeNull();
    const status = { overlay: { host: "127.0.0.1", port: 8318, requestedPort: 8317, moved: true } } as unknown as AppStatus;
    const layouts = { perLayout: true, layouts: [{ obs: null }, { obs: null }, { obs: null }], scenes: [] } as never;
    expect(movedLook(status, check({ repaired: { at: 1, fromUrl: "a", toUrl: "b" } }), obsState({}), layouts)).toMatchObject({
      text: "ShowSteward picked another one and updated all its OBS sources, one for each overlay layout and one for music, to match. Everything is working, and there is nothing for you to do.",
      details: "127.0.0.1:8317 in use · now on 127.0.0.1:8318 · 3 overlay sources and ShowSteward Music updated",
    });
    expect(movedLook(status, check({ connected: false, overlay: null }), obsState({ status: "waiting" }), layouts)).toMatchObject({
      text: "ShowSteward picked another one, but OBS is closed so its sources still point at the old one. Until that is fixed, overlays and music will not show in OBS.",
      foot: '"Fix it" opens OBS and updates your 3 overlay sources and ShowSteward Music.',
    });
  });
});

describe("S-03's permissions, one line (decision 99)", () => {
  it("says all are granted only when none is missing", () => {
    expect(permissionsLine(true, 0, 14).title).toBe("All permissions granted");
    expect(permissionsLine(true, 3, 11)).toEqual({ title: "11 permissions granted", text: "What is missing is above." });
    expect(permissionsLine(true, 13, 1).title).toBe("1 permission granted");
    expect(permissionsLine(false, 0, 14).title).toBe("14 permissions, asked for once");
  });
});

describe("S-04", () => {
  it("says where OBS is, its scene collection and since when it is connected, leaving out what OBS has not said", () => {
    const at = (ms: number): string => `T${ms}`;
    expect(obsConnectedLine({ sceneCollection: "Main", connectedAt: 42 }, at)).toBe(
      'On this PC · scene collection "Main" · connected since T42. If OBS closes, ShowSteward reconnects by itself when it opens again.',
    );
    expect(obsConnectedLine({ sceneCollection: null, connectedAt: null }, at)).toBe(
      "On this PC. If OBS closes, ShowSteward reconnects by itself when it opens again.",
    );
  });
});
