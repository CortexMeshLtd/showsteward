import { expect, it } from "vitest";
import { atWorkOn } from "./index.js";
import { networkAtRest, pretendTime } from "./testing.js";

it("no time passes while another thread or program of ours is at work, when the test asks for that", async () => {
  for (const threads of [true, false]) {
    const time = pretendTime(undefined, { threads });
    let answer = (_: string): void => undefined;
    const work = atWorkOn("reading a song", new Promise<string>((resolve) => (answer = resolve)));
    let gaveUp = false;
    time.schedule(() => (gaveUp = true), 1_000);
    const passed = time.advance(5_000);
    for (let turn = 0; turn < 100; turn++) await new Promise((resolve) => setImmediate(resolve));
    expect(gaveUp).toBe(!threads);
    answer("read");
    expect(await work).toBe("read");
    await passed;
    expect(gaveUp).toBe(true);
    time.restore();
  }
});

it("waits as long as one thing after another is finished, and gives up on one that never is", async () => {
  /** A slow computer: 15 seconds go by between two looks. */
  let at = 0;
  const now = (): number => (at += 15_000);
  const songs = Array.from({ length: 5 }, () => {
    let read = (): void => undefined;
    const work = atWorkOn("reading a song", new Promise<void>((resolve) => (read = resolve)));
    return { work, read };
  });
  const rest = networkAtRest({ threads: true, now });
  for (const { work, read } of songs) {
    read();
    await work;
    await new Promise((resolve) => setImmediate(resolve));
  }
  await rest;
  expect(at).toBeGreaterThan(40_000);

  let end = (): void => undefined;
  const never = atWorkOn("reading a song", new Promise<void>((resolve) => (end = resolve)));
  await expect(networkAtRest({ threads: true, now })).rejects.toThrow("Nothing came to rest: reading a song");
  end();
  await never;
});
