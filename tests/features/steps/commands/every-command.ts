/** What every command has in common: the waits between any two of them, and the list viewers are given. */
import { expect } from "vitest";
import { setting } from "../../run/by-name.js";
import { Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { secondsOf } from "../shared/commands.js";

/** "5" is seconds in one box and minutes in the other, as they are on the page. */
function wait(words: string, of: "sharedCooldownSeconds" | "sharedUserCooldownSeconds", unit: number): void {
  const inSeconds = (to: string): number => (/^\d+$/.test(to) ? Number(to) * unit : secondsOf(to));
  /** With its unit, when it was said with one. */
  const said = new WeakMap<World, string>();
  setting(words, {
    get: async (world) => {
      const now = (await (await world.client()).request("commands.list", {})).settings![of];
      const to = said.get(world);
      return to !== undefined && inSeconds(to) === now ? to : String(now / unit);
    },
    set: async (world, to) => {
      said.set(world, to);
      return (await world.client()).request("commands.saveSettings", { settings: { [of]: inSeconds(to) } });
    },
  });
}
wait("Between any two commands", "sharedCooldownSeconds", 1);
wait("Before the same viewer can use another", "sharedUserCooldownSeconds", 60);

/** Three messages of Twitch's, with room for the words round it. */
const FITS = 1_300;
Then("ShowSteward lists as many of my commands as fit, and says how many more there are", async (world: World) => {
  await world.time.settle();
  // A message that would begin with "!" begins with a sign that only looks like it, or another bot might take it for a command.
  const said = world
    .saidInChat()
    .map((one) => one.replace(/^ǃ/, "!"))
    .join(" ");
  // Without the one that lists them.
  const mine = (await world.commands.all()).map(({ name }) => `!${name}`).filter((name) => name !== "!commands");
  const listed = said.split(/\s+/).filter((word) => mine.includes(word));
  expect(new Set(listed).size).toBe(listed.length);
  expect(said).toContain(`${listed.at(-1)} and ${mine.length - listed.length} more`);
  const longest = Math.max(...mine.map((name) => name.length));
  expect(said.length + longest + 1).toBeGreaterThan(FITS);
});
