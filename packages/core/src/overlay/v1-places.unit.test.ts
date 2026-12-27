/**
 * V1's pages as layouts (decision record 59; W-27, S-49): where V1's browser sources sat in OBS
 * becomes a layout per group of scenes, with ShowSteward's widgets at the same places, and taking it
 * out again puts each scene back on the layout it had.
 */
import { describe, expect, it } from "vitest";
import { boxOfTransform, v1PageOf } from "../obs-sources/index.js";
import { DEFAULT_OVERLAY_SETTINGS, type OverlaySettings } from "./area.js";
import { createLayout } from "./layouts.js";
import { freeV1LayoutName, groupV1Scenes, layoutPrint, placeV1Layouts, sceneLayoutNow, unplaceV1Layouts, v1Widgets, wholeCanvas } from "./v1-places.js";

const start = (): OverlaySettings => DEFAULT_OVERLAY_SETTINGS;

describe("V1's sources in OBS", () => {
  it("knows V1's four pages by their address, and nothing else", () => {
    expect(v1PageOf("http://127.0.0.1:4777/events")).toBe("events");
    expect(v1PageOf("http://localhost:4777/chat.html")).toBe("chat");
    expect(v1PageOf("http://[::1]:4777/Music/")).toBe("music");
    expect(v1PageOf("http://127.0.0.1:4777/commands?x=1")).toBe("commands");
    expect(v1PageOf("http://127.0.0.1:4778/events")).toBeNull();
    expect(v1PageOf("https://127.0.0.1:4777/events")).toBeNull();
    expect(v1PageOf("http://example.com:4777/events")).toBeNull();
    expect(v1PageOf("http://127.0.0.1:4777/settings")).toBeNull();
    expect(v1PageOf("not an address")).toBeNull();
  });

  it("works out where a scene item sits from its transform: alignment, scale, bounds, crop and turns", () => {
    const natural = { width: 1920, height: 1080 };
    // Top left, half size.
    expect(boxOfTransform({ positionX: 100, positionY: 50, scaleX: 0.5, scaleY: 0.5, alignment: 5, sourceWidth: 1920, sourceHeight: 1080 }, natural)).toEqual({
      box: { x: 100, y: 50, width: 960, height: 540 },
      turned: false,
      cropped: false,
    });
    // Centred, inside bounds.
    expect(
      boxOfTransform({ positionX: 960, positionY: 540, alignment: 0, boundsType: "OBS_BOUNDS_SCALE_INNER", boundsWidth: 400, boundsHeight: 200 }, natural).box,
    ).toEqual({
      x: 760,
      y: 440,
      width: 400,
      height: 200,
    });
    // Bottom right, cropped and flipped.
    const flipped = boxOfTransform(
      { positionX: 1920, positionY: 1080, alignment: 10, scaleX: -1, scaleY: 1, cropLeft: 920, sourceWidth: 1920, sourceHeight: 1080 },
      natural,
    );
    expect(flipped).toEqual({ box: { x: 920, y: 0, width: 1000, height: 1080 }, turned: true, cropped: true });
  });
});

