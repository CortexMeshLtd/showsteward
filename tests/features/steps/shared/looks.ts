/** How all of ShowSteward's windows look: the Appearance page's settings. */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { APP_LANGUAGE_NAMES, APPEARANCE_WORDS, readAppearance, type Appearance } from "../../../../packages/protocol/src/index.js";
import { aSwitch, setting } from "../../run/by-name.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const now = async (world: World): Promise<Appearance> => readAppearance((await (await world.client()).request("settings.get", { area: "appearance" })).value);
const change = async (world: World, to: Partial<Appearance>): Promise<unknown> =>
  (await world.client()).request("settings.set", { area: "appearance", value: { ...(await now(world)), ...to } });

setting("Text size", {
  get: async (world) => `${(await now(world)).textPercent}%`,
  set: (world, to) => change(world, { textPercent: Number.parseInt(to) }),
});
setting("Theme", {
  get: async (world) => APPEARANCE_WORDS.theme[(await now(world)).theme],
  set: (world, to) => {
    const found = Object.entries(APPEARANCE_WORDS.theme).find(([, words]) => words === to);
    if (!found) throw new Error(`The theme is ${Object.values(APPEARANCE_WORDS.theme).join(", ")}, and never "${to}"`);
    return change(world, { theme: found[0] as Appearance["theme"] });
  },
});
/** Those that are one of a few, by the words on the page. */
const oneOf = <K extends "density" | "chatText" | "accent" | "reduceMotion">(name: string, key: K): void => {
  const words = APPEARANCE_WORDS[key] as Record<string, string>;
  setting(name, {
    get: async (world) => words[(await now(world))[key]]!,
    set: (world, to) => {
      const found = Object.keys(words).find((one) => words[one] === to);
      if (!found) throw new Error(`"${name}" is ${Object.values(words).join(", ")}, and never "${to}"`);
      return change(world, { [key]: found });
    },
  });
};
/** Another version of ShowSteward has kept these: its own file has them, and each copy it made of that. */
async function fromAnotherVersion(world: World, theirs: Record<string, unknown>): Promise<void> {
  await world.core();
  await world.closeShowSteward();
  await world.rewrite("appearance", (kept) => ({ ...kept, ...theirs }));
  const copies = path.join(await world.dir(), "data", "settings", "backups");
  for (const name of (await readdir(copies)).filter((one) => one.startsWith("appearance."))) {
    const file = path.join(copies, name);
    const kept = JSON.parse(await readFile(file, "utf8")) as { data: object };
    await writeFile(file, JSON.stringify({ ...kept, data: { ...kept.data, ...theirs } }));
  }
  await world.startShowSteward();
}
Given("my accent colour can't be read", (world: World) => fromAnotherVersion(world, { accent: "mauve" }));
oneOf("Density", "density");
oneOf("Chat text size", "chatText");
oneOf("Accent colour", "accent");
oneOf("Reduce motion", "reduceMotion");
aSwitch(
  "Show colour names with status dots",
  async (client) => readAppearance((await client.request("settings.get", { area: "appearance" })).value).dotNames,
  async (client, on) => {
    const { value } = await client.request("settings.get", { area: "appearance" });
    return client.request("settings.set", { area: "appearance", value: { ...readAppearance(value), dotNames: on } });
  },
);

// ------------------------------------------------------------ the General page's

/** One of the words of a setting that is kept with others in an area. */
const kept = (name: string, area: string, key: string, words: Record<string, string>): void =>
  setting(name, {
    get: async (world) => {
      const { value } = await (await world.client()).request("settings.get", { area });
      return words[(value as Record<string, string>)[key]!]!;
    },
    set: async (world, to) => {
      const client = await world.client();
      const { value } = await client.request("settings.get", { area });
      const found = Object.keys(words).find((one) => words[one] === to);
      if (!found) throw new Error(`"${name}" is ${Object.values(words).join(", ")}, and never "${to}"`);
      return client.request("settings.set", { area, value: { ...(value as object), [key]: found } });
    },
  });
kept("Language", "app", "language", APP_LANGUAGE_NAMES);
kept("Clock", "app", "clock", { "24h": "24-hour", "12h": "12-hour" });

// ------------------------------------------------------------ on my screen

const Page = at("screen");
type Look = "dark" | "light";
Page.Given("Windows is set to {string}", (world: World, look: Look) => world.windows.windowsIsSetTo({ colorScheme: look }));
Page.When("Windows changes to {string}", (world: World, look: Look) => world.windows.windowsIsSetTo({ colorScheme: look }));
Page.Given("the animations of Windows are {string}", (world: World, is: string) =>
  world.windows.windowsIsSetTo({ reducedMotion: is === "on" ? "no-preference" : "reduce" }),
);
Page.Then("{window} is {string}", async (world: World, name: "dashboard" | "studio", look: Look) => expect(await world.windows.at(name)!.looks()).toBe(look));

at("screen").Then("beside the dots of the list {string} it says:", async (world: World, name: string, { rows }: Under) => {
  const list = await world.windows.front().listCalled(name);
  for (const { what = "", says } of rows) expect({ what, says: await world.windows.front().besideDot(list, what) }).toEqual({ what, says });
});
