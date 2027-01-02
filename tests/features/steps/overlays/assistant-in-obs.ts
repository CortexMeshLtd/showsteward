/**
 * What my assistant builds in OBS: how it is asked for there (`build_in_obs` and the tools beside it), what is in a scene by what it
 * is ("a picture"), and "Made by ShowSteward", the list of the OBS page that it can all be removed from.
 */
import { expect } from "vitest";
import type { ObsBuildResult, ObsBuildSource } from "../../../../packages/protocol/src/index.js";
import { asksTo } from "../../run/assistant-asks.js";
import { aList } from "../../run/by-name.js";
import { beforeWhen, Given, ownWay, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { doneBy, hasDone } from "../shared/assistant-done.js";
import { alsoCalled } from "../shared/obs-scenes.js";

// ------------------------------------------------------------ what it asks for

type Source = Partial<ObsBuildSource> & Pick<ObsBuildSource, "kind">;
/** What each is to OBS, by the words of the story. Whatever is none of these is a source of mine. */
const KINDS: Record<string, ObsBuildSource["kind"]> = { "game capture": "game", webcam: "webcam", microphone: "microphone", overlay: "overlay" };
async function sourceOf(world: World, said: string): Promise<Source[]> {
  const words = said.replace(/^(a|an|the) /, "");
  const [, kind = "", quoted = ""] = /^(\D+?) "(.*)"$/.exec(words) ?? [];
  if (kind === "text") return [{ kind: "text", text: quoted }];
  if (kind === "webcam") return [{ kind: "webcam", device: quoted }];
  if (kind === "my source") return [{ kind: "existing", source: quoted }];
  if (kind === "overlay layout") return [{ kind: "overlay", layout: quoted }];
  if (words === "two overlay layouts") return [{ kind: "overlay" }, { kind: "overlay" }];
  if (words === "text") return [{ kind: "text", text: "Back soon" }];
  if (words.startsWith("picture")) return [{ kind: "image", file: (await world.disk()).real(words.slice("picture ".length) || PICTURE) }];
  return [KINDS[words] ? { kind: KINDS[words] } : { kind: "existing", source: said }];
}
const PICTURE = "C:\\Pictures\\soon.png";
/** Not at a comma inside quotation marks. */
const listed = (cell = ""): string[] => cell.match(/(?:"[^"]*"|[^,"])+/g)?.map((one) => one.trim()) ?? [];

/** What is in a scene of mine is a source that OBS has, and not only a name. */
const areSources = (world: World): void => {
  for (const { items } of world.obs.it.scenes)
    for (const { sourceName } of items) if (!world.obs.it.scenes.some(({ name }) => name === sourceName)) world.obs.mine(sourceName);
};
asksTo("Build in OBS", "build_in_obs", async (world, rows) => {
  areSources(world);
  const scenes = [];
  let transition: string | undefined;
  for (const { scene = "", sources, with: its, overlay, transition: goes } of rows) {
    const said = listed(sources ?? its);
    const [, other] = /^the transition "(.+)"$/.exec(its ?? "") ?? [];
    if (goes ?? other) transition = goes || other;
    const all = other ? [] : (await Promise.all(said.map((one) => sourceOf(world, one)))).flat();
    // The overlay is in front of the rest: the first of them is at the back.
    scenes.push({ name: scene, sources: [...all, ...(overlay === "yes" ? [{ kind: "overlay" }] : [])] });
  }
  return { args: { scenes, ...(transition ? { transition: { name: transition } } : {}) } };
});
asksTo(/^Build "(.+)", "(.+)" and "(.+)" with (.+)$/, "build_in_obs", async (world, _rows, one, two, three, file) => {
  const sources = [{ kind: "image", file: (await world.disk()).real(file) }];
  return { args: { scenes: [one, two, three].map((name) => ({ name, sources })) } };
});
asksTo(/^Add the words "(.+)" to "(.+)"$/, "build_in_obs", (_world, _rows, text, name) => ({
  args: { scenes: [{ name, sources: [{ kind: "text", text }] }] },
}));
asksTo(/^Move "(.+)" in "(.+)"$/, "arrange_in_obs", (_world, _rows, source, scene) => ({ args: { scene, source, place: { x: 300, y: 200 } } }));
asksTo(/^Use "(.+)" for "(.+)" in OBS$/, "choose_obs_device", (_world, _rows, device, source) => ({ args: { device, source } }));
asksTo(/^Set the OBS transition to "(.+)"$/, "set_obs_transition", (_world, _rows, name) => ({ args: { name } }));

