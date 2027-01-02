/** The settings about my files, where there is no page. */
import { aSwitch } from "../../run/by-name.js";
import { Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

aSwitch(
  "Wait to convert videos while I am live",
  async (client) => ((await client.request("settings.get", { area: "media-import" })).value as { waitWhileLive: boolean }).waitWhileLive,
  (client, waitWhileLive) => client.request("settings.set", { area: "media-import", value: { waitWhileLive } }),
);
Given("this computer {can} convert files", (world: World, can: boolean) => {
  if (world.isRunning) throw new Error("ShowSteward has started already: say this first");
  world.converter.isThere = can;
});
