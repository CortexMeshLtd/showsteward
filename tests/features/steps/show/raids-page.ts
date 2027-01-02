/** The raid drawer and the Raid button in the Chat panel. */
import { expect } from "vitest";
import type { RaidSent } from "../../../../packages/protocol/src/index.js";
import { ME } from "../../run/people.js";
import type { Screen } from "../../run/screen.js";
import { at, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
const DAY = 24 * 3_600_000;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Thursday 22:41": the last there was. */
function lastTime(world: World, said: string): number {
  const [, day = "", hours, minutes] = /^(\w+) (\d\d):(\d\d)$/.exec(said) ?? [];
  if (!DAYS.includes(day)) throw new Error(`"${said}" is no day and time of a raid`);
  const it = new Date(world.time.now());
  it.setHours(Number(hours), Number(minutes), 0, 0);
  while (DAYS[it.getDay()] !== day || it.getTime() >= world.time.now()) it.setTime(it.getTime() - DAY);
  return it.getTime();
}
const ended = (said: string): Pick<RaidSent, "outcome" | "viewers"> => {
  const [, viewers] = /^(\d+) viewers$/.exec(said) ?? [];
  if (viewers) return { outcome: "sent", viewers: Number(viewers) };
  if (said === "cancelled") return { outcome: "cancelled", viewers: null };
  if (said === "no word from Twitch") return { outcome: "unknown", viewers: null };
  throw new Error(`Say how a raid ended with "${said}", in steps/show/raids-page.ts`);
};
/** Kept from before the story, the newest first. */
Given("I sent these raids:", async (world: World, { rows }: Under) => {
  const history = rows.map((row, i) => {
    const { id, login, name } = world.raids.channel(row.channel!).who;
    return {
      id: `raid-${i}`,
      channel: ME.id,
      to: { id, login, name },
      at: lastTime(world, row.when!),
      game: row.category ?? "",
      ...ended(row["how it ended"]!),
    };
  });
  await world.keepInstead("raids", (kept) => ({ favourites: [], pending: null, ...kept, history }));
  expect((await (await world.client()).request("raids.get", {})).history).toHaveLength(rows.length);
});
Given("my assistant started a raid on {string}", async (world: World, name: string) => {
  await world.goLive();
  await world.assistant.isConnected();
  const { id } = await world.assistant.mine();
  await world.puts((client) => client.request("assistants.update", { id, askFirst: false }));
  await world.assistant.asks(`Raid ${name}`);
  await world.time.settle();
  expect((await (await world.client()).request("raids.get", {})).raid?.to.name).toBe(name);
});
Then("I can't press {string} on {string}, as {string}", async (world: World, name: string, on: string, why: string) => {
  const row = await here(world).thingWith(on, name);
  expect(await here(world).canPress(name, row)).toBe(false);
  expect(await here(world).whyNot(name, row)).toContain(why);
});
Then("{string} is pink", async (world: World, name: string) => expect(await here(world).isPink(name)).toBe(true));
Then("nothing opens in my browser", async (world: World) => {
  await world.moment();
  expect(world.windows.computer.opened).toEqual([]);
});
/** Twitch tells nobody that a raid was started there: ShowSteward hears of it once it has gone. */
When('I type "\\/raid Rowan" in Twitch\'s own chat', (world: World) => void world.raids.channel("Rowan"));
