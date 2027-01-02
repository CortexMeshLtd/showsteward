/** Widgets drawn with HTML of the streamer's own while they stream: what moves in them, and what they aren't told. */
import { expect } from "vitest";
import { button } from "../../run/by-name.js";
import { plain } from "../../run/seeing.js";
import type { Line, OnShow } from "../../run/overlay-page.js";
import { Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const theOne = (world: World, name: string): OnShow => {
  const [one] = world.overlay.called(name);
  if (!one) throw new Error(`"${name}" isn't on stream. On stream now:\n  ${world.overlay.inWords()}`);
  if (!one.moves) throw new Error(`"${name}" isn't drawn with HTML of mine`);
  return one;
};
/** The lines of it that have moved since I last did something. */
const moving = (world: World, one: OnShow): { line: Line; how: readonly string[] }[] =>
  one.lines.flatMap((line) => {
    const move = one.moves!.get(`${line.list}/${line.it.key}`);
    return move && move.at >= world.overlay.acted ? [{ line, how: move.how }] : [];
  });
const isOf = ({ words }: Line, name: string): boolean => plain(words).includes(plain(name));

Then("on stream, only {string} moves in {string}", async (world: World, what: string, name: string) => {
  await world.time.sees(() => {
    const moves = moving(world, theOne(world, name)).map(({ line }) => line);
    if (moves.length !== 1 || !isOf(moves[0]!, what))
      throw new Error(`What moves in "${name}" is ${moves.map(({ words }) => `"${plain(words)}"`).join(", ") || "nothing"}, not just "${what}"`);
  });
});
Then("on stream, {string} lights up in {string}", async (world: World, what: string, name: string) => {
  await world.time.sees(() => {
    const one = moving(world, theOne(world, name)).find(({ line }) => isOf(line, what));
    expect(one?.how ?? [], `how "${what}" moves in "${name}"`).toContain("up");
  });
});
Then("on stream, nothing moves in {string}", async (world: World, name: string) => {
  // Had anything moved, it would have by now.
  await world.time.advance(1_000);
  expect(moving(world, theOne(world, name)).map(({ line }) => plain(line.words))).toEqual([]);
});

// ------------------------------------------------------------ trying one

button("Test in OBS on …", async (world, on = "") => {
  const widget = ({ Poll: "poll", Prediction: "prediction", "Hype train bar": "hype-train" } as const)[on];
  if (!widget) throw new Error(`Nothing of "${on}" is tried in OBS`);
  return (await world.client()).request("polls.testOnStream", { widget });
});
