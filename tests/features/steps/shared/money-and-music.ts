/** Settings of donations and music that the stories of other parts change as well, by the words on them (run/by-name.ts). */
import { currencyChoices } from "../../../../apps/desktop/src/renderer/donations/donations-format.js";
import type { MusicSettingsView } from "../../../../packages/protocol/src/index.js";
import { aSwitch, setting } from "../../run/by-name.js";
import type { Client, World } from "../../run/world.js";

export const keyOf = <K extends string>(labels: Record<K, string>, words: string): K => {
  const found = (Object.keys(labels) as K[]).find((key) => labels[key] === words);
  if (found === undefined) throw new Error(`There is no "${words}". There are: ${Object.values(labels).join(" · ")}`);
  return found;
};
const CURRENCIES = Object.fromEntries(currencyChoices("GBP").map(({ value, label }) => [value, label]));
setting("Your currency", {
  get: async (world) => CURRENCIES[(await (await world.client()).request("donations.get", {})).currency]!,
  set: async (world, to) => (await world.client()).request("donations.setCurrency", { currency: keyOf(CURRENCIES, to) }),
});

export const settings = (client: Client): Promise<MusicSettingsView> => client.request("music.getSettings", {});
type Switches = { [Key in keyof MusicSettingsView]: MusicSettingsView[Key] extends boolean ? Key : never }[keyof MusicSettingsView];
export const kept = (words: string, key: Switches): void =>
  aSwitch(
    words,
    async (client) => (await settings(client))[key],
    (client, on) => client.request("music.setSettings", { [key]: on }),
  );
export const number = (said: string): number => {
  const found = /^-?[\d.]+/.exec(said);
  if (!found) throw new Error(`"${said}" has no number in it`);
  return Number(found[0]);
};
kept("Lower music during alerts", "duck");
setting("Lower it by", {
  get: async (world) => `${Math.round((await settings(await world.client())).duckBy * 100)}%`,
  set: async (world, to) => (await world.client()).request("music.setSettings", { duckBy: number(to) / 100 }),
});

export const vod = async (world: World, on: boolean): Promise<unknown> => {
  await world.music.ready();
  return (await world.client()).request("music.excludeFromVods", { on });
};
setting("Exclude music from VODs", {
  get: async (world) => {
    // Whoever has it on or off has music in OBS.
    await world.music.ready();
    return (await (await world.client()).request("music.getRouting", {})).vod?.on ? "on" : "off";
  },
  set: (world, to) => vod(world, to === "on"),
});
