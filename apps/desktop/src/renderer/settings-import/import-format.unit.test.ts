/** The importer's words (W-19 to W-25, S-30, X-17): headings, names to choose, file lines and routes. */
import { describe, expect, it } from "vitest";
import type { ImportClash, ImportRow } from "@showsteward/protocol";
import {
  newNameProblem,
  broughtAcross,
  checkFirst,
  checkGroups,
  foldedText,
  v1BoxWords,
  v1CommandRows,
  v1GroupLine,
  v1InDefault,
  v1MovesLine,
  v1OverlayNote,
  v1PartWords,
  v1PlacesLead,
  widenedText,
} from "./import-format.js";

describe("files and problems (W-20, W-21, X-17)", () => {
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
    // A layout whose name ends in s: "Breaks'", as everywhere else.
    const breaks = (...names: string[]) => ({ moves: both, scenes: names.map((name) => ({ name, layout: "Breaks", overlay: true })) as never });
    expect(v1MovesLine(breaks("BRB", "Ending"), true)).toBe(`${both} In OBS, Breaks' source comes out of them and this layout's goes in its place.`);
    expect(v1MovesLine(breaks("BRB"), true, true)).toBe(
      `${both} In OBS, this layout's source goes in, and Breaks' comes out unless other layouts of yours use it there.`,
    );
    const oneOfTwo = [...(breaks("BRB").scenes as never[]), { name: "Ending", layout: null, overlay: false }] as never;
    expect(v1MovesLine({ moves: both, scenes: oneOfTwo }, true)).toContain("In OBS, Breaks' source in BRB is swapped for this layout's.");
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

describe("the check, what needs you first (UX-014)", () => {
  const row = (name: string, status: ImportRow["status"]): ImportRow => ({ key: name, kind: "command", name, theirs: "", status, why: "" });
  const many = (n: number, status: ImportRow["status"], at = 0): ImportRow[] => Array.from({ length: n }, (_, i) => row(`!${status}${i + at}`, status));
  const first = checkFirst(1080);

  it("never folds just one row, and shows one or two rows as they are, and every row once it is opened or filtered", () => {
    const groups = checkGroups([...many(6, "cant"), ...many(2, "same")], { filter: null, opened: new Set(), first });
    expect(groups.map((g) => [g.status, g.shown.length, g.folded.length])).toEqual([
      ["cant", 6, 0],
      ["same", 2, 0],
    ]);
    const shown = (filter: "cant" | null, opened: ImportRow["status"][]) =>
      checkGroups(many(11, "cant"), { filter, opened: new Set(opened), first }).map((g) => [g.shown.length, g.folded.length]);
    expect(shown(null, [])).not.toEqual([[11, 0]]);
    expect([shown(null, ["cant"]), shown("cant", [])]).toEqual([[[11, 0]], [[11, 0]]]);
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

  it("a new name can't be one just given to another of them (W-23)", () => {
    const clash: ImportClash = {
      ...{ key: "command:0", kind: "command", name: "!title", builtIn: true, mine: "", theirs: "", start: "keep-both", newName: "!title2" },
      ...{ canTakeTheirs: true, canKeepBoth: true, replaceNote: "" },
    };
    expect(newNameProblem(clash, "!title2", new Set(["title", "title2"]), [])).toBeNull();
    expect(newNameProblem(clash, "!new", new Set(["title", "title2"]), ["new"])).toBe("That name is used by !new.");
  });
});
