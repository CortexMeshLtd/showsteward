/**
 * {game} and {uptime} for chat messages (S-13 "Variables you can use").
 *
 * - {game}: the stream's category, as the channel shows it now (channel-memory.ts: read at the sign-in and when the
 *   stream starts, and moved by Twitch's own updates). Empty until Twitch has answered, and for a channel just signed in to.
 * - {uptime}: how long the stream has been live, from the stream-status module ("1h 23m");
 *   "offline" when it is not live.
 */
import type { Clock } from "../ports/index.js";

export interface ChannelVariablesDeps {
  /** The category the signed-in channel shows now, or null while it isn't known or there is none. */
  game: () => string | null;
  /** When the stream went live (ms since the Unix epoch), or null when it is not live. */
  liveSince: () => number | null;
  clock: Clock;
}

/** "1h 23m", "12m", "45s". */
export function formatUptime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${total}s`;
}

/** {game} and {uptime} now. */
export function channelVariables(deps: ChannelVariablesDeps): { game: string; uptime: string } {
  const since = deps.liveSince();
  return { game: (deps.game() ?? "").slice(0, 100), uptime: since === null ? "offline" : formatUptime(deps.clock.now().getTime() - since) };
}
