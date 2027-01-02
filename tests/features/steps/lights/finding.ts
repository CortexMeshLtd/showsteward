/** What is on my network at home, and looking for my Hue Bridge and my Home Assistant there (run/at-home.ts). */
import { expect } from "vitest";
import type { HueState } from "../../../../packages/protocol/src/index.js";
import { PRETEND_BRIDGES } from "../../../../packages/core/src/hue/test-certs.js";
import { whereIs } from "../../run/at-home.js";
import { portOf } from "../../run/lights-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { looksForHome, nextTo } from "./signing-in.js";

const Core = at("core");

// ------------------------------------------------------------ what is there

interface Row {
  name: string;
  address: string;
  version: string;
}
const bridgeAt = async (world: World, { name, address }: Row): Promise<string> => {
  const { lights } = world;
  // Each has a certificate and an id of its own: Upstairs is mine.
  const cert = name === "Upstairs" ? PRETEND_BRIDGES.upstairs : PRETEND_BRIDGES.other;
  const bridge = lights.bridges.get(name) ?? (await lights.aBridge({ name, cert }));
  lights.around.puts(address, portOf(bridge.address));
  lights.bridge ??= bridge;
  return bridge.id;
};
const THINGS: Record<string, (world: World, row: Row) => Promise<unknown>> = {
  "Hue Bridge": async (world, row) => {
    const id = await bridgeAt(world, row);
    const { around } = world.lights;
    const { address, name } = row;
    around.finder.push({ id, internalipaddress: address, port: 443 });
    around.shown.push({ service: "_hue._tcp", instance: name, host: "hue.local", port: 443, addresses: [address], txt: { bridgeid: id } });
  },
  /** It answers at its address, and neither the network nor Signify's finder knows of it. */
  "Hue Bridge that can't be found": bridgeAt,
  "Home Assistant": async (world, { name, address, version }) => {
    const { host, port } = whereIs(address);
    const { around } = world.lights;
    world.lights.home ??= await world.lights.homeAt(address, { name, version });
    around.shown.push({
      service: "_home-assistant._tcp",
      instance: name,
      host,
      port,
      addresses: ["192.168.1.50"],
      txt: { internal_url: address, location_name: name, version },
    });
  },
  "Home Assistant whose certificate has ended": (world, { address }) => world.lights.homeAt(address, { certificate: "ended" }),
  /** Its own page, over both: with a certificate it made itself. */
  Router: async (world, { address }) => {
    const { host } = whereIs(address);
    await world.lights.around.site(`http://${host}`);
    await world.lights.around.site(`https://${host}`, true);
  },
};
/** All there is there: what an earlier table had is still there only when this one has it, wherever it is now. */
const tables = new WeakMap<World, string[]>();
When("my home network has:", async (world: World, { rows }: Under) => {
  const { around } = world.lights;
  for (const address of tables.get(world) ?? []) around.takesAway(address);
  around.shown = [];
  around.finder = [];
  tables.set(
    world,
    rows.map(({ address = "" }) => address),
  );
  for (const { what = "", name = "", address = "", version = "" } of rows) {
    const comes = THINGS[what];
    if (!comes) throw new Error(`Say what a "${what}" at home is. There are: ${Object.keys(THINGS).join(" · ")}`);
    await comes(world, { name, address, version });
  }
});

// ------------------------------------------------------------ looking

/** "Connect" on its card opens its page, which looks by itself. */
async function looksForBridge(world: World): Promise<unknown> {
  const client = await world.client();
  const answer = await client.request("hue.find", {});
  await world.time.sees(async () => expect((await world.lights.hue()).finding.phase).not.toBe("looking"));
  return answer;
}
When("I look for my Hue Bridge", (world: World) => world.does(() => looksForBridge(world)));
When("I look for my Home Assistant", (world: World) => world.does(() => looksForHome(world)));
const found = async (world: World): Promise<{ name: string; address: string; version?: string }[]> => {
  const client = await world.client();
  const [hue, home] = [await client.request("hue.get", {}), await client.request("homeAssistant.get", {})];
  return [...hue.finding.found, ...home.finding.found];
};
Then("ShowSteward finds:", async (world: World, { rows }: Under) => {
  const headings = Object.keys(rows[0]!) as ("name" | "address" | "version")[];
  expect((await found(world)).map((one) => Object.fromEntries(headings.map((heading) => [heading, one[heading]])))).toEqual(rows);
});
Then("ShowSteward finds nothing", async (world: World) => expect(await found(world)).toEqual([]));
Then("Signify's finder has been asked {int} time(s)", (world: World, times: number) => expect(world.lights.around.finderAsked).toBe(times));

// ------------------------------------------------------------ pairing

/** Its page has asked this once, before anything else can be pressed there. */
async function isAdult(world: World): Promise<void> {
  const client = await world.client();
  if (!(await world.lights.hue()).adult) await client.request("hue.adult", {});
}
/** "Next": it waits for the button of any bridge that was found. */
export async function pairs(world: World, which: (found: HueState["finding"]["found"]) => HueState["finding"]["found"] = (all) => all): Promise<unknown> {
  await isAdult(world);
  const bridges = which((await world.lights.hue()).finding.found);
  if (bridges.length === 0) throw new Error("No bridge has been found to connect to");
  return (await world.client()).request("hue.pair", { bridges: bridges.map(({ id }) => id) });
}
/** An address of a site is Home Assistant's; any other is typed on Hue's page. */
When("I connect to {string}", async (world: World, address: string) => {
  if (/^https?:/.test(address)) return world.does(() => nextTo(world, address));
  await world.does(async (client) => {
    const isIt = (one: { address: string }): boolean => one.address === address;
    if (!(await world.lights.hue()).finding.found.some(isIt)) {
      const { finding } = await client.request("hue.find", { address });
      if (finding.problem !== null) return { reason: finding.problem };
    }
    return pairs(world, (all) => all.filter(isIt));
  });
});
export const findsBridge = looksForBridge;
When("I press the button on my bridge", async (world: World) => {
  const { pairing } = await world.lights.hue();
  const { bridges, bridge } = world.lights;
  const mine = [...bridges.values()].find(({ id }) => pairing?.bridges.includes(id)) ?? bridge;
  if (!mine) throw new Error("I have no bridge");
  world.lights.bridge = mine;
  mine.pressButton();
  // It is asked every second.
  await world.time.advance(1_500);
});
// Why the last pairing didn't work is on the page until the next one.
alsoTold(async (world) => (world.part === "lights" && world.isRunning ? [(await world.lights.hue()).pairFailed?.reason] : []));

Then("Philips Hue is connected", async (world: World) => {
  await world.time.sees(async () => expect((await world.lights.hue()).health).toBe("connected"), 100, 2_000);
});
Then("Philips Hue isn't connected", async (world: World) => {
  // Longer than it takes to hear the button, and to read the lists.
  await world.time.advance(3_000);
  expect((await world.lights.hue()).bridge).toBeNull();
});
Given("Philips Hue isn't connected", async (world: World) => expect((await world.lights.hue()).bridge).toBeNull());
/** The note under the lights that nobody has pressed "OK" on (LightsWorld.pairs leaves it so). */
Given("I haven't read {string}", async (world: World, note: string) => {
  if (note !== "About light effects") throw new Error(`Say what the note "${note}" is`);
  expect((await world.lights.hue()).effectsNoteSeen).toBe(false);
});
Core.When("I disconnect Philips Hue", (world: World) => world.does((client) => client.request("hue.disconnect", {})));
