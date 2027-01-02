import { describe, expect, it } from "vitest";
import type { HealthCheckReport } from "@showsteward/protocol";
import { checkLines, HELP_TOPICS, matchTopics, musicSourceLine, resultSummary, webDeckLine } from "./help-format.js";

const topic = (id: string) => HELP_TOPICS.find((t) => t.id === id)!;
const ids = (search: string) => matchTopics(search).topics.map((t) => t.id);

describe("X-10's search", () => {
  it("finds the problem from the words a streamer types, best match first", () => {
    // Would fail if "sound" were not one of music's words, or "no" and "on" counted.
    expect(ids("no sound on stream")).toEqual(["music"]);
    // "showing" is in music's third step too, so it follows.
    expect(ids("alerts not showing")).toEqual(["alerts", "music"]);
    expect(ids("donations")).toEqual(["kofi"]);
    // "connect" starts words in the OBS and Twitch steps; "phone" is in the deck's title, which counts twice.
    expect(ids("my phone wont connect")).toEqual(["deck", "alerts", "chat"]);
    expect(matchTopics("channel points").rewards).toBe(true);
    expect(matchTopics("channel points").topics).toEqual([]);
  });

  it("lists every problem, and the rewards row, when the search has no telling words", () => {
    expect(ids("  ")).toEqual(["alerts", "music", "chat", "kofi", "deck"]);
    expect(ids("it is not")).toEqual(["alerts", "music", "chat", "kofi", "deck"]);
    expect(matchTopics("").rewards).toBe(true);
  });
});

describe("Run the check for me", () => {
  const report = {
    checks: [
      { name: "alert queue", state: "ok", reason: "Nothing waiting." },
      { name: "OBS", state: "failed", reason: "OBS isn't running." },
      { name: "overlay in OBS", state: "degraded", reason: '"ShowSteward Overlay: Gameplay" is hidden in "Gameplay".' },
      { name: "twitch", state: "ok", reason: "" },
      { name: "chat", state: "ok", reason: "Working" },
    ] satisfies HealthCheckReport[],
  };

  it("words each of the topic's checks in its order, leaving out a check this copy doesn't run", () => {
    expect(checkLines(topic("alerts"), report).map(({ title, look, reason }) => ({ title, look, reason }))).toEqual([
      { title: "OBS", look: "look", reason: "OBS isn't running." },
      { title: "Overlay in OBS", look: "look", reason: '"ShowSteward Overlay: Gameplay" is hidden in "Gameplay".' },
      { title: "Alert queue", look: "working", reason: "Nothing waiting." },
    ]);
    // The Core's "Working" for a check with nothing to say is not said twice.
    expect(checkLines(topic("chat"), report)).toEqual([
      { title: "Twitch", look: "working", reason: null, check: report.checks[3] },
      { title: "Chat", look: "working", reason: null, check: report.checks[4] },
    ]);
  });

  it("says what was found: the one thing, how many, what isn't set up, or that all works", () => {
    const lines = checkLines(topic("alerts"), report);
    expect(resultSummary([lines[1]!, lines[2]!])).toBe('Found it. "ShowSteward Overlay: Gameplay" is hidden in "Gameplay".');
    expect(resultSummary(lines)).toBe("2 things need a look. Start with the first.");
    expect(resultSummary([lines[2]!, webDeckLine({ lan: { enabled: false, port: null, addresses: [] } })])).toBe(
      "Nothing here is broken. Not set up yet: Web deck.",
    );
    expect(resultSummary([lines[2]!])).toBe("Everything here is working. If it still goes wrong, work through the steps.");
    expect(resultSummary([])).toBe("ShowSteward has no check for this. The steps above are the way to find it.");
  });

  it("reads ShowSteward Music in OBS and the web deck's switch as their own pages do", () => {
    expect(musicSourceLine({ source: "in-obs", missingScenes: ["BRB", "Ending"] })).toEqual({
      title: '"ShowSteward Music" in OBS',
      look: "working",
      reason: 'It isn\'t in "BRB" and "Ending", so music isn\'t heard there.',
    });
    // Not a scene it was left out of on purpose.
    expect(musicSourceLine({ source: "in-obs", missingScenes: ["BRB", "Ending"], leftOut: ["BRB"] }).reason).toBe(
      `It isn't in "Ending", so music isn't heard there.`,
    );
    expect(musicSourceLine({ source: "in-obs", missingScenes: ["BRB"], leftOut: ["BRB"] }).reason).toBeNull();
    expect(musicSourceLine({ source: "missing", missingScenes: [] }).look).toBe("look");
    expect(musicSourceLine({ source: "missing", missingScenes: [], removed: true }).reason).toBe(
      "You removed it from OBS. Music plays in ShowSteward, but viewers don't hear it.",
    );
    expect(musicSourceLine({ source: "unknown", missingScenes: [] }).reason).toBe("OBS isn't connected, so ShowSteward can't see it.");
    expect(webDeckLine({ lan: { enabled: true, port: 8320, addresses: [] } })).toEqual({
      title: "Web deck",
      look: "working",
      reason: "It is on, on port 8320.",
    });
  });
});
