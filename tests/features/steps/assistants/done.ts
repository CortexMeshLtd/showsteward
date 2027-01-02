/** The lines of my assistant's page that only these stories begin from (steps/shared/assistant-done.ts). */
import type { World } from "../../run/world.js";
import { doneBy } from "../shared/assistant-done.js";

const rowsOf = (all: Record<string, string>): Record<string, string>[] => Object.entries(all).map(([what, is]) => ({ what, is }));

doneBy(/^Created the channel point reward "(.+)" \((\d+) points\)$/, async (world: World, name, cost) => {
  world.rewards.affiliate = true;
  world.onTwitch.type = "affiliate";
  await world.onTwitch.isSignedIn();
  return [["Create a channel point reward", rowsOf({ Name: name, Cost: cost })]];
});
/** The rule that plays both joins the line of the animation it made. */
doneBy(/^Created the animation "(.+)" with the sound "(.+)"$/, (_world, name, sound) => [
  ["Create an animation", rowsOf({ Name: name })],
  ["Save a rule", rowsOf({ Name: name, When: "Somebody follows", Plays: `${name}, with the sound ${sound}` })],
]);
