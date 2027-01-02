/** X-22's judge of what is signed in again: each service by its own state (backups/signed-in.ts). */
import { describe, expect, it } from "vitest";
import type { DonationsState } from "@showsteward/protocol";
import { signedInNow, type SignedInLook } from "./signed-in.js";

type Service = DonationsState["services"][number];
/** Only the fields the judge reads (donationConnected's). */
const service = (s: { provider: string; status: string } & Record<string, unknown>): Service => s as unknown as Service;

const nothing: SignedInLook = {
  twitch: { broadcaster: { status: "signed-out" } as SignedInLook["twitch"]["broadcaster"] },
  plex: { account: { status: "signed-out" } },
  donations: { services: [] },
  discord: { hook: null, needs: null },
  discordAddressKept: false,
  hue: { health: null },
  homeAssistant: { auth: null, health: null },
};

describe("signedInNow", () => {
  it("names nothing on a copy just restored, where the settings came back and the sign-ins didn't", () => {
    expect(
      signedInNow({
        ...nothing,
        plex: { account: { status: "needs-sign-in", name: "Sam", reason: "Sign in again" } },
        donations: {
          services: [
            service({ provider: "kofi", status: "needs-you" }),
            service({ provider: "streamlabs", status: "off", signedIn: false }),
            service({ provider: "tiltify", status: "on", campaign: {}, checkedAt: null }),
          ],
        },
        // Discord's hook is in the settings, so it came back; its address didn't.
        discord: { hook: { name: "Stream posts", ending: "abcd" }, needs: null },
        discordAddressKept: false,
        hue: { health: "missing-key" },
        homeAssistant: { auth: null, health: "signed-out" },
      }),
    ).toEqual([]);
  });

  it("names each service once it is signed in again, in the walk-through's order, and never OBS", () => {
    expect(
      signedInNow({
        twitch: { broadcaster: { status: "signed-in" } as SignedInLook["twitch"]["broadcaster"] },
        plex: { account: { status: "signed-in", name: "Sam" } },
        donations: {
          services: [
            service({ provider: "kofi", status: "trouble" }),
            service({ provider: "streamlabs", status: "on", signedIn: true, checkedAt: 1 }),
            service({ provider: "tiltify", status: "connecting", campaign: null }),
            service({ provider: "twitch-charity", status: "on", checkedAt: 1 }),
          ],
        },
        discord: { hook: { name: "Stream posts", ending: "abcd" }, needs: null },
        discordAddressKept: true,
        hue: { health: "connected" },
        homeAssistant: { auth: { kind: "signed-in", user: "Sam", madeAt: 1 }, health: "connected" },
      }),
    ).toEqual(["twitch", "plex", "kofi", "streamlabs", "discord", "hue", "home-assistant"]);
  });

  it("doesn't name Discord whose address Discord says has gone, even with one kept", () => {
    expect(signedInNow({ ...nothing, discord: { hook: { name: "x", ending: "abcd" }, needs: "gone" }, discordAddressKept: true })).toEqual([]);
  });
});
