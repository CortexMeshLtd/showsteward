/** What a rule can have of wheels, giveaways and rewards. */
import { REWARD_DONE_ACTION } from "../../../../packages/core/src/twitch-actions/index.js";
import { WHEEL_SPIN_ACTION } from "../../../../packages/core/src/wheels/index.js";
import { GIVEAWAY_ACTIONS, GIVEAWAY_EVENTS, WHEEL_LANDED_EVENT } from "../../../../packages/protocol/src/index.js";
import { actionStep, aStep, aTrigger } from "../../run/rules-world.js";
import { giveawayCalled } from "../shared/giveaways.js";
import { wheelCalled } from "../shared/wheels.js";

const STARTS: Record<string, string> = {
  "The wheel lands": WHEEL_LANDED_EVENT,
  "A giveaway opens": GIVEAWAY_EVENTS.opened,
  "Someone enters a giveaway": GIVEAWAY_EVENTS.entered,
  "A giveaway's entries close": GIVEAWAY_EVENTS.closed,
  "A giveaway winner is drawn": GIVEAWAY_EVENTS.drawn,
  "A giveaway winner is accepted": GIVEAWAY_EVENTS.accepted,
  "A giveaway is cancelled": GIVEAWAY_EVENTS.cancelled,
};
for (const [words, event] of Object.entries(STARTS)) aTrigger(new RegExp(`^${words}$`), () => ({ triggers: [{ event }] }));

/** By its name, as an assistant or an earlier version writes it: its page keeps the wheel itself, which a new name can't change. */
aStep(/^Spin a wheel: (.+)$/, async (world, name) => actionStep(WHEEL_SPIN_ACTION, { wheel: (await wheelCalled(world, name)).wheel.name }));
aStep(/^Mark a reward as done$/, () => actionStep(REWARD_DONE_ACTION, { status: "fulfilled" }));
aStep(/^Run a giveaway: (.+)$/, async (world, name) => actionStep(GIVEAWAY_ACTIONS.run, { giveaway: (await giveawayCalled(world, name)).id }));
aStep(/^Close giveaway entries$/, () => actionStep(GIVEAWAY_ACTIONS.close, {}));
aStep(/^Draw a giveaway winner$/, () => actionStep(GIVEAWAY_ACTIONS.draw, {}));
aStep(/^Start a Coins raffle$/, () => actionStep(GIVEAWAY_ACTIONS.raffle, {}));
