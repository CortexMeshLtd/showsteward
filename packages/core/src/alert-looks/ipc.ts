/** `alertLooks.*` in the app contract (decisions 72 and 76). */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { AlertLooks } from "./alert-looks.js";

export function createAlertLooksHandlers(looks: AlertLooks): Pick<AppMethodHandlers, Extract<keyof AppMethodHandlers, `alertLooks.${string}`>> {
  return {
    "alertLooks.list": () => looks.state(),
    "alertLooks.seen": ({ id }) => {
      looks.seen(id);
      return {};
    },
  };
}
