import { describe, expect, it } from "vitest";
import { sceneList, type MusicRouting, type ObsInstall, type ObsProblem, type ObsSourceCheck, type ObsWindowState } from "@showsteward/protocol";
import { obsStepView, repairScenes, sceneLayouts, sceneRows, scenesButton, sourcesLook, wizardOverlay, type ScenePlan, scenesLead } from "./obs-words.js";

const obs = (status: ObsWindowState["status"], code?: ObsProblem["code"]): ObsWindowState =>
  ({ available: true, status, problem: code ? { code, message: "", fix: "" } : null, scenes: [], currentScene: null }) as unknown as ObsWindowState;
const pc = (over: Partial<ObsInstall>): ObsInstall => ({ installed: true, version: "33.0.3", running: true, canSwitch: true, serverOn: true, ...over });

describe("the OBS step (W-04, W-05)", () => {
  it("shows the one thing in the way, from what is on this computer and what OBS answered", () => {
    const view = (o: ObsWindowState | null, i: ObsInstall | null, long = false) => obsStepView(o, i, null, long);
    expect(view(null, null)).toBe("looking");
    expect(view(obs("waiting", "not-running"), null)).toBe("looking"); // until this computer has been looked at
    expect(view(obs("connected"), pc({ running: false }))).toBe("connected");
    expect(view(obs("waiting", "not-running"), pc({ installed: false, running: false, serverOn: null }))).toBe("not-installed");
    expect(view(obs("waiting", "not-running"), pc({ running: false }))).toBe("not-open");
    expect(view(obs("waiting", "not-running"), pc({ installed: null, running: false }))).toBe("not-open");
    expect(view(obs("waiting", "server-off"), pc({ running: false, serverOn: false }))).toBe("server-off");
    expect(view(obs("waiting", "server-off"), pc({ serverOn: false }))).toBe("server-off");
    // An OBS that has never been told to has no settings file yet.
    expect(view(obs("waiting", "server-off"), pc({ serverOn: null }))).toBe("server-off");
    // On in its settings: it is starting, or was open before that and needs opening again.
    expect(view(obs("waiting", "not-running"), pc({}))).toBe("found");
    expect(view(obs("waiting", "server-off"), pc({}), true)).toBe("server-off");
    expect(view(obs("waiting", "unexpected"), pc({}))).toBe("found");
    expect(view(obs("waiting", "unexpected"), pc({}), true)).toBe("problem");
    for (const code of ["too-old", "password-needed", "wrong-password", "port-in-use"] as const) expect(view(obs("waiting", code), pc({}))).toBe("problem");
    // This computer would not say whether OBS is open.
    expect(view(obs("waiting", "not-reachable"), pc({ running: null, installed: null }))).toBe("server-off");
    expect(view(obs("off"), pc({}))).toBe("off");
    expect(view({ ...obs("off"), available: false }, null)).toBe("unavailable");
  });

  it("stays with a switch that is under way or failed, until OBS is connected", () => {
    const at = (stage: "closing" | "waiting" | "opening" | "failed" | "done" | "idle", o = obs("waiting", "not-running"), i = pc({ running: false })) =>
      obsStepView(o, i, { stage, message: null }, false);
    for (const stage of ["closing", "waiting", "opening"] as const) expect(at(stage)).toBe("switching");
    expect(at("idle")).toBe("not-open");
    expect(at("failed", obs("waiting", "server-off"), pc({ serverOn: false }))).toBe("server-off");
    // Switched on, and only opening OBS failed; or OBS answers and wants something else.
    expect(at("failed")).toBe("not-open");
    expect(at("failed", obs("waiting", "wrong-password"), pc({}))).toBe("problem");
    expect(at("failed", obs("connected"))).toBe("connected");
  });
});

const scenes = (...names: string[]): ScenePlan[] => names.map((sceneName) => ({ sceneName, sceneUuid: sceneName.toLowerCase(), contains: false }));
const ticks = (rows: ReturnType<typeof sceneRows>): string[] => rows.filter((r) => r.ticked).map((r) => r.sceneName);

