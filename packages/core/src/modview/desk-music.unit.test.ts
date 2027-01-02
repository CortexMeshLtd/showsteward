/** What a mod is told when they start or skip the music, and what Activity then says of it: only what really happened. */
import { describe, expect, it } from "vitest";
import type { ModTick, MusicStateView } from "@showsteward/protocol";
import { silentLogger } from "../ports/index.js";
import { createModDesk, type ModDeskDeps } from "./desk.js";
import type { ModActor } from "./types.js";

const MINA: ModActor = {
  who: { userId: "7", login: "modmina", name: "ModMina" },
  level: "custom",
  ticks: new Set<ModTick>(["live.music"]),
  panicAllowed: false,
  device: "phone",
  session: "session-1",
  held: null,
};

/** The desk with music that is so once it was asked for something. */
function start(after: Pick<MusicStateView, "status" | "playingFrom">) {
  const lines: string[] = [];
  const nothing = { subscribe: () => () => undefined, list: () => [], state: () => ({}) };
  const deps = {
    call: (name: string) => Promise.resolve(name === "music.get" ? after : null),
    activity: { ...nothing, noteMod: ({ words }: { words: (string | [string])[] }) => void lines.push(words.flat().join("")) },
    wheels: nothing,
    games: nothing,
    giveaways: { ...nothing, state: () => ({ now: null, saved: [] }) },
    points: { ...nothing, bookOwner: () => "1001" },
    quotes: nothing,
    regulars: nothing,
    chatFilters: nothing,
    chat: { entries: () => [], subscribe: () => () => undefined },
    mixer: nothing,
    streamer: () => ({ login: "comedymonkey", name: "ComedyMonkey" }),
    clock: { now: () => new Date(1_800_000_000_000) },
    logger: silentLogger,
    setTimer: () => () => undefined,
  } as unknown as ModDeskDeps;
  const desk = createModDesk(deps);
  desk.start();
  const press = async (action: "play" | "pause" | "next") => {
    const answer = await desk.act(MINA, { type: "music.control", do: action });
    return [answer.ok, answer.words];
  };
  return { press, lines };
}

describe("the music for mods", () => {
  it.each([
    ["play", "Music playing.", "played the music"],
    ["next", "Next track.", "skipped to the next track"],
  ] as const)("%s says what came of it", async (action, done, line) => {
    for (const status of ["playing", "loading"] as const) {
      const plays = start({ status, playingFrom: "queue" });
      expect(await plays.press(action)).toEqual([true, done]);
      expect(plays.lines).toEqual([expect.stringContaining(line)]);
    }
    // Nothing viewers may hear: it is said, and no line says that they started it.
    for (const status of ["idle", "stopped"] as const) {
      const silent = start({ status, playingFrom: "queue" });
      expect(await silent.press(action)).toEqual([true, "There was nothing to play."]);
      expect(silent.lines).toEqual([]);
    }
    // A site in the web player starts a moment after it was asked.
    expect(await start({ status: "paused", playingFrom: "web" }).press(action)).toEqual([true, done]);
  });
});
