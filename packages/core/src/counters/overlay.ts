/**
 * How counters reach the overlay page: as widget settings in the published state.
 *
 * The overlay server keeps the last state it was given and sends it to every page as soon as the
 * page says ready, but it does not replay events. So a counter's value goes into the state: an
 * OBS refresh or a reconnect shows the right number at once, not only after the next change.
 *
 * A counter widget is saved with `{ counter: "<id>" }` (plus its own look settings). Just before
 * the state is published, `withCounterValues` adds the counter's `label` and `value`. They are
 * never saved in the layout. A widget whose counter no longer exists gets neither, and the page
 * shows nothing for it rather than a wrong number.
 *
 * Only on-stream content is added (decision record 24): the text shown on stream and the number.
 */
import { withLive, type PlayerState } from "@showsteward/protocol";
import type { Counter } from "./definitions.js";

/** The widget type the player registers (packages/player/src/widgets/counter.ts). */
export const COUNTER_WIDGET_TYPE = "counter";

/** A copy of the state with each counter widget's label and value filled in. Other widgets are untouched. */
export function withCounterValues(state: PlayerState, counters: readonly Counter[]): PlayerState {
  const byId = new Map(counters.map((c) => [c.id, c]));
  return withLive(state, COUNTER_WIDGET_TYPE, ({ props }) => {
    const counter = typeof props.counter === "string" ? byId.get(props.counter) : undefined;
    return counter ? { label: counter.label, value: counter.value } : null;
  });
}

/**
 * Template values for every counter: `{counter_deaths}` -> "12". The engine reads them with the
 * stream's {game} and {uptime} at the start of every run (app/core.ts), so any chat reply, timed
 * message or rule can say a count.
 */
export function counterVariables(counters: readonly Counter[]): Record<string, string> {
  return Object.fromEntries(counters.map((c) => [`counter_${c.id}`, String(c.value)]));
}
