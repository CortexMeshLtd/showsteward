/** The steps a rule can have that are chat's own, by the words scenarios have for them. */
import { SHIELD_MODE_ACTION } from "../../../../packages/protocol/src/index.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

aStep(/^Show a chat message on stream$/, () => actionStep("chat.highlight.show", {}));
/** Until I show it again. */
When("a rule hides my overlay", async (world: World) => {
  await world.rules.have("Hide it", await world.rules.read([{ what: "Step", is: "Hide the whole overlay" }]));
  await world.rules.run("Hide it");
});
aStep(/^Pin a chat message: the message that started the rule$/, () => actionStep("chat.pin", { message: "trigger" }));
aStep(/^Pin a chat message: a new one, "(.+)"$/, (_world, text) => actionStep("chat.pin", { message: "new", text }));
const TO: Record<string, string> = { On: "on", Off: "off", "The other way": "toggle" };
aStep(/^Turn shield mode on or off: (On|Off|The other way)$/, (_world, to) => actionStep(SHIELD_MODE_ACTION, { to: TO[to] }));
