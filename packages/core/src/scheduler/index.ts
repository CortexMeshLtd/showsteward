/**
 * The scheduler (roadmap task 5.4, and the scheduler half of test mode, 5.5): S-18's four lanes
 * (Alerts, Full-screen effects, Sounds, Chat messages). Each on-stream action asks for its turn in
 * its lane; pause, skip, clear, hold and release, approval, replay and a panic stop.
 */
export {
  createScheduler,
  type ClearResult,
  FOLLOW_BURST,
  RECENT_OUTCOMES,
  type HeldJob,
  type HeldSummary,
  type PlayAnswer,
  type PlayGrant,
  type PlayOutcome,
  type PlayOutcomeKind,
  type PlayRequest,
  type ReleaseMode,
  type ReleaseOptions,
  CATCH_UP_FIRST_MS,
  type ReplayResult,
  type RequestPlay,
  type Scheduler,
  type SchedulerDeps,
} from "./scheduler.js";
export { takeTurn, type TurnContext } from "./turn.js";
export {
  HOLD_LIMIT,
  laneLimits,
  MANUAL_PRIORITY,
  SCHEDULER_SCHEMA_VERSION,
  schedulerArea,
  stopLaneDucking,
  toQueueSettings,
  type LaneLimits,
} from "./lanes.js";