describe("V1's places as layouts", () => {
  const scene = (
    name: string,
    boxes: { page: "events" | "commands" | "chat" | "music"; x: number; y: number; width: number; height: number }[],
    notes: string[] = [],
  ) => ({
    name,
    uuid: `uuid-${name}`,
    boxes,
    notes,
  });

  it("groups scenes with the same pages in the same places, named after the first", () => {
    const full = { x: 0, y: 0, width: 1920, height: 1080 };
    const groups = groupV1Scenes([
      scene("Gameplay", [
        { page: "events", ...full },
        { page: "chat", x: 1500.4, y: 100, width: 400, height: 800 },
      ]),
      scene(
        "Just chatting",
        [
          { page: "chat", x: 1500, y: 100, width: 400, height: 800 },
          { page: "events", ...full },
        ],
        ["Chat was cropped in OBS."],
      ),
      scene("Starting soon", [{ page: "music", x: 40, y: 980, width: 600, height: 80 }]),
      scene("Empty", []),
    ]);
    expect(groups.map((g) => [g.name, g.scenes.map((s) => s.name)])).toEqual([
      ["Gameplay", ["Gameplay", "Just chatting"]],
      ["Starting soon", ["Starting soon"]],
    ]);
    expect(groups[0]!.notes).toEqual(["Chat was cropped in OBS."]);
    expect(groups[0]!.boxes.find((b) => b.page === "chat")?.x).toBe(1500);
    expect(wholeCanvas(full, { width: 1920, height: 1080 })).toBe(true);
    expect(wholeCanvas({ x: 0, y: 0, width: 1280, height: 720 }, { width: 1920, height: 1080 })).toBe(false);
  });

  it("gives each layout only V1's widgets, at V1's places, with V1's chat settings and no name tag", () => {
    const state = createLayout(start(), "made", "Made", { kind: "empty" });
    const widgets = v1Widgets(state, "made", [
      { page: "events", x: 0, y: 0, width: 1920, height: 1080 },
      { page: "chat", x: 1500, y: 100, width: 400, height: 800 },
    ]);
    expect(widgets.map((w) => [w.type, w.visible])).toEqual([
      ["animation-stage", true],
      ["animation-stage", false],
      ["chat", true],
    ]);
    expect(widgets[1]!.props).toMatchObject({ lane: "effects", nameTag: false });
    expect(widgets[2]).toMatchObject({
      x: 1500,
      y: 100,
      width: 400,
      height: 800,
      props: { maxLines: 16, fadeAfterSeconds: 0, hideCommands: false, nameColours: "viewer" },
    });
  });

  it("names a layout after its scene, else with (V1), else numbered", () => {
    let state = start();
    expect(freeV1LayoutName(state, "Gameplay")).toBe("Gameplay");
    state = createLayout(state, "a", "Gameplay", { kind: "empty" });
    expect(freeV1LayoutName(state, "Gameplay")).toBe("Gameplay (V1)");
    expect(freeV1LayoutName(state, "Gameplay", ["Gameplay (V1)"])).toBe("Gameplay (V1 2)");
  });

  it("moves the scenes to the new layouts, and taking them out puts each back as it was, keeping one changed since", () => {
    const obs = [
      { name: "Gameplay", uuid: "uuid-Gameplay" },
      { name: "Chatting", uuid: "uuid-Chatting" },
    ];
    let state = start();
    state = createLayout(state, "mine", "Mine", { kind: "empty" });
    const before = obs.map((s) => ({ scene: s, layout: sceneLayoutNow(state, s, obs) }));
    const placed = placeV1Layouts(
      state,
      [
        { id: "v1-a", name: "Gameplay", boxes: [{ page: "events", x: 0, y: 0, width: 1920, height: 1080 }], scenes: [obs[0]!] },
        { id: "v1-b", name: "Chatting", boxes: [{ page: "chat", x: 10, y: 10, width: 300, height: 600 }], scenes: [obs[1]!] },
      ],
      obs,
    );
    expect(sceneLayoutNow(placed, obs[0]!, obs)).toBe("v1-a");
    expect(sceneLayoutNow(placed, obs[1]!, obs)).toBe("v1-b");
    expect(layoutPrint(placed, "v1-a")).not.toBeNull();
    expect(layoutPrint(placed, "nope")).toBeNull();

    const out = unplaceV1Layouts(placed, ["v1-a", "v1-b"], before, new Set(["v1-b"]));
    expect(out.layouts.map((l) => l.id)).toEqual(expect.arrayContaining(["mine", "v1-b"]));
    expect(out.layouts.some((l) => l.id === "v1-a")).toBe(false);
    expect(sceneLayoutNow(out, obs[0]!, obs)).toBe(before[0]!.layout);
    expect(sceneLayoutNow(out, obs[1]!, obs)).toBe("v1-b");
    expect(unplaceV1Layouts(out, [], before, new Set())).toBe(out);

    // Two imports that placed the same scene: it goes back to the layout it had before the first (IMP5-3).
    const twice = placeV1Layouts(placed, [{ id: "v1-c", name: "Gameplay again", boxes: [], scenes: [obs[0]!] }], obs);
    // The first import found it on Mine; the second found it on the first's layout.
    const both = [
      { scene: obs[0]!, layout: "mine" },
      { scene: obs[0]!, layout: "v1-a" },
    ];
    expect(sceneLayoutNow(unplaceV1Layouts(twice, ["v1-a", "v1-b", "v1-c"], both, new Set()), obs[0]!, obs)).toBe("mine");
  });
});
