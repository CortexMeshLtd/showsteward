/** Viewers as windows see them: the `regulars.*` methods. The `regulars.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { Regulars } from "./regulars.js";

export type RegularsMethod = Extract<keyof AppMethodHandlers, `regulars.${string}`>;

export function createRegularsHandlers(regulars: Regulars): Pick<AppMethodHandlers, RegularsMethod> {
  return {
    "regulars.get": () => regulars.state(),
    "regulars.list": (params) => regulars.list(params),
    "regulars.person": ({ id }) => regulars.person(id),
    "regulars.talkedThisStream": ({ find }) => regulars.talkedThisStream(find),
    "regulars.setNote": ({ who, note }) => regulars.setNote(who, note),
    "regulars.forget": ({ id }) => regulars.forget(id),
    "regulars.saveSettings": ({ settings }) => regulars.saveSettings(settings),
    "regulars.saveRole": (params) => regulars.saveRole(params),
    "regulars.deleteRole": ({ id }) => regulars.deleteRole(id),
    "regulars.roleUse": ({ id }) => regulars.roleUse(id),
    "regulars.giveRole": ({ who, role, has }) => regulars.giveRole(who, role, has),
  };
}
