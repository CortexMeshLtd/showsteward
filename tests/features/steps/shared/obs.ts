/** OBS: what is in it, what I do there myself, and what ShowSteward does to it. Opening and closing it is in stream.ts. */
import { expect } from "vitest";
import { isMusic, MUSIC, OVERLAY, isOldOverlay } from "../../run/obs-world.js";
import { button } from "../../run/by-name.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { layoutsIn } from "./layouts.js";

const Page = at("screen");

const listed = (cell = ""): string[] => cell.split(", ").filter(Boolean);

Given("OBS has the scenes:", async (world: World, { rows }: Under) => {
  const scenes = rows.map(({ scene = "", sources }) => ({ scene, sources: listed(sources) }));
  const layoutOf = (source: string): string | undefined => /^ShowSteward Overlay: (.+)$/.exec(source)?.[1];
  // Whoever has those had the overlay before each layout had its own. The show has them by name only.
  const old = world.part === "overlays" ? scenes.flatMap(({ sources }) => sources.filter(isOldOverlay)) : [];
  if (old.length > 0) await world.overlay.isFromBefore(old);
  const isMine = (source: string): boolean => source !== MUSIC && !layoutOf(source) && (old.length > 0 || source !== OVERLAY);
  await world.obs.scenes(scenes.map(({ scene, sources }) => ({ scene, sources: sources.filter(isMine) })));
  // The first of them, unless one is said to be.
  const onAir = rows.find((row) => row["on air"] === "Yes")?.scene;
  if (onAir) await world.obs.does((obs) => obs.switchScene(onAir));
  const overlay = scenes.filter(({ sources }) => old.length === 0 && sources.includes(OVERLAY)).map(({ scene }) => scene);
  if (overlay.length > 0) await world.overlay.isInScenes(overlay);
  const heard = scenes.filter(({ sources }) => sources.includes(MUSIC)).map(({ scene }) => scene);
  if (heard.length > 0) await world.music.isIn(heard);
  const withLayout = [
    ...rows.flatMap(({ scene = "", layout }) => (layout ? [{ scene, layout }] : [])),
    ...scenes.flatMap(({ scene, sources }) => sources.flatMap((source) => layoutOf(source) ?? []).map((layout) => ({ scene, layout }))),
  ];
  if (withLayout.length > 0) await world.overlay.isIn(withLayout);
});
Given("I give/gave the scene {string} the layout {string}", (world: World, scene: string, layout: string) => world.overlay.isIn([{ scene, layout }]));
const KINDS: Record<string, string> = {
  image_source: "picture",
  game_capture: "game capture",
  dshow_input: "webcam",
  wasapi_input_capture: "microphone",
};
/** A source by what it is: "picture", or 'text "Starting soon"'. */
const whatIs = (world: World, name: string): string | undefined => {
  const { kind = "", settings } = world.obs.it.inputs.find((input) => input.name === name) ?? {};
  return kind.startsWith("text_") ? `text "${String(settings?.text)}"` : KINDS[kind];
};
Then("OBS has the scenes:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const saysLayouts = rows.some((row) => "layout" in row);
  const { scenes } = world.obs.it;
  if (saysLayouts) {
    // One that was changed while OBS was closed is put in a moment after it opens.
    await world.time.sees(
      async () => {
        const now = await Promise.all(scenes.map(async ({ name }) => ({ scene: name, layout: (await layoutsIn(world, name)).join(", ") })));
        const inWords = (all: { scene?: string; layout?: string }[]): string => all.map(({ scene, layout }) => `${scene}: ${layout || "none"}`).join(" · ");
        if (inWords(now) !== inWords(rows)) throw new Error(`OBS has ${inWords(now)}\nand not ${inWords(rows)}`);
      },
      500,
      5_000,
    );
    return;
  }
  const fromTop = "sources, from the top";
  const wanted = rows.map((row) => ({ scene: row.scene, sources: listed(row.sources ?? row[fromTop]) }));
  const now = scenes.map(({ name, items }, at) => ({
    scene: name,
    // Each by its name, or by what it is where the scenario says that ("picture").
    sources: items
      .map(({ sourceName }) => sourceName)
      .reverse()
      .map((source, i) => (fromTop in rows[0]! && whatIs(world, source) === wanted[at]?.sources[i] ? whatIs(world, source) : source)),
  }));
  expect(now).toEqual(wanted);
});
const has = (world: World, name: string, source: string): boolean =>
  world.obs.scene(name).items.some(({ sourceName }) => sourceName === world.obs.named(source));
Then("the scene {string} has {string}", (world: World, name: string, source: string) =>
  world.time.sees(() => expect({ [name]: has(world, name, source) }).toEqual({ [name]: true })),
);
Then("the scene {string} has no {string}", async (world: World, name: string, source: string) => {
  // Longer than ShowSteward takes to look at OBS again after something changed there.
  await world.time.advance(5_000);
  expect({ [name]: has(world, name, source) }).toEqual({ [name]: false });
});

