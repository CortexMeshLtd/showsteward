/** A rule's steps for OBS, on the page it is made on. */
import { expect } from "vitest";
import { canBeAsked } from "../../run/asked.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { addStep } from "../shared/rule-editor.js";

const { When, Then } = at("screen");
canBeAsked("Save the rule", "rules.save");

const quoted = (words: string): string[] => [...words.matchAll(/"([^"]+)"/g)].map(([, one]) => one!);
/** What I fill in for each, as its own boxes and buttons have it. */
const FILLS: Record<string, (screen: Screen, words: string, world: World) => Promise<void>> = {
  "Turn a filter on or off": async (screen, words) => {
    const [filter = "", source = ""] = quoted(words);
    await screen.set("OBS source the filter is on", source);
    await screen.set("Filter", filter);
    await screen.turn("Turn it back after", true);
    await screen.set("Turn it back after how many minutes", /after (\d+) minutes/.exec(words)![1]!);
  },
  "Set a text source's text": async (screen, words) => {
    const [source = "", text = ""] = quoted(words);
    await screen.set("OBS text source", source);
    await screen.type(text, "Text");
  },
  "Play, pause or restart media": async (screen, words) => {
    await screen.set("OBS media source", quoted(words)[0]!);
    await screen.press(words.split(", ")[1]!);
  },
  "Set a source's volume": async (screen, words) => {
    await screen.set("OBS source", quoted(words)[0]!);
    await screen.type(/(\d+)%/.exec(words)![1]!, "Volume, as a percentage of full");
    await screen.key("Enter");
    await screen.type(/over (\d+) second/.exec(words)![1]!, "Fade over how many seconds");
    await screen.key("Enter");
  },
  "Start or stop recording": (screen, words) => screen.press(words),
  "Add a recording chapter": (screen, words) => screen.type(quoted(words)[0]!, "Chapter name"),
  "Change an image or media file": async (screen, words, world) => {
    const [source = "", file = "", button = ""] = quoted(words);
    await screen.set("OBS image or media source", source);
    const picture = await (await world.disk()).write(`D:\\Pictures\\${file}`, "a picture");
    await screen.press(button);
    void world.windows.computer.choose(picture);
  },
  "Save a replay and play it": () => Promise.resolve(),
};
When("I add the steps:", async (world: World, { rows }: Under) => {
  for (const { step = "", with: words = "" } of rows) {
    const fills = FILLS[step];
    if (!fills) throw new Error(`Say how "${step}" is filled in, in steps/obs/rule-editor.ts`);
    await addStep(world, step);
    await fills(world.windows.front(), words, world);
    await world.moment();
  }
});
Then("the steps of the rule read:", async (world: World, { rows }: Under) => {
  const all = await world.windows.front().steps();
  // Those I added, after what was there.
  const read = all.slice(-rows.length).map(([step = "", ...under]) => ({ step, "under it": under.join(" · ") }));
  expect(read).toEqual(rows);
});
