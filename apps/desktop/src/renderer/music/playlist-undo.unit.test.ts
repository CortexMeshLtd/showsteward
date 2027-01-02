import { describe, expect, it } from "vitest";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { takeOut } from "./playlist-undo.js";

const track = (id: string) => ({ provider: "local" as const, id });
let made = 0;

/** Playlists as the Core keeps them: a track once in each, added at the end, and a place that must still hold the track named. */
function core(start: readonly string[]) {
  const list = [...start];
  const refused = new Set<string>();
  const at = (index: number, id: string): void => {
    if (list[index] !== id) throw new Error("That playlist has changed since you opened it. Try again.");
  };
  const answers = {
    "music.getPlaylist": ({ offset = 0, limit = 100 }: { offset?: number; limit?: number }) => ({
      playlist: { count: list.length },
      tracks: list.slice(offset, offset + Math.min(limit, 200)).map((id, i) => ({ index: offset + i, track: track(id) })),
    }),
    "music.playlistRemove": ({ items }: { items: { index: number; track: { id: string } }[] }) => {
      for (const { index, track: t } of items) at(index, t.id);
      const going = new Set(items.map((i) => i.index));
      list.splice(0, list.length, ...list.filter((_, i) => !going.has(i)));
      return null;
    },
    "music.playlistAdd": ({ selection }: { selection: { tracks: { id: string }[] } }) => {
      const fresh = selection.tracks.filter((t) => !list.includes(t.id) && !refused.has(t.id));
      list.push(...fresh.map((t) => t.id));
      return { added: fresh.length };
    },
    "music.playlistMove": ({ from, to, track: t }: { from: number; to: number; track: { id: string } }) => {
      at(from, t.id);
      list.splice(to, 0, ...list.splice(from, 1));
      return null;
    },
  };
  const request = ((method: keyof typeof answers, params: never) =>
    new Promise((done) => done(answers[method](params)))) as unknown as ShowStewardBridge["request"];
  const id = `list-${(made += 1)}`;
  const out = (...ids: string[]) =>
    takeOut(
      { request },
      id,
      ids.map((x) => ({ index: list.indexOf(x), track: track(x) })),
    );
  return { list, refused, out };
}

describe("Undo for tracks taken out of a playlist", () => {
  it("puts them back between their neighbours, whatever else was taken out, put back, moved or added since", async () => {
    const { list, out } = core(["a", "b", "c", "d", "e"]);
    const c = await out("c");
    const b = await out("b");
    await c();
    await b();
    expect(list).toEqual(["a", "b", "c", "d", "e"]);
    // Several together, with one of the others gone, one added and one moved since.
    const some = await out("b", "d");
    await out("a");
    list.splice(0, 2, "e", "c", "new");
    await some();
    expect(list).toEqual(["b", "e", "c", "d", "new"]);
  });

  it("reads a long playlist to its end", async () => {
    const all = Array.from({ length: 450 }, (_, i) => `t${i}`);
    const { list, out } = core(all);
    const undo = await out("t0", "t210", "t449");
    expect(list).toHaveLength(447);
    await undo();
    expect(list).toEqual(all);
  });

  it("leaves one that was added again where it is, puts back the rest, and says so when one can't be", async () => {
    const { list, refused, out } = core(["a", "b", "c", "d"]);
    const undo = await out("a", "b", "c");
    list.push("a");
    refused.add("b");
    await expect(undo()).rejects.toThrow("1 track isn't in your library any more, or the playlist is full.");
    expect(list).toEqual(["d", "a", "c"]);
  });
});