Then("nothing changes in OBS", async (world: World) => {
  await world.time.advance(5_000);
  if (world.obs.changes.length > 0) throw new Error(`ShowSteward had OBS do this:\n  ${world.obs.changes.join("\n  ")}`);
});
Then("nothing else in my scenes has changed", (world: World) => {
  const { it, asTheyWere } = world.obs;
  const ours = new Set(it.inputs.filter(isMusic).map(({ uuid }) => uuid));
  const mine = (scenes: typeof asTheyWere): unknown[] =>
    scenes.map(({ name, items }) => ({ name, items: items.filter(({ sourceUuid }) => !ours.has(sourceUuid)) }));
  expect(mine(it.scenes)).toEqual(mine(asTheyWere));
});
Page.Then("ShowSteward isn't asked to do anything", (world: World) => {
  // To look at something is no change.
  const does = world.windows.asked.filter(
    (method) =>
      !/\.(get\w*|list|check(Sources)?|catalogue|refresh|packs|preview|cleanUp|fileFacts|checkName|starters|state)$|^settings\.backups$|^settingsImport\.(detect|last)$/.test(
        method,
      ),
  );
  expect(does.join(", ")).toBe("");
});

// ------------------------------------------------------------ what I do in OBS myself

/** Something I do there, and ShowSteward has had the time to see it: it looks a little later, once for all of what changed. */
const does = async (world: World, action: (obs: World["obs"]["it"]) => unknown): Promise<void> => {
  await world.obs.does(action);
  await world.time.advance(SEEN_MS);
};
const SEEN_MS = 3_000;

When("I make the scene {string} in OBS", (world: World, name: string) => does(world, (obs) => obs.addScene(name)));
const takesOut = (world: World, source: string, name: string): Promise<void> => {
  expect({ [name]: has(world, name, source) }).toEqual({ [name]: true });
  return does(world, (obs) => obs.removeSceneItem(name, world.obs.named(source)));
};
When("I take/took {string} out of the scene {string} in OBS", takesOut);
Given("the source {string} was taken out of the scene {string} in OBS", takesOut);
/** "Add Existing", as it is there already. */
When("I add {string} to the scene {string} in OBS", (world: World, source: string, name: string) => {
  const { name: its, settings } = world.obs.source(source);
  return does(world, (obs) => obs.addBrowserSource(name, its, String(settings?.url)));
});
When("I rename {string} to {string} in OBS", (world: World, source: string, name: string) => {
  world.obs.source(source);
  return does(world, (obs) => obs.renameInput(source, name));
});
const deletes = (world: World, source: string): Promise<void> => {
  const { name: its } = world.obs.source(source);
  // From every scene it was in: with the last of them it is gone from OBS.
  return does(world, (obs) => {
    for (const { name } of [...obs.scenes]) if (has(world, name, its)) obs.removeSceneItem(name, its);
  });
};
When("I delete {string} in OBS", deletes);
When("the source {string} is deleted in OBS", deletes);
for (const words of ["Open OBS for me", "Open OBS"]) button(words, async (world) => (await world.client()).request("obs.launch", {}));
Given("my overlay is open in OBS", (world: World) => world.overlay.ready());
Given("my music is in every scene in OBS", (world: World) => world.music.inEveryScene());
Then("my overlay is open in OBS", (world: World) => world.overlay.isLoaded());
/** Also again, after it was closed: its pages begin with nothing, as after "Refresh" on its source. */
for (const words of ["my overlay opens in OBS", "my overlay is refreshed in OBS"]) When(words, (world: World) => world.overlay.opens());
Given("OBS has a source of my own called {string}", async (world: World, name: string) => {
  await world.obs.opens();
  await does(world, (obs) => obs.addBrowserSource(obs.scenes[0]!.name, name, "https://example.com/my-own"));
});
When("the scene {string} is deleted in OBS", (world: World, name: string) =>
  does(world, (obs) => {
    if (!obs.scenes.some((scene) => scene.name === name)) throw new Error(`OBS has no scene "${name}" to delete`);
    obs.removeScene(name);
  }),
);
When("I add the scene {string} in OBS", (world: World, name: string) => does(world, (obs) => obs.addScene(name)));
When("I rename/renamed the scene {string} to {string} in OBS", (world: World, from: string, to: string) => {
  world.obs.scene(from);
  return does(world, (obs) => obs.renameScene(from, to));
});
Given("the source {string} {is} muted in OBS", async (world: World, source: string, is: boolean) => {
  if (!world.obs.it.running && !world.obs.spokenOf) await world.obs.opens();
  if (world.obs.source(source).muted !== is) await does(world, (obs) => obs.setMuted(world.obs.named(source), is));
});
/** What I do in OBS's mixer. No time passes, as a story says how soon it is noticed; an open window is told of OBS once a second. */
When("the source {string} {is} muted in OBS", async (world: World, source: string, is: boolean) => {
  if (!world.obs.it.running && !world.obs.spokenOf) await world.obs.opens();
  if (world.obs.source(source).muted === is) throw new Error(`"${source}" is${is ? "" : "n't"} muted already`);
  await world.obs.does((obs) => obs.setMuted(world.obs.named(source), is));
  await world.time.settle();
  if (world.windows.isOpen()) await world.time.advance(1_000);
});
Then("the source {string} {is} muted in OBS", async (world: World, source: string, is: boolean) => {
  await world.time.settle();
  expect({ [source]: world.obs.source(source).muted }).toEqual({ [source]: is });
});

