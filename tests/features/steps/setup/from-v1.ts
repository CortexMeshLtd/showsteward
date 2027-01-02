/** Intermission V1, the app before this one: what it has, its pages in OBS, what comes of them here, and how all of it goes again. */
import { expect } from "vitest";
import type { V1Record } from "../../../../packages/protocol/src/index.js";
import { bringingOf } from "../../run/bringing-across.js";
import { buttonLike } from "../../run/by-name.js";
import { putsThere } from "../../run/my-set-up.js";
import { at, Given, Then, type Under } from "../../run/steps.js";
import { v1Of, V1_VIDEOS, type Box, type V1Scene } from "../../run/v1-world.js";
import type { World } from "../../run/world.js";
import { animationCalled } from "../shared/commands.js";

const Core = at("core");
const OVERLAY = "ShowSteward Overlay: ";

// ------------------------------------------------------------ what it has

type InV1 = (world: World, name: string, is: string) => void;
const every = (is: string): number => {
  const [, minutes] = /^every (\d+) minutes$/.exec(is) ?? [];
  if (!minutes) throw new Error(`Say how often V1 posts it: "every 30 minutes", and never "${is}"`);
  return Number(minutes);
};
/** It always had its 20 commands, its ten alerts and its two messages: a story says how they are. */
const IN_V1: Record<string, InV1> = {
  command: (world, name, is) => {
    const { off } = v1Of(world).settings.commands;
    if (is === "a video each, on" && /^\d+ more$/.test(name)) return;
    if (!V1_VIDEOS.has(name) || !["a video, on", "a video, off"].includes(is)) throw new Error(`V1 has no "${name}" that is "${is}"`);
    if (is.endsWith("off")) off.push(name.slice(1));
  },
  alert: (_world, name, is) => {
    if (is !== "on") throw new Error(`V1's alerts are all on: "${name}" can't be "${is}"`);
  },
  "timed message": (world, name, is) => {
    const { commands, kofiAnnounce } = v1Of(world).settings;
    if (name === "Reminder") commands.reminderMinutes = every(is);
    else if (name === "Ko-fi message") kofiAnnounce.minutes = every(is);
    else throw new Error(`V1 has the timed messages "Reminder" and "Ko-fi message", and never "${name}"`);
  },
};
Given("Intermission V1 has:", (world: World, { rows }: Under) => {
  for (const { what = "", name = "", is = "" } of rows) {
    const put = Object.hasOwn(IN_V1, what) ? IN_V1[what] : undefined;
    if (!put) throw new Error(`V1 has a ${Object.keys(IN_V1).join(", a ")}, and never a "${what}"`);
    put(world, name, is);
  }
});
Core.Given("the settings of Intermission V1 hold the key {string} for {string}", (world: World, key: string, service: string) => {
  const { settings } = v1Of(world);
  if (service === "Twitch") settings.clientSecret = key;
  else if (service === "Ko-fi") settings.kofi.token = key;
  else if (service === "Epidemic Sound") settings.epidemic.mcpKey = key;
  else throw new Error(`V1 had no key for "${service}"`);
});
Core.Then("the check has no {string}", (world: World, words: string) => expect(JSON.stringify(bringingOf(world).check)).not.toContain(words));

// ------------------------------------------------------------ brought across

/** My own themes, and what each plays, as they were before it came across the last time. */
const themesNow = async (world: World): Promise<Map<string, unknown>> => {
  const client = await world.client();
  const { themes } = await client.request("overlayThemes.list", {});
  const { picks } = await client.request("overlayTheme.get", {});
  return new Map(themes.map((theme) => [theme.name, { theme, plays: picks[theme.id] }]));
};
const themesBefore = new WeakMap<World, Map<string, unknown>>();
Core.When("I bring/brought everything across from Intermission V1", async (world: World) => {
  themesBefore.set(world, await themesNow(world));
  return bringingOf(world).brings("v1");
});
Core.When("I bring everything across from Intermission V1, with:", (world: World, { rows }: Under) =>
  bringingOf(world).brings(
    "v1",
    rows.map(({ name = "", choice = "" }) => ({ name, choice })),
  ),
);
const last = async (world: World) => (await (await world.client()).request("settingsImport.last", {})).last;
async function fromV1(world: World): Promise<V1Record> {
  const v1 = (await last(world))?.v1;
  if (!v1) throw new Error("Nothing has come across from V1");
  return v1;
}
/** The end of the import has it, for the theme that came. */
buttonLike(/^Switch to (Intermission.*)$/, async (world, name) => {
  const { theme } = await fromV1(world);
  expect(theme?.name).toBe(name);
  await world.does((client) => client.request("overlayTheme.use", { theme: theme!.id }));
});
const videoOf = (name: string): string => {
  const video = V1_VIDEOS.get(name);
  if (!video) throw new Error(`V1 had no command "${name}"`);
  return video;
};
const videosPlayed = (world: World, name: string) => world.overlay.since().filter(({ document }) => document?.name === videoOf(name));
Then("V1's video for {string} doesn't play yet", async (world: World, name: string) => {
  await world.time.advance(1_000);
  expect(videosPlayed(world, name)).toEqual([]);
});
Then("V1's video for {string} plays along the bottom, with its own sound", async (world: World, name: string) => {
  await world.time.sees(() => expect({ [name]: videosPlayed(world, name).length }).toEqual({ [name]: 1 }), 100, 30_000);
  const [{ document, sound } = {}] = videosPlayed(world, name) as { document?: { video?: { box: Box; bus: string; volume: number } }; sound?: unknown }[];
  const { box, bus, volume } = document?.video ?? {};
  expect({ left: box?.x, wide: box?.width, bottom: box && box.y + box.height, bus, volume, sound }).toEqual({
    ...{ left: 0, wide: 1920, bottom: 1080, bus: "effects" },
    // Its own, as loud as it is, and no other over it.
    ...{ volume: 1, sound: null },
  });
});

