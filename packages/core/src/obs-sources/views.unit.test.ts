import { describe, expect, it } from "vitest";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createViewSources, viewAddress } from "./views.js";

const PAGE = "http://127.0.0.1:7420/overlay/";

/** A real OBS module talking to the in-memory fake OBS, on fake time. */
async function setup() {
  const time = createFakeTime();
  const fake = createFakeObs();
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [obsArea], fs: createMemoryFileSystem() });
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
  const page = { url: PAGE };
  const views = createViewSources({ obs, pageUrl: () => page.url, logger: silentLogger });
  const scene = (name: string) => fake.scenes.find((s) => s.name === name)!;
  const add = (inputName: string, url: string, sceneName: string) =>
    obs.call("CreateInput", { sceneName, inputName, inputKind: "browser_source", inputSettings: { url, width: 1920, height: 1080 }, sceneItemEnabled: true });
  const nest = (inner: string, outer: string) => scene(outer).items.push({ sceneItemId: 900, sourceName: inner, sourceUuid: scene(inner).uuid, enabled: true });
  return { fake, views, scene, page, add, nest };
}

describe("old views' sources in OBS (S-O22)", () => {
  it("finds each view's source and the scenes that show it, also through a nested scene, follows the overlay to a new port, and removes it", async () => {
    const { fake, views, scene, page, add, nest } = await setup();
    expect(viewAddress(PAGE, "chat-only")).toBe(`${PAGE}?view=chat-only`);
    expect(await views.read()).toMatchObject({ note: null, sources: {}, scenes: [{ name: "Starting Soon", views: [] }, {}, {}] });

    await add("Chat only", `${PAGE}?view=chat-only`, "BRB");
    await add("ShowSteward Overlay", PAGE, "Live Scene");
    await add("Someone else's", "https://example.com/overlay/?view=chat-only", "Live Scene");
    nest("BRB", "Starting Soon");
    const report = await views.read();
    expect(report.sources).toEqual({ "chat-only": 1 });
    expect(report.scenes).toEqual([
      { name: "Starting Soon", uuid: scene("Starting Soon").uuid, main: false, views: ["chat-only"], direct: [] },
      { name: "Live Scene", uuid: scene("Live Scene").uuid, main: true, views: [], direct: [] },
      { name: "BRB", uuid: scene("BRB").uuid, main: false, views: ["chat-only"], direct: ["chat-only"] },
    ]);

    // X-13 for views, and the source with the single address: the overlay server moved to another port; only the address changes.
    const source = fake.inputs.find((i) => i.name === "Chat only")!;
    page.url = "http://127.0.0.1:7421/overlay/";
    expect(await views.repairMoved()).toBe(2);
    expect(source.settings).toMatchObject({ url: "http://127.0.0.1:7421/overlay/?view=chat-only", width: 1920, height: 1080 });
    expect(await views.repairMoved()).toBe(0);
    // An address from before the page key gets it.
    page.url = `http://127.0.0.1:7421/overlay/?key=${"a".repeat(43)}`;
    expect(await views.repairMoved()).toBe(2);
    expect(source.settings?.url).toBe(`${page.url}&view=chat-only`);

    expect(await views.remove("chat-only")).toBe(true);
    expect(fake.inputs.map((i) => i.name)).toContain("Someone else's");
    expect(fake.inputs.some((i) => i.name === "Chat only")).toBe(false);
    expect(await views.remove("chat-only")).toBe(false);
  });
});
