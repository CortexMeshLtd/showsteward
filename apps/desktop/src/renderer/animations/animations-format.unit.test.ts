import { describe, expect, it } from "vitest";
import type { AnimationEntry } from "@showsteward/protocol";
import { editorDoneRoute, editorReturnAfter, LIBRARY_ROUTE, studioRouteOf, studioTitle, type EditorReturn } from "../studio/studio-routes.js";
import { registerEditorScreen } from "./editor/editor-registry.js";
import { firstTab, LONG_NAME, matches, NO_FILTER, progressText, setUse, tryOptions, usedByLine } from "./animations-format.js";

const entry = (over: Partial<AnimationEntry>): AnimationEntry => ({
  id: "marquee-follow",
  name: "Marquee · Follow",
  group: "alert-sets",
  set: "marquee",
  forAlert: "follow",
  durationMs: 6000,
  variables: ["user"],
  sound: null,
  builtIn: true,
  usedBy: [],
  basedOn: null,
  madeBy: null,
  createdAt: null,
  updatedAt: null,
  ...over,
});

describe("animation library", () => {
  it("filters, picks the first tab with something in it, and words each card", () => {
    const follow = entry({ usedBy: [{ kind: "alert", name: "Follow alert" }] });
    const gift = entry({ id: "marquee-gift", name: "Marquee · Gift", durationMs: 4500, variables: ["user", "count"] });
    const mine = entry({
      id: "hype-mine",
      name: "Hype (mine)",
      group: "mine",
      set: null,
      forAlert: null,
      builtIn: false,
      variables: [],
      usedBy: [{ kind: "command", name: "!hype" }],
      updatedAt: Date.now(),
    });

    expect([follow, gift, mine].filter((e) => matches(e, { ...NO_FILTER, under5: true })).map((e) => e.id)).toEqual(["marquee-gift"]);
    expect([follow, gift, mine].filter((e) => matches(e, { ...NO_FILTER, hasName: true, inUse: true })).map((e) => e.id)).toEqual(["marquee-follow"]);
    expect([follow, gift, mine].filter((e) => matches(e, { ...NO_FILTER, search: "HYPE", sound: "silent" })).map((e) => e.id)).toEqual(["hype-mine"]);
    expect([follow, gift].filter((e) => matches(e, { ...NO_FILTER, sound: "sound" }))).toEqual([]);
    const burst = entry({ id: "confetti-burst", group: "celebrations", set: null, forAlert: null, footprint: "full-screen" });
    const lurk = entry({ id: "lurk", group: "command-reactions", set: null, forAlert: null, footprint: "corner" });
    expect([follow, burst, lurk].filter((e) => matches(e, { ...NO_FILTER, fullScreen: true })).map((e) => e.id)).toEqual(["confetti-burst"]);
    expect([follow, burst, lurk].filter((e) => matches(e, { ...NO_FILTER, corner: true })).map((e) => e.id)).toEqual(["lurk"]);

    expect(firstTab([follow, mine])).toBe("alert-sets");
    expect(firstTab([])).toBe("celebrations");

    expect(usedByLine(follow, Date.now())).toEqual({ text: "Used by: Follow alert", inUse: true });
    expect(usedByLine(gift, Date.now())).toEqual({ text: "Not used yet", inUse: false });
    expect(usedByLine(mine, Date.now()).text).toBe("Used by: !hype · changed today");
    expect(usedByLine({ ...mine, usedBy: [], madeBy: "Rookwood" }, Date.now()).text).toBe("Not used yet · shared by Rookwood");
    expect(setUse([follow, gift, mine], "marquee")).toBe(1);
    expect(progressText(1830, 4000)).toBe("1.8 / 4.0 s");
  });

  it("offers S-A01's three samples to try, over the animation's own", () => {
    const options = tryOptions("follow", { user: "mossy_owl" });
    expect(options.map((o) => o.label)).toEqual(["A follow from mossy_owl", "A very long name", "A £50.00 donation with a message"]);
    expect(options[1]!.variables.user).toBe(LONG_NAME);
    expect(options[2]!.variables).toMatchObject({ user: "mossy_owl", amount: "£50.00" });
  });
});

