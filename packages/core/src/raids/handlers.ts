/** Raiding out as windows and assistants see it: the `raids.*` methods. The `raids.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { Raids } from "./raids.js";

export type RaidsMethod = Extract<keyof AppMethodHandlers, `raids.${string}`>;

export function createRaidsHandlers(raids: Raids): Pick<AppMethodHandlers, RaidsMethod> {
  return {
    "raids.get": () => raids.state(),
    "raids.suggestions": () => raids.suggestions(),
    "raids.search": ({ query }) => raids.search(query),
    "raids.favourite": ({ channel, on }) => raids.favourite(channel, on),
    "raids.start": (params) => raids.startRaid(params),
    "raids.cancel": () => raids.cancel(),
    "raids.preview": async ({ id }) => ({ picture: await raids.preview(id) }),
  };
}
