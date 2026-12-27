/**
 * The rule actions that move the running order: "Start the show", "Next part", "Back to the part
 * before" and "End the show". They do what the dashboard's buttons do, and ask the same questions.
 *
 * Nothing the running order itself set off may use them: a part that runs a rule that presses Next,
 * or switches to a scene a rule answers by pressing Next, would go through the whole show at once.
 * Nor may a rule started by the running order's own events ("A part of the show starts", decision record 55):
 * those carry the running order in their chain, and are refused by their type as well, so a test run says so too.
 */
import { isShowEvent } from "@showsteward/protocol";
import type { ActionContext, ActionDefinition, ActionRegistry } from "../engine/index.js";
import { OWNER, type Pressed, type Shows } from "./shows.js";

type Press = (shows: Shows) => Pressed;

export const SHOW_ACTIONS: Readonly<Record<string, { label: string; would: string; press: Press }>> = {
  "show.start": { label: "Start the show", would: "start the show", press: (shows) => shows.startShow("rule") },
  "show.next": { label: "Next part of the show", would: "move the show on to its next part", press: (shows) => shows.next("rule") },
  "show.back": { label: "Back to the part before", would: "go back to the part before", press: (shows) => shows.back("rule") },
  "show.end": { label: "End the show", would: "end the show", press: (shows) => shows.endShow("rule") },
};

export function registerShowActions(registry: ActionRegistry, shows: Shows): void {
  for (const [name, { label, would, press }] of Object.entries(SHOW_ACTIONS)) {
    const action: ActionDefinition<Record<string, never>> = {
      name,
      label,
      // Through the parts: a scene, chat, the stream itself.
      outsideEffects: true,
      parse: () => ({}),
      run(_params, ctx: ActionContext) {
        if ([...ctx.chain, ctx.rule.id].includes(OWNER.id) || isShowEvent(ctx.event.type))
          throw new Error("The running order set this off itself, so it doesn't move it again.");
        if (ctx.test) return ctx.note(`Test run: would ${would}.`);
        const pressed = press(shows);
        if (!pressed.ok) throw new Error(pressed.reason);
        ctx.note(`${pressed.done}.`);
      },
    };
    registry.register(action);
  }
}
