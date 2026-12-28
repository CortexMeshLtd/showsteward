/** "ShowSteward Clip" against the in-memory fake OBS: shown, heard, hidden, and swept when left showing. */
import { RAID_CLIP_PAGE, RAID_CLIP_SOURCE_NAME } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createObs, obsArea } from "../obs/index.js";
import { createFakeObs, createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createClipSource } from "./clip-source.js";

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
  const remembered: string[] = [];
  const source = createClipSource({
    obs,
    memory: { list: () => remembered, add: (uuid) => void remembered.push(uuid), forget: () => undefined },
    logger: silentLogger,
  });
  const ours = () => fake.inputs.find((i) => i.name === RAID_CLIP_SOURCE_NAME);
  const items = () => fake.scenes.flatMap((scene) => scene.items.filter((item) => item.sourceUuid === ours()?.uuid));
  return { fake, source, ours, items, time };
}

describe("the clip's OBS source", () => {
  it("is missing at first, then added to every scene hidden, pointing at the empty clip page", async () => {
    const t = await setup();
    expect(await t.source.check()).toEqual({ status: "missing", problem: null });
    expect(await t.source.add()).toBeNull();
    expect(await t.source.check()).toEqual({ status: "in-obs", problem: null });
    expect(t.ours()?.settings).toMatchObject({ url: RAID_CLIP_PAGE, shutdown: true, reroute_audio: true });
    expect(t.items()).toHaveLength(t.fake.scenes.length);
    expect(t.items().every((item) => item.enabled === false)).toBe(true);
  });

  it("shows the clip in every scene at the loudness set, hears its sound in OBS's meters, and hides and empties it after", async () => {
    const t = await setup();
    await t.source.add();
    const address = `${RAID_CLIP_PAGE}#c=ChickenHeist`;
    let heard = 0;
    const stop = t.source.listen(() => heard++);
    await t.time.settle();
    await t.source.show(address, 60);
    expect(t.ours()?.settings?.url).toBe(address);
    expect(t.ours()?.volumeMul).toBeCloseTo(0.6);
    expect(t.items().every((item) => item.enabled === true)).toBe(true);
    // Twitch's player loading: silence. Another source's sound is not the clip's.
    t.fake.sendMeters(RAID_CLIP_SOURCE_NAME, 0);
    t.fake.sendMeters("Mic/Aux", 0.5);
    await t.time.settle();
    expect(heard).toBe(0);
    // The clip plays: heard, also with its slider at 0 or muted, as the meter is read before both.
    t.fake.setMuted(RAID_CLIP_SOURCE_NAME, true);
    t.fake.sendMeters(RAID_CLIP_SOURCE_NAME, 0.3);
    await t.time.settle();
    expect(heard).toBe(1);
    stop();
    await t.time.settle();
    t.fake.sendMeters(RAID_CLIP_SOURCE_NAME, 0.3);
    await t.time.settle();
    expect(heard).toBe(1);
    expect(await t.source.hide()).toBe(true);
    expect(t.ours()?.settings?.url).toBe(RAID_CLIP_PAGE);
    expect(t.items().every((item) => item.enabled === false)).toBe(true);
    // The overlay's own source is left alone.
    expect(t.fake.inputs.filter((i) => i.kind === "browser_source")).toHaveLength(1);
  });

  it("sweeps a clip left showing (a crash, or a hide OBS didn't take), and leaves a hidden, empty one alone", async () => {
    const t = await setup();
    expect(await t.source.sweep()).toBe(true); // no source: nothing to do
    await t.source.add();
    t.fake.requests.length = 0;
    expect(await t.source.sweep()).toBe(true);
    expect(t.fake.requests).toContain("GetInputSettings");
    expect(t.fake.requests.filter((request) => !request.startsWith("Get"))).toEqual([]); // it only looked
    await t.source.show(`${RAID_CLIP_PAGE}#c=ChickenHeist`, 60);
    expect(await t.source.sweep()).toBe(true);
    expect(t.items().every((item) => item.enabled === false)).toBe(true);
    expect(t.ours()?.settings?.url).toBe(RAID_CLIP_PAGE);
    // Hidden but still pointing at a clip: emptied.
    await t.source.show(`${RAID_CLIP_PAGE}#c=ChickenHeist`, 60);
    for (const scene of t.fake.scenes) t.fake.setItemShown(scene.name, RAID_CLIP_SOURCE_NAME, false);
    await t.source.sweep();
    expect(t.ours()?.settings?.url).toBe(RAID_CLIP_PAGE);
  });

  it("refuses to show a clip it has nowhere to show", async () => {
    const t = await setup();
    await expect(t.source.show(`${RAID_CLIP_PAGE}#c=x`, 50)).rejects.toThrow(`"${RAID_CLIP_SOURCE_NAME}" isn't in OBS.`);
  });
});
