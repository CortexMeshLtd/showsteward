/** S-47's words that depend on the state, kept apart from the page so they are tested alone. */
import { DISCORD_POSTS, type DiscordState } from "@showsteward/protocol";

/** Discord's page, under Integrations. */
export const DISCORD_ROUTE = "#integrations/discord";
export const isDiscordRoute = (hash: string): boolean => hash === DISCORD_ROUTE || hash.startsWith(`${DISCORD_ROUTE}/`);

/** "2 of 4 posts on". */
export function postsOn(state: DiscordState): string {
  const on = DISCORD_POSTS.filter((p) => state.posts[p].on).length;
  return `${on} of ${DISCORD_POSTS.length} posts on`;
}

/** The webhook, as the page and the card name it: Discord doesn't tell a webhook its channel's name. */
export function hookName(state: DiscordState): string {
  return state.hook?.name ? `“${state.hook.name}”` : "Your webhook";
}

/** The line under "Posts to". */
export function postsTo(state: DiscordState): string {
  if (!state.hook) return "";
  const which = state.hook.name ? `The channel of the webhook “${state.hook.name}”` : "The channel of your webhook";
  return `${which}, with the address ending …${state.hook.ending}`;
}

/**
 * UX-147: the status chip on Discord's card on Integrations, as the donation services have one, and the word Home's
 * "What's set up" row uses for it, so the two never disagree. Null while no webhook is connected.
 */
export function discordChip(state: DiscordState): { tone: "good" | "warn" | "neutral"; icon?: "check"; text: string } | null {
  if (!state.hook) return null;
  if (state.needs) return { tone: "warn", text: "Needs you" };
  if (state.failed) return { tone: "warn", text: "A post failed" };
  if (DISCORD_POSTS.every((p) => !state.posts[p].on)) return { tone: "neutral", text: "Nothing is posted" };
  return { tone: "good", icon: "check", text: "Connected" };
}

/** The card's line on Integrations. */
export function cardLine(state: DiscordState): string {
  if (state.needs === "gone") return "Discord says the address is gone";
  if (state.needs === "missing") return "The address needs pasting again";
  return `${hookName(state)} · ${postsOn(state)}`;
}

/** What waits, when Discord hasn't taken it yet. */
export function waitingLine(state: DiscordState): string | null {
  if (state.waiting === 0 || state.needs) return null;
  return state.waiting === 1 ? "1 post is waiting to go to Discord." : `${state.waiting} posts are waiting to go to Discord.`;
}

/** Until one does. */
export const discordFailedTitle = ({ what }: { what: string }): string => `“${what}” didn't reach Discord`;

/** Discord shows `\_` as `_`, and a role's ping by its name: the preview does the same with what is sent. */
export const asDiscordShows = (content: string): string => content.replace(/<@&\d+>/g, "@your role").replace(/\\([^A-Za-z0-9\s])/g, "$1");
