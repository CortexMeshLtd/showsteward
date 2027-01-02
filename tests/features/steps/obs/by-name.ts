/** The settings and buttons about OBS, by the words on them (run/by-name.ts). */
import { aSwitch, button, buttonWhile } from "../../run/by-name.js";
import { repairScenes } from "../../../../apps/desktop/src/renderer/setup/obs-words.js";
import type { World } from "../../run/world.js";
import { vod } from "../shared/money-and-music.js";

const status = async (world: World) => (await (await world.client()).request("obs.getState", {})).status;

aSwitch(
  "Connect when ShowSteward starts",
  async (client) => (await client.request("obs.getState", {})).status !== "off",
  (client, enabled) => client.request("obs.configure", { enabled }),
);
// On the OBS page: what it asks for depends on how the connection is.
button("Reconnect", async (world) => {
  const client = await world.client();
  const now = await status(world);
  if (now === "connected") return client.request("obs.configure", {});
  return now === "off" ? client.request("obs.configure", { enabled: true }) : client.request("obs.retry", {});
});
button("Try now", async (world) => (await world.client()).request("obs.retry", {}));
button("Check again", async (world) => {
  const client = await world.client();
  if ((await status(world)) !== "connected") return client.request("obs.retry", {});
  await client.request("obs.checkSources", {});
  return client.request("music.checkSource", {});
});

for (const words of ["Close OBS and we will switch it on", "Switch it on and open OBS", "Close OBS and open it again"])
  button(words, async (world) => (await world.client()).request("obs.turnOnServer", {}));
buttonWhile(
  "Stop",
  async (world) => !["idle", "done", "failed"].includes((await (await world.client()).request("obs.getServerSwitch", {})).stage),
  async (world) => (await world.client()).request("obs.cancelServerSwitch", {}),
);
button("Restart OBS", async (world) => (await world.client()).request("obs.restart", {}));

// ------------------------------------------------------------ the music in OBS

/** Where a part says so by itself, the same words are its own. */
const here = (world: World): Promise<boolean> => Promise.resolve(world.part === "obs");
button("Remove from OBS", (world) => {
  world.question = {
    asks: "Remove this source from OBS?",
    answers: { Remove: async () => (await world.client()).request("music.removeSource", {}) },
  };
  return Promise.resolve();
});
button("Put it back in OBS", async (world) => (await world.client()).request("music.repairSource", { scenes: "before" }));
/** In setup: the overlay's sources and the music's. The page reads what is there as it opens. */
button("Repair the sources", async (world) => {
  const client = await world.client();
  const check = await client.request("obs.checkSources", {});
  const { overlay, music } = repairScenes(check, await client.request("music.getRouting", {}));
  await client.request("obs.ensureSources", { scenes: overlay.map((sceneName) => ({ sceneName })) });
  return client.request("music.repairSource", { scenes: music });
});
/** Its answer comes once it has been heard: nobody waits for that to look. */
buttonWhile("Test", here, async (world) => {
  void (await world.client()).request("music.testTone", { output: "stream", seconds: 5 }).catch(() => undefined);
  await world.moment();
});

for (const words of ["Switch it on", "Keep music off Track 2"]) button(words, (world) => vod(world, true));
button("Put it in VODs", async (world) => {
  const client = await world.client();
  const { vod: now } = await client.request("music.getRouting", {});
  const [source, ...more] = now?.others ?? [];
  if (!source || more.length > 0) throw new Error(`"Put it in VODs" is on ${now?.others.map(({ name }) => name).join(" · ") || "nothing"}: say which`);
  return client.request("music.putInVods", { source: source.uuid });
});
