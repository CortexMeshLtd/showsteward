/** What W-16, W-18 and W-03 say is set up: only what the Core's own state shows. */
import { describe, expect, it } from "vitest";
import { SETUP_STEPS, type DonationService, type ObsSourceCheck, type ObsWindowState, type SetupState, type TwitchAuthState } from "@showsteward/protocol";
import {
  alertsFact,
  chosenSteps,
  codeLasts,
  commandsFact,
  COUNTED_STEPS,
  countedSteps,
  doneCount,
  familyFact,
  donationsFact,
  minutesLeft,
  musicFact,
  obsCheckProblems,
  obsFact,
  otherAppFact,
  signedInWords,
  themeFact,
  twitchFact,
} from "./setup-facts.js";

const steps = (...done: (keyof SetupState["steps"])[]): SetupState["steps"] =>
  Object.fromEntries(SETUP_STEPS.map((s) => [s, done.includes(s) ? "done" : "todo"])) as SetupState["steps"];
const auth = (over: Partial<TwitchAuthState["broadcaster"]>, available = true): TwitchAuthState =>
  ({
    available,
    unavailableReason: null,
    broadcaster: { slot: "broadcaster", status: "signed-out", account: null, granted: [], missing: [], ...over },
  }) as never;
const obs = (over: object): ObsWindowState => ({ available: true, status: "connected", problem: null, version: { obs: "33.0.3" }, ...over }) as never;
const check = (scenes: string[], over: object = {}): ObsSourceCheck =>
  ({ connected: true, error: null, overlay: { status: "ok", message: null }, inScenes: scenes.map((sceneName) => ({ sceneName })), ...over }) as never;

