/** Backups of the whole set-up: one that another ShowSteward made, and bringing it back here. */
import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { createMemorySecretStore } from "../../../../packages/core/src/secrets/index.js";
import { When } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { Client, World } from "../../run/world.js";

/** Each by its name, and the music folders that are in it. */
export const inBackup = new WeakMap<World, Map<string, string[]>>();
/** Those made here. The others are another computer's. */
const ofMine = new WeakMap<World, Set<string>>();
const placeOfBackups = async (world: World): Promise<string> => {
  const place = path.join(await world.dir(), "backups");
  await mkdir(place, { recursive: true });
  return place;
};
/** All there is now goes into one. */
export async function backsUp(world: World, client: Client): Promise<void> {
  const place = await placeOfBackups(world);
  await client.request("backups.setFolder", { path: place });
  await world.does((core) => core.request("backups.runNow", {}));
  expect(world.answered).toEqual([]);
  // Until it is whole it is there as a ".partial".
  await world.time.sees(async () => expect((await readdir(place)).filter((file) => !file.endsWith(".partial"))).toHaveLength(1));
}
/** The other computer has a ShowSteward of its own, with these folders in it and whatever `also` does there, which makes the backup. */
export async function makeBackup(world: World, name: string, folders: string[], also?: (client: Client) => Promise<unknown>): Promise<void> {
  if (world.isRunning) await world.closeShowSteward();
  const own = { ...world.options };
  Object.assign(world.options, { dataRoot: path.join(await world.dir(), name), secrets: createMemorySecretStore() });
  const client = await world.client();
  for (const folder of folders) expect(await client.request("musicLibrary.addFolder", { path: folder })).toMatchObject({ ok: true });
  await also?.(client);
  await backsUp(world, client);
  await world.closeShowSteward();
  for (const key of ["dataRoot", "secrets"] as const) delete world.options[key];
  Object.assign(world.options, own);
}
/** Whether it is one of the whole set-up, and not of my settings alone (the shell's "Restore from a backup"). */
export const isWhole = (world: World, name: string): boolean => ofMine.get(world)?.has(name) === true;
export async function restoreBackup(world: World): Promise<void> {
  // This one is the only ShowSteward from here on.
  const client = await world.client();
  await client.request("backups.setFolder", { path: await placeOfBackups(world) });
  const [name = ""] = await readdir(await placeOfBackups(world));
  const { token, problem } = await client.request("backups.inspect", { name });
  expect(problem).toBeNull();
  (await world.disk()).under.asked.length = 0;
  await world.does((core) => core.request("backups.restore", { token, fromSetup: false }));
  expect(world.answered).toEqual([]);
  await world.closeShowSteward();
  await world.startShowSteward();
}
alsoTold(async (world) => (await (await world.client()).request("backups.getAfterRestore", {})).restore?.look ?? []);
When("I restore the backup {string}", async (world: World, name: string) => {
  if (!ofMine.get(world)?.has(name)) await makeBackup(world, name, inBackup.get(world)?.get(name) ?? []);
  await restoreBackup(world);
});
/** Of this ShowSteward, as it is now. */
When("I make/made the backup {string}", async (world: World, name: string) => {
  await backsUp(world, await world.client());
  ofMine.set(world, new Set([...(ofMine.get(world) ?? []), name]));
});
