/** What "Pick someone in chat now" asks before it picks. Apart from giveaways.ts, as my chat has a "Followers only" of its own. */
import { PICK_WATCH_MINUTES, pickWho } from "../../../../apps/desktop/src/renderer/giveaways-panel/giveaway-panel-format.js";
import { button, setting } from "../../run/by-name.js";
import { isOn, onOff } from "../../run/fields.js";
import type { World } from "../../run/world.js";

/** What its form is left at. */
const picking = new WeakMap<World, { followers: boolean; watched: boolean }>();
const form = (world: World) => {
  const it = picking.get(world) ?? { followers: true, watched: false };
  picking.set(world, it);
  return it;
};
for (const [words, part] of [
  ["Followers only", "followers"],
  ["Watched at least 10 minutes", "watched"],
] as const)
  setting(words, { get: (world) => Promise.resolve(onOff(form(world)[part])), set: (world, to) => Promise.resolve((form(world)[part] = isOn(to))) });
button("Pick someone in chat now", async (world) => {
  const { followers, watched } = form(world);
  return (await world.client()).request("giveaways.pick", { prize: "", draw: true, who: pickWho(followers, watched ? PICK_WATCH_MINUTES : null) });
});
