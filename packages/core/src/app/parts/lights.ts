/**
 * S-53, S-54: Philips Hue lights and Home Assistant (decision record 63).
 */
import { hostname } from "node:os";
import { LIGHTS_LIMITS } from "@showsteward/protocol";
import { createHomeAssistant, createHomeAssistantHandlers } from "../../home-assistant/index.js";
import { createHue, createHueHandlers, HUE_FINDER } from "../../hue/index.js";
import { mdnsBrowse } from "../../lights/index.js";
import { partTopic } from "../state-topics.js";
import { usualLimits } from "../test-limits.js";
import type { Shared } from "./shared.js";

export function assembleLights({ deps, settings, secrets, clock, logger, diagnostics, actions, steps, cleanups }: Shared) {
  // S-53, S-54: the lights and other apps rules and commands can use. Their steps run for real in tests and rehearsals
  // (S-17-lights: "Lights, web requests and programs are used for real"); nothing else waits for them.
  const browse = deps.networkForTests?.browse ?? mdnsBrowse;
  const hueMode = deps.hue ?? "off";
  const hue = createHue({
    settings,
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    browse: hueMode === "on" ? browse : null,
    finder: hueMode === "on" ? HUE_FINDER : hueMode === "off" ? null : hueMode.fake,
    available: hueMode !== "off",
    computerName: hostname(),
    pairMs: () => (deps.limits ?? usualLimits)("hueButtonMs", LIGHTS_LIMITS.pairSeconds * 1000),
    clock,
    logger,
  });
  actions.register(hue.action);
  const haMode = deps.homeAssistant ?? "off";
  const homeAssistant = createHomeAssistant({
    settings,
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    browse: haMode === "on" ? browse : null,
    pretend: typeof haMode === "object" ? haMode.fake : null,
    available: haMode !== "off",
    clock,
    logger,
  });
  actions.register(homeAssistant.action);

  return {
    hue,
    homeAssistant,
    handlers: { ...createHueHandlers(hue), ...createHomeAssistantHandlers(homeAssistant) },
    topics: [partTopic("hue.state", hue), partTopic("homeAssistant.state", homeAssistant)],
    async start(): Promise<void> {
      await steps.start("Hue lights", () => void cleanups.push(hue.start()));
      await steps.start("Home Assistant", () => void cleanups.push(homeAssistant.start()));
    },
    /** LIGHT5-1: what a step was to put back later goes back now. */
    putBack: () => Promise.all([hue.stop(), homeAssistant.stop()]),
  };
}
