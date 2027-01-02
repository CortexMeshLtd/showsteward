/** Where things stand on a page: which is above, below or beside which. */
import { expect } from "vitest";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");
/** The two that were last said to be one above the other: "both are …" speaks of them. */
export const both = new WeakMap<World, [string, string]>();
Then("{string} is above {string}", async (world: World, one: string, other: string) => {
  both.set(world, [one, other]);
  expect(await world.windows.front().isAbove(one, other)).toBe(true);
});
Then("{string} is below {string}", async (world: World, one: string, other: string) => {
  expect({ [`${other}, then ${one}`]: await world.windows.front().isAbove(other, one) }).toEqual({ [`${other}, then ${one}`]: true });
});
const leftThenRight = async (world: World, left: string, right: string): Promise<void> => {
  const [a, b] = [await world.windows.front().place(left), await world.windows.front().place(right)];
  expect({ [`${left}, then ${right}`]: a.x + a.width <= b.x + 1 }).toEqual({ [`${left}, then ${right}`]: true });
};
Then("{string} is right of {string}", (world: World, one: string, other: string) => leftThenRight(world, other, one));
Then("{string} is left of {string}", (world: World, one: string, other: string) => leftThenRight(world, one, other));
