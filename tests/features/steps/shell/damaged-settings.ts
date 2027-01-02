/** A file of my settings that can't be read when ShowSteward starts, and the page that comes before anything else then. */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { backupName, formatStamp } from "../../../../packages/core/src/settings/backups.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { at, Given, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { placeOpens } from "../shared/studio-page.js";

const Core = at("core");
const Page = at("screen");
const here = (world: World) => world.windows.front();
/** The alerts, commands and rules: what these stories are about. */
const FILE = "rules.json";
const settings = async (world: World): Promise<string> => path.join(await world.dir(), "data", "settings");

/** The one backup there is of them, as they are now. */
async function onlyBackup(world: World, time: number): Promise<void> {
  await world.core();
  await world.closeShowSteward();
  const folder = path.join(await settings(world), "backups");
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, backupName("rules", formatStamp(new Date(time)), "rolling")), await readFile(path.join(await settings(world), FILE)));
}
Given("the last good backup is from {string}", (world: World, when: string) => {
  const time = Date.parse(when.replace(" at ", " "));
  if (Number.isNaN(time)) throw new Error(`"${when}" is no day and time`);
  return onlyBackup(world, time);
});
Core.Given("the follow alert says {string} in the last good backup", async (world: World, words: string) => {
  await world.puts((client) => client.request("alerts.save", { alert: { id: STARTER_ALERT_IDS.follow, mainLine: words } }));
  // Viewers have had the overlay since before it all: nothing puts it in OBS while the choice is still to be made.
  await world.overlay.ready();
  await onlyBackup(world, world.time.now() - 60 * 60_000);
});
Given("I have no backups", async (world: World) => {
  // Before it closes, for a story about what viewers see: they see it in OBS.
  if (!world.windows.isOpen() && world.story.some((said) => said.startsWith("viewers see"))) await world.overlay.ready();
  else await world.core();
  await world.closeShowSteward();
  await rm(path.join(await settings(world), "backups"), { recursive: true, force: true });
});
Given("the file {string} is damaged", async (world: World, file: string) => {
  expect(file).toBe(FILE);
  if (world.isRunning) await world.closeShowSteward();
  await world.damageKept(file);
});
Then("the damaged file is still in my settings folder", async (world: World) => {
  const kept = (await readdir(await settings(world))).filter((name) => name.startsWith("rules.corrupt-"));
  expect(kept).toHaveLength(1);
  expect(await readFile(path.join(await settings(world), kept[0]!), "utf8")).toBe('{ "schemaVersion": 1, "da');
});
placeOpens("the folder with the damaged file and the backups", async (world) => {
  const folder = await settings(world);
  expect(world.windows.computer.opened).toEqual([folder]);
  const names = await readdir(folder);
  expect(names).toContain("backups");
  expect(names.filter((name) => name.startsWith("rules.corrupt-"))).toHaveLength(1);
});

/** Where there is no page: what is chosen there, until Continue. */
const chosen = new WeakMap<World, "keep" | "fresh">();
const CHOICES: Record<string, "keep" | "fresh"> = { "Restore the last good backup": "keep", "Start fresh": "fresh" };
Core.When("I choose {string} and continue", async (world: World, name: string) => {
  const choice = CHOICES[name];
  if (!choice) throw new Error(`There is no "${name}" to carry on with. There are: ${Object.keys(CHOICES).join(" · ")}`);
  chosen.set(world, choice);
  await world.does((client) => client.request("settings.startupChoice", { choice }));
});

// ------------------------------------------------------------ the page

Page.Then("the dashboard has its panels", async (world: World) => {
  await world.moment();
  await here(world).hasNo("Your settings are safe: we kept a copy");
  expect(world.windows.at("dashboard")).toBe(here(world));
  expect(await here(world).offers("Edit layout")).toBe(true);
});
