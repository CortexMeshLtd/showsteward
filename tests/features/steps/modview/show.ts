/** My show as a moderator runs it from the mod view: the running order, what is read aloud, and the panic button. */
import { expect } from "vitest";
import { newPartId, newThingId } from "../../../../apps/desktop/src/renderer/shows/show-things.js";
import { RUN_PROGRAM_ACTION, type ShowThing } from "../../../../packages/protocol/src/index.js";
import { PEOPLE } from "../../run/people.js";
import { actionStep } from "../../run/rules-world.js";
import { at, Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { changeShow, hasStarted, haveShow, inObs, pickShow, thing } from "../shared/my-show.js";
import { cheers } from "../shared/support.js";

const Core = at("core");

// ------------------------------------------------------------ the running order

const PROGRAM = "C:\\Tools\\confetti.exe";
const does = async (world: World, said: string): Promise<ShowThing[]> => {
  if (!said) return [];
  const [, scene] = /^switches to the scene "(.+)"$/.exec(said) ?? [];
  if (scene) return [await thing(world, "Switch scene", scene)];
  if (said === "runs a program on my computer")
    return [{ id: newThingId(), action: actionStep(RUN_PROGRAM_ACTION, { program: PROGRAM, args: "", startIn: null, wait: true, waitSeconds: 30 }) }];
  throw new Error(`Say what a part that "${said}" does, in steps/modview/show.ts`);
};
Given("my show is on, with the parts:", async (world: World, { rows }: Under) => {
  await inObs(world, []);
  await haveShow(world, "My show");
  await pickShow(world, "My show");
  const parts: { id: string; name: string; minutes: null; movesOn: boolean; things: ShowThing[] }[] = [];
  for (const { part = "", does: said = "" } of rows)
    parts.push({ id: newPartId(), name: part, minutes: null, movesOn: false, things: await does(world, said) });
  await changeShow(world, (show) => ({ ...show, parts }));
  await world.does((client) => client.request("shows.start", { from: "dashboard" }));
  await hasStarted(world);
  const client = await world.client();
  // Something isn't ready, as the program that isn't on this computer: started all the same.
  const { asking: first } = await client.request("shows.get", {});
  if (first?.kind === "not-ready") {
    await world.does(() => client.request("shows.answer", { id: first.id, answer: "yes" }));
    await hasStarted(world);
  }
  const { running, asking } = await client.request("shows.get", {});
  expect(running?.part, `It isn't running: ${asking ? JSON.stringify(asking) : world.answered.join(" ")}`).toBe(parts[0]!.id);
});
Then("no program runs", async (world: World) => {
  await world.time.advance(3_000);
  expect(world.programs.started).toEqual([]);
});

// ------------------------------------------------------------ reading aloud

/** Words with a cheer are read, in this story. */
Core.Given("a message is being read aloud", async (world: World) => {
  await world.rules.have(
    "Read cheers aloud",
    await world.rules.read([
      { what: "When", is: "Someone cheers" },
      { what: "Then", is: "Read the message aloud" },
    ]),
  );
  await world.overlay.ready();
  await cheers(world, PEOPLE.SubSam!, 100, "Good luck tonight");
  // It waits its turn behind the cheer's alert.
  await world.time.sees(() => expect(readNow(world)).toContain("Good luck tonight"), 100, 30_000);
});
const readNow = (world: World): string[] => world.overlay.sounds().flatMap(({ asset }) => world.overlay.readings.get(asset) ?? []);
Then("the reading stops", async (world: World) => {
  await world.time.settle();
  expect(readNow(world)).toEqual([]);
});
Then("nothing is read aloud", async (world: World) => {
  // Longer than the alert in front of it plays, and than a voice takes to be made and to reach the overlay.
  const before = world.overlay.readings.size;
  await world.time.advance(30_000);
  expect({ now: readNow(world), since: world.overlay.readings.size - before }).toEqual({ now: [], since: 0 });
});
