/** Undoing what a moderator did: the "Undo" beside its line in Activity, and what is as it was after it. */
import { expect } from "vitest";
import { at, beforeWhen, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { linesNow } from "../shared/told.js";
import { undoes } from "../shared/undo.js";

/** Its answer has the reason under its title, as the dashboard shows them. */
const undo = async (world: World, undoId: string): Promise<{ message?: string }> => {
  const { ok, message } = await (await world.client()).request("modView.undo", { undoId });
  return ok || message === null ? {} : { message: message.replace(/\s*\n\s*/g, " ") };
};
/** What had an Undo when it was done: after a restart its line has none, and somebody may still have the old page. */
const had = new WeakMap<World, Map<string, string>>();
export async function seesUndos(world: World): Promise<void> {
  if (!world.isRunning) return;
  const all = had.get(world) ?? new Map<string, string>();
  had.set(world, all);
  for (const { line, entry } of await linesNow(world)) if (entry.mod?.undoId) all.set(line, entry.mod.undoId);
}
beforeWhen(/^I undo ["'].*$/, seesUndos);
undoes(async (world, words) => {
  const line = (await linesNow(world)).find((one) => one.entry.mod && one.line === words);
  if (!line) return null;
  const undoId = line.entry.mod?.undoId ?? had.get(world)?.get(words);
  if (!undoId) throw new Error(`"${words}" has no Undo`);
  return () => undo(world, undoId);
});
at("core").When("I undo each of these", async (world: World) => {
  const all = (await linesNow(world)).flatMap(({ entry }) => (entry.mod?.undoId ? [entry.mod.undoId] : []));
  expect(all.length).toBeGreaterThan(0);
  const said: string[] = [];
  for (const undoId of all) {
    await world.does(() => undo(world, undoId));
    said.push(...world.answered);
  }
  world.answered = said;
});
Then("{string} is undone", async (world: World, words: string) => {
  const line = (await linesNow(world)).find((one) => one.line === words);
  expect(line?.entry.mod?.undone).toBe(true);
});
/** All of theirs, the newest first, but for when they came and went. */
Then("Activity has these of {whose}, and no more:", async (world: World, whose: string, { rows }: Under) => {
  const theirs = (await linesNow(world)).filter(({ line }) => line.startsWith(`${whose} `) && !/ (opened|closed) the mod view /.test(line));
  expect(theirs.map(({ line }) => ({ line }))).toEqual(rows);
});
