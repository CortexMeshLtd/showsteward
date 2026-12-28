/**
 * Building in OBS (decision record 20) against the in-memory fake OBS: only official obs-websocket 5.x
 * requests, kinds as OBS names them, a webcam chosen only when it is known which, the streamer's own
 * scenes changed only when allowed, and what was made removed, or asked about when it has changed since.
 */
import { describe, expect, it } from "vitest";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { obsBuiltArea } from "./area.js";
import { abgrOf, bgrOf, createObsBuilder } from "./builder.js";

/** obs-websocket 5.x requests (protocol.md) that building may send. */
const OFFICIAL = new Set([
  "GetVersion",
  "GetSceneList",
  "GetSceneItemList",
  "GetInputList",
  "GetInputKindList",
  "GetVideoSettings",
  "GetInputDefaultSettings",
  "GetInputSettings",
  "GetInputPropertiesListPropertyItems",
  "GetSceneTransitionList",
  "GetCurrentSceneTransition",
  "GetSceneCollectionList",
  "CreateScene",
  "RemoveScene",
  "CreateInput",
  "RemoveInput",
  "CreateSceneItem",
  "RemoveSceneItem",
  "SetSceneItemTransform",
  "SetSceneItemIndex",
  "SetSceneItemEnabled",
  "SetInputSettings",
  "SetCurrentSceneTransition",
  "SetCurrentSceneTransitionDuration",
]);

