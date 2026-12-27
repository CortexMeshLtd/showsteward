/**
 * The rule action "Welcome the last raid" (decision record 58): what Welcome them does on the newest raid still
 * offered, with the ticks set in the Studio (S-43). The hotkey and the deck button run it too.
 */
import type { ActionDefinition, ActionRegistry } from "../engine/index.js";
import type { RaidWelcome } from "./raid-welcome.js";

export const RAID_WELCOME_ACTION = "raid.welcome";

export function registerRaidWelcomeAction(registry: ActionRegistry, raids: Pick<RaidWelcome, "welcomeLast">): () => void {
  const action: ActionDefinition<Record<string, never>> = {
    name: RAID_WELCOME_ACTION,
    label: "Welcome the last raid",
    // A shoutout, a chat message, chat modes and a clip.
    outsideEffects: true,
    parse: () => ({}),
    async run(_params, ctx) {
      if (ctx.test) {
        ctx.note("Test run: would welcome the last raid.");
        return;
      }
      const done = await raids.welcomeLast();
      if (!done.ok) throw new Error(done.reason);
      ctx.note(`${done.done}.`);
    },
  };
  return registry.register(action);
}