// ------------------------------------------------------------ brought across again

Core.Given(
  "an earlier ShowSteward brought V1's commands across switched off with no video, its {string} as {string}",
  async (world: World, own: string, theirs: string) => {
    const messages = world.story.some((said) => said.includes("it brought V1's 2 timed messages"));
    const bringing = bringingOf(world);
    await bringing.brings("v1", [], 1, { folder: await v1Of(world).elsewhere(), parts: { commands: true, alerts: false, messages, places: false } });
    // ShowSteward has a "!clip" of its own, which is asked about as well.
    const mine = bringing.check.clashes.filter(({ builtIn }) => !builtIn);
    expect(mine.map(({ name, newName }) => ({ name, newName }))).toEqual([{ name: own, newName: theirs }]);
    expect(await world.commands.now(theirs)).toMatchObject({ enabled: false, animation: null });
  },
);
Core.Given("it brought V1's {int} timed messages", async (world: World, count: number) => expect(await world.timers.all()).toHaveLength(count));
/** By the animation each plays: V1's "!hype" is "!hype2" where I have one of my own. */
Core.Then("each of V1's commands but {string} is here once, with its video", async (world: World, own: string) => {
  await world.time.settle();
  const { animations } = await (await world.client()).request("animations.list", {});
  const commands = await world.commands.all();
  const theirs = [...V1_VIDEOS].filter(([name]) => name !== own);
  const playing = theirs.map(([, video]) => ({
    video,
    commands: commands.filter(({ animation }) => animation !== null && animations.find(({ id }) => id === animation)?.name === video).length,
  }));
  expect(playing).toEqual(playing.map(({ video }) => ({ video, commands: 1 })));
  expect(playing).toHaveLength(19);
  // And my own "!hype".
  expect(commands.filter(({ name, builtIn }) => !builtIn && [...V1_VIDEOS.keys()].some((one) => `!${name}`.startsWith(one)))).toHaveLength(20);
});
Core.Then("{string} has its video", async (world: World, name: string) => {
  const { animation } = await world.commands.now(name);
  expect(animation).toBe(await animationCalled(world, videoOf(name.replace(/\d+$/, ""))));
});
Core.Then("I was not asked about {string}", (world: World, name: string) =>
  expect(bringingOf(world).check.clashes.map((clash) => clash.name)).not.toContain(name),
);
Core.Then("each of V1's timed messages is here once", async (world: World) => {
  expect((await world.timers.all()).map(({ name }) => name).sort()).toEqual(["Ko-fi message", "Reminder"]);
});
Core.Then("the theme {string} is as I left it", async (world: World, name: string) => {
  const was = themesBefore.get(world)?.get(name);
  if (!was) throw new Error(`There was no theme "${name}" before it came across`);
  expect((await themesNow(world)).get(name)).toEqual(was);
});
Core.Then("my themes from V1 are {string} and {string}", async (world: World, one: string, other: string) => {
  const { themes } = await (await world.client()).request("overlayThemes.list", {});
  expect(themes.map(({ name }) => name).sort()).toEqual([one, other]);
});

// ------------------------------------------------------------ its pages in OBS, and the layouts that come of them

const pagesAre = async (world: World, scenes?: V1Scene[]): Promise<void> => {
  await v1Of(world).isIn(scenes);
};
Given("V1's pages in OBS are:", (world: World, { rows }: Under) =>
  pagesAre(
    world,
    rows.map(({ scene = "", places = "", note = "" }) => ({ scene, places, note })),
  ),
);
Core.When("ShowSteward reads where V1's pages were", (world: World) => bringingOf(world).readsPlaces());

