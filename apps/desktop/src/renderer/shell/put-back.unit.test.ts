import { describe, expect, it } from "vitest";
import { createPlaces, putBack } from "./put-back.js";

const list = (letters: string): { id: string }[] => [...letters].map((id) => ({ id }));
const text = (items: readonly { id: string }[]): string => items.map((x) => x.id).join("");

/** A list as its page keeps it: `out` takes one out and gives its Undo. */
function page(letters: string) {
  const places = createPlaces();
  let items = list(letters);
  return {
    text: () => text(items),
    set: (next: string) => void (items = list(next)),
    out(id: string): () => void {
      const order = places.order(items.map((x) => x.id));
      items = items.filter((x) => x.id !== id);
      return () => void (items = putBack(items, { id }, order));
    },
  };
}

describe("Undo for something taken out of a list", () => {
  it("puts everything back in its place, in whichever order it was taken out and put back", () => {
    const orders = (left: string[]): string[][] => (left.length === 0 ? [[]] : left.flatMap((x) => orders(left.filter((y) => y !== x)).map((o) => [x, ...o])));
    for (const taken of ["ab", "bc", "cd", "ad", "abc", "bcd", "abcd"])
      for (const out of orders([...taken]))
        for (const back of orders([...taken])) {
          const p = page("abcd");
          const undo = new Map(out.map((id) => [id, p.out(id)]));
          for (const id of back) undo.get(id)!();
          expect(p.text(), `out ${out.join("")}, back ${back.join("")}`).toBe("abcd");
        }
  });

  it("keeps its neighbours when the rest was moved or added to since", () => {
    const p = page("abcd");
    const undo = p.out("c");
    p.set("dabn");
    undo();
    expect(p.text()).toBe("dabcn");
    const first = p.out("d");
    p.set("nabc");
    first();
    expect(p.text()).toBe("dnabc");
  });

  it("changes nothing when it is there already, and starts the list when nothing before it is left", () => {
    expect(text(putBack(list("abc"), { id: "a" }, ["b", "a"]))).toBe("abc");
    expect(text(putBack(list("x"), { id: "c" }, ["a", "b", "c", "d"]))).toBe("cx");
  });
});
