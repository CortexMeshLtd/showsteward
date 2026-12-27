/** Recaps as windows see them: the `recaps.*` methods. The `recaps.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { Recaps } from "./recaps.js";

export type RecapsMethod = Extract<keyof AppMethodHandlers, `recaps.${string}`>;

export function createRecapsHandlers(recaps: Recaps): Pick<AppMethodHandlers, RecapsMethod> {
  return {
    "recaps.get": () => recaps.state(),
    "recaps.read": ({ id }) => ({ recap: recaps.read(id) }),
    "recaps.saveSettings": (patch) => recaps.saveSettings(patch),
    "recaps.remove": ({ id }) => recaps.remove(id),
    "recaps.seen": ({ id }) => recaps.seen(id),
    "recaps.watch": ({ id, at }) => recaps.watch(id, at),
    "recaps.postToDiscord": ({ id, again }) => recaps.postToDiscord(id, { again: again === true }),
    "recaps.credits": () => ({ credits: recaps.creditsForPage() }),
  };
}
