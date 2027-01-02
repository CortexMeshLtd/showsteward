/** The address OBS has the overlay from, and another program that has it first. */
import { createServer, type Socket } from "node:net";
import { expect } from "vitest";
import { PAGE_KEY_PARAM } from "../../../../packages/protocol/src/index.js";
import { button } from "../../run/by-name.js";
import { at, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const portNow = async (world: World): Promise<number> => (await (await world.client()).request("app.getStatus", {})).overlay!.port;

Given("another program has the overlay's address", async (world: World) => {
  // It had been mine until now.
  await world.closeShowSteward();
  // Whoever calls there gets no answer it understands, and its line goes when the program does.
  const lines = new Set<Socket>();
  const program = createServer((line) => void lines.add(line.on("error", () => undefined)));
  await new Promise<void>((resolve, reject) => {
    program.once("error", reject);
    program.listen(world.overlayPort, "127.0.0.1", resolve);
  });
  world.after(
    () =>
      new Promise<void>((resolve) => {
        program.close(() => resolve());
        for (const line of lines) line.destroy();
      }),
  );
});
Then("the overlay has another address", async (world: World) => expect(await portNow(world)).not.toBe(world.overlayPort));
/** Put right once ShowSteward has found OBS again. */
Then("every ShowSteward source in OBS has the overlay's address", (world: World) =>
  world.time.sees(async () => {
    const port = String(await portNow(world));
    const mine = world.obs.it.inputs.filter(({ kind, name }) => kind === "browser_source" && name.startsWith("ShowSteward"));
    expect(mine.length).toBeGreaterThan(0);
    expect(
      mine.filter(({ settings }) => new URL(String(settings?.url)).port !== port).map(({ name, settings }) => `${name}: ${String(settings?.url)}`),
    ).toEqual([]);
  }),
);
/** It only opens an OBS that is closed: what it has is put right by itself once it is there. */
button("Fix it", async (world) => {
  const client = await world.client();
  const { status } = await client.request("obs.getState", {});
  if (status !== "connected") {
    expect(await client.request("obs.launch", {})).toMatchObject({ ok: true });
    return world.time.sees(async () => expect((await client.request("obs.getState", {})).status).toBe("connected"));
  }
  return client.request("obs.ensureSources", { scenes: [] });
});

Given("no port is left for the overlay", (world: World) => {
  if (world.isRunning) throw new Error("ShowSteward has started already: say this first");
  // The highest there is comes before it, so there is none to try.
  world.options.overlayPort = 65_536;
  // Themes' own fonts come from there: the pages say they couldn't be fetched, and use another.
  world.windows.notThereYet.add("/assets/");
});
/** An address pasted before there were keys, or without its end. */
When("I take the key out of the address of {string} in OBS", async (world: World, source: string) => {
  const it = world.obs.source(source);
  const address = new URL(String(it.settings?.url));
  expect(address.searchParams.has(PAGE_KEY_PARAM)).toBe(true);
  address.searchParams.delete(PAGE_KEY_PARAM);
  await world.obs.does(() => {
    it.settings = { ...it.settings, url: address.href };
  });
});
/** Its usual port is 4800, and here another one, so that no two scenarios want the same. */
const portSaid = (world: World, said: number): number => world.overlayPort + said - 4800;
const Page = at("screen");
Page.Then("the page says that the overlay moved from port {int} to {int}", (world: World, from: number, to: number) =>
  world.windows.front().says(`Port ${portSaid(world, from)} was taken, so the server moved to ${portSaid(world, to)}`),
);
Page.Then("I have copied an address at port {int}", async (world: World, port: number) => {
  const { origin, pathname } = new URL(await world.windows.front().copied());
  expect(origin + pathname).toBe(`http://127.0.0.1:${portSaid(world, port)}/overlay/1`);
});