describe("studio routes", () => {
  it("opens the screens it has, Home otherwise, and names them in the title bar", () => {
    expect(["#animations", "#alerts/alert-cheer", "#commands/new", "#automation", "", "#home", "#appearance", "#nowhere"].map(studioRouteOf)).toEqual([
      "animations",
      "alerts",
      "commands",
      "automation",
      "home",
      "home",
      "appearance",
      "home",
    ]);
    const lookups = {
      alertLabel: (id: string) => (id === "alert-cheer" ? "Cheer" : undefined),
      commandName: (id: string) => (id === "c1" ? "hype" : undefined),
    };
    expect(studioTitle("#alerts", lookups)).toBe("Studio · Alerts");
    expect(studioTitle("#alerts/alert-cheer", lookups)).toBe("Studio · Alerts · Cheer");
    expect(studioTitle("#alerts/alert-cheer/variations", lookups)).toBe("Studio · Alerts · Variations");
    expect(studioTitle("#commands/c1", lookups)).toBe("Studio · Commands · !hype");
    expect(studioTitle("#animations", lookups)).toBe("Studio · Animations");
  });

  it("titles every Animation Studio screen as its mock-up does (S-A01 to S-A14)", () => {
    const lookups = {
      alertLabel: () => undefined,
      commandName: () => undefined,
      animationName: (id: string) => (id === "mine 1" ? "Marquee Lights: Follow (mine)" : undefined),
    };
    const at = (route: string) => `#animations/${encodeURIComponent("mine 1")}${route}`;
    const name = "Studio · Marquee Lights: Follow (mine)";
    const expected: Record<string, string> = {
      "#animations": "Studio · Animations", // S-A01
      "#animations/new": "Studio · New animation", // S-A02
      "#animations/assets": "Studio · Assets", // S-A03
      "#animations/assets/add": "Studio · Add files", // S-A04
      [at("")]: name, // S-A05 Simple view
      [at("/timeline")]: name, // S-A05 Timeline view
      [at("/timeline-detail")]: name, // S-A06
      [at("/layers")]: name, // S-A07
      [at("/effects")]: name, // S-A08
      [at("/effects/exit")]: name,
      [at("/sound")]: name, // S-A09
      [at("/text")]: name, // S-A10
      [at("/use")]: "Studio · Use an animation", // S-A11
      [at("/preview")]: "Studio · Preview", // S-A12
      [at("/export")]: "Studio · Export", // S-A13, from the editor's route
      [`#animations/export/${encodeURIComponent("mine 1")}`]: "Studio · Export", // S-A13
      "#animations/import": "Studio · Import", // S-A14
      "#animations/gone/preview": "Studio · Preview",
      "#animations/gone": "Studio · Animations",
    };
    expect(Object.fromEntries(Object.keys(expected).map((hash) => [hash, studioTitle(hash, lookups)]))).toEqual(expected);

    // A screen registered later names the window itself, or leaves it to the animation's name.
    const stop = [
      registerEditorScreen({ id: "later", crumb: "Later", title: "Later things", Component: () => null }),
      registerEditorScreen({ id: "quiet", crumb: "Quiet", Component: () => null }),
    ];
    expect([studioTitle(at("/later"), lookups), studioTitle(at("/quiet"), lookups)]).toEqual(["Studio · Later things", name]);
    for (const s of stop) s();
    expect(studioTitle(at("/later"), lookups)).toBe(name);
  });

  it("sends the editor's Done back where the editor was opened from", () => {
    const set = "#animations/set/pixel-party";
    /** Walks the routes in order; returns where Done goes in the editor of "a" at the end. */
    const walk = (routes: (string | null)[], useFrom: string | null = null, setExists = true) => {
      let back: EditorReturn | null = null;
      let from: string | null = routes[0]!;
      for (const next of routes.slice(1)) {
        // null: the next route came from another window.
        if (next === null) {
          from = null;
          continue;
        }
        back = editorReturnAfter(back, from, next, useFrom);
        from = next;
      }
      return { to: editorDoneRoute(back, "a", () => setExists), mine: back?.mine === true };
    };
    // S-A16's Edit (also through the editor's screens, assets and export), and the set deleted since.
    expect(
      walk([set, "#animations/a", "#animations/a/timeline", "#animations/assets/for/a", "#animations/a/sound", "#animations/export/a", "#animations/a"]),
    ).toEqual({ to: set, mine: false });
    expect(walk([set, "#animations/a"], null, false).to).toBe(LIBRARY_ROUTE);
    // The library, New animation (Mine), the editor's Duplicate (Mine), a later visit from the library.
    expect(walk(["#animations", "#animations/a"])).toEqual({ to: LIBRARY_ROUTE, mine: false });
    expect(walk(["#animations/new", "#animations/a"])).toEqual({ to: LIBRARY_ROUTE, mine: true });
    expect(walk([set, "#animations/b", "#animations/a"])).toEqual({ to: LIBRARY_ROUTE, mine: true });
    expect(walk([set, "#animations/a", "#animations/set/pixel-party", "#animations", "#animations/a"]).to).toBe(LIBRARY_ROUTE);
    // S-A11: opened from the editor and back; "Add the amount" goes where S-A11 goes back to.
    expect(walk([set, "#animations/a", "#animations/a/use", "#animations/a"])).toEqual({ to: set, mine: false });
    expect(walk(["#animations", "#animations/a/use", "#animations/a/text"], set).to).toBe(set);
    // "Edit in Animation Studio": from this window's alert editor, back to it; from the dashboard, the library.
    expect(walk(["#alerts/alert-cheer", "#animations/a"]).to).toBe("#alerts/alert-cheer");
    expect(walk([set, null, "#animations/a"]).to).toBe(LIBRARY_ROUTE);
    // Done in an animation the record is not for, or with nothing recorded (the window opened there).
    expect(walk([set, "#animations/b"]).to).toBe(LIBRARY_ROUTE);
    expect(editorDoneRoute(null, "a", () => true)).toBe(LIBRARY_ROUTE);
  });
});