const layoutsOf = async (world: World, group: string | null = null) => (await world.client()).request("overlayLayouts.get", { group });
/** The overlay's sources in a scene, by the layout each is of. */
const overlaysIn = (world: World, scene: string): string[] =>
  world.obs
    .scene(scene)
    .items.filter(({ sourceName, enabled }) => sourceName.startsWith(OVERLAY) && enabled)
    .map(({ sourceName }) => sourceName.slice(OVERLAY.length));

/** What V1's page became, by the kind of widget. */
const BECAME: Record<string, string> = { events: "alerts", commands: "effects", chat: "chat", music: "now-playing" };
Core.Then("all {int} scenes show ShowSteward's widgets where V1's pages were", async (world: World, count: number) => {
  const { places } = v1Of(world);
  const client = await world.client();
  const { layouts, scenes } = await layoutsOf(world);
  const said = ({ x, y, width, height }: Box): string => `${x},${y} ${width}x${height}`;
  const wanted: Record<string, unknown> = {};
  const is: Record<string, unknown> = {};
  for (const [scene, boxes] of places) {
    const layout = layouts.find(({ id }) => id === scenes.find(({ name }) => name === scene)?.layout);
    wanted[scene] = {
      inObs: [layout?.name ?? "a layout"],
      widgets: Object.fromEntries(Object.entries(boxes).map(([page, box]) => [BECAME[page]!, said(box)])),
    };
    const { layout: it } = layout ? await client.request("overlayLayout.get", { layout: layout.id }) : { layout: { widgets: [] } };
    is[scene] = {
      inObs: overlaysIn(world, scene),
      widgets: Object.fromEntries(
        it.widgets
          .filter(({ visible }) => visible)
          .map((widget) => [widget.type === "animation-stage" ? String(widget.props?.lane) : widget.type, said(widget)]),
      ),
    };
  }
  expect(is).toEqual(wanted);
  expect(places.size).toBe(count);
});
Core.Then("ShowSteward's layouts and sources in OBS are:", async (world: World, { rows }: Under) => {
  const { scenes } = await layoutsOf(world);
  const names = rows.map(({ scene = "" }) => scene);
  const layoutOf = (scene: string): string[] => scenes.flatMap(({ name, layout }) => (name === scene && layout !== null ? [layout] : []));
  const said = (scene: string, of: (scene: string) => string[]): string => {
    const [its, ...more] = of(scene);
    if (!its) return "none";
    if (more.length > 0) return `${more.length + 1} at once`;
    const [, second, ...others] = names.filter((name) => of(name).includes(its));
    return second === undefined ? "one of its own" : others.length > 0 ? "one shared by more" : "one shared by both";
  };
  expect(names.map((scene) => ({ scene, layout: said(scene, layoutOf), source: said(scene, (one) => overlaysIn(world, one)) }))).toEqual(rows);
});
Core.Then("the scene {string} is as I left it", (world: World, name: string) => {
  const { scene, asTheyWere } = { scene: world.obs.scene(name), asTheyWere: world.obs.asTheyWere };
  expect(scene).toEqual(asTheyWere.find((one) => one.name === name));
});
Core.Then("V1's layouts are in my default layouts", async (world: World) => {
  const made = (await fromV1(world)).layouts.map(({ name }) => name);
  expect(made).not.toEqual([]);
  expect((await layoutsOf(world)).layouts.map(({ name }) => name)).toEqual(expect.arrayContaining(made));
});
const games = async (world: World) => (await world.client()).request("gameLayouts.get", {});
const itsLayouts = async (world: World, name: string) => {
  const { groups } = await games(world);
  const found = groups.find((group) => group.name === name);
  if (!found) throw new Error(`"${name}" has no layouts of its own. There are: ${groups.map((group) => group.name).join(" · ")}`);
  const client = await world.client();
  return Promise.all(found.layouts.map(async ({ id, name: its }) => ({ name: its, ...(await client.request("overlayLayout.get", { layout: id })).layout })));
};
const leftThem = new WeakMap<World, unknown>();
Core.Given("the game {string} is on stream, with layouts of its own", async (world: World, name: string) => {
  await putsThere(world, [{ what: "Games", is: `${name}, picked, with the group ${name} and the theme Neon` }]);
  await world.time.settle();
  leftThem.set(world, await itsLayouts(world, name));
});
Core.Then("the layouts for {string} are as I left them", async (world: World, name: string) => {
  const was = leftThem.get(world);
  if (!was) throw new Error(`"${name}" had no layouts of its own`);
  expect(await itsLayouts(world, name)).toEqual(was);
});
const madeFromV1 = async (world: World): Promise<string[]> => (await layoutsOf(world)).layouts.map(({ name }) => name).filter((name) => name !== "Main");
Core.Then("no layout is made", async (world: World) => {
  expect(await madeFromV1(world)).toEqual([]);
  expect([...v1Of(world).places.keys()].flatMap((scene) => overlaysIn(world, scene))).toEqual([]);
});
Core.Then("no layout from V1 is here", async (world: World) => expect(await madeFromV1(world)).toEqual([]));

