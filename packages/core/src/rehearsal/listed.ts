/**
 * Rehearsal (D-47): rule actions, and the running order's things, that would only reach Twitch or Discord
 * are listed while rehearsing, not run (engine/actions.ts `listInstead`). A chat message is not among them:
 * the chat module shows it in the chat log as not sent. Anything else that reaches Twitch is stopped by the
 * Helix client (twitch-writes.ts).
 */
import type { ActionDefinition } from "../engine/index.js";
import type { Rehearsal } from "./rehearsal.js";

/** True for an action that reaches only Twitch or Discord. */
export const reachesOutOnly = (name: string): boolean => name.startsWith("twitch.") || name.startsWith("discord.") || name === "chat.pin";

const WORD_PARAMS = ["title", "text", "message", "category", "question", "words"] as const;

/** Lists the action and returns its step's note, or null for one that runs. */
export function createRehearsalListing(
  rehearsal: Pick<Rehearsal, "notSent">,
): (definition: ActionDefinition, params: unknown, render: (template: string) => string) => string | null {
  return (definition, params, render) => {
    if (!reachesOutOnly(definition.name)) return null;
    const p = typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {};
    const words = WORD_PARAMS.map((k) => p[k]).find((v): v is string => typeof v === "string" && v.trim() !== "");
    const label = definition.label.charAt(0).toLowerCase() + definition.label.slice(1);
    rehearsal.notSent(words === undefined ? label : `${label}: "${render(words).slice(0, 120)}"`);
    return "Rehearsal: listed, not sent.";
  };
}
