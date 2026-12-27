/**
 * What is never for mods, whatever the streamer ticks (decision record 64, S-55 "Never for mods", S-22-mods): anything that
 * runs on the streamer's PC (Run a program, web requests, Home Assistant), their sign-ins, OBS and ads. A deck button is
 * judged by its action (`deckButtonNeverForMods`) and, for a command or a rule, by every step it would run, rules it runs
 * included, at each press: a rule changed after the button was ticked is judged as it is now.
 *
 * The running order is the streamer's own list, so a mod may move it on to a part that changes scenes in OBS, or does
 * anything else in it. One that runs a program, sends a web request, posts to Discord or uses Home Assistant is only
 * the streamer's to start (decision 71), by the running order's own buttons, a deck button or a rule that moves it.
 *
 * Not knowing opens nothing (lesson 31): a step this file can't name is refused too.
 */
import { actionChildren, deckButtonNeverForMods, remoteAction, type ActionNode, type DeckButton, type ShowPart } from "@showsteward/protocol";
import { ACTION_REACH } from "../assistants/index.js";

/** Rule steps never run for a mod, with why. Any OBS step is never for mods as well (`obs.` below). */
const NEVER_STEPS: Readonly<Record<string, string>> = {
  "program.run": "runs a program on the streamer's computer",
  "web.request": "sends a web request",
  "home-assistant.run": "uses Home Assistant",
  // It posts in the streamer's Discord with their webhook: a web request in all but name.
  "discord.post": "posts to the streamer's Discord",
};

/** Deck actions never for mods besides NEVER_FOR_MODS_ACTIONS and its groups: the other ad button, and what belongs to the streamer's PC. */
const NEVER_DECK: Readonly<Record<string, string>> = {
  "twitch.snooze-ad": "Ads are never for mods.",
  "warnings.show": "That opens a window on the streamer's computer, so it is never for mods.",
  "warnings.quiet": "The microphone warning is the streamer's own, so it is never for mods.",
};

/** Why one step can't run for a mod, or null. `obs`: OBS steps are allowed, as in a part of the running order. */
function stepNever(action: string, obs: boolean): string | null {
  if (action.startsWith("obs.") && !obs) return "uses OBS";
  if (Object.hasOwn(NEVER_STEPS, action)) return NEVER_STEPS[action]!;
  if (!Object.hasOwn(ACTION_REACH, action)) return "has a step ShowSteward can't check for mods";
  return null;
}

export interface RuleLookup {
  (id: string): { id: string; name: string; actions: ActionNode } | null;
}

/** The running order as it is now: its parts, and which one it is in; -1 before it has started. Null: there is none. */
export interface ShowNow {
  parts: readonly Pick<ShowPart, "id" | "name" | "things">[];
  at: number;
}
/** For a list of what a mod may ever press: what the running order would do is judged when it is pressed. */
export const ANY_PART = "any part";
type Show = ShowNow | null | typeof ANY_PART;

/** The part a move goes to; null: none. */
const partAfter = (show: ShowNow, move: "next" | "back" | "start"): ShowNow["parts"][number] | null =>
  show.parts[move === "start" ? 0 : show.at + (move === "next" ? 1 : -1)] ?? null;

/** Why a mod can't move the running order to this part, in plain words; null when they can. */
export function partNeverForMods(part: Pick<ShowPart, "name" | "things"> | null, rules: RuleLookup): string | null {
  for (const thing of part?.things ?? []) {
    // What moves a show does nothing from inside one (shows.ts), so it is not followed here.
    const why = stepsNever(thing.action, null, rules, ANY_PART, true);
    if (why) return `The part "${part!.name}" can only be started by the streamer: ${why.charAt(0).toLowerCase()}${why.slice(1)}`;
  }
  return null;
}

const SHOW_MOVES: Readonly<Record<string, "next" | "back" | "start">> = { "show.next": "next", "show.back": "back", "show.start": "start" };

