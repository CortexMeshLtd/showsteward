/** What my assistant does with my themes, my animations and my rules, and all that it may read. The rest: steps/shared/assistants.ts. */
import { expect } from "vitest";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import {
  assistantTool,
  ASSISTANT_TOOLS,
  OVERLAY_THEMES,
  SETUP_PARTS,
  type AssistantToolName,
  type OwnThemeParts,
} from "../../../../packages/protocol/src/index.js";
import { asksTo } from "../../run/assistant-asks.js";
import { Given, Then, When } from "../../run/steps.js";
import { aPngOf, onMyDisk } from "../../run/theme-files.js";
import { setIn, settingOf } from "../../run/theme-looks.js";
import type { World } from "../../run/world.js";
import { only } from "../shared/assistant-asks.js";
import { animationCalled } from "../shared/rewards.js";
import { alsoInATheme, haveTheme } from "../shared/my-themes.js";
import { themeCalled } from "../shared/themes.js";

const animations = async (world: World) => (await (await world.client()).request("animations.list", {})).animations;
const themes = async (world: World) => (await (await world.client()).request("overlayThemes.list", {})).themes;
const files = async (world: World): Promise<string[]> => (await (await world.client()).request("assets.list", {})).assets.map(({ name }) => name);
const isOnStream = async (world: World, theme: string): Promise<boolean> => (await (await world.client()).request("overlayTheme.get", {})).theme === theme;

// ------------------------------------------------------------ themes

/** What a theme that somebody else made for me has: what is of its own in it, and whether viewers see it. */
alsoInATheme({
  set: () => Promise.resolve(false),
  get: async (world, { id, picture, font }, what) => {
    if (what === "Pictures and fonts") return [picture, font].flatMap((one) => (one ? [one.name] : [])).join(", ") || "none";
    return what === "On stream" ? ((await isOnStream(world, id)) ? "yes" : "no") : undefined;
  },
});

/** "lava.png, it drew": it puts it in Your files first, as it has to. */
async function drawn(world: World, said: string): Promise<string> {
  const [, name] = /^(.+), it drew$/.exec(said) ?? [];
  if (!name) throw new Error(`A picture of an assistant's is "lava.png, it drew", and never "${said}"`);
  await world.assistant.calls({ tool: "add_assets", args: { files: [{ name, data: aPngOf(name).toString("base64") }] } });
  const { files } = world.assistant.gets() as { files: { id?: string; reason?: string }[] };
  const [file] = files;
  if (!file?.id) throw new Error(`"${name}" wasn't added: ${file?.reason}`);
  return file.id;
}
asksTo(/^Create the overlay theme "(.+)"$/, "create_overlay_theme", async (world, rows, name) => {
  const { Accent: accent, Picture: picture } = only(rows, "Accent", "Picture");
  return {
    args: { name, ...(accent ? { parts: { all: { accent } } } : {}), ...(picture ? { picture: await drawn(world, picture) } : {}) },
    isDone: async () => (await themes(world)).some((theme) => theme.name === name),
  };
});
/** As the rows say; without any, every border at 9 px. */
asksTo(/^Change the borders of the theme "(.+)"$/, "change_overlay_theme", async (world, rows, name) => {
  const theme = await themeCalled(world, name);
  let parts = {} as OwnThemeParts;
  for (const { what = "", is = "" } of rows) {
    const setting = settingOf(what);
    if (setting?.name !== "border") throw new Error(`"${what}" is no border: "Alert card's border" is`);
    parts = setIn(parts, setting.part, setting.name, is, "clean");
  }
  return { args: { theme, parts: rows.length > 0 ? parts : { all: { borderWidth: 9 } } } };
});
asksTo(/^Put the theme "(.+)" on stream$/, "set_overlay_theme", async (world, _rows, name) => {
  const theme = await themeCalled(world, name);
  return { args: { theme }, isDone: () => isOnStream(world, theme) };
});
asksTo(/^Add the font "(.+)" from my computer$/, "add_assets", async (world, _rows, name) => ({
  args: { files: [{ name, file: await onMyDisk(world, name) }] },
  isDone: async () => (await files(world)).includes(name),
}));
Then("I have the font {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(await files(world)).toContain(name);
});
for (const kind of ["font", "picture"])
  Then(`there is no ${kind} {string}`, async (world: World, name: string) => {
    await world.time.settle();
    expect(await files(world)).not.toContain(name);
  });
