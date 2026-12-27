import { describe, expect, it } from "vitest";
import type { HealthReport, ObsSourceCheck, ObsWindowState, TwitchAuthState } from "@showsteward/protocol";
import { pillLook, type PillFacts } from "./pill-format.js";

/** Only the fields the pill reads. */
const as = <T>(value: unknown): T => value as T;

const healthy = as<HealthReport>({
  overall: "ok",
  checkedAt: 1,
  checks: [
    { name: "twitch", state: "ok", reason: "Signed in." },
    { name: "OBS", state: "ok", reason: "Connected." },
  ],
});
const connected = as<ObsWindowState>({ available: true, status: "connected", problem: null, warnings: [], connection: { port: 4455 }, version: null });
const closed = as<ObsWindowState>({
  available: true,
  status: "waiting",
  problem: { code: "not-running", message: "OBS is not open.", fix: "Open OBS." },
  connection: { port: 4455 },
  version: { obs: "31.1.2" },
  foundBefore: true,
});
const base: PillFacts = {
  health: healthy,
  warnings: [],
  obs: connected,
  sources: null,
  auth: null,
  live: null,
  status: null,
  perLayout: false,
  onAir: false,
  obsNotSetUp: false,
};
const look = (over: Partial<PillFacts>): [string, string] | null => {
  const l = pillLook({ ...base, ...over });
  return l && [l.tone, l.label];
};

describe("the top bar's pill follows the worst thing on screen (decision 62, UX-006)", () => {
  it("says OBS closed in grey while offline, and OBS not found in amber while live or rehearsing", () => {
    expect(look({})).toEqual(["good", "All good"]);
    expect(look({ obs: closed })).toEqual(["neutral", "OBS closed"]);
    expect(look({ obs: closed, onAir: true })).toEqual(["warn", "OBS not found"]);
    // Live with a stream warning as well: counted together, never red for OBS (lesson 74).
    expect(look({ obs: closed, onAir: true, warnings: ["warn"] })).toEqual(["warn", "2 to look at"]);
    // While D-25 says OBS is still to set up, its card is not shown: the pill says it is not set up.
    expect(look({ obs: closed, onAir: true, obsNotSetUp: true })).toEqual(["neutral", "OBS not set up"]);
    // It knows from OBS's own state, before the slower health report arrives.
    expect(look({ obs: closed, health: null })).toEqual(["neutral", "OBS closed"]);
    expect(look({ health: null })).toBeNull();
  });

  it("never says All good beside a connection card: the overlay missing (X-05), a sign-in ended (X-02)", () => {
    const missing = as<ObsSourceCheck>({
      connected: true,
      overlay: { status: "ok", name: "ShowSteward Overlay" },
      missing: [{ sceneName: "Ending" }],
    });
    expect(look({ sources: missing })).toEqual(["warn", "Overlay missing"]);
    // With a source for each layout, a missing one is X-20's, a stream warning the strip counts.
    expect(look({ sources: missing, perLayout: true, warnings: ["warn"] })).toEqual(["warn", "1 to look at"]);
    const signedOut = as<TwitchAuthState>({ available: true, broadcaster: { status: "needs-sign-in" }, bot: { status: "signed-out" } });
    expect(look({ auth: signedOut })).toEqual(["warn", "Twitch signed out"]);
    expect(look({ warnings: ["bad"], sources: missing })).toEqual(["bad", "1 problem"]);
  });

  it("says what is not set up in grey, and a check that needs a look as before", () => {
    const off = (checks: HealthReport["checks"]): HealthReport => as<HealthReport>({ overall: "ok", checkedAt: 1, checks });
    expect(look({ health: off([{ name: "twitch", state: "off", off: "not-set-up", reason: "" }]) })).toEqual(["neutral", "Twitch not set up"]);
    expect(
      look({
        health: off([
          { name: "twitch", state: "off", off: "not-set-up", reason: "" },
          { name: "OBS", state: "off", off: "not-set-up", reason: "" },
        ]),
      }),
    ).toEqual(["neutral", "Not set up"]);
    expect(look({ health: off([{ name: "OBS", state: "off", off: "switched-off", reason: "" }]) })).toEqual(["neutral", "OBS switched off"]);
    // Ko-fi or Plex not set up is no news for the pill.
    expect(look({ health: off([{ name: "Ko-fi relay", state: "off", off: "not-set-up", reason: "" }]) })).toEqual(["good", "All good"]);
    expect(look({ health: as<HealthReport>({ ...healthy, overall: "degraded" }) })).toEqual(["warn", "Needs a look"]);
    // A check that is failing outranks OBS being closed.
    expect(look({ obs: closed, health: as<HealthReport>({ ...healthy, overall: "failed" }) })).toEqual(["bad", "Not working"]);
  });
});
