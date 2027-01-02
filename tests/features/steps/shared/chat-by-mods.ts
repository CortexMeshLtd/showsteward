/** What a moderator does to my chat on Twitch's own page: ShowSteward only hears of it. */
import type { Person } from "../../run/people.js";
import { When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const AS_LONG = 600;
When("{who} deletes {string} from my chat", (world: World, _mod: Person, text: string) => world.onTwitch.isDeleted(world.onTwitch.lineSaying(text)));
When("{who} times {who} out", async (world: World, mod: Person, who: Person) => {
  world.onTwitch.outs(who, AS_LONG, mod);
  await world.time.settle();
});
When("{who} clears the chat", async (world: World, _mod: Person) => {
  await world.client();
  world.onTwitch.clears();
  await world.time.settle();
});
