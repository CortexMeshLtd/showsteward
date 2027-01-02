/** The settings on the Sounds page, by the words on them (run/by-name.ts). */
import { percentText, speedText } from "../../../../apps/desktop/src/renderer/read-aloud/read-aloud-format.js";
import type { ReadAloudSettings, SoundsSettings } from "../../../../packages/protocol/src/index.js";
import { aSwitch, button, setting } from "../../run/by-name.js";
import type { Client } from "../../run/world.js";

const settings = async (client: Client): Promise<SoundsSettings> => (await client.request("sounds.get", {})).settings;
const save = async (client: Client, changed: Partial<SoundsSettings>): Promise<unknown> =>
  client.request("sounds.saveSettings", { settings: { ...(await settings(client)), ...changed } });

for (const [words, key] of [
  ["Sounds on", "on"],
  ["Only while I'm live", "liveOnly"],
  ["Lower the music while a sound plays", "duckMusic"],
] as const)
  aSwitch(
    words,
    async (client) => (await settings(client))[key],
    (client, on) => save(client, { [key]: on }),
  );
aSwitch(
  "Show it for a new sound",
  async (client) => (await settings(client)).alert.on,
  async (client, on) => save(client, { alert: { ...(await settings(client)).alert, on } }),
);
for (const [words, key] of [
  ["Wait for a new sound", "waitSeconds"],
  ["Most sounds waiting at once", "queueMost"],
] as const)
  setting(words, {
    get: async (world) => String((await settings(await world.client()))[key]),
    set: async (world, to) => save(await world.client(), { [key]: Number(to) }),
  });
aSwitch(
  "A page listing your sounds",
  async (client) => (await client.request("sounds.get", {})).page.on,
  (client, on) => client.request("sounds.setPage", { on }),
);
setting("#sounds answers", {
  get: async (world) => (await settings(await world.client())).answer.text,
  set: async (world, text) => {
    const client = await world.client();
    return save(client, { answer: { ...(await settings(client)).answer, text } });
  },
});

const reading = async (client: Client): Promise<ReadAloudSettings> => (await client.request("readAloud.get", {})).settings;
for (const [words, key] of [
  ["Lower the music while reading", "duckMusic"],
  ["Leave out links", "leaveOutLinks"],
] as const)
  aSwitch(
    words,
    async (client) => (await reading(client))[key],
    (client, on) => client.request("readAloud.saveSettings", { settings: { [key]: on } }),
  );
/** As each is written on the page, and what it is a number of. */
const NUMBERS = {
  "Read aloud volume": { key: "volume", says: percentText, of: 100 },
  "Usual speed": { key: "usualSpeed", says: speedText, of: 1 },
  "Cut long messages at": { key: "cutAt", says: (count: number) => `${count} characters`, of: 1 },
  "Most waiting at once": { key: "maxWaiting", says: String, of: 1 },
} as const;
for (const [words, { key, says, of }] of Object.entries(NUMBERS))
  setting(words, {
    get: async (world) => says((await reading(await world.client()))[key]),
    set: async (world, to) => (await world.client()).request("readAloud.saveSettings", { settings: { [key]: Number.parseFloat(to) / of } }),
  });
button("A sound on …", async (world) => (await world.client()).request("sounds.test", {}));
