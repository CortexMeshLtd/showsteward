/**
 * Named counters (roadmap 6a.14, decision records 31 and 36): a death counter first, built as a
 * general counter. The `counters` settings area holds them, so a count survives a restart.
 *
 * - The counter.add, counter.subtract, counter.set, counter.reset and counter.show actions change
 *   them from rules, and so from chat commands, rewards, hotkeys and deck buttons.
 * - Each counter's own chat command (chat.ts): `!deaths`, `!deaths +`, `!deaths -`, `!deaths 20`.
 * - The last change is kept with who made it and from where (D-27 "Last:").
 * - "Show on stream" is the counter's widget in the overlay layout (placement.ts);
 *   `withCounterValues` puts the values into the overlay state for the player's counter widget.
 * - `counterVariables` gives every rule {counter_<id>}, read by the engine with {game} and {uptime}.
 */
export {
  createCounters,
  CountersError,
  type CounterChangeBy,
  type CounterChanges,
  type Counters,
  type CountersDeps,
  type CountersErrorCode,
} from "./counters.js";
export {
  COUNTER_ID,
  COUNTER_LIMITS,
  countersArea,
  COUNTERS_SCHEMA_VERSION,
  CountersValidationError,
  DEFAULT_WAIT_SECONDS,
  defaultCounterChat,
  commandFromName,
  idFromName,
  MAX_COUNTERS,
  parseCountersSettings,
  type Counter,
  type CounterChatSettings,
  type CounterInput,
  type CounterLastChange,
  type CountersSettings,
} from "./definitions.js";
export {
  changeByOf,
  COUNTER_ACTIONS,
  createCounterShowAction,
  type CounterChangeParams,
  type CounterResetParams,
  type CounterSetParams,
  type CounterShowParams,
} from "./actions.js";
export { counterReply, counterRoleAllows, readCounterRequest, startCounterChat, type CounterChatDeps, type CounterRequest } from "./chat.js";
export {
  counterBoxAt,
  counterBoxSize,
  counterWidgetId,
  counterWidgetOf,
  createCounterPlacer,
  positionOf,
  type CounterOverlayPort,
  type CounterPlacer,
  type CounterPlaceRequest,
} from "./placement.js";
export { COUNTER_WIDGET_TYPE, counterVariables, withCounterValues } from "./overlay.js";
