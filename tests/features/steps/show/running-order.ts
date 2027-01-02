/** My running orders: which there are, what they begin with, and copies of them. */
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { backupName, formatStamp } from "../../../../packages/core/src/settings/backups.js";
import type { Show } from "../../../../packages/protocol/src/index.js";
import { at, Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { changeShow, getsTo, haveShow, isLeft, myShow, pickShow, showCalled, thing, withPart } from "../shared/my-show.js";

const Core = at("core");

const CHAT = "Chat";
const all = async (world: World): Promise<Show[]> => (await (await world.client()).request("shows.get", {})).shows.map(({ show }) => show);
/** What its part Chat says in chat. */
const chatSays = (show: Show): string =>
  (show.parts.find(({ name }) => name === CHAT)?.things ?? [])
    .flatMap(({ action }) => (action.type === "action" && action.action === "chat.send" ? [String(action.params.text)] : []))
    .join(", ");

/** The first of them is the one the dashboard starts, until I pick another. */
Given("I have these shows:", async (world: World, { rows }: Under) => {
  for (const { name = "", ...row } of rows) {
    await haveShow(world, name);
    const says = row["its part Chat says"];
    // With one part all the same, so that it can be started: an empty one can't.
    const things = says === undefined ? [] : [await thing(world, "Send a message in chat", says)];
    await changeShow(
      world,
      (show) => ({ ...show, parts: [{ id: `pt-${name.toLowerCase().replace(/\W/g, "")}`, name: CHAT, minutes: null, movesOn: false, things }] }),
      name,
    );
    expect(world.answered).toEqual([]);
  }
  await pickShow(world, rows[0]!.name!);
});
Then("my shows are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const now = (await all(world)).map((show) => ({ name: show.name, "its part Chat says": chatSays(show) }));
  expect(now.map((one) => Object.fromEntries(Object.keys(rows[0]!).map((key) => [key, one[key as keyof typeof one]])))).toEqual(rows);
});
Given("my show {string} has no parts yet", (world: World, name: string) => changeShow(world, (show) => ({ ...show, parts: [] }), name));
Core.Then("my show {string} has no parts", async (world: World, name: string) => {
  await world.time.settle();
  expect((await showCalled(world, name)).show.parts).toEqual([]);
});
/** Of the show I made last, which is the one that is picked. */
/** It makes one an hour at the most: this is the hour's. */
Given("ShowSteward has just made its copy of my running orders", async (world: World) => {
  await world.time.settle();
  const settings = path.join(await world.dir(), "data", "settings");
  const name = backupName("shows", formatStamp(new Date(world.time.now())), "rolling");
  await mkdir(path.join(settings, "backups"), { recursive: true });
  await copyFile(path.join(settings, "shows.json"), path.join(settings, "backups", name));
});
Given("the show has gone through its parts to {string}", async (world: World, name: string) => {
  for (const part of (await myShow(world)).show.parts) {
    await getsTo(world, part.name);
    if (part.name === name) return;
  }
  throw new Error(`My show has no part "${name}"`);
});
Then("the part {string} does nothing yet", async (world: World, name: string) => {
  await world.time.settle();
  const { show } = await myShow(world);
  expect(show.parts.filter((part) => part.name === name).map(({ things }) => things)).toEqual([[]]);
});

Core.When("I make a copy of the show {string}", async (world: World, name: string) => {
  const { show } = await showCalled(world, name);
  await world.does(async (client) => {
    const made = await client.request("shows.create", { copyOf: show.id });
    isLeft(world, made);
    return made;
  });
});
Core.When("I rename the part {string} to {string} in the show {string}", (world: World, name: string, to: string, show: string) =>
  changeShow(world, (it) => withPart(it, name, (part) => ({ ...part, name: to })), show),
);