doneBy(/^Arranged "(.+)" in "(.+)" in OBS$/, (_world, source, scene) => [[`Move "${source}" in "${scene}"`]]);
doneBy(/^Chose "(.+)" for "(.+)" in OBS$/, (_world, device, source) => [[`Use "${device}" for "${source}" in OBS`]]);
Given("my assistant did these in OBS, and I allowed them:", async (world: World, { rows }: Under) => {
  leftBefore(world);
  for (const { line = "" } of rows) await hasDone(world, line, "is done, whatever I was asked");
});
Then("my assistant is told to ask me about:", (world: World, { rows }: Under) => {
  const { scenes } = world.assistant.gets() as unknown as ObsBuildResult;
  const open = scenes.flatMap(({ sources }) => sources).filter(({ devices = [] }) => devices.length > 0);
  expect(open.map(({ kind, devices = [] }) => ({ what: kind, which: devices.map(({ name }) => name).join(" or ") }))).toEqual(rows);
  const told = world.assistant.told().join("\n");
  for (const { name } of open) expect(told).toContain(`Left hidden until its device is chosen: "${name}". Ask the streamer which one to use`);
});

// ------------------------------------------------------------ what OBS has for it

Given("I have the file {string}", async (world: World, name: string) => (await world.disk()).write(name, Buffer.from("a picture")));
const nothing = (cell: string): string[] => (cell === "none" ? [] : cell.split(/ and |, /));
Given("OBS finds these on my computer:", async (world: World, { rows }: Under) => {
  if (rows.length !== 1) throw new Error("There is one computer: say one row");
  const [{ webcams, microphones }] = rows as [Record<string, string>];
  const lists = world.obs.it.deviceLists;
  const as = (names: string[]) =>
    names.map((itemName) => ({ itemName, itemValue: itemName === "Default" ? "default" : `${itemName}:made-up`, itemEnabled: true }));
  if (webcams !== undefined) lists.dshow_input!.video_device_id = as(nothing(webcams));
  if (microphones !== undefined) lists.wasapi_input_capture!.device_id = as(nothing(microphones));
  await world.time.settle();
});
Given("OBS has the transitions {string}, {string} and {string}", (world: World, ...names: string[]) =>
  expect(world.obs.it.transitions.map(({ name }) => name)).toEqual(names.slice(0, 3)),
);
/** Beside its own global sounds: it is in no scene yet. */
const hasInput = (world: World, name: string, kind: string): Promise<void> =>
  world.obs.does((obs) => {
    if (obs.inputs.some((input) => input.name === name)) return;
    const uuid = `00000000-0000-4000-9000-${String(obs.inputs.length).padStart(12, "0")}`;
    // A microphone of its own: one that is heard already is no news.
    const settings = kind === "wasapi_input_capture" ? { device_id: `${name}:made-up` } : {};
    obs.inputs.push({ name, uuid, kind, muted: false, active: false, settings });
  });
Given("OBS has the microphone {string}", (world: World, name: string) => hasInput(world, name, "wasapi_input_capture"));
Given("viewers can't hear {string}", (world: World, name: string) => {
  const { scenes, programSceneUuid, micNames } = world.obs.it;
  world.obs.source(name);
  expect(micNames).not.toContain(name);
  expect(scenes.find(({ uuid }) => uuid === programSceneUuid)!.items.map(({ sourceName }) => sourceName)).not.toContain(name);
});

for (const Is of [Given, When])
  Is("OBS's transition is {string}", (world: World, name: string) => world.obs.does((obs) => (obs.transition = { ...obs.transition, name })));
Then("OBS's transition is {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(world.obs.it.transition.name).toBe(name);
});
Then("the source {string} in OBS has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  const { obs } = world;
  const { settings = {}, kind } = obs.source(name);
  const has: Record<string, () => string | undefined> = {
    Size: () => {
      const item = obs.it.scenes.flatMap(({ items }) => items).find(({ sourceName }) => sourceName === name)!;
      const { Across, Down, Width, Height } = obs.boxOf(item);
      const { width, height } = obs.it.canvas;
      return `${Width} by ${Height}` === `${width} by ${height}` && Across === 0 && Down === 0
        ? "the whole canvas"
        : `${Width} by ${Height}, at ${Across}, ${Down}`;
    },
    Device: () => {
      const all = Object.values(obs.it.deviceLists[kind] ?? {}).flat();
      return all.find(({ itemValue }) => Object.values(settings).includes(itemValue))?.itemName;
    },
  };
  for (const { what = "", is = "" } of rows) {
    if (!has[what]) throw new Error(`Say what "${what}" of a source in OBS is. There are: ${Object.keys(has).join(" · ")}`);
    expect({ [what]: has[what]() }).toEqual({ [what]: is });
  }
});

