/** The importer's words (W-19 to W-25, S-30, X-17): headings, names to choose, file lines and routes. */
import { describe, expect, it } from "vitest";
import type { ImportClash, ImportRow } from "@showsteward/protocol";
import {
  broughtAcross,
  checkFirst,
  checkGroups,
  choicesMade,
  foldNames,
  foldedText,
  madeText,
  namesHeading,
  namesLead,
  newNameProblem,
  problemLook,
  themeNameProblem,
  stepIndex,
  stepLabels,
  studioImportOnlyQuotes,
  studioImportPage,
  theirsLabel,
  v1AlertsRow,
  v1BoxWords,
  v1CommandRows,
  v1GroupLine,
  v1InDefault,
  v1MovesLine,
  v1OverlayNote,
  v1PartWords,
  v1PlacesLead,
  v1ThemeRow,
  widenedText,
  wizardImportPage,
} from "./import-format.js";

const clash = (over: Partial<ImportClash>): ImportClash => ({
  key: "command:0",
  kind: "command",
  name: "!title",
  builtIn: true,
  mine: "",
  theirs: "",
  start: "keep-both",
  newName: "!title2",
  canTakeTheirs: true,
  canKeepBoth: true,
  replaceNote: "",
  ...over,
});

describe("names to choose (W-23, S-30)", () => {
  it("say how many names are taken, and offer the other app's own or Replace mine", () => {
    expect(namesHeading(2)).toBe("Two names are already taken");
    expect(namesHeading(1)).toBe("One name is already taken");
    expect(namesLead([clash({ name: "!title" }), clash({ name: "!clip" })], "firebot")).toBe(
      "ShowSteward has its own !title and !clip. Choose which to keep for each.",
    );
    expect(theirsLabel(clash({}), "firebot")).toBe("Use Firebot's");
    expect(theirsLabel(clash({ builtIn: false }), "v1")).toBe("Replace mine");
  });

  it("accept a free new name and say why a taken or odd one can't be used", () => {
    const taken = new Set(["title", "title2", "lurk"]);
    expect(newNameProblem(clash({}), "!title2", taken, [])).toBeNull();
    expect(newNameProblem(clash({}), "!lurk", taken, [])).toBe("That name is used by !lurk.");
    expect(newNameProblem(clash({}), "!two words", taken, [])).toBe("Use one word of letters, numbers or _.");
    expect(newNameProblem(clash({}), "!new", taken, ["new"])).toBe("That name is used by !new.");
    expect(newNameProblem(clash({ kind: "counter", newName: "Deaths (Firebot)" }), " ", taken, [])).toBe("Give it a name.");
  });
});

