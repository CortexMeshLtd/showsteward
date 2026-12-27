/**
 * SHOWSTEWARD_HUE and SHOWSTEWARD_HOME_ASSISTANT (decision record 63), for tests: the address of a pretend Hue finder
 * (hue/fake-bridge.ts) or a pretend Home Assistant (home-assistant/fake-home-assistant.ts), or "off".
 *
 * As with the donation services (donations/service-environment.ts), a pretend one is only taken from a copy with a data
 * folder of its own and its secrets in memory, and only on this computer. Unlike them, such a copy given nothing is
 * "off": a test copy never looks on the home network, where it could find the streamer's real lights.
 */
import type { ServiceMode } from "../donations/index.js";

export function lightsServiceFrom(env: NodeJS.ProcessEnv, name: "SHOWSTEWARD_HUE" | "SHOWSTEWARD_HOME_ASSISTANT"): ServiceMode {
  const value = env[name];
  if (value === "off") return "off";
  const testCopy = Boolean(env.SHOWSTEWARD_DATA_DIR) && env.SHOWSTEWARD_SECRET_STORE === "memory";
  if (!testCopy) return "on";
  return value && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(value) ? { fake: value } : "off";
}
