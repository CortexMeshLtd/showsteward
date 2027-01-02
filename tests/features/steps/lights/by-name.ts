/** The buttons and boxes of the pages of my lights, and of the steps that send a request or run a program, by the words on them. */
import type { HaState, HueState } from "../../../../packages/protocol/src/index.js";
import { button, buttonWhile, setting } from "../../run/by-name.js";
import type { Client, World } from "../../run/world.js";
import { findsBridge, pairs } from "./finding.js";
import { argumentsAre, setsArguments, usesStep } from "./rule-steps.js";
import { isShown, leaves, nextTo, opensSignIn, trusts } from "./signing-in.js";

const hue = (world: World): Promise<HueState> => world.lights.hue();
const home = async (world: World): Promise<HaState> => (await world.client()).request("homeAssistant.get", {});
const isWrong = (health: string | null): boolean => health !== null && health !== "connected" && health !== "checking";

// ------------------------------------------------------------ my Hue Bridge

for (const words of ["Look again", "Find it again", "Pair again"]) button(words, findsBridge);
button("Next", (world) => pairs(world));
button("Stop looking", async (world) => (await world.client()).request("hue.cancelPair", {}));
// Under "The bridge didn't hear its button", and in the banner of a page that says what is wrong.
buttonWhile(
  "Try again",
  async (world) => world.part === "lights" && (await hue(world)).pairFailed !== null,
  (world) => pairs(world),
);
buttonWhile(
  "Try again",
  async (world) => world.part === "lights" && isWrong((await hue(world)).health),
  async (world) => (await world.client()).request("hue.refresh", {}),
);
buttonWhile(
  "Try again",
  async (world) => world.part === "lights" && isWrong((await home(world)).health),
  async (world) => (await world.client()).request("homeAssistant.refresh", {}),
);

/** What is chosen in "Room to flash" and "Light to flash": the first there is, until I choose. */
const chosen = new WeakMap<World, { box: string; name: string }>();
const flashes: Record<string, { all: (world: World) => Promise<{ name: string; try: (client: Client) => Promise<unknown> }[]> }> = {
  "Room to flash": {
    all: async (world) => {
      const { lists } = await hue(world);
      return (["room", "zone"] as const).flatMap((kind) =>
        (lists?.[`${kind}s`] ?? []).map(({ id, name }) => ({ name, try: (client: Client) => client.request("hue.try", { target: { kind, id, name } }) })),
      );
    },
  },
  "Light to flash": {
    all: async (world) =>
      ((await home(world)).lists?.lights ?? []).map(({ id, name }) => ({ name, try: (client) => client.request("homeAssistant.try", { light: id }) })),
  },
};
for (const [box, { all }] of Object.entries(flashes))
  setting(box, {
    get: (world) => {
      const now = chosen.get(world);
      return Promise.resolve(now?.box === box ? now.name : "nothing yet");
    },
    set: async (world, name) => {
      if (!(await all(world)).some((one) => one.name === name)) throw new Error(`"${box}" has: ${(await all(world)).map((one) => one.name).join(" · ")}`);
      chosen.set(world, { box, name });
    },
  });
button("Flash it", async (world) => {
  const now = chosen.get(world);
  if (!now) throw new Error("Say first what is to flash");
  return (await flashes[now.box]!.all(world)).find(({ name }) => name === now.name)!.try(await world.client());
});
button("Read the lists again", async (world) => {
  const client = await world.client();
  if ((await hue(world)).bridge) await client.request("hue.refresh", {});
  if ((await home(world)).auth) await client.request("homeAssistant.refresh", {});
});

// ------------------------------------------------------------ my Home Assistant

for (const words of ["Sign in with Home Assistant", "Sign in again", "Open the page again"]) button(words, opensSignIn);
button("Stop waiting", async (world) => (await world.client()).request("homeAssistant.cancelSignIn", {}));
button("Trust this certificate", trusts);
button("Don't trust it", (world) => {
  if (!isShown(world)) throw new Error("I am shown no certificate");
  return Promise.resolve(leaves(world));
});
button("Keep the one I have", (world) => Promise.resolve(leaves(world)));
button("Look at the certificate", async (world) => nextTo(world, await world.lights.myHomeAt()));

// ------------------------------------------------------------ in a step

button("Use this step", usesStep);
setting("Arguments", { get: argumentsAre, set: setsArguments });