describe("the scenes to add to (W-06)", () => {
  it("starts with the drawing's ticks, and always the scene on air", () => {
    const five = scenes("Gameplay", "Just Chatting", "Starting Soon", "BRB", "Ending");
    const rows = sceneRows(five, "gameplay", { scenes: [] }, new Map());
    expect(ticks(rows)).toEqual(["Gameplay", "Just Chatting", "BRB"]);
    expect(rows.map((r) => r.current)).toEqual([true, false, false, false, false]);
    expect(rows.map((r) => r.note)).toEqual([null, null, null, null, null]);
    expect(ticks(sceneRows(five, "ending", null, new Map([["brb", false]])))).toEqual(["Gameplay", "Just Chatting", "Ending"]);
    expect(ticks(sceneRows(scenes("Weekend", "Legend of Zelda", "Restart"), null, null, new Map()))).toHaveLength(3);
  });

  it("names each scene's layout: its own, else the first it holds, else the default before the swap", () => {
    const layouts = [
      { id: "main", name: "Main" },
      { id: "chat", name: "Just Chatting" },
    ];
    const scene = (uuid: string, layout: string | null, holds: string[] = []) => ({ uuid, layout, holds });
    const state = (perLayout: boolean) =>
      ({ layouts, defaultLayout: "main", perLayout, scenes: [scene("a", "chat"), scene("b", null, ["chat"]), scene("c", null)] }) as unknown as Parameters<
        typeof sceneLayouts
      >[0];
    expect([...sceneLayouts(state(true))]).toEqual([
      ["a", "Just Chatting"],
      ["b", "Just Chatting"],
    ]);
    expect(sceneLayouts(state(false)).get("c")).toBe("Main");
    expect(sceneLayouts(null).size).toBe(0);
  });
});

describe("what became of the sources (W-07)", () => {
  const ref = (sceneName: string) => ({ sceneName, sceneUuid: sceneName });
  const check = (inScenes: string[], over: Partial<ObsSourceCheck> = {}): ObsSourceCheck => ({
    checkedAt: 1,
    connected: true,
    overlay: { status: "ok", name: "ShowSteward Overlay", changes: [], message: null },
    inScenes: inScenes.map(ref),
    hidden: [],
    missing: [],
    repaired: null,
    error: null,
    pageLoaded: true,
    ...over,
  });
  const music = (names: string[], over: Partial<MusicRouting> = {}): MusicRouting => ({
    source: "connected",
    scenes: names,
    missingScenes: [],
    monitoring: false,
    listening: false,
    problem: null,
    ...over,
  });

  it("says they respond only when both have loaded", () => {
    const look = (c: ObsSourceCheck | null, m: MusicRouting | null, long = false) => {
      const { kind, title, text } = sourcesLook(c, m, long);
      return [kind, title, text];
    };
    const two = ["Gameplay", "BRB"];
    expect(look(check(two), music(two))).toEqual([
      "good",
      "Added to Gameplay and BRB",
      "ShowSteward Overlay and ShowSteward Music are connected and responding.",
    ]);
    expect(look(check(two, { pageLoaded: false }), music(two))).toEqual([
      "loading",
      "Added to Gameplay and BRB",
      "Waiting for OBS to load ShowSteward Overlay…",
    ]);
    expect(look(check(two, { pageLoaded: false }), music(two, { source: "in-obs" }), true)[2]).toMatch(
      /^OBS has not loaded ShowSteward Overlay or ShowSteward Music\./,
    );
    expect(look(null, music([]))[0]).toBe("checking");
    expect(look(check([]), music([], { source: "missing" }))[0]).toBe("none");
    expect(look(check(["Chat"], { hidden: [ref("Chat")] }), music(["Chat"]))).toEqual([
      "attention",
      expect.anything(),
      expect.stringContaining("hidden in Chat"),
    ]);
    // Decision record 61: the first layout's own source is the one named.
    expect(sourcesLook(check(two), music(two), false, "ShowSteward Overlay: Main").text).toBe(
      "ShowSteward Overlay: Main and ShowSteward Music are connected and responding.",
    );
  });

  it("names the default layout's own source (decision record 61), and the shared one before the swap", () => {
    const layouts = (perLayout: boolean, source: string | null = null) => ({
      perLayout,
      defaultLayout: "b",
      layouts: [
        { id: "a", name: "Gameplay", obs: null },
        { id: "b", name: "Studio", obs: source === null ? null : { source } },
      ],
    });
    expect(wizardOverlay(layouts(true) as never)).toEqual({ source: "ShowSteward Overlay: Studio", layout: "Studio" });
    // The name OBS has, if the streamer renamed it there.
    expect(wizardOverlay(layouts(true, "My overlay") as never)).toEqual({ source: "My overlay", layout: "Studio" });
    expect(wizardOverlay(layouts(false) as never)).toEqual({ source: "ShowSteward Overlay", layout: "Studio" });
    // Not read yet: what a new install's first layout is called.
    expect(wizardOverlay(null)).toEqual({ source: "ShowSteward Overlay: Main", layout: "Main" });
  });

  it("leaves a scene the music was left out of on purpose as it is, and says so", () => {
    const c = check(["Gameplay", "Chat"]);
    const m = music(["Gameplay"], { missingScenes: ["Chat", "BRB"], leftOut: ["Chat", "BRB"] });
    expect(sourcesLook(c, m, false)).toEqual({
      kind: "good",
      title: "Added to Gameplay",
      text: "ShowSteward Overlay and ShowSteward Music are connected and responding. You left the music out of Chat.",
    });
    expect(repairScenes(c, m)).toEqual({ overlay: [], music: [] });
    // Out of all of them: OBS has no reason to load it, and it isn't waited for.
    const none = music([], { source: "in-obs", missingScenes: ["Gameplay", "Chat"], leftOut: ["Gameplay", "Chat"] });
    expect(sourcesLook(c, none, true)).toEqual({
      kind: "good",
      title: "ShowSteward Overlay is in Gameplay and Chat",
      text: "ShowSteward Overlay is connected and responding. You left the music out of Gameplay and Chat.",
    });
    // The page before adds it to neither, unless the streamer ticks one.
    const list = scenes("Gameplay", "Chat", "BRB").map((s) => ({ ...s, contains: s.sceneName !== "BRB" }));
    const rows = sceneRows(list, null, m, new Map());
    expect(rows.map(({ here, note }) => ({ here, note }))).toEqual([
      { here: true, note: "Has the overlay · with music" },
      { here: true, note: "Has the overlay · you left the music out" },
      { here: false, note: null },
    ]);
    expect(scenesButton(rows)).toEqual({ label: "Continue", add: 0, musicOnly: 0 });
  });

  it("keeps a long list of scenes short", () => {
    expect(sceneList(["A"])).toBe("A");
    expect(sceneList(["A", "B", "C", "D", "E", "F", "G"])).toBe("A, B, C, D and 3 more scenes");
  });
});

