/** Taking tracks out of a playlist, and the Undo that puts each back between its neighbours (shell/put-back.ts). */
import { MUSIC_LIMITS, type MusicTrackKey } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { createPlaces, placeBack, type Places } from "../shell/put-back.js";
import { countWords, keyOf, trackKey } from "./music-format.js";

type Bridge = Pick<ShowStewardBridge, "request">;

/** One for each playlist, for as long as the app is open: the message with Undo stays when its page is left. */
const places = new Map<string, Places>();
const placesOf = (id: string): Places => {
  const its = places.get(id) ?? createPlaces();
  places.set(id, its);
  return its;
};

/** All of a playlist in its order, not only the pages on screen. null: a track in it that Plex can't read. */
async function readAll(bridge: Bridge, id: string): Promise<(string | null)[]> {
  const all: (string | null)[] = [];
  for (let offset = 0; ; offset += MUSIC_LIMITS.page) {
    const { playlist, tracks } = await bridge.request("music.getPlaylist", { id, offset, limit: MUSIC_LIMITS.page });
    while (all.length < playlist.count) all.push(null);
    for (const { index, track } of tracks) all[index] = trackKey(track);
    if (offset + MUSIC_LIMITS.page >= playlist.count) return all;
  }
}
const known = (all: readonly (string | null)[]): string[] => all.filter((key) => key !== null);

/** Takes these out of the playlist, and gives back what Undo does. */
export async function takeOut(bridge: Bridge, id: string, rows: readonly { index: number; track: MusicTrackKey }[]): Promise<() => Promise<void>> {
  const order = placesOf(id).order(known(await readAll(bridge, id)));
  await bridge.request("music.playlistRemove", { id, items: rows.map((row) => ({ index: row.index, track: keyOf(row.track) })) });
  return async () => {
    const all = await readAll(bridge, id);
    let left = 0;
    for (const { track } of rows) {
      const key = trackKey(track);
      if (all.includes(key)) continue; // added again since: it stays where it is
      const { added } = await bridge.request("music.playlistAdd", { id, selection: { kind: "tracks", tracks: [keyOf(track)] } });
      if (added === 0) {
        left++;
        continue;
      }
      // It is at the end now.
      const ids = known(all);
      const place = placeBack(ids, key, order);
      const to = place === 0 ? 0 : all.indexOf(ids[place - 1]!) + 1;
      if (to < all.length) await bridge.request("music.playlistMove", { id, from: all.length, to, track: keyOf(track) });
      all.splice(to, 0, key);
    }
    if (left > 0)
      throw Object.assign(new Error(`${countWords(left, "track isn't", "tracks aren't")} in your library any more, or the playlist is full.`), {
        code: "bad_request",
      });
  };
}
