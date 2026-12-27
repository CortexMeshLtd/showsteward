/**
 * Where Web request and Run a program steps live: the rules (alerts, commands, timers and rules are
 * all rules) and the running order's parts. What is chosen or kept on this PC for them is kept while
 * a step here uses it (the fifth review, WEB5-8). Here, where the Core is put together, so the web
 * requests module needs neither the engine nor the shows.
 */
import type { ShowsSettings } from "@showsteward/protocol";
import { rulesArea, type RulesSettings } from "../engine/index.js";
import { showsArea } from "../shows/index.js";
import type { StepPlace } from "../web-and-programs/index.js";

export const rulesPlace: StepPlace<RulesSettings> = {
  area: rulesArea,
  trees: (value) => value.rules.map((rule) => rule.actions),
  map: (value, change) => ({ ...value, rules: value.rules.map((rule) => ({ ...rule, actions: change(rule.actions) })) }),
};

export const showsPlace: StepPlace<ShowsSettings> = {
  area: showsArea,
  trees: (value) => value.shows.flatMap((show) => show.parts.flatMap((part) => part.things.map((thing) => thing.action))),
  map: (value, change) => ({
    ...value,
    shows: value.shows.map((show) => ({
      ...show,
      parts: show.parts.map((part) => ({ ...part, things: part.things.map((thing) => ({ ...thing, action: change(thing.action) })) })),
    })),
  }),
};

/** Both, for the Core. */
export const STEP_PLACES: readonly StepPlace[] = [rulesPlace, showsPlace];
