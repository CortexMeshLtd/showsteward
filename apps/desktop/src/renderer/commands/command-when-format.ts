/**
 * "When it runs" as one line (S-13, decision 99): what the command editor says while that part is folded. It
 * names who and the cooldown and price always, and everything else only when it isn't the usual, so nothing the
 * streamer set is hidden by the fold. Pure.
 */
import { commandPriceShortLine, type CommandPermissionLevel, type Condition, type Trigger } from "@showsteward/protocol";
import { conditionTitle, lowerFirst, type RuleLabels } from "../rules/rule-words.js";
import { priceWords } from "../points/points-format.js";
import { alsoStarts, duration, readNumber, whoCanUse } from "./commands-format.js";

export interface WhenItRuns {
  /** The command's name without "!", for the ready-made line of a price. */
  name: string;
  permission: CommandPermissionLevel;
  /** The picked roles' names. */
  roleNames: readonly string[];
  /** As typed: seconds for everyone, minutes for each viewer. */
  cooldown: string;
  userCooldown: string;
  modsSkip: boolean;
  liveOnly: boolean;
  /** `currency`: its name. */
  price: { on: boolean; amount: string; currency: string; short: string };
  /** Viewer points are switched off, so a price takes nothing. */
  pointsOff: boolean;
  /** The group it is in: what it takes from it, and whether it is on. */
  group: {
    name: string;
    enabled: boolean;
    who: { permission: CommandPermissionLevel; roleNames: readonly string[] } | null;
    wait: { cooldownSeconds: number; userCooldownSeconds: number } | null;
  } | null;
  triggers: readonly Trigger[];
  checks: readonly Condition[];
  checksMode: "all" | "any";
  /** The cooldown for every command, in words; null for none. */
  shared: string | null;
  /** The points' name a big win's check is in. */
  pointsName?: string;
}

/** A new command's own cooldown for each viewer: the usual, so it isn't said. */
const USUAL_EACH_SECONDS = 60;

/** "10 s cooldown", "10 s cooldown, 2 min each", "60 s each cooldown", "no cooldown". `usualEach` isn't said. */
function cooldownWords(all: number, each: number, usualEach: number): string {
  if (all <= 0 && each <= 0) return "no cooldown";
  if (all <= 0) return `cooldown of ${duration(each)} each`;
  if (each === usualEach) return `${duration(all)} cooldown`;
  return each <= 0 ? `${duration(all)} cooldown, none each` : `${duration(all)} cooldown, ${duration(each)} each`;
}

/** The boxes as typed: a number that can't be read yet is said as it is, never as another one. */
function typedCooldown(cooldown: string, userCooldown: string): string {
  const all = readNumber(cooldown, "a number");
  const each = readNumber(userCooldown, "a number");
  if (all.ok && each.ok) return cooldownWords(all.value, Math.round(each.value * 60), USUAL_EACH_SECONDS);
  return "a cooldown that isn't a number";
}

function checksWords(when: WhenItRuns, labels: RuleLabels): string {
  const [first] = when.checks;
  if (!first) return "";
  const head = `only if ${lowerFirst(conditionTitle(first, when.pointsName, labels.roleName))}`;
  const more = when.checks.length - 1;
  if (more === 0) return head;
  return when.checksMode === "any"
    ? `${head}, or ${more} other ${more === 1 ? "check" : "checks"}`
    : `${head}, and ${more} more ${more === 1 ? "check" : "checks"}`;
}

function priceLine(when: WhenItRuns): string {
  const { on, amount, currency, short } = when.price;
  if (!on) return "free";
  if (when.pointsOff) return "free while viewer points are off";
  const n = readNumber(amount, "a number");
  const price = n.ok ? priceWords(n.value, currency) : `a price that isn't a number`;
  if (short.trim() === "") return `${price}, nothing said when short`;
  return short === commandPriceShortLine(when.name) ? price : `${price}, your own words when short`;
}

/** "Everyone · 10 s cooldown · free", with everything else that isn't the usual after it. */
export function whenItRunsWords(when: WhenItRuns, labels: RuleLabels): string {
  const { group } = when;
  const { permission, roleNames } = group?.who ?? when;
  const who = whoCanUse(permission, roleNames).text;
  return [
    who.charAt(0).toUpperCase() + who.slice(1),
    group?.wait ? cooldownWords(group.wait.cooldownSeconds, group.wait.userCooldownSeconds, 0) : typedCooldown(when.cooldown, when.userCooldown),
    priceLine(when),
    when.modsSkip ? "" : "mods wait too",
    when.liveOnly ? "only while you're live" : "",
    group ? (group.enabled ? `in the group ${group.name}` : `its group ${group.name} is off`) : "",
    alsoStarts(when.triggers, labels),
    checksWords(when, labels),
    when.shared ? `every command: ${when.shared}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Whether what the Core refused is in "When it runs" without being one of its boxes: its group, triggers or checks. */
export const refusedInWhen = (message: string): boolean =>
  /^(The other triggers|The checks)\b|^That group no longer exists\b|^This rule is not valid: (trigger|check)\b/i.test(message);
