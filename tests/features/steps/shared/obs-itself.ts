/** What goes on in OBS: recording, streaming, its replay buffer, which scenes a source is in, its tracks and filters, and its scene collections. */
import { expect } from "vitest";
import { isMusic, MUSIC } from "../../run/obs-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

/** Something I do there, and ShowSteward has had the time to see it. */
const does = async (world: World, action: (obs: World["obs"]["it"]) => unknown): Promise<void> => {
  await world.obs.does(action);
  await world.time.advance(3_000);
};
export const isOpen = async (world: World): Promise<void> => {
  if (!world.obs.it.running) await world.obs.opens();
};

// ------------------------------------------------------------ recording and streaming

const FORMATS = { "Hybrid MP4": "hybrid-mp4", MKV: "mkv" } as const;
const records = async (world: World, format?: string): Promise<void> => {
  await isOpen(world);
  if (format !== undefined) {
    const its = FORMATS[format as keyof typeof FORMATS];
    if (!its) throw new Error(`Say what OBS records as "${format}". There are: ${Object.keys(FORMATS).join(" · ")}`);
    world.obs.it.record.format = its;
  }
  // It has begun by the time it says so.
  counts(world, 500);
  await world.obs.does((obs) => obs.setRecording(true));
};
Given("OBS {is} recording", async (world: World, is: boolean) => {
  await isOpen(world);
  if (world.obs.it.record.outputActive !== is) await world.obs.does((obs) => obs.setRecording(is));
});
Then("OBS {is} recording", async (world: World, is: boolean) => {
  await world.time.settle();
  expect({ recording: world.obs.it.record.outputActive }).toEqual({ recording: is });
});
Given("OBS is recording as {string}", records);
When("OBS starts recording", (world: World) => records(world));
When("OBS starts recording as {string}", records);
/** How long it has recorded, which it says itself: the clock stands still while it is paused. */
const counts = (world: World, already = 0, goes = true): void => {
  const { record } = world.obs.it;
  const from = world.time.now();
  Object.defineProperty(record, "outputDuration", { configurable: true, get: () => already + (goes ? world.time.now() - from : 0) });
};
Given("OBS has been recording for {string}", async (world: World, time: string) => {
  const [hours = 0, minutes = 0, seconds = 0] = time.split(":").map(Number);
  await isOpen(world);
  counts(world, ((hours * 60 + minutes) * 60 + seconds) * 1_000, false);
  await does(world, (obs) => obs.setRecording(true));
});
When("OBS pauses the recording", async (world: World) => {
  const { record } = world.obs.it;
  counts(world, record.outputDuration, false);
  await does(world, () => void (record.outputPaused = true));
});
When("OBS stops recording", (world: World) => world.obs.does((obs) => obs.setRecording(false)));
When("OBS stops streaming", (world: World) => world.obs.does((obs) => obs.setStreaming(false)));

// ------------------------------------------------------------ a source: its scenes, its tracks, its filters

