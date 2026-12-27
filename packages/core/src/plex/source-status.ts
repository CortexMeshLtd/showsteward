import type { MusicSource, PlexState } from "@showsteward/protocol";
import { sourceId } from "./tracks.js";

/** How each included Plex library shows among the music sources (S-M10): being read, out of reach, or null for ready. */
export function plexSourceStatuses(state: PlexState): { id: string; status: MusicSource["status"] | null }[] {
  const { server, account } = state;
  if (!server) return [];
  const why =
    account.status === "needs-sign-in"
      ? account.reason
      : server.connection === "offline"
        ? (state.problem ?? `Your Plex server "${server.name}" can't be reached.`)
        : null;
  return state.libraries
    .filter((library) => library.included)
    .map(({ key, sync }) => ({
      id: sourceId(server.id, key),
      status: why !== null ? { state: "unreachable", why } : sync.state === "syncing" ? { state: "scanning", done: sync.done, total: sync.total } : null,
    }));
}
