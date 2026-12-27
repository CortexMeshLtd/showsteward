import type { AppMethodHandlers } from "@showsteward/protocol";
import type { Warnings } from "./warnings.js";

type WarningsMethod = Extract<keyof AppMethodHandlers, `warnings.${string}`>;

/** D-45, S-42, S-48. */
export function createWarningsHandlers(warnings: Warnings): Pick<AppMethodHandlers, WarningsMethod> {
  return {
    "warnings.get": () => warnings.state(),
    "warnings.saveSettings": ({ settings }) => warnings.saveSettings(settings),
    "warnings.quiet": () => warnings.quiet(),
    "warnings.moreTime": () => warnings.moreTime(),
    "warnings.switchTo": ({ scene }) => warnings.switchTo(scene),
    "warnings.adBack": () => warnings.adBack(),
    "warnings.showOne": () => warnings.showOne(),
    "warnings.hear": () => warnings.hear(),
  };
}
