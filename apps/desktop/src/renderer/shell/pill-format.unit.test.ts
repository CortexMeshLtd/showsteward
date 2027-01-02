import { describe, expect, it } from "vitest";
import type { HealthReport, ObsSourceCheck, ObsWindowState } from "@showsteward/protocol";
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
  it("counts a stream warning with OBS, never red for OBS (lesson 74), and says nothing before it knows", () => {
    expect(look({ obs: closed, onAir: true, warnings: ["warn"] })).toEqual(["warn", "2 to look at"]);
    // It knows from OBS's own state, before the slower health report arrives.
    expect(look({ obs: closed, health: null })).toEqual(["neutral", "OBS closed"]);
    expect(look({ health: null })).toBeNull();
  });

  it("puts a problem before what needs a look", () => {
    expect(look({ warnings: ["bad", "warn"] })).toEqual(["bad", "1 problem"]);
    // A check that is failing outranks OBS being closed.
    expect(look({ obs: closed, health: as<HealthReport>({ ...healthy, overall: "failed" }) })).toEqual(["bad", "Not working"]);
  });

  it("never says All good while a scene has no overlay, Twitch isn't set up or a check needs a look", () => {
    const sources = as<ObsSourceCheck>({ connected: true, overlay: { status: "ok", name: "ShowSteward Overlay" }, missing: [{ sceneName: "Ending" }] });
    expect(look({ sources })).toEqual(["warn", "Overlay missing"]);
    const off = (...names: string[]) => as<HealthReport>({ ...healthy, checks: names.map((name) => ({ name, state: "off", off: "not-set-up", reason: "" })) });
    expect(look({ health: off("twitch") })).toEqual(["neutral", "Twitch not set up"]);
    expect(look({ health: off("twitch", "OBS") })).toEqual(["neutral", "Not set up"]);
    expect(look({ health: as<HealthReport>({ ...healthy, overall: "degraded" }) })).toEqual(["warn", "Needs a look"]);
  });

  it("takes Ko-fi or Plex not set up for no news", () => {
    const off = [{ name: "Ko-fi relay", state: "off", off: "not-set-up", reason: "" }];
    expect(look({ health: as<HealthReport>({ overall: "ok", checkedAt: 1, checks: off }) })).toEqual(["good", "All good"]);
  });
});