describe("what the scenarios of set-up don't show (UX-054)", () => {
  const list = scenes("Gameplay", "Chat", "BRB").map((s) => ({ ...s, contains: s.sceneName !== "BRB", hidden: s.sceneName === "Chat" }));

  it("marks the scenes that have the overlay already: its layout, its music, and hidden in OBS", () => {
    const rows = sceneRows(list, "brb", { scenes: ["Gameplay"] }, new Map([["gameplay", false]]), { layouts: new Map([["gameplay", "Gameplay"]]) });
    expect(rows.map(({ overlay, here, ticked, note }) => ({ overlay, here, ticked, note }))).toEqual([
      { overlay: true, here: true, ticked: false, note: "Layout Gameplay · with music" },
      { overlay: true, here: false, ticked: false, note: "Has the overlay · music not yet · the overlay is hidden in OBS" },
      { overlay: false, here: false, ticked: false, note: null },
    ]);
  });

  it("names on the button what will be added, and counts the scenes that have it", () => {
    const pick = (of: typeof list, music: string[], brb: boolean) => sceneRows(of, null, { scenes: music }, new Map([["brb", brb]]));
    expect(
      [pick(list, ["Gameplay"], true), pick(list, ["Gameplay"], false), pick(list.slice(0, 1), ["Gameplay"], false)].map((r) => scenesButton(r).label),
    ).toEqual(["Add to 2 scenes", "Add music to 1 scene", "Continue"]);
    expect(scenesButton(sceneRows(scenes("Gameplay"), null, null, new Map([["gameplay", false]]))).label).toBe("Add to your scenes");
    expect(scenesLead(pick(list, ["Gameplay"], true))).toMatch(/^Your overlay is already in 2 scenes\./);
  });
});
