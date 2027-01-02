/** A command or a rule open in two windows, one more of the same, and as many as there can be. */
import { Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { hasCommands } from "../shared/commands.js";

When("I save my older copy of the command {string}", (world: World, name: string) => world.commands.saveOlder(name));
When("I save my older copy of the rule {string}", async (world: World, name: string) => {
  const { id, name: is, kind, enabled, triggers, conditions, actions, meta } = await world.rules.olderCopy(name);
  await world.does((client) =>
    client.request("rules.save", { rule: { id, name: `${is}, and more`, kind, enabled, triggers, conditions, actions }, readAt: meta.updatedAt }),
  );
});
When("I duplicate the command {string}", async (world: World, name: string) => {
  const { id } = await world.commands.now(name);
  await world.does((client) => client.request("commands.duplicate", { id }));
});

Given("I have {int} commands with long names", (world: World, count: number) =>
  hasCommands(world, count, (i) => `a_command_with_quite_a_long_name_${String(i).padStart(3, "0")}`),
);
