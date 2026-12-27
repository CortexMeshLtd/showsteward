/**
 * Hold alerts, then catch up (D-28, O-09; decision records 29 and 36): letting held alerts play in
 * one catch-up alert or one by one, and the "alerts.hold" and "alerts.release" rule actions.
 */
export { CATCH_UP_ACTIONS, createCatchUp, RELEASE_HOWS, type CatchUp, type CatchUpDeps, type ReleaseHow } from "./catch-up.js";