/**
 * Why this rule (with the rules it runs) can't run for a mod, in plain words; null when it can. A rule that runs a rule
 * that has gone is refused, as is one that runs itself round in a circle beyond what can be followed. One that moves the
 * running order is judged by the part it moves to; by every part when it moves more than once or waits, as the show may
 * be anywhere by then.
 */
export function ruleNeverForMods(ruleId: string, rules: RuleLookup, show: Show): string | null {
  return stepsNever(null, ruleId, rules, show, false);
}

function stepsNever(first: ActionNode | null, ruleId: string | null, rules: RuleLookup, show: Show, obs: boolean): string | null {
  const seen = new Set<string>();
  const moves: ("next" | "back" | "start")[] = [];
  let waits = false;
  const walk = (node: ActionNode, name: string | null, depth: number): string | null => {
    if (node.type === "wait") waits = true;
    if (node.type === "action") {
      if (node.action === "rule.run") {
        const next = (node.params as { rule?: unknown }).rule;
        if (typeof next !== "string") return "It runs a rule that isn't chosen.";
        return visit(next, depth + 1);
      }
      if (Object.hasOwn(SHOW_MOVES, node.action)) moves.push(SHOW_MOVES[node.action]!);
      const why = stepNever(node.action, obs);
      return why ? `${name === null ? "It" : `"${name}"`} ${why}, which is never for mods.` : null;
    }
    for (const child of actionChildren(node)) {
      const why = walk(child, name, depth);
      if (why) return why;
    }
    return null;
  };
  const visit = (id: string, depth: number): string | null => {
    if (seen.has(id)) return null;
    if (depth > 20) return "It runs too many rules in a row to check.";
    seen.add(id);
    const rule = rules(id);
    if (!rule) return "It runs a rule that has been deleted.";
    return walk(rule.actions, rule.name, depth);
  };
  const why = first ? walk(first, null, 0) : ruleId === null ? null : visit(ruleId, 0);
  if (why || show === null || show === ANY_PART || moves.length === 0) return why;
  const parts = moves.length > 1 || waits ? show.parts : [partAfter(show, moves[0]!)];
  for (const part of parts) {
    const never = partNeverForMods(part, rules);
    if (never) return never;
  }
  return null;
}

/** Why a mod can't press this deck button of the running order's now; null when they can. */
function showButtonNever(action: string, rules: RuleLookup, show: Show): string | null {
  if (show === null || show === ANY_PART) return null;
  if (action === "shows.next") return partNeverForMods(partAfter(show, "next"), rules);
  if (action === "shows.back") return partNeverForMods(partAfter(show, "back"), rules);
  // Ending it starts nothing, and asks the streamer when it ends the stream.
  if (action === "shows.start-end") return show.at < 0 ? partNeverForMods(partAfter(show, "start"), rules) : null;
  return null;
}

/**
 * Why a mod can't press this button now, in plain words; null when they can. `forMods` must be set, the action must not
 * be one never for mods, a button held down is the streamer's (its "up" would have no owner, lesson 19), and a command or
 * rule is judged by what it would run.
 */
export function deckPressNever(button: DeckButton, rules: RuleLookup, show: Show): string | null {
  if (button.forMods !== true) return "The streamer hasn't let mods press that button.";
  const never = deckButtonNeverForMods(button) ?? (Object.hasOwn(NEVER_DECK, button.action) ? NEVER_DECK[button.action]! : null);
  if (never) return never;
  const info = remoteAction(button.action);
  if (!info) return "That can't be a deck button.";
  if (info.kind === "hold") return "A button that is held down can't be pressed from the mod view.";
  if (info.kind === "slider") return "A slider can't be pressed from the mod view.";
  if (button.action === "commands.run" || button.action === "rules.run") {
    const target = button.input.target;
    if (!target) return "That button has nothing chosen to run.";
    return ruleNeverForMods(target, rules, show);
  }
  return showButtonNever(button.action, rules, show);
}
