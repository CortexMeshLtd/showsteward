/** What ShowSteward is still at work on when I have pressed something, for a story that says when it is done. */
import { at, justBefore } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const DONE = "ShowSteward says it is done";
const over = new WeakSet<World>();
/** Whether the story is still waiting to hear that. */
export const isAtWork = (world: World): boolean => world.story.some((said) => said.endsWith(DONE)) && !over.has(world);

/** The last thing I press before that is what it is at work on: what I pressed to come so far has its answer. */
justBefore(/^I press /, (world) => {
  const left = world.toCome.slice(0, world.toCome.indexOf(DONE));
  if (isAtWork(world) && !left.some((text) => text.startsWith("I press "))) world.windows.keepsAnswers();
});
at("screen").When(DONE, async (world: World) => {
  over.add(world);
  (await world.disk()).goesOn();
  await world.time.during(world.windows.answersNow());
  await world.moment();
});
