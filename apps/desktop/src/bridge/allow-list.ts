/** The main process's check on every name a page sends. Pure, so it is tested alone. */
import { appContract } from "@showsteward/protocol";
import {
  BRIDGE_METHODS,
  BRIDGE_TOPICS,
  LONG_BRIDGE_REQUESTS,
  UPDATE_ACTIONS,
  WINDOW_ROUTE,
  WINDOW_TARGETS,
  type BridgeMethod,
  type BridgeTopic,
  type UpdateAction,
  type WindowTarget,
} from "./api.js";

const methods: readonly string[] = BRIDGE_METHODS;
const topics: readonly string[] = BRIDGE_TOPICS;
const updateActions: readonly string[] = UPDATE_ACTIONS;
const windowTargets: readonly string[] = WINDOW_TARGETS;

/** True only for one of the app's windows. */
export function isWindowTarget(name: unknown): name is WindowTarget {
  return typeof name === "string" && windowTargets.includes(name);
}

/** True for a route a page may ask a window to open at; absent (undefined) is allowed too. */
export function isWindowRoute(route: unknown): route is string | undefined {
  return route === undefined || (typeof route === "string" && WINDOW_ROUTE.test(route));
}

/** D-03: compact mode is asked for with true (into the strip) or false (back to the full window), nothing else. */
export function isCompactSwitch(value: unknown): value is boolean {
  return value === true || value === false;
}

/** True only for a listed updater action. */
export function isUpdateAction(name: unknown): name is UpdateAction {
  return typeof name === "string" && updateActions.includes(name);
}

/** True only for a listed method that is also in the app contract. */
export function isBridgeMethod(name: unknown): name is BridgeMethod {
  return typeof name === "string" && methods.includes(name) && appContract.isMethod(name);
}

/**
 * How long the main process waits for a page's request before saying it got no answer: the IPC
 * client's usual time (undefined), or longer for a request that can take minutes (LONG_BRIDGE_REQUESTS).
 */
export function bridgeRequestTimeoutMs(method: BridgeMethod): number | undefined {
  return (LONG_BRIDGE_REQUESTS as Readonly<Record<string, number | undefined>>)[method];
}

/** True only for a listed topic that is also in the app contract. */
export function isBridgeTopic(name: unknown): name is BridgeTopic {
  return typeof name === "string" && topics.includes(name) && appContract.isTopic(name);
}

/** Only the app's own page, in a window's top frame, may use the bridge. */
export function isTrustedPageUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "showsteward:" && parsed.host === "app";
  } catch {
    return false;
  }
}
