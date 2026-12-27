/** Home Assistant as windows see it: the `homeAssistant.*` methods. The `homeAssistant.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { HomeAssistant } from "./home-assistant.js";

export type HomeAssistantMethod = Extract<keyof AppMethodHandlers, `homeAssistant.${string}`>;

export function createHomeAssistantHandlers(ha: HomeAssistant): Pick<AppMethodHandlers, HomeAssistantMethod> {
  return {
    "homeAssistant.get": () => ha.state(),
    "homeAssistant.find": () => ha.find(),
    "homeAssistant.check": ({ address }) => ha.check(address),
    "homeAssistant.signIn": ({ address }) => ha.signIn(address),
    "homeAssistant.cancelSignIn": () => ha.cancelSignIn(),
    "homeAssistant.moveTo": ({ address }) => ha.moveTo(address),
    "homeAssistant.trust": ({ address, fingerprint }) => ha.trust(address, fingerprint),
    "homeAssistant.disconnect": () => ha.disconnect(),
    "homeAssistant.refresh": () => ha.refresh(),
    "homeAssistant.try": ({ light }) => ha.tryLight(light),
    "homeAssistant.actions": () => ha.actions(),
  };
}
