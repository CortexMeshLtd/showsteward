/**
 * The giveaway rule actions (S-17, decision 68): run a saved giveaway, close entries, draw a winner. "raffle.start"
 * lives with the Coins raffle (points/games.ts). Each is done as "a rule" in Activity and History. A test run says
 * what it would do and changes nothing: a giveaway reaches chat, Twitch and viewers' Coins.
 */
import { GIVEAWAY_ACTIONS, giveawayIdSchema } from "@showsteward/protocol";
import type { ActionDefinition, ActionRegistry } from "../engine/index.js";
import type { GiveawayActor, Giveaways } from "./types.js";

const RULE: GiveawayActor = { kind: "rule" };

export function giveawayRuleActions(giveaways: Giveaways) {
  const saved = (id: string) => giveaways.state().saved.find((g) => g.id === id) ?? null;
  const running = () => {
    const now = giveaways.state().now;
    return now && now.phase !== "done" ? now : null;
  };

  const run: ActionDefinition<{ giveaway: string }> = {
    name: GIVEAWAY_ACTIONS.run,
    label: "Run a giveaway",
    outsideEffects: true,
    parse(params) {
      const id = giveawayIdSchema.safeParse(params.giveaway);
      if (!id.success) throw new Error("Choose the giveaway to run.");
      return { giveaway: id.data };
    },
    problem(params) {
      return saved(params.giveaway) ? null : "The giveaway it runs has been deleted. Choose another giveaway.";
    },
    async run(params, ctx) {
      const g = saved(params.giveaway);
      if (!g) throw new Error("The giveaway it runs has been deleted. Choose another giveaway.");
      if (ctx.test) return ctx.note(`Test run: would open ${g.name}.`);
      const result = await giveaways.run(g.id, RULE);
      if (!result.ok) throw new Error(result.reason);
      ctx.note(result.message);
    },
  };

  const close: ActionDefinition<Record<string, never>> = {
    name: GIVEAWAY_ACTIONS.close,
    label: "Close giveaway entries",
    outsideEffects: true,
    parse: () => ({}),
    async run(_params, ctx) {
      const now = running();
      if (ctx.test) return ctx.note(now?.phase === "open" ? `Test run: would close entries to ${now.name}.` : "Test run: no giveaway is open.");
      if (!now || now.phase !== "open") return ctx.note("No giveaway is open.");
      const result = await giveaways.close(RULE);
      if (!result.ok) throw new Error(result.reason);
      ctx.note(result.message);
    },
  };

  const draw: ActionDefinition<Record<string, never>> = {
    name: GIVEAWAY_ACTIONS.draw,
    label: "Draw a giveaway winner",
    outsideEffects: true,
    parse: () => ({}),
    async run(_params, ctx) {
      const now = running();
      if (ctx.test) return ctx.note(now ? `Test run: would draw a winner for ${now.name}.` : "Test run: no giveaway is running.");
      if (!now) return ctx.note("No giveaway is running.");
      const result = await giveaways.draw({ look: null }, RULE);
      if (!result.ok) throw new Error(result.reason);
      ctx.note(result.message);
    },
  };

  return { run, close, draw };
}

/** Registers the three with the engine. */
export function registerGiveawayActions(actions: Pick<ActionRegistry, "register">, giveaways: Giveaways): void {
  const { run, close, draw } = giveawayRuleActions(giveaways);
  actions.register(run);
  actions.register(close);
  actions.register(draw);
}
