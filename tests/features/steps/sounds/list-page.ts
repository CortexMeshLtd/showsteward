/** The web page with my sounds, and the answer to #sounds. */
import { expect } from "vitest";
import { PAGE_TROUBLE } from "../../../../apps/desktop/src/renderer/sounds/sounds-format.js";
import type { Under } from "../../run/steps.js";
import { listed, lettersOn, listPageOf, searchBox, wordsOn } from "../../run/list-page.js";
import { personCalled, type Person } from "../../run/people.js";
import { at, Given, Then, When } from "../../run/steps.js";
import { alsoSays } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { makeBackup, restoreBackup } from "../shared/backups.js";
import { factsOf, newSound, saves, soundsOf } from "../shared/sounds.js";
import { msOf } from "../shared/words.js";

const Core = at("core");
const mine = (world: World): string => world.onTwitch.me.login;
const pageOf = async (world: World, channel: string): Promise<string> => {
  await world.time.settle();
  return (await listPageOf(world).opens(channel)).html;
};
/** "waits 1 min 30 s", in milliseconds. */
const waitOf = (said: string): number =>
  [...said.matchAll(/(\d+) (h|min|s)\b/g)].reduce(
    (all, [, count, of]) => all + Number(count) * { h: 3_600_000, min: 60_000, s: 1_000 }[of as "h" | "min" | "s"],
    0,
  );
async function hasOnIt(world: World, channel: string, rows: Under["rows"]): Promise<void> {
  const html = await pageOf(world, channel);
  const now = listed(html).map(({ sound, wait }) => ({ sound, wait: waitOf(wait) }));
  if (now.length === 0) throw new Error(`There are no sounds on it. It says: ${wordsOn(html)}`);
  expect(now).toEqual(rows.map(({ sound = "", wait = "" }) => ({ sound, wait: msOf(wait) })));
}
Then("the list page has:", (world: World, { rows }: Under) => hasOnIt(world, mine(world), rows));
Then("the list page of {string} has:", (world: World, name: string, { rows }: Under) => hasOnIt(world, personCalled(name).login, rows));
Then("the list page says {string}", async (world: World, words: string) => expect(wordsOn(await pageOf(world, mine(world)))).toContain(words));
Then("the list page of {string} says {string}", async (world: World, name: string, words: string) =>
  expect(wordsOn(await pageOf(world, personCalled(name).login))).toContain(words),
);
/** Nor is it anywhere in the page where it can't be seen. The page has to be there, or it would say nothing. */
Then("the list page doesn't say {string}", async (world: World, words: string) => {
  const html = await pageOf(world, mine(world));
  expect(listed(html)).not.toEqual([]);
  expect(
    new RegExp(`\\b${words}\\b`, "i").exec(html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>| aria-live="[^"]*"/g, ""))?.[0],
  ).toBeUndefined();
});
Then("the list page has my picture from Twitch", async (world: World) =>
  expect(await pageOf(world, mine(world))).toMatch(new RegExp(`<img src="https://static-cdn\\.jtvnw\\.net/jtv_user_pictures/${mine(world)}\\.png"`)),
);
Then("the list page has these sounds under {string}:", async (world: World, letter: string, { rows }: Under) =>
  expect(lettersOn(await pageOf(world, mine(world))).find((one) => one.letter === letter)?.sounds).toEqual(rows.map(({ sound }) => sound)),
);
Then("the list page's search box says {string}", async (world: World, words: string) => expect(searchBox(await pageOf(world, mine(world)))).toBe(words));

Given("{who} opened the list page", async (world: World, who: Person) => {
  await world.core();
  await world.time.settle();
  expect(listed(await listPageOf(world).opensAs(who.name, mine(world)))).not.toEqual([]);
});
Then("{who} sees the sounds {string} on the list page", async (world: World, who: Person, names: string) => {
  await world.time.settle();
  expect(
    listed(await listPageOf(world).opensAs(who.name, mine(world)))
      .map(({ sound }) => sound)
      .join(", "),
  ).toBe(names);
});

When("somebody signed in to Twitch as {string} tries to change my list page", (world: World, name: string) => listPageOf(world).isChangedBy(name, mine(world)));
Then("they are refused", (world: World) => expect(listPageOf(world).refusal).toBe(403));

Core.When("the relay doesn't answer", async (world: World) => {
  await world.core();
  await world.donations.goesAway("relay");
});

/** Made by a ShowSteward of mine that had the page on, somewhere the relay couldn't be reached. */
When("I put back a backup with only the sound {string}", async (world: World, name: string) => {
  const page = listPageOf(world);
  page.outOfReach = true;
  await makeBackup(world, name, [], async (client) => {
    await client.request("sounds.setPage", { on: true });
    await world.puts(async () => saves(client, await newSound(world, await factsOf(world, `${name.slice(1)}.mp3`), { name: name.slice(1) })));
  });
  await world.time.settle();
  page.outOfReach = false;
  await restoreBackup(world);
});

alsoSays(async (world, name) => {
  if (name !== "Sounds' Settings") return undefined;
  const { page } = await (await world.client()).request("sounds.get", {});
  return page.problem ? [PAGE_TROUBLE.title, page.problem, PAGE_TROUBLE.again] : [];
});

/** Each begins with another letter than the one before it, and they are as long as real ones. */
Given("I have {int} free sounds", async (world: World, count: number) => {
  const client = await world.client();
  const fresh = await newSound(world, await factsOf(world, "one.mp3"), {});
  for (let i = 0; i < count; i++) await world.puts(() => saves(client, { ...fresh, name: `${String.fromCharCode(97 + (i % 26))}-sound-${i + 1}` }));
});
/** What Twitch takes in one message. */
const LONGEST = 500;
Then('the answer names as many sounds as fit, and ends with "and … more"', async (world: World) => {
  const [{ text } = { text: "" }] = world.answersInChat();
  const names = (await soundsOf(world)).filter(({ sound }) => sound.on && sound.chat && !sound.price.on).map(({ sound }) => `#${sound.name}`);
  const left = Number(/ and (\d+) more$/.exec(text)?.[1]);
  const said = text.match(/#[\w-]+/g) ?? [];
  expect(said).toEqual(names.slice(0, said.length));
  expect(said.length + left).toBe(names.length);
  expect(text.length).toBeLessThanOrEqual(LONGEST);
  expect(`${text}, ${names[said.length]}`.length).toBeGreaterThan(LONGEST);
});
