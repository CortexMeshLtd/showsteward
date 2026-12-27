/**
 * Which starter rules have been offered to this install, in the `starter-rules` settings area.
 *
 * A starter rule is offered once. After that it belongs to the streamer: edited, turned off or
 * deleted, it is never put back or changed. A later ShowSteward that ships a new starter rule (a
 * new id) offers just that one.
 */
import { isRuleId } from "../engine/index.js";
import { defineArea } from "../settings/index.js";

export interface StarterRulesSettings {
  /** Ids of starter rules already offered, whether or not they are still there. */
  offered: string[];
}

const MAX_OFFERED = 500;

export const starterRulesArea = defineArea<StarterRulesSettings>({
  name: "starter-rules",
  version: 1,
  defaults: { offered: [] },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("starter rules settings must be an object");
    const { offered = [] } = data as { offered?: unknown };
    if (!Array.isArray(offered) || offered.length > MAX_OFFERED) throw new Error(`offered must be a list of at most ${MAX_OFFERED} rule ids`);
    if (!offered.every(isRuleId)) throw new Error("offered must hold rule ids only");
    return { offered: [...new Set(offered)] };
  },
});
