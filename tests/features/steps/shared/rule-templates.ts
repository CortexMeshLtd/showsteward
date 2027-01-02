/** Rules that begin as one of ShowSteward's templates, saved as they come. */
import { RULE_TEMPLATES, type ActionNode } from "../../../../packages/protocol/src/index.js";
import { actionStep, aStep, inARule } from "../../run/rules-world.js";
import { animationCalled } from "./rewards.js";

inARule("from the template", (_world, is) => {
  const template = RULE_TEMPLATES.find(({ label }) => label === is);
  if (!template) throw new Error(`There is no template "${is}". There are: ${RULE_TEMPLATES.map(({ label }) => label).join(" · ")}`);
  const { triggers, conditions, actions, whileRunning } = template;
  const { steps } = actions as Extract<ActionNode, { type: "sequence" }>;
  return { triggers: [...triggers], checks: [...conditions], steps: [...steps], running: { whileRunning } };
});
aStep(/^Hide an animation that stays: (.+)$/, async (world, name) => actionStep("overlay.animation.hide", { animation: await animationCalled(world, name) }));