/** All that OBS has of it: where it is in every scene, how large, whether it shows, and its own settings. */
const looksOf = (world: World, name: string): unknown => {
  areSources(world);
  const { scenes, inputs } = world.obs.it;
  const input = inputs.find((one) => one.name === name);
  const places = scenes.flatMap(({ name: scene, items }) =>
    items.flatMap(({ sourceName, enabled, transform }, index) =>
      sourceName === name ? [{ scene, index, enabled, box: world.obs.boxOf(items[index]!), transform }] : [],
    ),
  );
  if (places.length === 0) throw new Error(`"${name}" is in no scene in OBS`);
  return structuredClone({ places: places.map(({ transform: _, ...one }) => one), kind: input?.kind, settings: input?.settings, muted: input?.muted });
};
const left = new WeakMap<World, Map<string, unknown>>();
const leaves = (world: World, name: string, looks: unknown): void => {
  const all = left.get(world) ?? left.set(world, new Map()).get(world)!;
  all.set(name, looks);
};
const itemsIn = (world: World, scene: string): unknown => (areSources(world), structuredClone(world.obs.scene(scene).items));
/** With an assistant's changes in place before the story, before those: what it did is not how I left it. */
function leftBefore(world: World): void {
  areSources(world);
  for (const words of world.story) {
    const source = /^the source "(.+)" is as I left it$/.exec(words)?.[1];
    if (source && world.obs.it.inputs.some(({ name }) => name === source)) leaves(world, source, looksOf(world, source));
    const scene = /^the scene "(.+)" is as I left it$/.exec(words)?.[1];
    if (scene && world.obs.it.scenes.some(({ name }) => name === scene)) leaves(world, `scene ${scene}`, itemsIn(world, scene));
  }
}
/** Otherwise before the first thing that is done. */
beforeWhen(/^the source "(.+)" is as I left it$/, (world, name) => {
  if (!left.get(world)?.has(name)) leaves(world, name, looksOf(world, name));
  return Promise.resolve();
});
beforeWhen(/^the scene "(.+)" is as I left it$/, (world, name) => {
  if (!left.get(world)?.has(`scene ${name}`)) leaves(world, `scene ${name}`, itemsIn(world, name));
  return Promise.resolve();
});
Then("the source {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  expect(looksOf(world, name)).toEqual(left.get(world)!.get(name));
});
Then("the scene {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  expect(itemsIn(world, name)).toEqual(left.get(world)!.get(`scene ${name}`));
});
Given("I moved the source {string} in OBS", async (world: World, name: string) => {
  const item = world.obs.it.scenes.flatMap(({ items }) => items).find(({ sourceName }) => sourceName === name)!;
  await world.obs.does(() => world.obs.places(item, { Across: 50, Down: 60 }));
  leaves(world, name, looksOf(world, name));
});

// ------------------------------------------------------------ what it has made before the story