// ------------------------------------------------------------ what it is asked to do

/** By the words on OBS's own buttons. */
const DOES_IN_OBS: Record<string, (data: Record<string, unknown>) => string> = {
  StartStream: () => "Start Streaming",
  StopStream: () => "Stop Streaming",
  StartRecord: () => "Start Recording",
  StopRecord: () => "Stop Recording",
  SetCurrentProgramScene: ({ sceneName, sceneUuid }) => `Switch scene to ${String(sceneName ?? sceneUuid)}`,
};
/** Told to go to the scene that is on air already, it does nothing. */
const once = (all: string[]): string[] =>
  all.filter((one, i) => !one.startsWith("Switch scene") || all.slice(0, i).findLast((before) => before.startsWith("Switch scene")) !== one);
const told = (world: World, asked: World["obs"]["asked"]): string[] =>
  asked.flatMap(({ requestType, requestData = {} }) => {
    const { sceneUuid } = requestData;
    const sceneName = world.obs.it.scenes.find(({ uuid }) => uuid === sceneUuid)?.name;
    return DOES_IN_OBS[requestType]?.({ ...(sceneName === undefined ? {} : { sceneName }), ...requestData }) ?? [];
  });
/** In the whole story. */
Then("OBS is told to {string} {int} time(s)", async (world: World, what: string, count: number) => {
  await world.time.settle();
  if (!["Start Streaming", "Stop Streaming", "Start Recording", "Stop Recording"].includes(what)) throw new Error(`Say what "${what}" is to OBS`);
  expect({ [what]: told(world, world.obs.asked).filter((one) => one === what).length }).toEqual({ [what]: count });
});
Then("OBS does these, in this order:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  expect(once(told(world, world.obs.askedSince()))).toEqual(rows.map(({ what }) => what));
});
const ANSWERS = { "does nothing": "nothing", "starts and stops again": "stops", "does as it is told": "works" } as const;
Given("OBS {string} when it is told to {string}", async (world: World, does: string, what: string) => {
  if (!["Start Streaming", "Stop Streaming"].includes(what)) throw new Error(`Say how OBS does that when it is told to "${what}"`);
  if (does === "closes") return void (world.obs.closesWhenTold = what === "Start Streaming" ? "StartStream" : "StopStream");
  const answers = ANSWERS[does as keyof typeof ANSWERS];
  if (!answers) throw new Error(`Say how OBS "${does}"`);
  world.obs.it.stream.onRequest = answers;
  await world.time.settle();
});

const eye = async (world: World, source: string, name: string, shown: boolean): Promise<void> => {
  // A scene the story names is there, with my overlay in it.
  if (source === OVERLAY && !world.obs.isLaidOut && !world.obs.it.scenes.some((scene) => scene.name === name)) {
    await world.obs.hasScene(name);
    await world.overlay.inEveryScene();
  }
  expect(has(world, name, source)).toBe(true);
  return does(world, (obs) => obs.setItemShown(name, world.obs.named(source), shown));
};
When("the source {string} {is} hidden in the scene {string}", (world: World, source: string, is: boolean, name: string) => eye(world, source, name, !is));
Then("the source {string} {is} hidden in the scene {string}", async (world: World, source: string, is: boolean, name: string) => {
  await world.time.settle();
  const item = world.obs.scene(name).items.find(({ sourceName }) => sourceName === world.obs.named(source));
  expect({ [source]: item && !item.enabled }).toEqual({ [source]: is });
});

const db = (words: string): number => Number(words.replace("−", "-").replace(/ dB$/, ""));
Given("the slider of {string} is at {string} in OBS", (world: World, source: string, at: string) => {
  world.obs.source(source);
  return does(world, (obs) => obs.setVolume(source, db(at)));
});
Then("the slider of {string} is at {string} in OBS", async (world: World, source: string, at: string) => {
  await world.time.settle();
  expect(Math.round(20 * Math.log10(world.obs.source(source).volumeMul ?? 1))).toBe(db(at));
});
Given("OBS's monitoring of {string} is {switch}", (world: World, source: string, on: boolean) => {
  world.obs.source(source);
  return does(world, (obs) => obs.setMonitoring(source, on));
});
Then("OBS's monitoring of {string} is {switch}", (world: World, source: string, on: boolean) =>
  world.time.sees(() => expect((world.obs.source(source).monitorType ?? "OBS_MONITORING_TYPE_NONE") !== "OBS_MONITORING_TYPE_NONE").toBe(on)),
);