const has = (world: World, source: string, scene: string): boolean => world.obs.scene(scene).items.some(({ sourceName }) => sourceName === source);
When("I delete/deleted the source {string} from the scene {string} in OBS", async (world: World, source: string, scene: string) => {
  expect({ [scene]: has(world, source, scene) }).toEqual({ [scene]: true });
  await does(world, (obs) => obs.removeSceneItem(scene, source));
});
Then("the source {string} {is} in the scene {string}", async (world: World, source: string, is: boolean, scene: string) => {
  if (is) return world.time.sees(() => expect({ [scene]: has(world, source, scene) }).toEqual({ [scene]: true }), 250, 5_000);
  // Longer than ShowSteward takes to look at OBS again after something changed there.
  await world.time.advance(5_000);
  expect({ [scene]: has(world, source, scene) }).toEqual({ [scene]: false });
});
const scenesWith = (world: World, source: string): string[] => world.obs.it.scenes.map(({ name }) => name).filter((scene) => has(world, source, scene));
Then("the source {string} is in every scene", (world: World, source: string) =>
  world.time.sees(() => expect(scenesWith(world, source)).toEqual(world.obs.it.scenes.map(({ name }) => name)), 250, 5_000),
);
Then("the source {string} is in none of my scenes", async (world: World, source: string) => {
  await world.time.advance(5_000);
  expect(scenesWith(world, source)).toEqual([]);
});
/** Beside the music's own source, the overlay in one scene more, and what the story just said. */
Then("nothing else changes in OBS", async (world: World) => {
  await world.time.advance(3_000);
  const { it, asTheyWere, sourcesThen } = world.obs;
  const ours = new Set([...sourcesThen, ...it.inputs].filter(isMusic).map(({ uuid }) => uuid));
  // What came since, where the story says so: "ShowSteward Overlay" put in the scene "Ending".
  const isNamed = (name: string): boolean =>
    world.story.some((line) => [...line.matchAll(/"([^"]+)"/g)].some(([, one]) => one === name || world.obs.named(one!) === name));
  // Or in all of them: "ShowSteward Mix is in every scene".
  const isInEvery = (name: string): boolean => world.story.some((line) => line.endsWith(`${name} is in every scene`));
  const said = (...names: string[]): boolean => names.every(isNamed) || isInEvery(names.at(-1)!);
  const mine = (scenes: typeof asTheyWere, came: boolean): unknown[] =>
    scenes.map(({ name, items }) => {
      const then = new Set(asTheyWere.find((scene) => scene.name === name)?.items.map(({ sourceUuid }) => sourceUuid));
      const isNews = ({ sourceUuid, sourceName }: (typeof items)[number]): boolean => came && !then.has(sourceUuid) && said(name, sourceName);
      return { name, items: items.filter((item) => !ours.has(item.sourceUuid) && !isNews(item)) };
    });
  const [now, then] = [mine(it.scenes, true), mine(asTheyWere, false)];
  expect(now, `${JSON.stringify(now)}, and it was ${JSON.stringify(then)}`).toEqual(then);
  const others = (all: typeof sourcesThen): string[] =>
    all
      .filter(({ uuid, name }) => !ours.has(uuid) && (sourcesThen.some((one) => one.uuid === uuid) || !said(name)))
      .map(({ muted, ...source }) =>
        JSON.stringify(world.story.some((line) => line.endsWith(`the source "${source.name}" is muted in OBS`)) ? source : { ...source, muted }),
      );
  expect(others(it.inputs)).toEqual(others(sourcesThen));
});

const ALL = [true, true, true, true, true, true];
export const tracksOf = (world: World, source: string): boolean[] => world.obs.source(source).audioTracks ?? ALL;
/** Whoever speaks of the music's source has it in OBS. */
const hasMusic = async (world: World, source: string): Promise<void> => {
  await isOpen(world);
  if (source === MUSIC && !world.obs.it.inputs.some(isMusic)) await world.music.isIn("all");
};
const turnsTrack = (world: World, source: string, track: number, on: boolean): Promise<void> =>
  does(world, (obs) =>
    obs.setAudioTracks(
      source,
      tracksOf(world, source).map((was, i) => (i === track - 1 ? on : was)),
    ),
  );
const db = (words: string): number => Number(words.replace("−", "-").replace(/ dB$/, ""));
const TRACK = /^Track (\d)$/;
When("the source {string} has in OBS:", async (world: World, source: string, { rows }: Under) => {
  await hasMusic(world, source);
  for (const { what = "", is = "" } of rows) {
    const track = TRACK.exec(what)?.[1];
    if (track !== undefined) await turnsTrack(world, source, Number(track), is === "on");
    else if (what === "Volume") await does(world, (obs) => obs.setVolume(source, db(is)));
    else if (what === "Sync offset") await does(world, (obs) => obs.setSyncOffset(source, Number(is.replace("−", "-").replace(/ ms$/, ""))));
    else throw new Error(`Say what "${what}" is of a source in OBS, in steps/shared/obs-itself.ts`);
  }
});
const WHOLE = "the whole picture";
const OWN = "the layout's own";
const sizeIn = ({ width, height }: { width?: unknown; height?: unknown } = {}): string => `${String(width)} by ${String(height)}`;
When("I change the source {string} in OBS to have:", async (world: World, source: string, { rows }: Under) => {
  await does(world, (obs) => {
    const it = obs.inputs.find(({ name }) => name === source)!;
    for (const { what = "", is = "" } of rows) {
      const [width, height] = is.split(" by ").map(Number);
      if (what === "Size") it.settings = { ...it.settings, width, height };
      else if (what === "Address") it.settings = { ...it.settings, url: is };
      else throw new Error(`Say what "${what}" is of a source in OBS, in steps/shared/obs-itself.ts`);
    }
  });
});
/** Its size against the canvas, and its address against that of the layout it is named for. */
async function browserSource(world: World, source: string, what: string): Promise<string> {
  const { settings } = world.obs.source(source);
  const { layouts } = await (await world.client()).request("overlayLayouts.get", {});
  if (what === "Size") return sizeIn(settings) === sizeIn(world.obs.it.canvas) ? WHOLE : sizeIn(settings);
  const mine = layouts.find(({ name }) => source === `ShowSteward Overlay: ${name}`)?.address;
  return mine && String(settings?.url).startsWith(mine) ? OWN : String(settings?.url);
}
Then("the source {string} has in OBS:", async (world: World, source: string, { rows }: Under) => {
  await world.time.settle();
  const now = await Promise.all(
    rows.map(async ({ what = "" }) => {
      if (what === "Size" || what === "Address") return { what, is: await browserSource(world, source, what) };
      const track = TRACK.exec(what)?.[1];
      if (track !== undefined) return { what, is: tracksOf(world, source)[Number(track) - 1] ? "on" : "off" };
      if (what === "Sync offset") return { what, is: `${String(world.obs.source(source).syncOffsetMs ?? 0).replace("-", "−")} ms` };
      if (what !== "Volume") throw new Error(`Say what "${what}" is of a source in OBS, in steps/shared/obs-itself.ts`);
      return { what, is: `${String(Math.round(20 * Math.log10(world.obs.source(source).volumeMul ?? 1))).replace("-", "−")} dB` };
    }),
  );
  expect(now).toEqual(rows);
});
Given("Track {int} is {switch} for {string} in OBS", async (world: World, track: number, on: boolean, source: string) => {
  await hasMusic(world, source);
  await turnsTrack(world, source, track, on);
});
Then("Track {int} is {switch} for {string} in OBS", async (world: World, track: number, on: boolean, source: string) => {
  await world.time.settle();
  // And once ShowSteward has read OBS's settings again, as it does when I open the Audio routing page.
  if (source === MUSIC && world.obs.it.running) await world.time.during((await world.client()).request("music.checkSource", {}), 50);
  expect({ [`Track ${track}`]: tracksOf(world, source)[track - 1] }).toEqual({ [`Track ${track}`]: on });
});
When("I turn/turned {switch} Track {int} for {string} in OBS", (world: World, on: boolean, track: number, source: string) =>
  turnsTrack(world, source, track, on),
);

Given("the filter {string} on {string} is {switch}", async (world: World, name: string, source: string, on: boolean) => {
  await isOpen(world);
  const it = world.obs.source(source);
  const filter = it.filters?.find((one) => one.name === name);
  if (filter) filter.enabled = on;
  else (it.filters ??= []).push({ name, kind: "color_filter_v2", enabled: on });
});
Then("the filter {string} on {string} is {switch}", async (world: World, name: string, source: string, on: boolean) => {
  await world.time.settle();
  expect({ [name]: world.obs.source(source).filters?.find((one) => one.name === name)?.enabled }).toEqual({ [name]: on });
});

// ------------------------------------------------------------ scene collections, and the scene menu

Given("OBS also has the scene collection {string}, with:", async (world: World, name: string, { rows }: Under) => {
  await isOpen(world);
  world.obs.hasCollection(
    name,
    rows.map(({ scene = "" }) => scene),
  );
  const withLayout = rows.flatMap(({ scene = "", layout }) => (layout ? [{ scene, layout }] : []));
  if (withLayout.length === 0) return;
  // I gave its scenes their layouts while it was open.
  const { sceneCollection } = world.obs.it;
  const onAir = world.obs.it.scenes.find(({ uuid }) => uuid === world.obs.it.programSceneUuid)!.name;
  await world.obs.opensCollection(name);
  await world.overlay.isIn(withLayout);
  await world.obs.opensCollection(sceneCollection);
  await world.obs.does((obs) => obs.switchScene(onAir));
});
When("I switch to the scene collection {string}", async (world: World, name: string) => {
  // One nothing was said of has the same scenes as this one.
  if (!world.obs.hasThe(name))
    world.obs.hasCollection(
      name,
      world.obs.it.scenes.map((scene) => scene.name),
    );
  await world.obs.opensCollection(name);
});
When("OBS begins to change its scene collection", async (world: World) => {
  await isOpen(world);
  await world.obs.does((obs) => obs.startCollectionChange());
});
When("OBS has finished changing its scene collection", async (world: World) => {
  await does(world, (obs) => obs.endCollectionChange(obs.sceneCollection, obs.scenes));
});
Then("OBS is asked for nothing until it has finished", async (world: World) => {
  await world.time.advance(5_000);
  expect(world.obs.it.changingCollection).toBe(true);
  expect(world.obs.askedSince().map(({ requestType }) => requestType)).toEqual([]);
});
When("I delete/deleted the scene {string} in OBS", async (world: World, name: string) => {
  world.obs.scene(name);
  await does(world, (obs) => obs.removeScene(name));
});

const menu = async (world: World) => (await (await world.client()).request("obs.getState", {})).scenes;
Core.Then("the scene menu has:", async (world: World, { rows }: Under) => {
  await world.time.sees(async () => expect((await menu(world)).map(({ name }) => name)).toEqual(rows.map(({ scene }) => scene)), 250, 10_000);
});
Core.Then("{string} is chosen in the scene menu", async (world: World, name: string) => {
  await world.time.settle();
  expect((await (await world.client()).request("obs.getState", {})).currentScene?.name).toBe(name);
});
at("screen").Then("the scene menu has:", async (world: World, { rows }: Under) => {
  const { page } = await world.windows.show("dashboard");
  await page
    .getByRole("button", { name: /^Scene on air: / })
    .filter({ visible: true })
    .first()
    .click();
  await world.moment();
  const names = await page.getByRole("menu").filter({ visible: true }).getByRole("menuitemradio").allInnerTexts();
  await page.keyboard.press("Escape");
  await world.moment();
  expect(names.map((name) => name.trim())).toEqual(rows.map(({ scene }) => scene));
});
Core.When("I choose {string} in the scene menu", async (world: World, name: string) => {
  // While OBS changes them, the menu is still what it was.
  const uuid = (await menu(world)).find((scene) => scene.name === name)?.uuid ?? world.obs.scene(name).uuid;
  await world.does((client) => client.request("obs.switchScene", { sceneUuid: uuid }));
});