When("I undo everything my assistant did", async (world: World) => {
  // From the newest on, as the page has them.
  for (const { id, canUndo } of await world.assistant.activity())
    if (canUndo) await world.does((client) => client.request("assistants.undo", { activity: id }));
});

// ------------------------------------------------------------ animations

const copies = async (world: World, from: string, name: string) => ({
  args: { id: await animationCalled(world, from), name },
  isDone: async () => (await animations(world)).some((one) => one.name === name),
});
asksTo(/^Copy the animation "(.+)" as "(.+)"$/, "duplicate_animation", (world, _rows, from, name) => copies(world, from, name));
asksTo("Make an animation", "create_animation", async (world) => {
  const document = await (await world.client()).request("animations.get", { id: await animationCalled(world, "Text pop") });
  return {
    args: { document: { ...document, id: "made-by-my-assistant", name: "Made by my assistant" } },
    isDone: async () => (await animations(world)).some(({ id }) => id === "made-by-my-assistant"),
  };
});
asksTo(/^Play "(.+)" for raids in the theme "(.+)"$/, "use_animation_for", async (world, _rows, name, theme) => ({
  args: { animation: await animationCalled(world, name), rule: STARTER_ALERT_IDS.raid, theme: await themeCalled(world, theme) },
}));
Given("my assistant copied the animation {string} as {string}", async (world: World, from: string, name: string) => {
  await world.assistant.asks(`Copy the animation "${from}" as "${name}"`);
  expect(await world.assistant.isDone()).toBe(true);
});
Given(
  "my assistant copied the animation {string} as {string}, for raids in the theme {string}",
  async (world: World, from: string, name: string, theme: string) => {
    await world.assistant.asks(`Copy the animation "${from}" as "${name}"`);
    const { id: animation } = world.assistant.gets() as { id: string };
    await world.assistant.calls({ tool: "use_animation_for", args: { animation, rule: STARTER_ALERT_IDS.raid, theme: await themeCalled(world, theme) } });
    // It goes on stream, so I am asked first.
    const [asked] = await world.assistant.approvals();
    if (!asked) throw new Error("My assistant picked an animation for my stream, and I wasn't asked");
    await world.assistant.answer(asked, true);
    world.assistant.gets();
  },
);
When("the animation {string} is changed by my assistant", async (world: World, name: string) => {
  const id = await animationCalled(world, name);
  // It has to say which version it has read.
  await world.assistant.calls({ tool: "get_animation", args: { id } });
  const { updatedAt } = world.assistant.gets();
  await world.assistant.calls({ tool: "patch_animation", args: { id, changes: { html: "<p>my assistant's change</p>" }, updatedAt } });
  world.assistant.gets();
});
Then("my assistant gets every animation, mine and ShowSteward's, each with its folder", async (world: World) => {
  const { animations: got } = world.assistant.gets() as { animations: { name: string; folder: string; group: string }[] };
  const all = await animations(world);
  expect(got.map(({ name, folder }) => ({ name, folder }))).toEqual(all.map(({ name, folder }) => ({ name, folder })));
  // Of both, or the list would prove nothing.
  expect(new Set(all.map(({ builtIn }) => builtIn))).toEqual(new Set([true, false]));
  expect(new Set(all.map(({ folder }) => folder))).toEqual(new Set(["base", ...OVERLAY_THEMES.map(({ id }) => id)]));
});

// ------------------------------------------------------------ what it may not do by itself

