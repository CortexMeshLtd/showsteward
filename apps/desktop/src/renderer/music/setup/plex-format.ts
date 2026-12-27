/** The words on the Plex screens (S-M08, S-M09, S-M10). Pure, so they are tested alone. */
import type { PlexState } from "@showsteward/protocol";
import type { Tone } from "@showsteward/ui";
import { dateLocale } from "../../language.js";

export type PlexLibrary = PlexState["libraries"][number];
export type PlexServer = NonNullable<PlexState["servers"]>[number];
export type PlexInUse = NonNullable<PlexState["server"]>;

export const countWords = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
export const tracksWords = (n: number): string => countWords(n, "track");

/** "just now", "6 minutes ago", "2 hours ago", then the day. */
export function agoWords(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${countWords(minutes, "minute")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${countWords(hours, "hour")} ago`;
  return `on ${new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "long" })}`;
}

/** Whose it is and where: "Your server · on your home network". */
export function serverPlace(server: PlexServer): string {
  return `${server.owned ? "Your server" : "Shared with you"} · ${server.local ? "on your home network" : "outside your home network"}`;
}

const ROUTE_WORDS: Readonly<Record<NonNullable<PlexInUse["route"]>, string>> = {
  home: "on your home network",
  outside: "outside your home network",
  relay: "reached through Plex's own servers, which is slow",
};

/** Where the server in use is, by the way it is reached now; as it was listed while that isn't known. */
export const routeWords = (server: PlexInUse): string => ROUTE_WORDS[server.route ?? (server.local ? "home" : "outside")];

/** S-M09's line on a server to pick. */
export function serverChoice(server: PlexServer): string {
  const libraries =
    server.musicLibraries === null
      ? ""
      : ` · ${server.musicLibraries === 0 ? "no music libraries" : countWords(server.musicLibraries, "music library", "music libraries")}`;
  return serverPlace(server) + libraries;
}

/** "8,412 tracks · 612 artists" (S-M09). */
export const librarySize = (library: PlexLibrary): string =>
  [tracksWords(library.tracks), library.artists > 0 ? countWords(library.artists, "artist") : ""].filter(Boolean).join(" · ");

/** W-13 draws albums: "3,214 tracks · 268 albums". Albums not counted yet (none, or a library kept from before): the tracks only. */
export const libraryAlbums = (library: PlexLibrary): string =>
  [tracksWords(library.tracks), library.albums > 0 ? countWords(library.albums, "album") : ""].filter(Boolean).join(" · ");

/** W-13's line on a server: "On your home network · online", "Last seen 3 hours ago". */
export function serverSeen(server: PlexServer, now: number): string {
  if (!server.online) return server.lastSeenAt === null ? "Not seen yet" : `Last seen ${agoWords(server.lastSeenAt, now)}`;
  const where = server.local ? "On your home network" : "Outside your home network";
  return [where, server.owned ? "" : "shared with you", "online"].filter(Boolean).join(" · ");
}

/** The streamer's Plex name while there is one. */
export const plexName = (account: PlexState["account"]): string | null => ("name" in account ? account.name : null);

/** What a library's line says: its dot, the words, and how far a sync is while one runs. */
export interface LibraryLook {
  dot: Exclude<Tone, "neutral" | "accent"> | null;
  text: string;
  /** 0 to 1 while it syncs. */
  progress: number | null;
}

export function libraryLook(library: PlexLibrary, online: boolean, now: number): LibraryLook {
  const { sync } = library;
  if (!library.included) return { dot: null, text: `Not included · ${tracksWords(library.tracks)}`, progress: null };
  if (!online) {
    const stopped = sync.state === "stopped" || sync.state === "syncing";
    return {
      dot: "warn",
      text: stopped
        ? `Can't be reached · sync stopped at ${sync.done.toLocaleString("en-GB")} of ${sync.total.toLocaleString("en-GB")} and will pick up where it left off`
        : `Can't be reached · ${tracksWords(library.tracks)} at the last sync`,
      progress: null,
    };
  }
  switch (sync.state) {
    case "syncing":
      return {
        dot: "info",
        text: `Syncing · ${sync.done.toLocaleString("en-GB")} of ${tracksWords(sync.total)}`,
        progress: sync.total > 0 ? sync.done / sync.total : 0,
      };
    case "stopped":
      return {
        dot: "warn",
        text: `Sync stopped at ${sync.done.toLocaleString("en-GB")} of ${sync.total.toLocaleString("en-GB")} · ${sync.why}`,
        progress: null,
      };
    case "synced":
      return {
        dot: "good",
        text: `In sync · ${tracksWords(library.tracks)} · ${countWords(library.artists, "artist")} · last synced ${agoWords(sync.at, now)}`,
        progress: null,
      };
    case "idle":
      return { dot: null, text: `Not read yet · ${tracksWords(library.tracks)}`, progress: null };
  }
}

/** "2 of 3 included · 8,768 tracks". */
export function includedWords(libraries: readonly PlexLibrary[]): string {
  const included = libraries.filter((l) => l.included);
  return `${included.length} of ${libraries.length} included · ${tracksWords(included.reduce((sum, l) => sum + l.tracks, 0))}`;
}

/** S-M09: how long reading them takes, from how many there are (about 10,000 a minute). */
export function readingWords(tracks: number): string {
  const minutes = Math.max(1, Math.round(tracks / 10_000));
  return `Reading ${tracksWords(tracks)} takes about ${minutes === 1 ? "a minute" : `${minutes} minutes`}, and you can start playing straight away.`;
}

/** The code in groups of five, so two long ones can be compared by eye. */
export const codeGroups = (code: string): string[] => code.match(/.{1,5}/gu) ?? [];

/** How long is left to approve it. */
export function codeLeft(expiresAt: number, now: number): string {
  const minutes = Math.ceil((expiresAt - now) / 60_000);
  return minutes <= 1 ? "less than a minute" : `${minutes} more minutes`;
}

/** The share of the code's 30 minutes that has gone, for the bar under it. */
export const CODE_LASTS_MS = 30 * 60_000;
export const codeSpent = (expiresAt: number, now: number): number => Math.min(1, Math.max(0, 1 - (expiresAt - now) / CODE_LASTS_MS));
