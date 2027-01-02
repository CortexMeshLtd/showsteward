/** What a rule notes about the music it started or skipped: only what really happened. */
import { expect, it } from "vitest";
import type { ActionContext } from "../engine/index.js";
import { createMusicActions, type MusicActionDeps } from "./actions.js";

it("a rule that turns the music the other way round pauses a song that is still loading", async () => {
  let on = true;
  const music = {
    state: () => ({ nowPlaying: { status: "loading" }, playingFrom: "queue" }),
    isPlaying: () => on,
    play: () => Promise.resolve(void (on = true)),
    pause: () => void (on = false),
  };
  const { control } = createMusicActions({ music } as unknown as MusicActionDeps);
  const notes: string[] = [];
  const ctx = { test: false, note: (words: string) => void notes.push(words) } as unknown as ActionContext;
  await control.run({ do: "toggle" }, ctx);
  await control.run({ do: "toggle" }, ctx);
  expect(notes).toEqual(["Music paused", "Music playing"]);
});
