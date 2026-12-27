import { expect, it } from "vitest";
import { createChangeQueue } from "./change-queue.js";

interface S {
  a: number;
  list: string[];
}

it("two quick changes are sent one after the other, each on what the last one left", async () => {
  const shown: S[] = [];
  const queue = createChangeQueue<S>((s) => shown.push(s));
  queue.follow({ a: 1, list: [] });
  const add = (word: string) =>
    queue.change(
      (s) => ({ ...s, list: [...s.list.filter((w) => w !== word), word] }),
      (s) => Promise.resolve({ ...s, list: [...s.list, word] }),
    );
  const both = [add("one"), add("two")];
  expect(shown.at(-1)?.list).toEqual(["one", "two"]);
  expect(await Promise.all(both)).toEqual([null, null]);
  expect(queue.now()?.list).toEqual(["one", "two"]);
});

it("a refused change takes only itself back, and says why", async () => {
  const queue = createChangeQueue<S>(() => undefined);
  queue.follow({ a: 1, list: [] });
  const refused = queue.change(
    (s) => ({ ...s, a: 2 }),
    () => Promise.reject(new Error("no")),
  );
  const kept = queue.change(
    (s) => ({ ...s, list: ["one"] }),
    (s) => Promise.resolve({ ...s, list: ["one"] }),
  );
  expect(queue.now()).toEqual({ a: 2, list: ["one"] });
  expect(await refused).toEqual(expect.any(String));
  expect(await kept).toBeNull();
  expect(queue.now()).toEqual({ a: 1, list: ["one"] });
});