async function setup() {
  const time = createFakeTime();
  const fake = createFakeObs();
  const settings = createSettings({
    root: "/data/settings",
    clock: time.clock,
    logger: silentLogger,
    areas: [obsArea, obsBuiltArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  const obs = createObs({
    settings,
    secrets: createMemorySecretStore(),
    clock: time.clock,
    logger: silentLogger,
    registerSecret: () => undefined,
    socket: fake.socket,
    configFiles: { readText: () => Promise.resolve(null), listDir: () => Promise.resolve([]) },
    locations: { platform: "win32", home: "C:\\Users\\streamer" },
    processProbe: null,
    schedule: time.schedule,
  });
  await obs.start();
  await time.settle();
  let ids = 0;
  const overlay: string[] = [];
  const builder = createObsBuilder({
    obs,
    settings,
    logger: silentLogger,
    clock: time.clock,
    newId: () => `b${++ids}`,
    sceneWaitMs: 50,
    overlayLayouts: () => Promise.resolve({ layouts: [{ id: "main", name: "Main" }], defaultLayout: "main" }),
    // Overlay layouts puts its own source on top of the scene (decision 61).
    placeOverlay: async (scene, layout) => {
      overlay.push(`${scene.name}:${layout}`);
      const exists = fake.inputs.some((i) => i.name === "ShowSteward Overlay: Main");
      await obs.call(exists ? "CreateSceneItem" : "CreateInput", {
        sceneUuid: scene.uuid,
        ...(exists ? { sourceName: "ShowSteward Overlay: Main" } : { inputName: "ShowSteward Overlay: Main", inputKind: "browser_source" }),
      });
      return null;
    },
    leaveOverlay: () => Promise.resolve(),
    placeMusic: () => Promise.resolve(null),
    fileExists: (file) => Promise.resolve(file === "C:\\Pictures\\soon.png"),
  });
  const scene = (name: string) => fake.scenes.find((s) => s.name === name);
  const input = (name: string) => fake.inputs.find((i) => i.name === name);
  return { fake, obs, settings, builder, scene, input, overlay };
}

describe("building in OBS", () => {
  it("makes scenes and sources with OBS's own kinds, places them, picks a device only when it is known which, sets the transition and lists it all", async () => {
    const { fake, builder, scene, input, overlay } = await setup();
    const from = fake.requests.length;
    const result = await builder.build({
      by: "Claude Desktop",
      scenes: [
        {
          name: "Starting Soon 2",
          sources: [
            { kind: "image", file: "C:\\Pictures\\soon.png" },
            { kind: "text", text: "Starting soon", size: 96, colour: "#ff8000" },
            { kind: "overlay" },
          ],
        },
        {
          name: "Live",
          sources: [
            { kind: "game" },
            { kind: "webcam", device: "elgato facecam" },
            { kind: "microphone" },
            { kind: "existing", source: "Desktop Audio" },
            { kind: "overlay" },
          ],
        },
        { name: "Ending", sources: [{ kind: "colour", colour: "#1e2a44" }, { kind: "webcam" }] },
      ],
      transition: { name: "Swipe", durationMs: 600 },
    });
    // What OBS was asked to change (the OBS module reads mutes and the like by itself meanwhile).
    expect(fake.requests.slice(from).filter((r) => /^(Create|Remove|Set)/.test(r) && !OFFICIAL.has(r))).toEqual([]);
    expect(result.problems).toEqual([]);
    expect(result.counts).toEqual({ scenes: 3, sources: 10 });
    expect(result.transition).toEqual({ name: "Swipe", durationMs: 600 });
    expect(fake.transition).toEqual({ name: "Swipe", durationMs: 600 });
    expect(overlay).toEqual(["Starting Soon 2:main", "Live:main"]);

    // Kinds as this OBS names them; the overlay is on top of the scene.
    expect(scene("Starting Soon 2")!.items.map((i) => i.sourceName)).toEqual(["Picture", '"Starting soon" text', "ShowSteward Overlay: Main"]);
    expect(input('"Starting soon" text')).toMatchObject({
      kind: "text_gdiplus_v3",
      settings: { text: "Starting soon", font: { face: "Arial", size: 96 }, color: bgrOf("#ff8000") },
    });
    expect(input("Background colour")).toMatchObject({ kind: "color_source_v3", settings: { color: abgrOf("#1e2a44"), width: 1920, height: 1080 } });
    expect(abgrOf("#1e2a44")).toBe(0xff442a1e);
    expect(input("Game capture")?.settings).toEqual({ capture_mode: "any_fullscreen" });

    // The webcam named is matched exactly and shown, in the bottom right; "Webcam" was taken, so it is "Webcam 2".
    const live = result.scenes.find((s) => s.name === "Live")!;
    expect(live.sources.find((s) => s.kind === "webcam")).toMatchObject({ name: "Webcam 2", shown: true, chose: "Elgato Facecam" });
    expect(input("Webcam 2")?.settings).toEqual({ video_device_id: "Elgato Facecam:\\\\?\\usb#vid_0fd9&pid_0078" });
    expect(scene("Live")!.items.find((i) => i.sourceName === "Webcam 2")).toMatchObject({
      enabled: true,
      transform: { positionX: 1392, positionY: 762, boundsType: "OBS_BOUNDS_SCALE_INNER", boundsWidth: 480, boundsHeight: 270 },
    });
    // One real microphone besides Windows' default: that one.
    expect(input("Microphone")?.settings).toEqual({ device_id: "{0.0.1.00000000}.{shure-mv7}" });
    // Two webcams and none named: hidden, with the choices, until the streamer says which.
    const ending = result.scenes.find((s) => s.name === "Ending")!;
    const waiting = ending.sources.find((s) => s.kind === "webcam")!;
    expect(waiting).toMatchObject({ name: "Webcam 3", shown: false });
    expect(waiting.note).toContain("OBS has 2 webcams");
    expect(waiting.devices?.map((d) => d.name)).toEqual(["Logitech C920", "Elgato Facecam"]);
    expect(scene("Ending")!.items.find((i) => i.sourceName === "Webcam 3")?.enabled).toBe(false);
    const chosen = await builder.chooseDevice("Webcam 3", "Logitech C920");
    expect(chosen).toMatchObject({ device: { name: "Logitech C920" }, before: null, shown: true });
    await expect(builder.chooseDevice("Webcam", "Logitech C920")).rejects.toThrow(
      "not a webcam, microphone, screen, window or game capture that ShowSteward made",
    );

    const listed = await builder.built();
    expect(listed.rows.map((r) => [r.scene, r.kind, r.by])).toEqual([
      ["Starting Soon 2", "scene", "Claude Desktop"],
      ["Live", "scene", "Claude Desktop"],
      ["Ending", "scene", "Claude Desktop"],
    ]);
    expect(listed.counts).toEqual({ scenes: 3, sources: 10 });
  });

  it("changes nothing when something is wrong, and adds to the streamer's own scene only when they allowed it", async () => {
    const { fake, builder, scene } = await setup();
    const before = JSON.stringify(fake.scenes);
    const check = await builder.check({
      by: "Claude Desktop",
      scenes: [
        {
          name: "Live Scene",
          sources: [
            { kind: "image", file: "C:\\nope.png" },
            { kind: "existing", source: "Nothing" },
          ],
        },
        { name: "Mic/Aux", sources: [] },
      ],
      transition: { name: "Stinger" },
    });
    expect(check.ownScenes).toEqual(["Live Scene"]);
    expect(check.problems).toEqual([
      "There is no file at C:\\nope.png.",
      'OBS has no source called "Nothing".',
      '"Mic/Aux" is already the name of a source in OBS. Choose another name for the scene.',
      'OBS has no transition called "Stinger". It has "Cut", "Fade", "Swipe".',
    ]);
    await expect(builder.build({ by: "Claude Desktop", scenes: [{ name: "Live Scene", sources: [{ kind: "text", text: "Hi" }] }] })).rejects.toThrow(
      '"Live Scene" is one of the streamer\'s own scenes. Ask them first.',
    );
    expect(JSON.stringify(fake.scenes)).toBe(before);

    const added = await builder.build({ by: "Claude Desktop", ownScenes: true, scenes: [{ name: "Live Scene", sources: [{ kind: "text", text: "Hi" }] }] });
    expect(added.counts).toEqual({ scenes: 0, sources: 1 });
    expect(scene("Live Scene")!.items.map((i) => i.sourceName)).toEqual(["Webcam", "Game Capture", "Chat Box", '"Hi" text']);
    // Only what ShowSteward added is listed, and removed: the streamer's own sources stay.
    const [row] = (await builder.built()).rows;
    expect(row).toMatchObject({ kind: "sources", scene: "Live Scene", sources: ['"Hi" text'] });
    expect(await builder.removeRow(row!.id, false)).toMatchObject({ ok: true });
    expect(scene("Live Scene")!.items.map((i) => i.sourceName)).toEqual(["Webcam", "Game Capture", "Chat Box"]);
    expect(fake.inputs.some((i) => i.name === '"Hi" text')).toBe(false);
  });

  it("removes what it made in one step, asks first when it has changed since, and never deletes a source of the streamer's", async () => {
    const { fake, builder, scene } = await setup();
    const made = await builder.build({
      by: "Claude Desktop",
      scenes: [
        {
          name: "Ending",
          sources: [
            { kind: "colour", colour: "#000000" },
            { kind: "existing", source: "Desktop Audio" },
          ],
        },
      ],
      transition: { name: "Cut" },
    });
    // The streamer adds a source of their own to the scene, and renames ShowSteward's.
    fake.addScene("Notes");
    const ending = scene("Ending")!;
    ending.items.push({ sceneItemId: 99, sourceName: "Notes", sourceUuid: scene("Notes")!.uuid, enabled: true });
    fake.renameInput("Background colour", "Black");
    // Desktop Audio is only in ShowSteward's scene now.
    const undone = await builder.undoBuild(made.build!, false);
    expect(undone).toEqual({
      ok: false,
      message: "It has changed in OBS since ShowSteward made it, so nothing was removed yet.",
      changed: [
        '"Notes" was added to "Ending".',
        '"Background colour" was renamed "Black".',
        '"Desktop Audio" is in no other scene now, so the scene is kept with it in; the rest of what ShowSteward made goes.',
      ],
    });
    expect(scene("Ending")).toBeDefined();

    // On air: refused, whatever the answer.
    fake.switchScene("Ending");
    await new Promise((r) => setTimeout(r, 10));
    expect(await builder.undoBuild(made.build!, true)).toMatchObject({
      ok: false,
      message: '"Ending" is on air in OBS. Switch OBS to another scene first, then try again.',
    });
    fake.switchScene("Live Scene");
    await new Promise((r) => setTimeout(r, 10));

    expect(await builder.undoBuild(made.build!, true)).toMatchObject({ ok: true });
    expect(fake.inputs.some((i) => i.name === "Black")).toBe(false);
    expect(fake.inputs.some((i) => i.name === "Desktop Audio")).toBe(true);
    expect(scene("Ending")!.items.map((i) => i.sourceName)).toEqual(["Desktop Audio", "Notes"]);
    expect(fake.transition.name).toBe("Fade");
    expect((await builder.built()).rows).toEqual([]);

    // A scene made and left alone goes in one step, with what it made.
    const second = await builder.build({ by: "Claude Desktop", scenes: [{ name: "BRB 2", sources: [{ kind: "text", text: "Back soon" }] }] });
    expect(await builder.undoBuild(second.build!, false)).toMatchObject({ ok: true, message: 'Removed "BRB 2" from OBS.' });
    expect(scene("BRB 2")).toBeUndefined();
    expect(fake.inputs.some((i) => i.name === '"Back soon" text')).toBe(false);
  });

  it("looks inside groups: a source of the streamer's in one is never deleted with the scene, nor ShowSteward's in use in one", async () => {
    const { fake, builder, scene, input } = await setup();
    const group = (name: string, sourceName: string, into: string): void => {
      const uuid = `group-${name}`;
      const items = [{ sceneItemId: 1, sourceName, sourceUuid: input(sourceName)!.uuid, enabled: true }];
      fake.groups.push({ name, uuid, items });
      scene(into)!.items.push({ sceneItemId: 90 + fake.groups.length, sourceName: name, sourceUuid: uuid, enabled: true });
    };
    const made = await builder.build({ by: "Claude Desktop", scenes: [{ name: "Ending", sources: [{ kind: "existing", source: "Desktop Audio" }, { kind: "colour", colour: "#000000" }] }] }); // prettier-ignore
    // The streamer puts their source in a group, and that group is only in ShowSteward's scene.
    const ending = scene("Ending")!;
    for (const s of fake.scenes) s.items = s.items.filter((i) => i.sourceName !== "Desktop Audio");
    group("Sound", "Desktop Audio", "Ending");
    // ShowSteward's own colour they now use in a group of theirs, in another scene.
    group("Backdrop", "Background colour", "Live Scene");
    const asked = await builder.undoBuild(made.build!, false);
    expect(asked).toMatchObject({ ok: false });
    expect(asked.changed).toEqual(
      expect.arrayContaining([
        '"Background colour" is also in "Live Scene" now; it stays there.',
        '"Desktop Audio" is in no other scene now, so the scene is kept with it in; the rest of what ShowSteward made goes.',
      ]),
    );
    expect(await builder.undoBuild(made.build!, true)).toMatchObject({ ok: true });
    expect([input("Desktop Audio"), input("Background colour")].every(Boolean)).toBe(true);
    expect(scene("Ending")).toBe(ending);
    expect(ending.items.map((i) => i.sourceName)).toEqual(["Sound"]);
  });

  it("arranges in its own scenes, in the streamer's only when allowed, and puts things back only while they are as it left them", async () => {
    const { builder, scene } = await setup();
    await builder.build({ by: "Claude Desktop", scenes: [{ name: "Chatting", sources: [{ kind: "text", text: "Hello" }, { kind: "colour" }] }] });
    const text = { scene: "Chatting", source: '"Hello" text' };
    const moved = await builder.arrange({ ...text, place: { x: 100, y: 50, width: 600, height: 100 }, order: "top", visible: false });
    expect(moved.before).toMatchObject({ index: 0, visible: true });
    expect(moved.after).toMatchObject({ index: 1, visible: false, transform: { positionX: 100, positionY: 50, boundsWidth: 600, boundsHeight: 100 } });
    const restore = { to: moved.before, expect: moved.after };
    expect((await builder.arrange({ ...text, restore })).after).toMatchObject(moved.before);

    await expect(builder.arrange({ scene: "Live Scene", source: "Webcam", visible: false })).rejects.toThrow("one of the streamer's own scenes");
    expect(scene("Live Scene")!.items[0]!.enabled).toBe(true);
    await builder.arrange({ scene: "Live Scene", source: "Webcam", visible: false, ownScenes: true });
    expect(scene("Live Scene")!.items[0]!.enabled).toBe(false);

    await builder.arrange({ ...text, place: { x: 400, y: 50 }, order: "top" });
    const left = structuredClone(scene("Chatting")!.items);
    await expect(builder.arrange({ ...text, restore })).rejects.toThrow("has been moved since");
    expect(scene("Chatting")!.items).toEqual(left);
  });
});
