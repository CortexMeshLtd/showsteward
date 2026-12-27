import type { AnimationDocument, SoundLayer } from "@showsteward/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { hearSound, stopHearing } from "./sound-audio.js";

afterEach(() => void vi.unstubAllGlobals());

it("does not play a sound that was stopped while its file was still being read", async () => {
  let answer = (_: unknown): void => {};
  vi.stubGlobal("fetch", () => new Promise((resolve) => (answer = resolve)));
  const createElement = vi.fn(() => {
    throw new Error("it was played");
  });
  vi.stubGlobal("document", { createElement });
  const problems: string[] = [];
  const asked = hearSound("chime", {} as AnimationDocument, { asset: "chime.ogg" } as SoundLayer, (m) => problems.push(m));
  stopHearing(); // the screen was left
  answer({ ok: false, status: 404 });
  await asked;
  expect([createElement.mock.calls.length, problems]).toEqual([0, []]);
});
