/** Steps of my commands that reach out of ShowSteward: a program on my computer, a site, my home. Here only to be there: nothing runs one. */
import { HA_ACTION, haStepSchema, RUN_PROGRAM_ACTION, WEB_REQUEST_ACTION, type ActionNode } from "../../../../packages/protocol/src/index.js";
import { actionStep } from "../../run/rules-world.js";
import type { World } from "../../run/world.js";

const STEPS: Record<string, () => ActionNode> = {
  "Run a program": () => actionStep(RUN_PROGRAM_ACTION, { program: "C:\\Tools\\fog.exe", args: "", startIn: null, wait: true, waitSeconds: 30 }),
  "Web request": () => actionStep(WEB_REQUEST_ACTION, { method: "GET", url: "https://board.example", headers: [], body: "", timeoutSeconds: 10 }),
  "Home Assistant": () =>
    actionStep(
      HA_ACTION,
      haStepSchema.parse({ what: "action", action: { id: "light.turn_on", name: "Light: Turn on" }, targets: [{ id: "light.desk", name: "Desk" }] }),
    ),
};
/** My command has this step after what it does already. */
export async function commandDoes(world: World, name: string, step: string): Promise<void> {
  const make = STEPS[step];
  if (!make) throw new Error(`Say what the step "${step}" is, in steps/shared/reaching-out.ts. There are: ${Object.keys(STEPS).join(" · ")}`);
  await world.commands.have(name);
  const { id } = await world.commands.now(name);
  const client = await world.client();
  const { rule } = await client.request("rules.get", { id });
  const steps = rule.actions.type === "sequence" ? rule.actions.steps : [rule.actions];
  await world.puts((asks) => asks.request("rules.save", { rule: { ...rule, actions: { type: "sequence", stopOnError: false, steps: [...steps, make()] } } }));
}
