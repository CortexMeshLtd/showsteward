import { describe, expect, it } from "vitest";
import { type AppStatus, type ObsSourceCheck, type ObsWindowState, type TwitchAuthState, type TwitchSlotState } from "@showsteward/protocol";
import { alertsCanCome, missingLook, movedLook, obsAttention, overlayChip, overNow } from "./connections-format.js";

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
    expect(obsAttention(check({ missing: [{ sceneName: "BRB", sceneUuid: "b" }] }), null)).toBe(1);
    expect(obsAttention(check({}), null)).toBe(0);
    expect(obsAttention(check({ connected: false, overlay: null }), null)).toBe(0);
  });

  it("warns of a moved address only while OBS's source doesn't point at the new one", () => {
    const status = { overlay: { host: "127.0.0.1", port: 8318, requestedPort: 8317, moved: true } } as unknown as AppStatus;
    expect(movedLook(status, check({}), obsState({}))).toBeNull();
    expect(movedLook(status, check({ connected: false, overlay: null }), obsState({ status: "waiting" }))).toMatchObject({ kind: "not-fixed" });
  });

  describe("knows a card's trouble to be over from the facts, never because the card isn't drawn", () => {
    const facts = { live: null, auth: null, obs: null, sources: null, status: null, donations: null, plex: null };
    const donation = (provider: string, status: string): object => ({ provider, status });
    const plex = (connection: string, account = "signed-in"): never => ({ account: { status: account }, server: { id: "attic", connection } }) as never;

    it("says nothing is over while nothing is known, or while it is being tried", () => {
      expect(overNow(facts)).toEqual([]);
      expect(
        overNow({
          ...facts,
          auth: auth({ status: "awaiting-approval" }, { status: "needs-sign-in" }),
          live: { state: "connecting" } as never,
          obs: obsState({ status: "connecting" }),
          donations: { services: [donation("tiltify", "connecting"), donation("kofi", "trouble")] } as never,
          plex: plex("connecting"),
        }),
      ).toEqual([]);
    });

    it("keeps the two Twitch accounts, and each donation service, apart", () => {
      const broadcaster = (status: TwitchSlotState["status"]): string[] => overNow({ ...facts, auth: auth({ status }, { status: "needs-sign-in" }) });
      expect(broadcaster("signed-in")).toEqual(["twitch-signin"]);
      expect(broadcaster("needs-sign-in")).toEqual([]);
      expect(overNow({ ...facts, auth: auth({ status: "needs-sign-in" }, { status: "signed-in" }) })).toEqual(["bot-signin"]);
      const services = [donation("twitch-charity", "needs-you"), donation("kofi", "on"), donation("tiltify", "off")];
      expect(overNow({ ...facts, donations: { services } as never })).toEqual(["donation-kofi", "donation-tiltify"]);
    });

    it("needs OBS read without an error to say the overlay is back in its scenes", () => {
      const sources = (over: Partial<ObsSourceCheck>): string[] => overNow({ ...facts, sources: check(over) });
      const status = { overlay: { moved: true } } as never;
      expect(sources({ connected: false, overlay: null })).toEqual([]);
      expect(sources({ overlay: null, error: "OBS did not answer." })).toEqual([]);
      expect(sources({ missing: [{ sceneName: "BRB", sceneUuid: "b" }] })).toEqual(["moved"]);
      expect(sources({})).toEqual(["moved", "missing"]);
      expect(overNow({ ...facts, status, sources: check({ connected: false, overlay: null }) })).toEqual([]);
      expect(overNow({ ...facts, status, sources: check({ repaired: { at: 1, fromUrl: "a", toUrl: "b" } }) })).toEqual(["missing"]);
    });

    it.each([
      ["connected", ["twitch-down"]],
      ["off", ["twitch-down"]],
      ["reconnecting", []],
    ])("Twitch's live events %s", (state, over) => expect(overNow({ ...facts, live: { state } as never })).toEqual(over));

    it.each([
      ["connected", ["obs-down"]],
      ["off", ["obs-down"]],
      ["waiting", []],
    ] as const)("OBS %s", (status, over) => expect(overNow({ ...facts, obs: obsState({ status }) })).toEqual(over));

    it("Plex: reached again, or not used any more", () => {
      expect(overNow({ ...facts, plex: plex("offline") })).toEqual([]);
      expect(overNow({ ...facts, plex: plex("connected") })).toEqual(["plex"]);
      expect(overNow({ ...facts, plex: plex("offline", "signed-out") })).toEqual(["plex"]);
      expect(overNow({ ...facts, plex: { account: { status: "signed-in" }, server: null } as never })).toEqual(["plex"]);
    });
  });

  it("says an alert can come through Twitch, or through a donation service that is on", () => {
    const donations = (status: string): never => ({ services: [{ provider: "kofi", status }] }) as never;
    const live = { state: "connected" } as never;
    expect(alertsCanCome({ auth: auth(), live, donations: null })).toBe(true);
    expect(alertsCanCome({ auth: auth({ status: "needs-sign-in" }), live, donations: donations("trouble") })).toBe(false);
    expect(alertsCanCome({ auth: null, live: null, donations: donations("on") })).toBe(true);
    // Given everything the cards know, OBS and the music send none.
    const facts = { auth: null, live: null, donations: null, obs: obsState({ status: "connected" }), status: null, music: { hasMusic: true } as never };
    expect(alertsCanCome(facts)).toBe(false);
  });
});