asksTo("Build a scene in OBS", "build_in_obs", (world) => ({
  args: { scenes: [{ name: "Made by my assistant", sources: [{ kind: "colour", colour: "#203040" }] }] },
  isDone: () => world.obs.it.scenes.some(({ name }) => name === "Made by my assistant"),
}));
asksTo("Suggest HTML for the goal bar", "suggest_widget_look", async (world) => {
  const { id: theme } = await (await world.client()).request("overlayThemes.create", { name: "For my assistant", from: { kind: "scratch" } });
  return {
    args: { theme, place: "goal", html: "<b>{name}</b>", css: "" },
    isDone: async () => (await world.assistant.activity()).some(({ suggestion }) => suggestion !== undefined),
  };
});
const STARTS: Readonly<Record<string, string>> = { "somebody follows": "twitch.follow" };
asksTo(/^Add the rule "(.+)"$/, "save_rule", async (world, rows, name) => {
  const { When: starts = "", Do: does = "" } = only(rows, "When", "Do");
  const [, scene] = /^switch OBS to the scene "(.+)"$/.exec(does) ?? [];
  if (!STARTS[starts] || !scene) throw new Error(`Say what "${starts}" and "${does}" are in a rule, in steps/looks/assistants.ts`);
  await world.obs.hasScene(scene);
  return {
    args: {
      rule: {
        name,
        kind: "custom",
        triggers: [{ event: STARTS[starts] }],
        actions: { type: "action", action: "obs.switch-scene", params: { scene } },
      },
    },
    isDone: async () => (await world.rules.named(name)) !== null,
  };
});
Then("the rule {string} {is} there", async (world: World, name: string, is: boolean) => {
  await world.time.settle();
  expect((await world.rules.named(name)) !== null).toBe(is);
});

// ------------------------------------------------------------ what it never sees

const anAnimation = async (world: World) => (await animations(world)).slice(0, 1).map(({ id }) => ({ id }));
/** What it has to say of what it wants to read, where a tool takes more than nothing. */
const READS: Partial<Record<AssistantToolName, (world: World) => Promise<Record<string, unknown>[]> | Record<string, unknown>[]>> = {
  get_animation: anAnimation,
  check_animation: anAnimation,
  get_alert: async (world) => (await world.rules.all()).filter(({ kind }) => kind === "alert").map(({ id }) => ({ id })),
  get_rule: async (world) => (await world.rules.all()).map(({ id }) => ({ id })),
  get_overlay_layout: async (world) => (await (await world.client()).request("overlayLayouts.get", {})).layouts.map(({ id }) => ({ layout: id })),
  get_widget_look: async (world) => [{ theme: (await themes(world))[0]!.id, place: "goal" }],
  get_widget_look_format: () => [{ type: "goal" }],
  check_widget_look: () => [{ type: "goal", html: "<b>{name}</b>", css: "" }],
  list_obs_devices: () => ["webcam", "microphone", "screen", "window", "game"].map((kind) => ({ kind })),
  get_viewer: () => [{ user: "Kettle_Kat" }],
  get_setup: () => SETUP_PARTS.map((part) => ({ part })),
};
const read = new WeakMap<World, { tool: string; said: string }[]>();
When("my assistant reads everything it may", async (world: World) => {
  const all = [];
  // OBS has a password too, and more to read.
  await world.obs.hasScene("Live");
  await world.obs.opens();
  // One of ShowSteward's own has no HTML to read.
  await haveTheme(world, "My theme");
  for (const { name } of ASSISTANT_TOOLS.filter(({ readOnly }) => readOnly))
    for (const args of (await READS[name]?.(world)) ?? [{}]) {
      await world.assistant.calls({ tool: name, args });
      all.push({ tool: name, said: JSON.stringify([world.assistant.told(), world.assistant.gets()]) });
    }
  read.set(world, all);
});
Then("my assistant gets no sign-in, password or key", (world: World) => {
  const all = read.get(world);
  if (!all) throw new Error("My assistant has read nothing");
  // All that ShowSteward keeps in this computer's safe place, and every part of it that is long enough to be a secret.
  const kept = [...world.passwords.entries.values()].flatMap((one) => [one, ...one.split(/[^\w-]+/).filter((part) => part.length >= 16)]);
  expect(kept.length, "a sign-in is kept").toBeGreaterThan(0);
  for (const { tool, said } of all)
    for (const secret of kept) expect(said.includes(secret), `"${assistantTool(tool)!.title}" gives away "${secret.slice(0, 6)}…"`).toBe(false);
});
