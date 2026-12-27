import type { TwitchConnectionState, TwitchSlotState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { isActivationLink, listWords, liveEventsLook, twitchSlotLook } from "./twitch-format.js";

const slot = (over: Partial<TwitchSlotState>): TwitchSlotState => ({
  slot: "broadcaster",
  status: "signed-out",
  account: null,
  signIn: null,
  reason: null,
  granted: [],
  missing: [],
  validatedAt: null,
  ...over,
});

describe("Twitch card wording", () => {
  it("offers one clear step per state and links only to Twitch's activation page", () => {
    expect(twitchSlotLook(slot({})).action).toEqual({ kind: "connect", label: "Connect Twitch" });

    const waiting = twitchSlotLook(
      slot({
        status: "awaiting-approval",
        signIn: {
          userCode: "WDJBMJHT",
          verificationUri: "https://www.twitch.tv/activate?public=true&device-code=WDJBMJHT",
          expiresAt: Date.UTC(2026, 11, 17, 12, 30),
          adding: false,
        },
      }),
    );
    expect(waiting).toMatchObject({ title: "Enter this code on Twitch", action: null, code: { userCode: "WDJBMJHT" } });

    const signedIn = twitchSlotLook(
      slot({ status: "signed-in", account: { userId: "1", login: "bonesy", displayName: "Bonesy" }, granted: ["chat-read", "alerts", "chatters"] }),
    );
    expect(signedIn).toMatchObject({ title: "Connected as Bonesy", text: "Ready for reading chat, alerts and who is in chat.", action: { kind: "sign-out" } });

    const botLapsed = twitchSlotLook(
      slot({ slot: "bot", status: "needs-sign-in", account: { userId: "2", login: "bot", displayName: "BonesyBot" }, reason: "Twitch ended this sign-in." }),
    );
    expect(botLapsed.text).toBe("Twitch ended this sign-in. Until then, automatic chat messages come from your own account.");
    expect(botLapsed.action).toEqual({ kind: "connect", label: "Sign in again" });

    for (const url of ["https://twitch.tv/activate", "https://www.twitch.tv/activate?public=true&device-code=AB"]) expect(isActivationLink(url)).toBe(true);
    for (const url of [
      "http://www.twitch.tv/activate",
      "https://www.twitch.tv.evil.example/activate",
      "https://evil.example/?https://www.twitch.tv/activate",
      "https://www.twitch.tv:8443/activate",
      "https://user@www.twitch.tv/activate",
      "javascript:alert(1)",
    ]) {
      expect(isActivationLink(url)).toBe(false);
    }
    expect(listWords(["a"])).toBe("a");
  });
});

describe("live events line", () => {
  const live = (over: Partial<TwitchConnectionState>): TwitchConnectionState => ({
    state: "connected",
    since: 0,
    reason: null,
    active: [],
    skipped: [],
    lastEventAt: null,
    ...over,
  });
  const kind = { type: "channel.follow", version: "2" };
  const chat = { type: "channel.chat.message", version: "1", feature: "chat-read" as const, reason: "Needs permission for reading chat." };

  it("says how many kinds arrive, which permission the rest need, and nothing while off", () => {
    expect(liveEventsLook(live({ state: "off" }))).toBeNull();
    expect(liveEventsLook(live({ active: [kind, kind] }))).toEqual({ label: "Live events: connected, 2 kinds", detail: "", tone: "good", addFeatures: [] });
    expect(liveEventsLook(live({ active: [kind], skipped: [chat, chat, { type: "channel.raid", version: "1", feature: null, reason: "limit" }] }))).toEqual({
      label: "Live events: connected, 1 kind",
      detail: "2 kinds need permission for reading chat. Twitch turned down 1 kind.",
      tone: "warn",
      addFeatures: ["chat-read"],
    });
    expect(liveEventsLook(live({ state: "reconnecting", reason: "The connection to Twitch dropped. Trying again in 5 seconds." }))).toMatchObject({
      label: "Live events: reconnecting",
      detail: "The connection to Twitch dropped. Trying again in 5 seconds.",
      tone: "warn",
    });
  });
});