describe("what is set up", () => {
  it("says who is signed in, and never counts a sign-in that has ended as set up", () => {
    expect(twitchFact(auth({ status: "signed-in", account: { userId: "1", login: "cm", displayName: "comedymonkey" } }))).toEqual({
      state: "ok",
      text: "Signed in as comedymonkey",
    });
    expect(twitchFact(auth({ status: "needs-sign-in" })).state).toBe("look");
    expect(twitchFact(auth({})).text).toBe("Not chosen");
    expect(twitchFact(null).state).toBe("wait");
  });

  const music = { source: "connected" as const, scenes: ["Gameplay"], problem: null };
  it("OBS: the scenes the overlay is in now, not that the step was done", () => {
    const now = (sources: ObsSourceCheck | null, over: object = {}) => ({ obs: obs({}), sources, music, overlayPage: true, ...over });
    expect(obsFact(now(check(["Gameplay", "BRB"])), steps("obs"), true)).toEqual({ state: "ok", text: "33.0.3 · sources in Gameplay, BRB" });
    expect(obsFact(now(check(["Gameplay", "BRB", "A"])), steps("obs"), false).text).toBe("Connected · sources added to 3 scenes");
    expect(obsFact(now(check(["a", "b", "c", "d", "e", "f"])), steps("obs"), true).text).toBe("33.0.3 · sources in a, b, c, d and 2 more");
    expect(obsFact(now(check([])), steps("obs"), true)).toEqual({ state: "look", text: "33.0.3 · not added to any scene yet" });
    const closed = now(null, { obs: obs({ status: "waiting", problem: { code: "not-running" } }) });
    expect(obsFact(closed, steps("obs"), true)).toEqual({ state: "look", text: "OBS is not open just now" });
    expect(obsFact(closed, steps(), true)).toEqual({ state: "no", text: "Not chosen" });
    // Connected in the Studio rather than in setup.
    const found = now(null, { obs: obs({ status: "waiting", problem: { code: "not-running" }, foundBefore: true }) });
    expect(obsFact(found, steps(), true).state).toBe("look");
  });

  it("OBS is ticked only when Check OBS would find nothing wrong, and waits while it can't know", () => {
    const fact = (sources: ObsSourceCheck, over: Partial<Parameters<typeof obsFact>[0]> = {}) =>
      obsFact({ obs: obs({}), sources, music, overlayPage: true, ...over }, steps("obs"), true);
    const wrong = check(["Game"], { overlay: { status: "needs-repair", message: "ShowSteward Overlay points at the wrong address." } });
    expect(fact(wrong)).toEqual({ state: "look", text: "33.0.3 · ShowSteward Overlay points at the wrong address" });
    expect(fact(check(["Game"], { hidden: [{ sceneName: "Game" }] })).text).toMatch(/Overlay is hidden in Game/);
    expect(fact(check(["Game"]), { music: { ...music, source: "missing", scenes: [] } })).toEqual({
      state: "look",
      text: "33.0.3 · ShowSteward Music is not in OBS",
    });
    expect(fact(check(["Game"]), { overlayPage: false }).state).toBe("look");
    for (const unknown of [{ overlayPage: null }, { music: null }, { music: { ...music, source: "unknown" as const } }])
      expect(fact(check(["Game"]), unknown).state).toBe("wait");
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

  it("a theme and alerts that were skipped say what is in use meanwhile", () => {
    expect(themeFact("Marquee", steps("theme"))).toEqual({ state: "ok", text: "Marquee" });
    expect(themeFact("Marquee", steps()).text).toBe("Not chosen · Marquee for now");
    const list = { alerts: new Array<never>(18), set: "marquee", enabledCount: 15 };
    expect(alertsFact(list, "Marquee Lights", steps("alerts")).text).toBe("Marquee Lights · 15 of 18 switched on");
    expect(alertsFact({ ...list, set: null }, null, steps("alerts")).text).toBe("A mix of sets · 15 of 18 switched on");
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

  it("counts the streamer's own commands, and names the ones waiting for a link", () => {
    const c = (name: string, enabled = true, reply = "", builtIn = false) => ({ name, enabled, reply, builtIn });
    const links = ["discord", "socials"];
    expect(commandsFact([c("uptime", true, "", true)], links, steps()).text).toBe("Not chosen");
    expect(commandsFact([c("hype"), c("lurk")], links, steps()).text).toBe("2 commands");
    expect(commandsFact([c("hype"), c("discord", false)], links, steps()).text).toBe("2 commands · !discord needs your link");
    // Switched off by the streamer, with its link in place: it needs nothing.
    expect(commandsFact([c("discord", false, "Join us: https://discord.gg/abc")], links, steps()).text).toBe("1 command");
  });

  it("names where the music is from, and says when some of it can't be reached", () => {
    const source = (provider: "local" | "plex" | "web", name: string, tracks: number, state = "ready") => ({
      provider,
      name,
      tracks,
      status: { state } as never,
    });
    const two = [source("local", "D:\\Music\\A", 3000), source("local", "D:\\Music\\B", 900), source("plex", "Music", 36)];
    expect(musicFact({ sources: two, plexServer: "Attic", websites: [] }, steps()).text).toBe('2 folders and Plex "Attic" · 3,936 tracks');
    expect(musicFact({ sources: [source("local", "D:\\Music\\A", 1)], plexServer: null, websites: [] }, steps()).text).toBe('"A" · 1 track');
    expect(musicFact({ sources: [source("web", "Epidemic Sound", 0)], plexServer: null, websites: [] }, steps()).state).toBe("no");
    expect(musicFact({ sources: [], plexServer: null, websites: ["Epidemic Sound"] }, steps()).text).toBe("Epidemic Sound");
    expect(musicFact({ sources: [source("local", "E:\\X", 5, "unreachable")], plexServer: null, websites: [] }, steps("music")).state).toBe("look");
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

it("the time left is for the steps still to do", () => {
  expect(minutesLeft(steps())).toBe("About 5 minutes");
  expect(minutesLeft(steps("twitch", "obs", "theme"))).toBe("About 3 minutes");
  expect(minutesLeft(steps("twitch", "obs", "theme", "alerts", "commands", "family", "music", "donations"))).toBe("About 1 minute");
});

it("W-03: the time the code has left, and only what Twitch granted", () => {
  expect(codeLasts(900_000, 0)).toBe("The code lasts 15 minutes.");
  expect(codeLasts(30_000, 0)).toBe("The code lasts less than a minute.");
  expect(codeLasts(0, 1)).toBe("The code has run out.");
  expect(signedInWords({ granted: ["chat-read", "alerts", "moderation", "rewards"], missing: [], broadcasterType: "affiliate" })).toBe(
    "Chat, alerts and moderation are ready. Channel point rewards are available because you are an Affiliate.",
  );
  expect(signedInWords({ granted: ["chat-read", "alerts", "rewards"], missing: ["moderation"], broadcasterType: "" })).toBe(
    "Chat and alerts are ready. ShowSteward asks for the rest when you first use it.",
  );
});

it("Check OBS is well only when both sources are in a scene and answering", () => {
  const music = { source: "connected" as const, scenes: ["A"], problem: null };
  expect(obsCheckProblems({ sources: check(["A"]), music, overlayPage: true })).toEqual([]);
  expect(obsCheckProblems({ sources: check(["A"]), music, overlayPage: false })).toEqual(["ShowSteward Overlay is in OBS, but it is not answering."]);
  expect(obsCheckProblems({ sources: check([]), music: { ...music, source: "missing" }, overlayPage: true })).toEqual([
    "ShowSteward Overlay is not in any scene.",
    "ShowSteward Music is not in OBS.",
  ]);
  expect(obsCheckProblems({ sources: check(["A"], { connected: false }), music, overlayPage: true })).toEqual(["OBS is not connected."]);
});

describe("the count of steps (UX-050)", () => {
  it("leaves Finish out: it is the end, not a step", () => {
    expect(COUNTED_STEPS).toHaveLength(8);
    expect(COUNTED_STEPS).not.toContain("finish");
    expect(doneCount(steps("twitch", "obs", "theme", "finish"))).toBe(3);
    // Nor a step whose page isn't in the Studio's menu (decision 85).
    expect(countedSteps(["music", "donations"])).toHaveLength(6);
    expect(minutesLeft(steps("twitch", "obs", "theme"), ["music", "donations"])).toBe("About 1 minute");
  });
});
