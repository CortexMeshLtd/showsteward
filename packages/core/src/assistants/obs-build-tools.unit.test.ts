/**
 * The assistants' OBS and overlay tools (decision records 19, 20 and 61) against a recording stand-in for
 * the Core's methods: a layout for each scene, building with its question and one Undo, and the overlay's
 * layouts and widgets with undos that only put back what is as they left it. The Core's own building
 * is tested in obs-build/builder.unit.test.ts, against the fake OBS.
 */
import { ASSISTANT_TOOLS, OBS_LIVE_WHY, type ObsBuildResult, type PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { ChangedSince, liveWhy } from "./obs-build-tools.js";
import { describeRequest, runTool, runUndo, ToolFailure, type CallCore } from "./tools.js";

type Answers = Record<string, (params: Record<string, unknown>) => unknown>;

function fakeCore(answers: Answers): { call: CallCore; calls: [string, Record<string, unknown>][] } {
  const calls: [string, Record<string, unknown>][] = [];
  const call = ((method: string, params: Record<string, unknown>) => {
    calls.push([method, params]);
    const answer = answers[method];
    if (!answer) return Promise.reject(new ToolFailure(`no ${method} here`));
    try {
      return Promise.resolve(answer(params));
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }) as CallCore;
  return { call, calls };
}

/** Overlay layouts as the Core keeps them, after the swap: each scene holds its layout's own source. */
function layoutsCore() {
  const scenes = [
    {
      name: "Live",
      uuid: "u1",
      layout: "main" as string | null,
      inObs: true,
      hasOverlay: true as boolean | null,
      onAir: true,
      holds: ["main"],
      through: null,
      leftOut: false,
      bothKept: false,
    },
    {
      name: "BRB",
      uuid: "u2",
      layout: null as string | null,
      inObs: true,
      hasOverlay: false as boolean | null,
      onAir: false,
      holds: [] as string[],
      through: null,
      leftOut: false,
      bothKept: false,
    },
  ];
  const layout = (id: string, name: string) => ({ id, name, number: 1, address: null, obs: null, widgets: 1, alerts: true, effects: true });
  const state = () => ({
    layouts: [layout("main", "Main"), layout("l-chat", "Just Chatting")],
    defaultLayout: "main",
    showing: "main",
    hidden: false,
    scenes: scenes.map((s) => ({ ...s, holds: [...s.holds] })),
    obsOpen: true,
    address: null,
    perLayout: true,
    swap: null,
  });
  return {
    scenes,
    answers: {
      "overlayLayouts.get": () => state(),
      "gameLayouts.get": () => ({ groups: [{ id: null, name: "Default", inUse: true, layouts: [] }], games: [] }),
      "overlayLayouts.setSceneLayout": (p: Record<string, unknown>) => {
        const scene = scenes.find((s) => s.uuid === (p.scene as { uuid: string }).uuid)!;
        scene.layout = p.layout as string | null;
        scene.hasOverlay = p.layout !== null;
        scene.holds = p.layout === null ? [] : [p.layout as string];
        return { state: state(), added: [scene.name], later: [], problem: null };
      },
    } satisfies Answers,
  };
}

describe("the overlay in OBS scenes, one source for each layout", () => {
  it("puts a chosen layout in scenes by its name, takes it out of one scene alone, and each undo puts back that scene's layout only while unchanged", async () => {
    const layouts = layoutsCore();
    const { call, calls } = fakeCore(layouts.answers);

    const added = await runTool("add_overlay_to_obs", { scenes: ["Live", "BRB", "Gone"], layout: "just chatting" }, { call });
    expect(added).toMatchObject({ title: 'Put the overlay layout "Just Chatting" in "Live", "BRB" in OBS', change: true, detail: 'not in OBS: "Gone"' });
    expect(calls.filter(([m]) => m === "overlayLayouts.setSceneLayout").map(([, p]) => p.layout)).toEqual(["l-chat", "l-chat"]);
    // The other layouts' sources are left alone: nothing removes every source any more.
    expect(calls.some(([m]) => m === "obs.removeSources")).toBe(false);
    await expect(runTool("add_overlay_to_obs", { scenes: ["Live"], layout: "Nope" }, { call })).rejects.toThrow('no overlay layout called "Nope"');

    // The streamer gives BRB another layout meanwhile: Undo puts Live back and leaves BRB.
    layouts.scenes[1]!.layout = "main";
    expect(await runUndo(added.undo!, call)).toBe('"Live" put back. "BRB" changed since, so left as it is.');
    expect(layouts.scenes.map((s) => s.layout)).toEqual(["main", "main"]);

    const taken = await runTool("remove_overlay_from_obs", { scenes: ["BRB"] }, { call });
    expect(taken).toMatchObject({ title: 'Took the overlay out of "BRB" in OBS', undo: { kind: "overlay-scenes" } });
    expect(layouts.scenes.map((s) => [s.layout, s.hasOverlay])).toEqual([
      ["main", true],
      [null, false],
    ]);
    await runUndo(taken.undo!, call);
    expect(layouts.scenes[1]).toMatchObject({ layout: "main", hasOverlay: true });
    expect(await describeRequest("remove_overlay_from_obs", { scenes: ["BRB"] }, call)).toBe('Take the ShowSteward overlay out of "BRB" in OBS');
  });
});

describe("building in OBS", () => {
  const result: ObsBuildResult = {
    build: "b1",
    scenes: [
      {
        name: "Starting Soon",
        made: true,
        sources: [{ name: "Picture", kind: "image", made: true, shown: true, note: null }],
      },
      {
        name: "Live",
        made: true,
        sources: [{ name: "Webcam", kind: "webcam", made: true, shown: true, note: null, chose: "Elgato Facecam" }],
      },
      { name: "Ending", made: true, sources: [] },
    ],
    transition: { name: "Fade", durationMs: 300 },
    problems: [],
    counts: { scenes: 3, sources: 9 },
  };

  it("asks once on the PC, naming the files it shows, says what it built as S-26 shows it, and its Undo asks again when what was made has changed", async () => {
    const changed = { now: [] as string[] };
    const { call, calls } = fakeCore({
      "obsBuild.check": () => ({ problems: [], ownScenes: [], shows: ["C:\\Pictures\\soon.png"], newScenes: 3, sources: 9 }),
      "obsBuild.build": () => result,
      "obsBuilt.undo": (p) =>
        changed.now.length > 0 && p.anyway !== true
          ? { ok: false, message: "It has changed in OBS since ShowSteward made it, so nothing was removed yet.", changed: changed.now }
          : { ok: true, message: "Removed 3 scenes from OBS.", changed: [] },
    });
    const asked: string[] = [];
    const scenes = [
      { name: "Starting Soon", sources: [{ kind: "image" as const, file: "C:\\Pictures\\soon.png" }] },
      { name: "Live", sources: [{ kind: "webcam" as const, device: "Elgato Facecam" }] },
      { name: "Ending", sources: [] },
    ];
    const built = await runTool(
      "build_in_obs",
      { scenes },
      { call, ask: (q) => Promise.resolve(void asked.push(q.title)), caller: { name: "Claude Desktop" } },
    );
    expect(asked).toEqual(['Build 3 scenes in OBS: "Starting Soon", "Live", "Ending"; showing C:\\Pictures\\soon.png']);
    expect(calls.find(([m]) => m === "obsBuild.build")?.[1]).toMatchObject({ by: "Claude Desktop", ownScenes: false });
    expect(built).toMatchObject({
      title: "Built 3 scenes in OBS: Starting Soon, Live, Ending",
      detail: '3 scenes, 9 sources · asked which webcam to use · transition "Fade"',
      undo: { kind: "remove-obs-build", build: "b1" },
    });

    // Without a way to ask (no PC question), a file on stream is refused.
    await expect(runTool("build_in_obs", { scenes }, { call })).rejects.toThrow("has to allow this on their PC");

    changed.now = ['"Notes" was added to "Live".'];
    await expect(runUndo(built.undo!, call)).rejects.toEqual(expect.objectContaining({ changed: ['"Notes" was added to "Live".'] }));
    await expect(runUndo(built.undo!, call)).rejects.toBeInstanceOf(ChangedSince);
    expect(await runUndo(built.undo!, call, undefined, true)).toBe("Removed 3 scenes from OBS.");
  });

  it("while live, every Build in OBS tool that changes OBS asks first, and none asks when not live", () => {
    const asks = ASSISTANT_TOOLS.filter((t) => liveWhy(t, true) !== null).map((t) => t.name);
    expect(asks).toEqual(ASSISTANT_TOOLS.filter((t) => t.group === "obs" && !t.readOnly).map((t) => t.name));
    expect(asks).toEqual(expect.arrayContaining(["build_in_obs", "arrange_in_obs", "choose_obs_device", "set_obs_transition", "remove_made_in_obs"]));
    expect(
      liveWhy(
        ASSISTANT_TOOLS.find((t) => t.name === "build_in_obs")!,
        true,
      ),
    ).toBe(OBS_LIVE_WHY);
    expect(ASSISTANT_TOOLS.filter((t) => liveWhy(t, false) !== null)).toEqual([]);
  });
});

describe("the overlay's layouts and widgets", () => {
  it("adds, changes and removes widgets, and each undo only puts back a widget that is as it was left", async () => {
    const layouts = layoutsCore();
    let widgets: PlayerWidget[] = [{ id: "w-text", type: "text-label", x: 10, y: 10, width: 400, height: 80, layer: 0, visible: true, props: { text: "Hi" } }];
    const { call } = fakeCore({
      ...layouts.answers,
      "overlayWidgets.list": () => ({ widgets, canvas: { width: 1920, height: 1080 }, theme: { theme: "marquee", tweaks: {} }, now: 0 }),
      "overlayLayout.add": (p) => {
        const w = p.widget as { type: string; x?: number };
        const widget: PlayerWidget = { id: "w-new", type: w.type, x: w.x ?? 760, y: 440, width: 400, height: 200, layer: 0, visible: true, props: {} };
        widgets = [...widgets, widget];
        return { widget, layout: { canvas: { width: 1920, height: 1080 }, widgets } };
      },
      "overlayLayout.place": (p) => {
        const [place] = p.widgets as { id: string; x?: number }[];
        widgets = widgets.map((w) => (w.id === place!.id ? { ...w, x: place!.x ?? w.x } : w));
        return { layout: { canvas: { width: 1920, height: 1080 }, widgets } };
      },
      "overlayWidgets.setProps": (p) => {
        widgets = widgets.map((w) => (w.id === p.id ? { ...w, props: { ...w.props, ...(p.props as object) } } : w));
        return widgets.find((w) => w.id === p.id);
      },
      "overlayLayout.remove": (p) => {
        const gone = widgets.find((w) => w.id === p.id)!;
        widgets = widgets.filter((w) => w.id !== p.id);
        return { widget: gone };
      },
      "overlayLayouts.putWidget": (p) => {
        widgets = [...widgets.filter((w) => w.id !== p.id), ...(p.widget ? [p.widget as PlayerWidget] : [])];
        return { layout: { canvas: { width: 1920, height: 1080 }, widgets } };
      },
    });

    const added = await runTool("add_overlay_widget", { layout: "Main", type: "countdown", place: { x: 100 } }, { call });
    expect(added).toMatchObject({ title: 'Added countdown to the overlay layout "Main"', undo: { kind: "overlay-widget-put", to: null } });

    const changed = await runTool("change_overlay_widget", { layout: "main", widget: "w-text", place: { x: 50 }, settings: { text: "Welcome" } }, { call });
    expect(changed.title).toBe('Changed the text in the overlay layout "Main"');
    expect(widgets.find((w) => w.id === "w-text")).toMatchObject({ x: 50, props: { text: "Welcome" } });

    // The streamer edits the text in S-O03: the change's undo would lose that, so it is refused.
    widgets = widgets.map((w) => (w.id === "w-text" ? { ...w, props: { text: "Mine" } } : w));
    await expect(runUndo(changed.undo!, call)).rejects.toThrow("has been changed since then");

    const removed = await runTool("remove_overlay_widget", { layout: "Main", widget: "w-text" }, { call });
    await runUndo(added.undo!, call);
    await runUndo(removed.undo!, call);
    expect(widgets.map((w) => [w.id, w.props.text])).toEqual([["w-text", "Mine"]]);
  });
});
