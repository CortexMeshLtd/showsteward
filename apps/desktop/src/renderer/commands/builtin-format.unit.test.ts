import { describe, expect, it } from "vitest";
import { studioTitle } from "../studio/studio-routes.js";
import {
  BUILTIN_INFO,
  BUILTIN_TAB_IDS,
  builtinRouteOf,
  chatForms,
  clashQuestion,
  readWait,
  roleLetInLine,
  ROLES_HELP,
  rowChoices,
  sampleReply,
  usedLine,
  VARIABLE_HELP,
  waitCell,
  whoCanCell,
  whoChoices,
} from "./builtin-format.js";

const lookups = { alertLabel: () => undefined, commandName: () => undefined };

describe("S-12 Built in and S-29: routes and words", () => {
  it("opens S-29 at #commands/built-in/<id>, !title for an unknown one, and names it in the title bar", () => {
    expect(["#commands/built-in/clip", "#commands/built-in", "#commands/built-in/nope", "#commands/abc", "#commands"].map(builtinRouteOf)).toEqual([
      "clip",
      "title",
      "title",
      null,
      null,
    ]);
    expect(studioTitle("#commands/built-in/game", lookups)).toBe("Studio · Commands · Built in");
  });

  it("offers each command's levels in the mock-ups' order and words", () => {
    expect(whoChoices("title").map((c) => c.label)).toEqual(["VIPs and mods", "Mods", "Only me"]);
    expect(whoChoices("clip").map((c) => c.label)).toEqual(["Everyone", "Followers", "Subs", "VIPs", "Mods"]);
    expect(rowChoices("marker").map((c) => c.value)).toEqual(["moderators", "vips", "broadcaster"]);
    expect(whoCanCell("subscribers")).toEqual({ badges: ["sub"], words: ", VIPs, mods and you" });
    expect(whoCanCell("broadcaster").words).toBe("Only you");
  });

  it("says the wait, the uses and the chat forms as S-12 and S-29 do", () => {
    expect([10, 60, 0, 90].map((s) => waitCell(s))).toEqual(["10 s", "1 min", "None", "1 min 30 s"]);
    const at = new Date(2026, 11, 18, 20, 12).getTime();
    expect(usedLine({ uses: 23, lastUsed: { by: "PixelWarden", at } }, at + 60_000)).toBe("Used 23 times; last by PixelWarden at 20:12.");
    expect(usedLine({ uses: 0, lastUsed: null }, at)).toBe("Not used yet.");
    expect(chatForms("game").map((f) => f.by)).toEqual(["ask", "who", "who"]);
    expect(sampleReply("Clipped by {user}: {clip_url} {nope}", { user: "alexplays", clip_url: "clips.twitch.tv/X" })).toBe(
      "Clipped by alexplays: clips.twitch.tv/X {nope}",
    );
  });

  it("reads a wait in seconds or minutes, and asks which command to keep when two share a name", () => {
    expect(readWait("2", 60)).toEqual({ seconds: 120 });
    expect(readWait(" 10 ", 1)).toEqual({ seconds: 10 });
    expect(readWait("ten", 60)).toEqual({ error: "Type a whole number of minutes." });
    const q = clashQuestion({ word: "clip", ruleId: "r1", ruleName: "Clip it" }, "clip");
    expect(q.text).toContain('Your command "Clip it" and the built-in !clip share a name. Which one should answer to !clip?');
  });

  it("says the three lookups (decision record 63) as S-12 and S-29-lookups do", () => {
    // Their own tabs, "About themselves", after the others.
    expect(BUILTIN_TAB_IDS).toEqual(["title", "game", "clip", "marker", "song", "permit", "schedule"]);
    expect(BUILTIN_INFO.watchtime.does).toBe("Tells a viewer how long they have watched");
    expect(whoChoices("messages").map((c) => c.label)).toEqual(["Everyone", "Followers", "Subs", "VIPs", "Mods"]);
    expect(rowChoices("firstseen").map((c) => c.value)).toEqual(["everyone", "followers", "subscribers", "vips", "moderators"]);
    // The wait is for each person.
    expect([waitCell(120, "watchtime"), waitCell(0, "messages"), waitCell(120, "song")]).toEqual(["2 min each", "None", "2 min"]);
    // Naming someone else still answers about the asker.
    expect(chatForms("watchtime")[1]).toEqual({
      typed: "!watchtime @alexplays",
      what: "Still answers about the person who typed it. Nobody can look anyone else up.",
      by: "who",
    });
    expect(["watchtime", "firstseen", "streams", "messages"].every((v) => VARIABLE_HELP[v])).toBe(true);
  });

  it("says who a role lets in as S-13-roles does, and that roles go with any choice but Everyone (decision record 63)", () => {
    expect(roleLetInLine("subscribers", "mossy_owl", "Friend")).toBe("mossy_owl isn't a sub, but has the role Friend");
    expect(roleLetInLine("moderators", "mossy_owl", "Artist")).toBe("mossy_owl isn't a mod, but has the role Artist");
    expect(roleLetInLine("vips", "mossy_owl", "Friend")).toBe("mossy_owl isn't a VIP or a mod, but has the role Friend");
    expect(roleLetInLine("followers", "mossy_owl", "Friend")).toBe("mossy_owl doesn't follow, but has the role Friend");
    expect(roleLetInLine("broadcaster", "mossy_owl", "Friend")).toBe("Only you can, but mossy_owl has the role Friend");
    // Everyone can already: a role lets nobody in who wasn't.
    expect(roleLetInLine("everyone", "mossy_owl", "Friend")).toBeNull();
    expect(ROLES_HELP).toBe("Roles can be added with any other choice.");
  });
});