/** "Place them", on Backups and moving, with every scene ticked. */
const places = async (world: World, client: Awaited<ReturnType<World["client"]>>): Promise<unknown> => {
  const { read, groups } = await bringingOf(world).readsPlaces();
  const { problem } = await client.request("settingsImport.place", { read, scenes: groups.flatMap(({ scenes }) => scenes.map(({ uuid }) => uuid)) });
  if (problem !== null) throw new Error(problem);
  return undefined;
};
Core.When("I place V1's pages in all {int} scenes", async (world: World, count: number) => {
  expect(v1Of(world).places.size).toBe(count);
  await world.does((client) => places(world, client));
});
Core.Given("V1's pages are being placed in OBS", async (world: World) => {
  await pagesAre(world);
  await bringingOf(world).brings("v1", [{ name: "Where V1's pages were", choice: "Do it later" }]);
  await bringingOf(world).holds(/overlay-layout\.json$/, (client) => places(world, client));
});

// ------------------------------------------------------------ V1's own sources

buttonLike(/^Hide these (\d+) in OBS$/, async (world, count) => {
  const { sourceCount, hidden } = await fromV1(world);
  expect({ sourceCount, hidden }).toEqual({ sourceCount: Number(count), hidden: false });
  await world.does(async (client) => {
    const answer = await client.request("settingsImport.hideV1", {});
    expect(answer).toMatchObject({ hidden: Number(count), problem: null });
  });
});
const sourcesAre = async (world: World, count: number, shows: boolean): Promise<void> => {
  await world.time.sees(
    () => {
      const sources = v1Of(world).sources();
      expect(sources).toHaveLength(count);
      expect(sources.filter((one) => one.shows !== shows)).toEqual([]);
    },
    250,
    30_000,
  );
};
Then("all {int} of V1's sources are hidden in OBS, and none is deleted", (world: World, count: number) => sourcesAre(world, count, false));
Core.Then("all {int} of V1's sources show in OBS", (world: World, count: number) => sourcesAre(world, count, true));
Core.Then("ShowSteward has no source in OBS", async (world: World) => {
  const ours = (): string[] => [
    ...world.obs.it.inputs.map(({ name }) => name).filter((name) => name.startsWith(OVERLAY)),
    ...world.obs.it.scenes.flatMap(({ name }) => overlaysIn(world, name)),
  ];
  await world.time.sees(() => expect(ours()).toEqual([]), 250, 30_000);
});
/** What Backups and moving shows until it is done. */
const REMINDERS: Record<string, (v1: V1Record) => boolean> = {
  "V1's pages aren't placed yet": ({ places: placed }) => placed === "later",
  "V1's sources still show in OBS": ({ places: placed, sourceCount, hidden }) => placed === "placed" && sourceCount > 0 && !hidden,
};
const isReminded = async (world: World, words: string): Promise<boolean> => {
  const isDue = REMINDERS[words];
  if (!isDue) throw new Error(`Backups and moving reminds me of ${Object.keys(REMINDERS).join(" · ")}`);
  const now = await last(world);
  return now?.canUndo === true && now.v1 != null && isDue(now.v1);
};
Core.Then("I am reminded of {string}", async (world: World, words: string) => expect(await isReminded(world, words)).toBe(true));
Core.Then("I am not reminded of {string}", async (world: World, words: string) => expect(await isReminded(world, words)).toBe(false));

// ------------------------------------------------------------ taken out again

Core.Then("what stays if I take it all out is:", async (world: World, { rows }: Under) => {
  const { kept } = await (await world.client()).request("settingsImport.undoPreview", {});
  const said = (all: readonly { what?: string; why?: string }[]): string => all.map(({ what, why }) => `${what}: ${why}`).join("\n");
  const is = said(kept.map(({ name, why }) => ({ what: name, why })));
  if (is !== said(rows)) throw new Error(`What stays is:\n${is || "nothing"}`);
});
for (const [app, source] of [
  ["Intermission V1", "v1"],
  ["Firebot", "firebot"],
] as const) {
  Core.Then(`everything from ${app} is here`, async (world: World) => {
    const { came, left } = await bringingOf(world).cameFrom(source);
    expect(came).not.toEqual([]);
    expect(left).toEqual(came);
  });
  Core.Then(`nothing from ${app} is here`, async (world: World) => {
    const { came, left } = await bringingOf(world).cameFrom(source);
    expect(came).not.toEqual([]);
    expect(left).toEqual([]);
  });
}
