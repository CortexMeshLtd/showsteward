/** The quote book as windows see it: the `quotes.*` methods. The `quotes.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import type { Quotes } from "./quotes.js";

export type QuotesMethod = Extract<keyof AppMethodHandlers, `quotes.${string}`>;

export function createQuotesHandlers(quotes: Quotes): Pick<AppMethodHandlers, QuotesMethod> {
  return {
    "quotes.get": () => quotes.state(),
    "quotes.list": (params) => quotes.list(params),
    "quotes.add": (params) => quotes.add(params),
    "quotes.edit": (params) => quotes.edit(params),
    "quotes.remove": ({ id }) => quotes.remove(id),
    "quotes.closeGaps": () => quotes.closeGaps(),
    "quotes.saveSettings": ({ settings }) => quotes.saveSettings(settings),
    "quotes.saveCsv": ({ path }) => quotes.saveCsv(path),
  };
}
