import type { AnimationDocument } from "@showsteward/protocol";
import type { AnimationPlayback, PlaybackState, playAnimation } from "@showsteward/player";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEditorPlayer } from "./editor-player.js";

// Only named, for its timers.
beforeEach(() => void vi.stubGlobal("window", {}));
afterEach(() => void vi.unstubAllGlobals());

/** A player that waits for its fonts, as playAnimation's does: asked to play meanwhile, it still says it is paused. */
function slowToLoad(onFinish: () => void) {
  let state: PlaybackState = "paused";
  let wanted = false;
  let loaded = false;
  const playback = {
    play() {
      if (loaded) state = "playing";
      else wanted = true;
    },
    pause() {
      wanted = false;
      if (state === "playing") state = "paused";
    },
    seek: () => undefined,
    stop: () => void (state = "stopped"),
    state: () => state,
    time: () => 0,
  };
  return {
    playback: playback as unknown as AnimationPlayback,
    load() {
      loaded = true;
      if (wanted && state !== "stopped") state = "playing";
    },
    finish() {
      state = "finished";
      onFinish();
    },
  };
}

function setup(finished: (play: () => void) => void = () => undefined) {
  const made: ReturnType<typeof slowToLoad>[] = [];
  const make = ((_container: unknown, _doc: unknown, options: { onFinish: () => void }) => {
    const one = slowToLoad(options.onFinish);
    made.push(one);
    return one.playback;
  }) as unknown as typeof playAnimation;
  const player = createEditorPlayer({} as HTMLElement, () => finished(() => player.play()), make);
  const show = () => player.show({ samples: {} } as unknown as AnimationDocument, {}, 0);
  return { player, made, show };
}

describe("the editor's player", () => {
  it("plays a changed document that was asked to play while the one before it was still loading its fonts", () => {
    const { player, made, show } = setup();
    show();
    player.play();
    show();
    show();
    made[2]!.load();
    expect(player.playing()).toBe(true);
  });

  it("stays still when it was paused, or had come to its end, before the document changed", () => {
    const { player, made, show } = setup();
    show();
    player.play();
    player.pause();
    show();
    made[1]!.load();
    expect(player.playing()).toBe(false);
    player.play();
    made[1]!.finish();
    show();
    made[2]!.load();
    expect(player.playing()).toBe(false);
  });

  it("goes on after a change when its end started it again (Loop)", () => {
    const { player, made, show } = setup((play) => play());
    show();
    made[0]!.load();
    player.play();
    made[0]!.finish();
    show();
    made[1]!.load();
    expect(player.playing()).toBe(true);
  });
});
