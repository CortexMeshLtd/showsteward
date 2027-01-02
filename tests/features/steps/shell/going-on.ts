/** What can be going on when I switch to another profile, or bring a file in: each stops, or has to end first. */
import { expect } from "vitest";
import type { ShowPart } from "../../../../packages/protocol/src/index.js";
import { actionStep } from "../../run/rules-world.js";
import { animationPlayed, animationWith, packed, packOf } from "../../run/packs.js";
import { PEOPLE } from "../../run/people.js";
import { Given, Then, When } from "../../run/steps.js";
import { isAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { haveGiveaway } from "../shared/giveaways.js";
import { changeShow, hasStarted, haveShow, pickShow, runs } from "../shared/my-show.js";

const TWO = [PEOPLE.Kettle_Kat!, PEOPLE.Rookwood!];
const haveCoins = async (world: World, each: number): Promise<void> => {
  await world.puts((client) => client.request("points.save", { on: true }));
  for (const { id, login, name } of TWO)
    await world.puts((client) => client.request("points.change", { currency: "coins", who: { id, login, name }, how: "set", amount: each }));
};

Given("the running order {string} is running", async (world: World, name: string) => {
  await haveShow(world, name);
  const part: ShowPart = { id: "pt-gaming", name: "Gaming", minutes: null, movesOn: false, things: [] };
  await changeShow(world, (show) => ({ ...show, parts: [part] }), name);
  await pickShow(world, name);
  await world.puts((client) => client.request("shows.start", { from: "dashboard" }));
  await hasStarted(world);
  // The check before it finds that OBS isn't there.
  const anyway = (await isAsked(world)).map(({ answers }) => answers["Start anyway"]).find(Boolean);
  if (anyway) await world.puts(anyway);
  await hasStarted(world);
  expect((await runs(world)).show.name).toBe(name);
});

const giveaways = async (world: World) => (await world.client()).request("giveaways.get", {});
async function starts(world: World, name: string): Promise<void> {
  const { id } = await haveGiveaway(world, name);
  await world.puts((client) => client.request("giveaways.run", { id }));
  expect((await giveaways(world)).now).toMatchObject({ name, phase: "open" });
}
When("the giveaway {string} starts", starts);
Then("the giveaway {string} is running", async (world: World, name: string) => expect((await giveaways(world)).now).toMatchObject({ name, phase: "open" }));
Given("2 people paid {int} Coins each to enter the giveaway {string}", async (world: World, price: number, name: string) => {
  await haveCoins(world, 100);
  const { id } = await haveGiveaway(world, name, [{ what: "Entering costs Coins", is: String(price) }]);
  await world.puts((client) => client.request("giveaways.run", { id }));
  const { saved } = await giveaways(world);
  const { command } = saved.find((one) => one.id === id)!.enter;
  for (const who of TWO) await world.says(who, `!${command.word.replace(/^!/, "")}`);
  await world.time.settle();
  expect((await giveaways(world)).now).toMatchObject({ name, phase: "open", count: 2 });
});

const heist = async (world: World) => (await (await world.client()).request("games.get", {})).heist;
Given("a heist is on, with bets", async (world: World) => {
  await haveCoins(world, 500);
  // Nobody can play while I am off.
  if (!(await world.isLive())) await world.goLive();
  const { settings } = await (await world.client()).request("games.get", {});
  await world.puts((client) => client.request("games.save", { settings: { ...settings, heist: { ...settings.heist, on: true } } }));
  for (const who of TWO) await world.says(who, "!heist 100");
  await world.time.settle();
  expect(await heist(world)).toMatchObject({ phase: "gathering", crew: 2 });
});
Then("a heist is on, with bets", async (world: World) => expect(await heist(world)).toMatchObject({ phase: "gathering", crew: 2 }));

Given("a backup is being made", async (world: World) => {
  const disk = await world.disk();
  const folder = await disk.folder("D:\\My backups");
  await world.puts((client) => client.request("backups.setFolder", { path: folder }));
  const { is } = disk.waitsAt(/\.showsteward-backup$/);
  await world.puts((client) => client.request("backups.runNow", {}));
  await world.time.during(is);
  world.after(() => Promise.resolve(disk.goesOn()));
});

Given("a command pack is still being added", async (world: World) => {
  const inIt = animationWith("party", ["party.mp3"]);
  const steps = [...inIt.animations.map(({ id }) => animationPlayed(id)), actionStep("chat.command-reply", { text: "Party!" })];
  const disk = await world.disk();
  const path = await disk.write("D:\\Downloads\\Party.showsteward-commands", await packOf([packed("!party", steps)], {}, inIt));
  const client = await world.client();
  const pack = await world.time.during(client.request("commandPacks.inspect", { path }));
  if (!pack.ok) throw new Error(pack.reason);
  // Its sound is about to be put among my files, as the converter made it.
  const { is } = disk.waitsAt(/\.ogg$/);
  client.request("commandPacks.apply", { importId: pack.importId }).catch(() => undefined);
  await world.time.during(is);
  world.after(() => Promise.resolve(disk.goesOn()));
});

Given("I have {int} music folders", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await world.music.have([{ title: `Song ${i}`, folder: `D:\\Music\\Folder ${i}` }]);
});
Then("I have {int} music folders", async (world: World, count: number) => {
  await world.time.settle();
  const { value } = await (await world.client()).request("settings.get", { area: "music-library" });
  expect((value as { sources: { name: string; provider: string }[] }).sources.filter(({ provider }) => provider === "local")).toHaveLength(count);
});
