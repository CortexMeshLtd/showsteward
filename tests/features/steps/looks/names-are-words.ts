/** What a viewer types stays words on the real overlay page, whatever is in it: it never becomes part of a page. */
import { personCalled } from "../../run/people.js";
import { at, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { follows } from "../shared/stream.js";

When("a viewer called {string} follows me", (world: World, name: string) => follows(world, personCalled(name)));
/** As the browser drew it. Made part of the page, its marks would be gone and the word between them would have the look they ask for. */
const isPlain = async (world: World, typed: string): Promise<void> => {
  const seen = (await world.realOverlay.words()).map(({ words }) => words);
  if (!seen.some((words) => words.includes(typed)))
    throw new Error(`Nobody can read "${typed}" as it was typed. On the page: ${seen.join(" / ") || "no words"}`);
};
const screen = at("screen");
screen.Then("{string} isn't underlined", isPlain);
screen.Then("{string} isn't bold", isPlain);
