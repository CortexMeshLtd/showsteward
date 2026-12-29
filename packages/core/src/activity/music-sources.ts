/**
 * D-01: music sources in Activity. "Plex server "Attic" went offline. Its tracks were skipped." with a Fix
 * that opens the Plex page, a music folder that can't be reached with a Fix that opens Music's sources, and a line
 * for each when it is back (lesson 108).
 *
 * This follows the Plex state and the music sources as they change, and tells Activity only when what it
 * sees of a source changes. Activity itself decides whether that is news: one line per drop-out and one per
 * return, whatever the retries in between, and across restarts (activity.ts `noteMusicSource`).
 *
 * - A Plex server is away while ShowSteward is signed in and can't reach it, and back once it is connected
 *   again. Still connecting says nothing, and a sign-in that ended is Plex's own problem (the Plex page and
 *   Home say so), not the server going offline.
 * - A folder is away while the library says it can't be reached, and back once it is being read or was read
 *   since this watch began. Before its first look after a start the library calls it ready from last time,
 *   which says nothing either way.
 * - Signing out, choosing another server or removing a folder is "gone": its Fix goes, and nothing is written.
 */
import type { MusicSource, PlexState } from "@showsteward/protocol";
import type { MusicSourceNote } from "./activity.js";

type Seen = "away" | "back";

export interface MusicSourceWatch {
  /** Every Plex state (`plex.subscribe`). */
  plex(state: PlexState): void;
  /** The whole list of music sources (`musicLibrary.sources()`), each time it may have changed. */
  sources(sources: readonly MusicSource[]): void;
}

/** `since`: when the watch began (ms), so a folder's look from before it is not taken as news. */
export function createMusicSourceWatch(note: (note: MusicSourceNote) => void, since: number): MusicSourceWatch {
  let server: { key: string; name: string; seen: Seen | null } | null = null;
  /** Every folder listed, so one removed loses its Fix; `seen` null until it has been looked at. */
  const folders = new Map<string, { name: string; seen: Seen | null }>();

  return {
    plex(state) {
      const s = state.server;
      const key = s ? `plex/${s.id}` : null;
      if (server && server.key !== key) note({ key: server.key, kind: "plex", name: server.name, change: "gone" });
      if (!s || !key) {
        server = null;
        return;
      }
      if (server?.key !== key) server = { key, name: s.name, seen: null };
      server.name = s.name;
      const seen: Seen | null =
        state.account.status !== "signed-in" ? null : s.connection === "offline" ? "away" : s.connection === "connected" ? "back" : null;
      if (seen === null || seen === server.seen) return;
      server.seen = seen;
      note({ key, kind: "plex", name: s.name, change: seen });
    },

    sources(list) {
      const here = new Set<string>();
      for (const source of list) {
        if (source.provider !== "local") continue;
        here.add(source.id);
        const { status } = source;
        // Being read once it has been counted: "scanning" with no count yet is said before the folder is looked at.
        const seen: Seen | null =
          status.state === "unreachable"
            ? "away"
            : (status.state === "scanning" && status.total !== null) || (status.state === "ready" && (status.checkedAt ?? -1) >= since)
              ? "back"
              : null;
        const before = folders.get(source.id);
        folders.set(source.id, { name: source.name, seen: seen ?? before?.seen ?? null });
        if (seen === null || before?.seen === seen) continue;
        const why = status.state === "unreachable" ? status.why : null;
        note({ key: source.id, kind: "folder", name: source.name, change: seen, ...(why ? { why } : {}) });
      }
      for (const [id, folder] of folders) {
        if (here.has(id)) continue;
        folders.delete(id);
        note({ key: id, kind: "folder", name: folder.name, change: "gone" });
      }
    },
  };
}
