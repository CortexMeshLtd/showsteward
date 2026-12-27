/** Raid welcome as windows see it: the `raidWelcome.*` methods. The `raidWelcome.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { RaidWelcome } from "./raid-welcome.js";

export type RaidWelcomeMethod = Extract<keyof AppMethodHandlers, `raidWelcome.${string}`>;

export function createRaidWelcomeHandlers(raids: RaidWelcome): Pick<AppMethodHandlers, RaidWelcomeMethod> {
  return {
    "raidWelcome.get": () => raids.state(),
    "raidWelcome.prepare": ({ eventId }) => raids.prepare(eventId),
    "raidWelcome.welcome": ({ eventId, ticks }) => raids.welcome(eventId, ticks),
    "raidWelcome.stopClip": () => raids.stopClip(),
    "raidWelcome.retry": ({ kind }) => raids.retry(kind),
    "raidWelcome.cancelShoutout": ({ eventId }) => raids.cancelShoutout(eventId),
    "raidWelcome.dismiss": () => raids.dismiss(),
    "raidWelcome.saveSettings": ({ settings }) => raids.saveSettings(settings),
    "raidWelcome.checkSource": () => raids.checkSource(),
    "raidWelcome.addSource": () => raids.addSource(),
    "raidWelcome.tryClip": () => raids.tryClip(),
  };
}
