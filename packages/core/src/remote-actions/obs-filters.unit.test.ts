/** OBS's filters for the decks, through the real OBS connection against the fake OBS. */
import type { RemoteFilter } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createObs, obsArea, type ObsData } from "../obs/index.js";
import { createFakeObs, createFakeTime, makeScene } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createObsFilters } from "./obs-filters.js";

async function setup() {
  const fake = createFakeObs();
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [obsArea], fs: createMemoryFileSystem() });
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
  const [first, second] = fake.inputs;
  first!.filters = [
    { name: "Noise", kind: "noise_suppress_filter_v2", enabled: true },
    { name: "Gate", kind: "noise_gate_filter", enabled: false },
  ];
  fake.scenes[0]!.filters = [{ name: "Noise", kind: "color_filter_v2", enabled: false }];
  /** What a deck would be sent, each time it is told that something changed. */
  const told: string[][] = [];
  const words = (list: RemoteFilter[]): string[] => list.map((f) => `${f.source}: ${f.name} ${f.on ? "on" : "off"}`);
  /** While set, what OBS answers about filters is on its way until this ends. */
  const late: { until: Promise<void> | null } = { until: null };
  const slow: typeof obs = {
    ...obs,
    call: async <T extends ObsData>(type: string, data?: ObsData) => {
      const answer = await obs.call<T>(type, data);
      if (type === "GetSourceFilterList") await late.until;
      return answer;
    },
  };
  const filters = createObsFilters({ obs: slow, schedule: time.schedule, logger: silentLogger, onChange: () => told.push(words(filters.list())) });
  filters.start();
  await obs.start();
  await time.settle();
  const asked = (): number => fake.requests.filter((r) => r === "GetSourceFilterList").length;
  return { fake, time, obs, late, filters, told, asked, now: () => words(filters.list()), mic: first!.name, sound: second!.name, scene: fake.scenes[0]!.name };
}

describe("OBS's filters for the decks", () => {
  it("are read once a deck asks, on sources and scenes, and follow OBS as each is turned on and off", async () => {
    const t = await setup();
    await t.time.advance(60_000);
    // Nobody has a deck: OBS isn't asked.
    expect(t.asked()).toBe(0);
    expect(t.filters.list()).toEqual([]);
    await t.time.advance(0);
    const before = [`${t.mic}: Noise on`, `${t.mic}: Gate off`, `${t.scene}: Noise off`];
    expect(t.told).toEqual([before]);
    const reads = t.asked();

    // Only the one it is: two sources have a filter of that name.
    await t.obs.call("SetSourceFilterEnabled", { sourceName: t.mic, filterName: "Noise", filterEnabled: false });
    await t.time.settle();
    expect(t.told.at(-1)).toEqual([`${t.mic}: Noise off`, `${t.mic}: Gate off`, `${t.scene}: Noise off`]);
    await t.obs.call("SetSourceFilterEnabled", { sourceName: t.scene, filterName: "Noise", filterEnabled: true });
    await t.time.settle();
    expect(t.told.at(-1)).toEqual([`${t.mic}: Noise off`, `${t.mic}: Gate off`, `${t.scene}: Noise on`]);
    expect(t.told).toHaveLength(3);
    await t.time.advance(60_000);
    expect(t.asked()).toBe(reads);
  });

  it("are read again when a filter or a source is made, renamed or in another scene collection, and none are known without OBS", async () => {
    const t = await setup();
    t.filters.list();
    await t.time.advance(0);
    await t.obs.call("CreateSourceFilter", { sourceName: t.sound, filterName: "Louder", filterKind: "gain_filter" });
    await t.time.advance(1_000);
    expect(t.now()).toContain(`${t.sound}: Louder on`);

    t.fake.renameInput(t.mic, "Studio mic");
    await t.time.advance(1_000);
    expect(t.now()).toEqual(["Studio mic: Noise on", "Studio mic: Gate off", `${t.sound}: Louder on`, `${t.scene}: Noise off`]);

    t.fake.startCollectionChange();
    await t.time.settle();
    t.fake.inputs = [];
    t.fake.endCollectionChange("Charity", [{ ...makeScene("Intro"), filters: [{ name: "Warm", kind: "color_filter_v2", enabled: true }] }]);
    await t.time.advance(1_000);
    expect(t.now()).toEqual(["Intro: Warm on"]);

    t.fake.quit();
    await t.time.settle();
    expect(t.now()).toEqual([]);
    t.fake.launch();
    await t.time.advance(60_000);
    expect(t.now()).toEqual(["Intro: Warm on"]);
  });

  it("changed while they are being read are read again, so an older answer never wins", async () => {
    const t = await setup();
    let arrive = (): void => undefined;
    t.late.until = new Promise((resolve) => (arrive = resolve));
    t.filters.list();
    await t.time.advance(0);
    expect(t.asked()).toBeGreaterThan(0);
    // OBS has answered that it is on, and the answer is still on its way when the filter is turned off.
    await t.obs.call("SetSourceFilterEnabled", { sourceName: t.mic, filterName: "Noise", filterEnabled: false });
    await t.time.settle();
    t.late.until = null;
    arrive();
    await t.time.advance(1_000);
    expect(t.now()).toContain(`${t.mic}: Noise off`);
    expect(t.told.at(-1)).toEqual(t.now());
  });
});
