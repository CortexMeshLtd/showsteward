/** Another computer than mine, with a ShowSteward that has nothing of this one's: my other PC, or a friend's. */
import path from "node:path";
import { createMemorySecretStore } from "../../../../packages/core/src/secrets/index.js";
import type { World } from "../../run/world.js";

/** The story goes on there. Nobody has signed in, on Twitch or anywhere else. */
export async function goesToAnotherPc(world: World): Promise<void> {
  await world.closeShowSteward();
  Object.assign(world.options, { dataRoot: path.join(await world.dir(), "another PC"), secrets: createMemorySecretStore() });
  world.onTwitch.isIn = false;
  await world.startShowSteward();
}