describe("files and problems (W-20, W-21, X-17)", () => {
  it("say when a chosen file was made and how big it is", () => {
    const now = new Date(2026, 11, 18, 21, 0).getTime();
    expect(madeText({ bytes: 41_200, modifiedAt: new Date(2026, 11, 18, 19, 2).getTime() }, now)).toBe("Made today at 19:02 · 41 kB");
    expect(madeText({ bytes: 900, modifiedAt: new Date(2026, 11, 17, 8, 5).getTime() }, now)).toBe("Made yesterday at 08:05 · 900 bytes");
    expect(madeText({}, now)).toBeNull();
  });

  it("name a Firebot backup for what it is, and give each problem its button", () => {
    expect(problemLook({ part: "setup", code: "not-setup", fileName: "firebot-backup.zip" }).lines[0]).toMatch(/is a Firebot backup/);
    expect(problemLook({ part: "quotes", code: "firebot-closed", fileName: null }).primary).toBeNull();
    expect(problemLook({ part: "v1", code: "v1-missing", fileName: null }).primary).toBe("Choose the file");
  });

  it("describe V1's parts from what its file holds, and the commands that went to Mods", () => {
    const row = (name: string): ImportRow => ({ key: name, kind: "command", name, theirs: "", status: "changed", why: "" });
    const words = v1PartWords({ rows: ["!party", "!rip", "!cry", "!hi", "!a", "!b"].map(row) }, true, false);
    expect(words.commands.title).toBe("Commands, with their videos");
    expect(words.commands.text).toMatch(/^All 6 \(!party, !rip, !cry, !hi and 2 more\)\. Each plays its V1 video/);
    expect(words.places).toMatch(/OBS isn't connected yet: you can connect it at the Places step\.$/);
    const missing = v1PartWords({ rows: [row("!party")] }, false, true);
    expect(missing.commands.warn).toBe("Without V1's videos they come across switched off, with no animation.");
    expect(missing.alerts).toMatch(/These don't need V1's files\.$/);
    expect(v1PartWords(null, true, true).commands.text).toMatch(/^All of them\. Each plays/);
    expect(widenedText(["!vip"], "firebot")).toBe(
      "!vip was for a custom role in Firebot, so only mods can use it for now. Widen it in Studio › Commands once it is in.",
    );
    expect(widenedText([], "firebot")).toBeNull();
  });
});

describe("from Intermission V1 (decision record 59: W-21 to W-27, S-49)", () => {
  const cmd = (name: string, over: Partial<ImportRow> = {}): ImportRow => ({ key: name, kind: "command", name, theirs: "", status: "same", why: "", ...over });

  it("has seven steps, with Places before Done; Firebot keeps six", () => {
    expect(stepLabels("v1")).toEqual(["App", "What to read", "Check", "Names", "Alerts", "Places", "Done"]);
    expect(stepLabels("firebot")).toEqual(["App", "What to read", "Check", "Names", "Alerts", "Done"]);
    expect(stepIndex("v1", "places")).toBe(5);
    expect(stepIndex("v1", "done")).toBe(6);
    expect(stepIndex("firebot", "done")).toBe(5);
    expect(stepIndex("firebot", "alerts")).toBe(4);
  });

  it("folds the plain commands after the first four onto one line, and shows any with something to say", () => {
    const rows = [
      cmd("!party"),
      cmd("!rip"),
      cmd("!cry"),
      cmd("!hi"),
      cmd("!lag"),
      cmd("!clip", { status: "clash" }),
      cmd("!gg"),
      cmd("!old", { detail: "Off, with its video" }),
      cmd("!wave"),
    ];
    const { shown, folded } = v1CommandRows(rows, false);
    expect(shown.map((r) => r.name)).toEqual(["!party", "!rip", "!cry", "!hi", "!clip", "!old"]);
    expect(foldedText(folded)).toBe("and 3 more, all as they are, all on: !lag, !gg, !wave");
    expect(v1CommandRows(rows.slice(0, 6), false).folded).toEqual([]);
    expect(v1CommandRows(rows, true).shown).toHaveLength(9);
  });

  it("sums V1's alerts into one row, Ko-fi last", () => {
    const row = v1AlertsRow([
      { theirs: "Followed", targets: ["follow"] },
      { theirs: "Subscribed", targets: ["subscription"] },
      { theirs: "Ko-fi donations", targets: ["donation", "membership", "shop-order", "commission"] },
    ]);
    expect(row).toEqual({ count: 6, name: "6 alerts", theirs: "Follows, subs and Ko-fi" });
  });

  it("names each alert's animation in the new theme, and says why a theme name can't be used", () => {
    const follow = v1ThemeRow("Party", "marquee", "follow");
    expect(follow.animation).toMatch(/^Party · /);
    expect(v1ThemeRow(" ", "marquee", "follow").animation).toMatch(/^Intermission · /);
    expect(v1ThemeRow("Party", "marquee", undefined)).toEqual({ animation: null, sound: null });
    expect(themeNameProblem("  ", [])).toBe("Give the theme a name.");
    expect(themeNameProblem("party ", ["Party"])).toBe("You have a theme called party already. Choose another name.");
    expect(themeNameProblem("Intermission", ["Party"])).toBeNull();
  });

  it("says what each of V1's pages becomes, and where the overlay goes", () => {
    expect(v1BoxWords({ page: "chat", width: 390.6, height: 655, whole: false })).toBe("Chat, 391 × 655");
    expect(v1BoxWords({ page: "events", width: 1920, height: 1080, whole: true })).toBe("Alerts, whole screen");
    expect(v1BoxWords({ page: "commands", width: 1920, height: 1080, whole: true })).toBe("Command videos, along the bottom");
    expect(v1GroupLine("wizard", { name: "Gameplay", scenes: [{ name: "A" }, { name: "B" }] as never })).toBe("Same places, so one layout: Gameplay");
    expect(v1GroupLine("studio", { name: "Gameplay (V1)", scenes: [{ name: "A" }] as never })).toBe("New layout: Gameplay (V1)");
    expect(
      v1MovesLine({
        moves: null,
        scenes: [
          { name: "A", overlay: false },
          { name: "B", overlay: true },
        ] as never,
      }),
    ).toBe("The overlay isn't in A yet. ShowSteward adds it on top.");
    expect(v1MovesLine({ moves: null, scenes: [{ name: "A", overlay: true }] as never })).toBeNull();
    // Decision 61: what happens to each scene's sources in OBS.
    const both = "Both show your layout Main now. They move to this one; Main keeps its other scenes.";
    expect(
      v1MovesLine(
        {
          moves: both,
          scenes: [
            { name: "Gameplay", layout: "Main", overlay: true },
            { name: "Gameplay, no camera", layout: "Main", overlay: true },
          ] as never,
        },
        true,
      ),
    ).toBe(`${both} In OBS, Main's source comes out of them and this layout's goes in its place.`);
    expect(
      v1MovesLine({ moves: "Shows your layout Just Chatting now.", scenes: [{ name: "JC", layout: "Just Chatting", overlay: true }] as never }, true),
    ).toBe("Shows your layout Just Chatting now. Its source is swapped for this layout's.");
    expect(v1MovesLine({ moves: null, scenes: [{ name: "Be right back", layout: null, overlay: false }] as never }, true)).toBe(
      "No overlay in this scene yet. This layout's source goes in on top.",
    );
    // Decision 77: V1's layouts go in Default, and a source another group has too stays in the scene.
    expect(v1MovesLine({ moves: both, scenes: [{ name: "Gameplay", layout: "Main", overlay: true }] as never }, true, true)).toBe(
      `${both} In OBS, this layout's source goes in, and Main's comes out unless other layouts of yours use it there.`,
    );
    const groups = [
      { id: null, name: "Default" },
      { id: "g1", name: "Minecraft" },
    ] as never;
    expect(v1InDefault({ group: null, groups })).toBeNull();
    const words = v1InDefault({ group: "g1", groups });
    expect(v1PlacesLead({ groups: [{ scenes: [{ name: "A" }] }] as never }, words)).toMatch(
      / The layouts go in Default, which isn't on stream now: Minecraft is\.$/,
    );
    // W-27 (decision record 61): each layout's own source, one shared by a set of scenes.
    const group = (name: string, ...scenes: string[]) => ({ name, scenes: scenes.map((s) => ({ name: s })) }) as never;
    expect(
      v1OverlayNote(
        [group("Gameplay", "Gameplay", "Gameplay, no camera"), group("Just Chatting", "Just Chatting"), group("Be right back", "Be right back")],
        ["Starting soon", "Ending"],
      ),
    ).toEqual({
      title: "Each layout's own source goes into its scenes",
      text: "\"ShowSteward Overlay: Gameplay\" into Gameplay and Gameplay, no camera, and one each for Just Chatting and Be right back. On top of each scene, the size of your canvas. V1's own sources stay as they are for now: at the end you can hide them. Starting soon and Ending had none of V1's pages, so nothing is added there.",
    });
    expect(v1OverlayNote([group("Gameplay", "Gameplay")], [])).toMatchObject({
      title: "The layout's own source goes into its scene",
      text: expect.stringMatching(/^"ShowSteward Overlay: Gameplay" into Gameplay\. On top of each scene/) as unknown,
    });
    expect(v1OverlayNote([group("A", "A"), group("B", "B")], []).text).toMatch(/^One each for A and B\. /);
  });
});

describe("leaving the import", () => {
  it("has something to lose only once a choice was made by hand", () => {
    const preview = { clashes: [clash({})], alerts: [{ key: "a", theirs: "Cheer", targets: ["cheer" as const], enabled: true, words: null, note: "" }] };
    const names = new Map([["command:0", { choice: "keep-both", newName: "!title2" }]]);
    expect(choicesMade(preview, names, new Map([["a", true]]))).toBe(false);
    expect(choicesMade(preview, new Map([["command:0", { choice: "skip", newName: "!title2" }]]), new Map())).toBe(true);
    expect(choicesMade(preview, new Map([["command:0", { choice: "keep-both", newName: "!heading" }]]), new Map())).toBe(true);
    expect(choicesMade(preview, names, new Map([["a", false]]))).toBe(true);
  });
});

describe("routes", () => {
  it("open the importer in the wizard and in Studio's Backups and moving", () => {
    expect(wizardImportPage("#setup/from")).toBeNull();
    expect(wizardImportPage("#setup/v1")).toBe("v1");
    expect(wizardImportPage("#status")).toBeNull();
    expect(studioImportPage("#import-export/firebot")).toBe("firebot");
    expect(studioImportPage("#import-export/last")).toBe("last");
    expect(studioImportPage("#import-export/place")).toBe("place");
    expect(studioImportPage("#import-export")).toBeNull();
    expect(studioImportPage("#import-export/firebot/quotes")).toBe("firebot");
    expect(studioImportOnlyQuotes("#import-export/firebot/quotes")).toBe(true);
    expect(studioImportOnlyQuotes("#import-export/firebot")).toBe(false);
    expect(studioImportOnlyQuotes("#import-export/v1/quotes")).toBe(false);
  });
});

describe("the check, what needs you first (UX-014)", () => {
  const row = (name: string, status: ImportRow["status"]): ImportRow => ({ key: name, kind: "command", name, theirs: "", status, why: "" });
  const many = (n: number, status: ImportRow["status"], at = 0): ImportRow[] => Array.from({ length: n }, (_, i) => row(`!${status}${i + at}`, status));
  const rows = [...many(11, "same"), ...many(15, "changed"), ...many(8, "cant"), ...many(12, "clash")];
  const first = checkFirst(1080);

  it("puts can't first, then with a change, each folded after its first rows; names and as they are on one line", () => {
    const groups = checkGroups(rows, { filter: null, opened: new Set(), first });
    expect(groups.map((g) => [g.status, g.shown.length, g.folded.length])).toEqual([
      ["cant", 5, 3],
      ["changed", 3, 12],
      ["clash", 0, 12],
      ["same", 0, 11],
    ]);
    expect(checkFirst(1920)).toEqual({ cant: 8, changed: 6 });
  });

  it("opens a group with Show them, and a filter shows every row it matches", () => {
    const opened = checkGroups(rows, { filter: null, opened: new Set(["same", "changed"]), first });
    expect(opened.find((g) => g.status === "same")?.shown).toHaveLength(11);
    expect(opened.find((g) => g.status === "changed")?.folded).toHaveLength(0);
    const cant = checkGroups(rows, { filter: "cant", opened: new Set(), first });
    expect(cant.map((g) => [g.status, g.shown.length])).toEqual([["cant", 8]]);
  });

  it("never folds just one row, and shows one or two rows as they are", () => {
    const groups = checkGroups([...many(6, "cant"), ...many(2, "same")], { filter: null, opened: new Set(), first });
    expect(groups.map((g) => [g.status, g.shown.length, g.folded.length])).toEqual([
      ["cant", 6, 0],
      ["same", 2, 0],
    ]);
  });

  it("names the folded rows, cut after a few", () => {
    expect(foldNames(many(3, "same"))).toBe("!same0, !same1, !same2");
    expect(foldNames(many(9, "same"))).toBe("!same0, !same1, !same2, !same3, !same4, !same5, !same6…");
  });
});

describe("what was brought across (UX-116)", () => {
  it("names every app still in, in the order they came", () => {
    const last = { source: "v1" as const, summary: "20 commands with their videos", canUndo: true };
    expect(broughtAcross(last, [{ source: "firebot", summary: "46 commands and 212 quotes" }])).toBe(
      "Firebot: 46 commands and 212 quotes · Intermission V1: 20 commands with their videos",
    );
    expect(broughtAcross({ ...last, canUndo: false }, [{ source: "firebot", summary: "46 commands" }])).toBe("Firebot: 46 commands");
    expect(broughtAcross(null, [])).toBeNull();
  });
});
