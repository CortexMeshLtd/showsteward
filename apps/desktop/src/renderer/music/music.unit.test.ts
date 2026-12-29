import { describe, expect, it } from "vitest";
import { STUDIO_SIDEBAR, studioCrumbs, studioRouteOf, studioTitle } from "../studio/studio-routes.js";
import {
  agoWords,
  excludable,
  excludedWhen,
  folderHref,
  fullPath,
  lastsWords,
  lengthWords,
  matchParts,
  moved,
  musicRouteOf,
  musicTabOf,
  pathSteps,
  settingsPartOf,
  positionNow,
  sourceWords,
  timeWords,
  typedFolder,
} from "./music-format.js";
import { PageStore, type PageAnswer } from "./page-store.js";
import { columnsIn, movedBy, placeOf, rowNames, spanInView } from "./window-math.js";

describe("the music screens' words", () => {
  it("writes lengths and places as a player does", () => {
    expect([timeWords(0), timeWords(72.9), timeWords(3725)]).toEqual(["0:00", "1:12", "1:02:05"]);
    expect([lengthWords(211_000), lengthWords(0)]).toEqual(["3:31", ""]);
    expect([lastsWords(0), lastsWords(20_000), lastsWords(34 * 60_000), lastsWords(151 * 60_000), lastsWords(120 * 60_000)]).toEqual([
      "0 min",
      "under a minute",
      "34 min",
      "2 h 31 min",
      "2 h",
    ]);
  });

  it("says how a watched folder is", () => {
    const now = Date.UTC(2026, 11, 12, 12);
    const ready = { state: "ready" as const, checkedAt: now - 2 * 60_000, addedToday: 0 };
    expect(sourceWords({ status: ready, tracks: 412, label: "stream" }, now)).toBe("Up to date · 412 tracks · checked 2 minutes ago");
    expect(sourceWords({ status: { ...ready, addedToday: 4 }, tracks: 1, label: "stream" }, now)).toBe("Up to date · 1 track · 4 added today");
    expect(sourceWords({ status: ready, tracks: 1240, label: "listen-only" }, now)).toBe("Up to date · 1,240 tracks · skipped while you're live");
    expect(sourceWords({ status: { state: "scanning", done: 61, total: 96 }, tracks: 0, label: "stream" }, now)).toBe("Scanning · 61 of 96 files");
    expect(agoWords(now - 10_000, now)).toBe("just now");
    expect(agoWords(now - 3 * 3_600_000, now)).toBe("3 hours ago");
  });

  it("says when a track was excluded, by the calendar's days", () => {
    const now = new Date(2026, 11, 20, 0, 30);
    const at = (...d: [number, number, number, number, number]): string => excludedWhen(new Date(...d).getTime(), now);
    expect([at(2026, 11, 20, 0, 5), at(2026, 11, 19, 23, 55), at(2026, 11, 12, 9, 0), at(2025, 11, 12, 9, 0)]).toEqual([
      "Today, 00:05",
      "Yesterday",
      "12 December",
      "12 December 2025",
    ]);
  });

  it("offers Exclude only for music of the streamer's own that is playing or paused", () => {
    const track = { provider: "plex", id: "a" };
    const is = (more: object): boolean => excludable({ status: "playing", playingFrom: "queue", track, ...more } as never) !== null;
    expect([is({}), is({ status: "paused" }), is({ status: "loading" })]).toEqual([true, true, true]);
    expect([
      excludable(null) !== null,
      is({ track: null }),
      is({ status: "stopped" }),
      is({ status: "idle" }),
      is({ playingFrom: "web" }),
      is({ track: { provider: "web", id: "a" } }),
      is({ track: { provider: "app", id: "a" } }),
    ]).toEqual(Array(7).fill(false));
  });

  it("writes a folder as the streamer's computer does, whichever way its path comes", () => {
    expect(fullPath("D:\\Music\\Stream music", "Hold Music Heroes/Evening Light")).toBe("D:\\Music\\Stream music\\Hold Music Heroes\\Evening Light");
    expect(fullPath("/home/me/Music", "Hold Music Heroes")).toBe("/home/me/Music/Hold Music Heroes");
    expect(pathSteps("a/b/c")).toEqual(["a", "a/b", "a/b/c"]);
    expect(pathSteps("")).toEqual([]);
  });

  it("marks what was searched for, and treats it as words and not as a pattern", () => {
    expect(matchParts("Hold Music Heroes", "hol")).toEqual(["", "Hol", "d Music Heroes"]);
    expect(matchParts("What? (live)", "(live) ?")).toEqual(["What", "?", " ", "(live)", ""]);
    expect(matchParts("Tidewater", " ")).toEqual(["Tidewater"]);
  });

  it("finds a held row again by its item, wherever the list has moved it", () => {
    const at = (list: (string | null)[]) => (i: number) => list[i] ?? null;
    expect(placeOf({ key: "c", index: 2 }, 3, at(["b", "c", "d"]))).toBe(1);
    expect(placeOf({ key: "c", index: 0 }, 4, at(["x", "y", "z", "c"]))).toBe(3);
    expect(placeOf({ key: "c", index: 2 }, 2, at(["b", "d"]))).toBeNull();
    // There twice: the one nearest to where it was.
    expect(placeOf({ key: "c", index: 3 }, 5, at(["c", "a", "b", "d", "c"]))).toBe(4);
    // Still being read: its place is all there is.
    expect(placeOf({ key: null, index: 1 }, 3, at([null, null, null]))).toBe(1);
    expect(placeOf({ key: null, index: 3 }, 3, at([null, null, null]))).toBeNull();
    const names = rowNames([0, 1, 2, 3], at(["a", "a", null, "a"]));
    expect(names[0]).toBe("a");
    expect(new Set(names).size).toBe(4);
  });

  it("counts a track's place on from the last message, and stops at its end", () => {
    const playing = { status: "playing" as const, positionSec: 10, durationSec: 30, at: 1_000 };
    expect(positionNow(playing, 6_000)).toBe(15);
    expect(positionNow(playing, 60_000)).toBe(30);
    expect(positionNow(playing, 0)).toBe(10);
    expect(positionNow({ ...playing, status: "paused" }, 6_000)).toBe(10);
  });

  it("moves an item up and down a list", () => {
    expect(moved(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moved(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
  });
});

describe("the music library's addresses", () => {
  it("opens each page, and the list when one album, artist or playlist has no id", () => {
    expect(musicRouteOf("#music")).toEqual({ page: "songs", id: "", path: "" });
    expect(musicRouteOf("#music/album/a%20b")).toEqual({ page: "album", id: "a b", path: "" });
    expect(musicRouteOf("#music/album")).toEqual({ page: "albums", id: "", path: "" });
    // Home and Search went into Songs with decision 94; their old addresses open it.
    expect(["#music/home", "#music/search", "#music/nothing-like-it"].map((hash) => musicRouteOf(hash).page)).toEqual(["songs", "songs", "songs"]);
    expect(musicRouteOf("#music/album/%E0%A4%A").id).toBe("%E0%A4%A");
    expect(musicRouteOf(folderHref("local/stream-music", "Hold Music Heroes/100% live"))).toEqual({
      page: "folders",
      id: "local/stream-music",
      path: "Hold Music Heroes/100% live",
    });
  });

  it("puts each page under its tab, and the pages below one under none, as they have the Back bar", () => {
    expect((["songs", "artists", "albums", "folders", "plex-music"] as const).map(musicTabOf)).toEqual(["songs", "songs", "songs", "songs", "songs"]);
    expect((["playlists", "queue", "web"] as const).map(musicTabOf)).toEqual(["playlists", "queue", "web"]);
    expect((["sources", "plex", "settings", "routing"] as const).map(musicTabOf)).toEqual(Array(4).fill("sources"));
    // Choosing Plex's libraries is a part of Sources (decision 99), so Sources stays marked beside it.
    expect((["sources", "plex", "settings"] as const).map(settingsPartOf)).toEqual(["sources", "sources", "settings"]);
    expect((["artist", "album", "playlist", "favourites", "excluded", "missing", "connect-plex"] as const).map(musicTabOf)).toEqual(Array(7).fill(null));
  });

  it("is in the Studio window, and the menu's Music entry opens its library", () => {
    expect(studioRouteOf("#music/album/x")).toBe("music");
    expect(studioTitle("#music/albums", { animation: () => undefined, set: () => undefined } as never)).toBe("Studio · Music");
    expect(studioTitle("#music/missing", { animation: () => undefined, set: () => undefined } as never)).toBe("Studio · Music · Missing files");
    const entry = STUDIO_SIDEBAR.flatMap((g) => g.entries).find((e) => e.label === "Music");
    expect(entry?.route).toBe("music");
    expect(studioCrumbs("music", { label: "Missing files" })[0]).toEqual({ label: "Music", href: "#music" });
  });
});

describe("a long list's sums", () => {
  it("draws what is in view with a few more each way, and never past the ends", () => {
    expect(spanInView(10_000, 1, 50, 5_000, 500)).toEqual({ from: 94, to: 117 });
    expect(spanInView(10_000, 1, 50, -200, 500)).toEqual({ from: 0, to: 13 });
    expect(spanInView(10, 1, 50, 5_000, 500)).toEqual({ from: 9, to: 10 });
    expect(spanInView(0, 1, 50, 0, 500)).toEqual({ from: 0, to: 0 });
    expect(spanInView(14, 4, 100, 0, 100, 1)).toEqual({ from: 0, to: 12 });
  });

  it("moves by rows and columns with the keyboard", () => {
    expect(movedBy("ArrowDown", 0, 10, 4, 3)).toBe(4);
    expect(movedBy("ArrowDown", 7, 10, 4, 3)).toBe(9);
    expect(movedBy("ArrowDown", 8, 10, 4, 3)).toBe(8);
    expect(movedBy("ArrowUp", 2, 10, 4, 3)).toBe(2);
    expect(movedBy("ArrowRight", 3, 10, 4, 3)).toBe(4);
    expect(movedBy("ArrowRight", 3, 10, 1, 3)).toBeNull();
    expect(movedBy("End", 0, 10_000, 1, 10)).toBe(9_999);
    expect(movedBy("a", 0, 10, 1, 3)).toBeNull();
  });

  it("fits as many covers as the CSS grid would", () => {
    expect(columnsIn(982, 150, 16)).toEqual({ columns: 6, cell: (982 - 80) / 6 });
    expect(columnsIn(100, 150, 16)).toEqual({ columns: 1, cell: 100 });
  });
});

describe("a list read a page at a time", () => {
  /** Answers when it is told to. */
  function asker(): {
    ask: (offset: number, limit: number) => Promise<PageAnswer<string>>;
    calls: { offset: number; answer: (total: number, prefix: string) => void; fail: () => void }[];
  } {
    const calls: ReturnType<typeof asker>["calls"] = [];
    return {
      calls,
      ask: (offset, limit) =>
        new Promise((resolve, reject) =>
          calls.push({
            offset,
            answer: (total, prefix) => resolve({ total, items: Array.from({ length: Math.min(limit, total - offset) }, (_, i) => `${prefix}${offset + i}`) }),
            fail: () => reject(new Error("no")),
          }),
        ),
    };
  }
  /** Every answer that is ready has been taken in: one turn of the event loop. */
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

  it("asks only for the pages in view, once each", async () => {
    const store = new PageStore<string>(10);
    const { ask, calls } = asker();
    store.reset(ask);
    calls[0]!.answer(1_000, "a");
    await settle();
    store.want(500, 512);
    store.want(500, 512);
    expect(calls.map((c) => c.offset)).toEqual([0, 500, 510]);
    expect(store.total).toBe(1_000);
    expect(store.at(500)).toBeUndefined();
    calls[1]!.answer(1_000, "a");
    await settle();
    expect(store.at(500)).toBe("a500");
  });

  it("drops a late answer to an older question", async () => {
    const store = new PageStore<string>(10);
    const old = asker();
    const newer = asker();
    store.reset(old.ask);
    store.reset(newer.ask);
    newer.calls[0]!.answer(3, "new");
    await settle();
    old.calls[0]!.answer(99, "old");
    await settle();
    expect([store.total, store.at(0)]).toEqual([3, "new0"]);
  });

  it("keeps the rows on screen while the list is read again", async () => {
    const store = new PageStore<string>(10);
    const { ask, calls } = asker();
    store.reset(ask);
    calls[0]!.answer(30, "a");
    await settle();
    store.refresh();
    expect(store.at(5)).toBe("a5");
    calls[1]!.answer(31, "b");
    await settle();
    expect([store.total, store.at(5)]).toEqual([31, "b5"]);
  });

  it("sends changes one at a time, shows them at once, and never puts an older answer over them", async () => {
    const store = new PageStore<string>(10);
    const { ask, calls } = asker();
    store.reset(ask);
    calls[0]!.answer(4, "a");
    await settle();
    store.refresh(); // Asked before the change, answered after it.
    const sent: string[] = [];
    let first!: () => void;
    const one = store.change(
      (rows) => moved(rows, 0, 1),
      () => (sent.push("one"), new Promise<void>((resolve) => (first = resolve))),
    );
    const two = store.change(
      (rows) => moved(rows, 1, 2),
      () => (sent.push("two"), Promise.resolve()),
    );
    expect([0, 1, 2, 3].map((i) => store.at(i))).toEqual(["a1", "a2", "a0", "a3"]);
    calls[1]!.answer(4, "stale");
    await settle();
    expect(store.at(0)).toBe("a1");
    expect(sent).toEqual(["one"]);
    first();
    await Promise.all([one, two]);
    expect(sent).toEqual(["one", "two"]);
    calls[2]!.answer(4, "fresh");
    await settle();
    expect(store.at(0)).toBe("fresh0");
  });

  it("says when a page did not come, and reads it on the next try", async () => {
    const store = new PageStore<string>(10);
    const { ask, calls } = asker();
    store.reset(ask);
    calls[0]!.fail();
    await settle();
    expect(store.error).toBeInstanceOf(Error);
    store.want(0, 5);
    expect(calls).toHaveLength(1);
    store.refresh();
    calls[1]!.answer(2, "a");
    await settle();
    expect([store.error, store.at(1)]).toEqual([null, "a1"]);
  });
});

describe("typedFolder (S-M02's box)", () => {
  it("takes off spaces and the quotation marks of File Explorer's Copy as path, and nothing else", () => {
    expect(typedFolder('  "D:\\Music\\New downloads"  ')).toBe("D:\\Music\\New downloads");
    expect(typedFolder("D:\\Music")).toBe("D:\\Music");
    expect(typedFolder('D:\\My "best" songs')).toBe('D:\\My "best" songs');
  });
});
