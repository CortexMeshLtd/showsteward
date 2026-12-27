/**
 * A command's price (S-13 "Costs points"; decision record 60). The command's rule checks the price last (the
 * "points" check), and its first action is this one, which takes it.
 *
 * - Only a viewer's own chat command pays: a hotkey, a deck button, the dashboard and another rule run it free.
 * - A test, a replay and the pretend audience take nothing; neither does a price switched off, or viewer points
 *   switched off.
 * - If they no longer have it when the action runs (they spent it in between), the action fails and the rest
 *   of the command does not run.
 * - If nothing the command played was seen (every play was dropped, timed out or had no overlay page, or the run was
 *   stopped before anything played), the price is given back and Activity says so (PTS5-4, lesson 146). It goes back to
 *   the channel it was taken from, also when another has signed in since.
 */
import { POINTS_TAKE_ACTION, commandPriceSchema, type CommandPrice } from "@showsteward/protocol";
import { payloadOf, personOf, type ActionDefinition, type RunStatus } from "../engine/index.js";
import type { PlayOutcomeKind } from "../scheduler/index.js";
import type { PointsWallet, PointsWho } from "./points.js";

/** How a run's plays went, once it is over: "none" when it played nothing on stream or in chat. */
export type RunPlays = "shown" | "dropped" | "none";

/**
 * How a run's plays went, from the last play's outcome in each lane (null: it played nothing there) and how the run
 * ended. Shown: one played, or went out in a bundle or the catch-up, or the streamer skipped it once it had its turn.
 * Only the last play in each lane is known, so a run with two plays in one lane goes by its last.
 */
export function runPlays(outcomes: readonly (PlayOutcomeKind | null)[], status: RunStatus | null): RunPlays {
  const had = outcomes.filter((o): o is PlayOutcomeKind => o !== null);
  if (had.some((o) => o === "played" || o === "bundled" || o === "caught-up" || o === "skipped")) return "shown";
  if (had.length > 0) return "dropped";
  // Stopped (Panic) before anything had its turn: nothing was seen either.
  return status === "cancelled" ? "dropped" : "none";
}

/** Gives the price back when nothing the command played was seen. */
export interface PriceRefunds {
  /** Waits for the run to end, then says how its plays went. Never rejects. */
  plays(runId: string): Promise<RunPlays>;
  /** Gives it back to the channel it was taken from (Games.refundPrice): "later" when another's balances are open now. */
  refund(paid: { who: PointsWho; currency: string; amount: number; channel: string | null }): "now" | "later";
  /** The price was given back, or will be (`when`): for Activity. */
  refunded(note: { who: PointsWho; amount: number; currency: string; command: string; when: "now" | "later" }): void;
}

export function createPointsTakeAction(points: PointsWallet, refunds?: PriceRefunds): ActionDefinition<CommandPrice> {
  return {
    name: POINTS_TAKE_ACTION,
    label: "Take viewer points",
    timeoutMs: 5_000,
    parse(params) {
      const parsed = commandPriceSchema.safeParse(params);
      if (!parsed.success) throw new Error(`The price: ${parsed.error.issues[0]?.message ?? "it can't be read."}`);
      return parsed.data;
    },
    problem: (price) => (points.currency(price.currency) ? null : "Its currency has been deleted. Choose another in Costs points."),
    run(price, ctx) {
      if (!price.on || ctx.test || ctx.rehearsal === true || ctx.chain.length > 0) return;
      if (ctx.event.type !== "chat.command" || !points.on() || !points.currency(price.currency)) return;
      const person = personOf(ctx.event);
      if (!person) return;
      const who: PointsWho = { id: person.id, login: person.login, name: person.displayName || person.login };
      const taken = points.take(who, price.currency, price.amount);
      if (!taken.ok) throw new Error(`${person.displayName || person.login} no longer has the ${price.amount.toLocaleString("en-GB")} it costs.`);
      if (!refunds) return;
      const channel = points.bookOwner();
      const asked = payloadOf(ctx.event).command;
      const command = typeof asked === "string" ? `!${asked}` : ctx.rule.name;
      // Not awaited: the run carries on, and this hears how it went once it is over.
      void refunds.plays(ctx.runId).then((plays) => {
        if (plays !== "dropped" || !points.currency(price.currency)) return;
        const when = refunds.refund({ who, currency: price.currency, amount: price.amount, channel });
        refunds.refunded({ who, amount: price.amount, currency: price.currency, command, when });
      });
    },
  };
}
