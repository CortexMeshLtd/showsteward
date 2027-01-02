/** More than one set-up of mine: having them, and going from one to another. More of it is in steps/shell/profiles.ts. */
import { PROFILE_STOPS, type ProfilesState, type ProfileStop } from "../../../../packages/protocol/src/index.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";

const Core = at("core");

export const state = async (world: World): Promise<ProfilesState> => (await world.client()).request("profiles.get", {});
export const find = async (world: World, name: string) => (await state(world)).profiles.find((one) => one.name === name);
export async function profileCalled(world: World, name: string) {
  const found = await find(world, name);
  if (!found) throw new Error(`I have no profile "${name}". There are: ${(await state(world)).profiles.map((one) => one.name).join(" · ")}`);
  return found;
}

/** A copy of the set-up in use, as "New profile" makes. The answer is not in use yet. */
export async function haveProfile(world: World, name: string): Promise<void> {
  if (await find(world, name)) return;
  const was = await state(world);
  const made = await world.puts((client) => client.request("profiles.create", { name }));
  if (made.outcome !== "done") throw new Error(`The profile "${name}" wasn't made: ${JSON.stringify(made)}`);
  // A new one is used at once: the story says which it is.
  if ((await state(world)).inUse !== was.inUse) await uses(world, was.inUse);
}
export async function uses(world: World, id: string): Promise<void> {
  // Before the story: nothing of it is asked about.
  const used = await world.puts((client) => client.request("profiles.use", { id, allow: [...PROFILE_STOPS] }));
  if (used.outcome !== "done") throw new Error(`It can't be used: ${JSON.stringify(used)}`);
}
Given("I have the profile {string}", haveProfile);
Given("the profile {string} is in use", async (world: World, name: string) => {
  await haveProfile(world, name);
  const { id, inUse } = await profileCalled(world, name);
  if (!inUse) await uses(world, id);
});
Given("I have these profiles:", async (world: World, { rows }: Under) => {
  for (const { name = "" } of rows) await haveProfile(world, name);
  const [chosen, ...more] = rows.filter((row) => row["in use"] === "yes");
  if (!chosen || more.length > 0) throw new Error("One profile is in use, and never more");
  const { id, inUse } = await profileCalled(world, chosen.name!);
  if (!inUse) await uses(world, id);
});

/** Asks for it as its page does: a yes allows what the question named, and no more. */
const use = async (world: World, client: Client, id: string, allow: ProfileStop[] = []): Promise<unknown> => {
  const answer = await client.request("profiles.use", { id, allow });
  if (answer.outcome !== "ask") return answer;
  world.question = {
    asks: `${answer.title}\n${answer.body}`,
    answers: { [answer.confirmLabel]: () => use(world, client, id, answer.stops), Cancel: () => Promise.resolve() },
  };
  return null;
};
Core.When("I switch to the profile {string}", async (world: World, name: string) => {
  const { id } = await profileCalled(world, name);
  world.question = null;
  if (world.next !== "ShowSteward crashes before it has finished") {
    await world.does((client) => use(world, client, id));
    if (!world.overlay.isSetUp) return;
    // The other profile's overlay has an address of its own: OBS loads that page before I do anything more.
    await world.time.advance(1_000);
    return world.overlay.isLoaded();
  }
  // The set-up it came from is kept by then, and only some of the other is in its place.
  const { is } = (await world.disk()).waitsAt(/[\\/]settings[\\/]hotkeys\.json$/);
  const client = await world.client();
  client.request("profiles.use", { id, allow: [] }).catch(() => undefined);
  await world.time.during(is);
});
