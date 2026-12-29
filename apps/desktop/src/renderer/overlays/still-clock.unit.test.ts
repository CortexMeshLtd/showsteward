import { expect, it } from "vitest";
import { stillClock } from "./still-clock.js";

it("stands still, goes on while alerts play, and never comes to what was asked for before", () => {
  let real = 1_000;
  const waiting = new Map<number, () => void>();
  const clock = stillClock({
    now: () => real,
    set: (run) => (waiting.set(waiting.size, run), waiting.size - 1),
    clear: (handle) => void waiting.delete(handle as number),
  });
  clock.setNow(50);
  const came: string[] = [];
  const never = clock.set(() => came.push("standing still"), 10);
  clock.clear(never);
  expect(waiting.size).toBe(0);
  const from = clock.steady();
  real += 500;
  expect([clock.now(), clock.steady() - from]).toEqual([50, 0]);

  clock.run(true);
  clock.set(() => came.push("playing"), 10);
  real += 300;
  waiting.forEach((run) => run());
  expect([came, clock.steady() - from]).toEqual([["playing"], 300]);
  clock.run(false);
  real += 900;
  expect([clock.now(), clock.steady() - from]).toEqual([50, 300]);
});
