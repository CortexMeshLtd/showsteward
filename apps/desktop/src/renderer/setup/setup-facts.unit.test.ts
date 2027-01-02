/** What W-16, W-18 and W-03 say is set up: only what the Core's own state shows. */
import { describe, expect, it } from "vitest";
import { SETUP_STEPS, type DonationService, type ObsSourceCheck, type ObsWindowState, type SetupState, type TwitchAuthState } from "@showsteward/protocol";
import { chosenSteps, commandsFact, familyFact, donationsFact, musicFact, obsFact, otherAppFact, themeFact, twitchFact } from "./setup-facts.js";

const steps = (...done: (keyof SetupState["steps"])[]): SetupState["steps"] =>
  Object.fromEntries(SETUP_STEPS.map((s) => [s, done.includes(s) ? "done" : "todo"])) as SetupState["steps"];
const obs = (over: object): ObsWindowState => ({ available: true, status: "connected", problem: null, version: { obs: "33.0.3" }, ...over }) as never;
const check = (scenes: string[], over: object = {}): ObsSourceCheck =>
  ({ connected: true, error: null, overlay: { status: "ok", message: null }, inScenes: scenes.map((sceneName) => ({ sceneName })), ...over }) as never;

describe("what is set up", () => {
  const music = { source: "connected" as const, scenes: ["Gameplay"], problem: null };

  it("never counts a Twitch sign-in that has ended as set up", () => {
    expect(twitchFact({ available: true, broadcaster: { status: "needs-sign-in", account: null } } as unknown as TwitchAuthState).state).toBe("look");
  });

  it("OBS waits while what Check OBS would find isn't known", () => {
    for (const unknown of [{ overlayPage: null }, { music: null }, { music: { ...music, source: "unknown" as const } }])
      expect(obsFact({ obs: obs({}), sources: check(["Game"]), music, overlayPage: true, ...unknown }, steps("obs"), true).state).toBe("wait");
  });

  it("somebody who starts setup again still uses what they chose the first time", () => {
    const again = chosenSteps({ status: "finished", steps: steps(), doneBefore: [] });
    expect(themeFact("Marquee", again)).toEqual({ state: "ok", text: "Marquee" });
    expect(again.family).toBe("done");
    expect(chosenSteps({ status: "finished", steps: { ...steps(), music: "skipped" }, doneBefore: [] }).music).toBe("skipped");
    expect(chosenSteps({ status: "open", steps: steps(), doneBefore: [] })).toEqual(steps());
    // Started again half way through: only what had been done, also when it is skipped this time.
    const half = chosenSteps({ status: "open", steps: { ...steps(), commands: "skipped" }, doneBefore: ["commands", "family"] });
    expect(half).toMatchObject({ commands: "done", family: "done", music: "todo" });
  });

  it("says how family friendly the chat is, what is stuck, and filters switched on by hand", () => {
    type State = NonNullable<Parameters<typeof familyFact>[0]>;
    const state = (on: boolean, filters: boolean, reason: string | null = null): State =>
      ({
        family: { on, parts: [{ id: "automod", status: reason ? "failed" : "done", reason, feature: null }] },
        settings: { swearing: { on: filters, level: "everyday" }, links: { on: filters }, capitals: { on: false }, emotes: { on: false } },
      }) as unknown as State;
    expect(familyFact(null, steps())).toMatchObject({ state: "wait" });
    expect(familyFact(state(true, true), steps("family"))).toEqual({ state: "ok", text: "Family friendly · strong and everyday swearing is kept out" });
    expect(familyFact(state(true, true, "Twitch is not connected."), steps("family"))).toEqual({
      state: "look",
      text: "Family friendly · Twitch is not connected.",
    });
    expect(familyFact(state(false, true), steps())).toEqual({ state: "ok", text: "2 of 4 filters on" });
    expect(familyFact(state(false, false), steps("family"))).toEqual({ state: "no", text: "Left as it is" });
    expect(familyFact(state(false, false), steps()).text).toBe("Not chosen");
  });

  it("a command switched off with its link in place needs nothing", () => {
    const discord = { name: "discord", enabled: false, reply: "Join us: https://discord.gg/abc", builtIn: false };
    expect(commandsFact([discord], ["discord"], steps()).text).toBe("1 command");
  });

  it("music that can't be reached needs a look", () => {
    const away = { provider: "local" as const, name: "E:\\X", tracks: 5, status: { state: "unreachable" } as never };
    expect(musicFact({ sources: [away], plexServer: null, websites: [] }, steps("music")).state).toBe("look");
  });

  it("donations and the other app count only once they are really on", () => {
    const service = (provider: string, status: string, campaign: object | null = null): DonationService => ({ provider, status, campaign }) as never;
    expect(donationsFact([service("kofi", "connected"), service("tiltify", "connected", {})], steps()).text).toBe("Ko-fi and Tiltify");
    expect(donationsFact([service("kofi", "off"), service("tiltify", "connected")], steps()).state).toBe("no");
    expect(otherAppFact({ available: false, on: false, follow: [] })).toBeNull();
    expect(otherAppFact({ available: true, on: true, follow: [] })).toEqual({ state: "no", text: "Not chosen" });
    expect(otherAppFact({ available: true, on: true, follow: [{ name: "Spotify" }] })).toEqual({ state: "ok", text: "Spotify" });
  });
});