/** What each of the sources of a scene is called in OBS, by what it is: ShowSteward gives them names. */
const made = new WeakMap<World, Map<string, Map<string, string>>>();
alsoCalled((world, name, scene) => made.get(world)?.get(scene)?.get(name));
/** From the front to the back. */
Given("my assistant made these in OBS:", async (world: World, { rows }: Under) => {
  await world.obs.opens();
  const [its] = world.story.flatMap((words) => /^the scenes were made in the scene collection "(.+)"$/.exec(words)?.[1] ?? []);
  if (its) {
    const { scenes } = world.obs.it;
    await world.obs.does((obs) => obs.startCollectionChange());
    await world.obs.does((obs) => obs.endCollectionChange(its, scenes));
  }
  const disk = await world.disk();
  await disk.write(PICTURE, Buffer.from("a picture"));
  // One of each to choose from, unless the story says which there are.
  if (!world.story.some((words) => words.startsWith("OBS finds these on my computer"))) world.obs.it.deviceLists.dshow_input!.video_device_id!.splice(1);
  areSources(world);
  const scenes: { scene: string; words: string[]; asked: string[]; transition: string }[] = [];
  for (const { scene = "", sources, transition } of rows) {
    const [, goes, before] = /^(\w+), after "(.+)"$/.exec(transition ?? "") ?? [];
    if (before) await world.obs.does((obs) => (obs.transition = { ...obs.transition, name: before }));
    const words = listed(sources).reverse();
    // "Webcam 2" beside a "Webcam" of my own.
    for (const word of words)
      if (/^\w+ 2$/.test(word)) await hasInput(world, word.slice(0, -2), word.startsWith("Webcam") ? "dshow_input" : "wasapi_input_capture");
    scenes.push({ scene, words, asked: words.map((word) => word.replace(/^(\w+) 2$/, (_, one: string) => one.toLowerCase())), transition: goes ?? "" });
  }
  await hasDone(
    world,
    `Built ${rows.length} scene${rows.length === 1 ? "" : "s"} in OBS: ${rows.map(({ scene }) => scene).join(", ")}`,
    "is done, whatever I was asked",
    [["Build in OBS", scenes.map(({ scene, asked, transition }) => ({ scene, sources: asked.join(", "), transition }))]],
  );
  const result = world.assistant.gets() as unknown as ObsBuildResult;
  made.set(
    world,
    new Map(result.scenes.map(({ name, sources }, at) => [name, new Map(scenes[at]!.words.map((word, i) => [word, sources[i]!.name]))] as const)),
  );
});
Given("the scenes were made in the scene collection {string}", (world: World, name: string) => expect(world.obs.it.sceneCollection).toBe(name));
Then("OBS has none of these:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const there = [...world.obs.it.scenes, ...world.obs.it.inputs].map(({ name }) => name);
  let scene = "";
  for (const { what = "" } of rows) {
    if (what !== "the sources made for it") scene = what;
    // The overlay's source is in the other scenes too.
    const others = [...(made.get(world) ?? [])].flatMap(([name, its]) => (name === scene ? [] : [...its.values()]));
    const gone = what === scene ? [scene] : [...(made.get(world)!.get(scene)?.values() ?? [])].filter((name) => !others.includes(name));
    expect(gone.length).toBeGreaterThan(0);
    expect(there.filter((name) => gone.includes(name))).toEqual([]);
  }
});

// ------------------------------------------------------------ "Made by ShowSteward"

const builtNow = async (world: World) => (await world.client()).request("obsBuilt.get", {});
aList("Made by ShowSteward", async (world) =>
  (await builtNow(world)).rows.map(({ scene, sources, by }) => ({ scene, "in it": sources.join(", "), "made by": by })),
);
/** On its page: by what each is, from the front to the back. */
ownWay("Then", "the list {string} has:", async (world: World, name: string, { rows }: Under) => {
  if (name !== "Made by ShowSteward") return false;
  const lines = world.windows.front().page.getByTestId("s05-made-row");
  await world.time.sees(
    async () => {
      const drawn = await Promise.all(
        (await lines.all()).map(async (line) => ({
          scene: await line.locator(".t").innerText(),
          "in it": (await line.locator(".s").innerText()).replace(/^.*? · /, ""),
          by: await line.locator(".dim").innerText(),
        })),
      );
      const inWords = (scene: string, its: string): string =>
        listed(its)
          .reverse()
          .map((one) => made.get(world)?.get(scene)?.get(one) ?? one)
          .join(", ");
      const is = drawn.map(({ scene, "in it": its, by }) => `${scene} | ${its} | ${by.replace(/ \d\d:\d\d$/, "")}`);
      const wanted = rows.map(({ scene = "", "in it": its = "", "made by": by, when }) => `${scene} | ${inWords(scene, its)} | ${by} · ${when}`);
      if (is.join("\n") !== wanted.join("\n")) throw new Error(`The list has:\n  ${is.join("\n  ")}\nand not:\n  ${wanted.join("\n  ")}`);
    },
    100,
    2_000,
  );
});
Then("the list {string} is empty", async (world: World, name: string) => {
  if (name !== "Made by ShowSteward") throw new Error(`Say what the list "${name}" is, in steps/overlays/assistant-in-obs.ts`);
  await world.time.settle();
  expect((await builtNow(world)).rows).toEqual([]);
});
/** As its page does (obs-built.tsx): what has changed since is asked about first. */
When("I remove what ShowSteward made in {string}", async (world: World, name: string) => {
  const row = (await builtNow(world)).rows.find(({ scene }) => scene === name);
  if (!row) throw new Error(`ShowSteward made nothing in "${name}"`);
  const remove = (anyway: boolean) =>
    world.does(async (client) => {
      const done = await client.request("obsBuilt.remove", { row: row.id, ...(anyway ? { anyway } : {}) });
      if (done.ok || done.changed.length === 0 || anyway) return done;
      world.question = {
        asks: `${name} has changed since ShowSteward made it`,
        why: done.changed.join(" "),
        answers: { "Remove anyway": () => remove(true), "Keep it": () => Promise.resolve() },
      };
      return { message: done.changed.join(" ") };
    });
  await remove(false);
});
