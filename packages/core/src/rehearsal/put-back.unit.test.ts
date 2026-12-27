/** Putting back what an older ShowSteward took down for a rehearsal it never ended. */
import { expect, it } from "vitest";
import { countersArea } from "../counters/index.js";
import { silentLogger } from "../ports/index.js";
import type { AreaDefinition } from "../settings/index.js";
import { createRehearsalKeeper, type RehearsalKept } from "./put-back.js";

it("puts each area, count and goal back, leaves what was made since, and says when something couldn't be", async () => {
  const area = { name: "latest", parse: (v: unknown) => v } as unknown as AreaDefinition<unknown>;
  const goal = { id: "w1", type: "goal", props: { source: "followers", kind: "followers", counts: "auto", current: 12 } };
  const saved = new Map<string, unknown>([[countersArea.name, { counters: [{ id: "deaths", value: 9, last: "x" }, { id: "new", value: 1, last: null }] }]]); // prettier-ignore
  const refuse = new Set<string>();
  const keeper = createRehearsalKeeper({
    settings: {
      get: ((a: AreaDefinition<unknown>) => saved.get(a.name)) as never,
      set: ((a: AreaDefinition<unknown>, value: unknown) =>
        refuse.has(a.name) ? Promise.reject(new Error("disk full")) : Promise.resolve(void saved.set(a.name, value))) as never,
    },
    areas: [area],
    overlay: { saved: () => ({ layouts: [{ id: "main", widgets: [goal] }] }), updateWidget: () => Promise.resolve() } as never,
    logger: silentLogger,
  });
  const kept = {
    areas: { latest: { follower: "Ann" }, unknown: {} },
    counters: [{ id: "deaths", value: 4, last: null }, { id: "gone", value: 2, last: null }],
    goals: [{ layout: "main", widget: "deleted", current: 3 }],
  } as unknown as RehearsalKept; // prettier-ignore
  expect(await keeper.putBack(kept)).toBeNull();
  expect(saved.get("latest")).toEqual({ follower: "Ann" });
  expect((saved.get(countersArea.name) as { counters: object[] }).counters).toEqual([
    { id: "deaths", value: 4, last: null },
    { id: "new", value: 1, last: null },
  ]);
  refuse.add("latest");
  expect(await keeper.putBack(kept)).toContain("could not be put back");
});
