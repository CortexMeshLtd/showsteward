/** Where the dashboard window opens: on setup only when it is new or under way, and nothing else comes first. */
import { expect, it } from "vitest";
import type { SetupStatus } from "@showsteward/protocol";
import { openingOf, type OpeningFacts } from "./opening.js";

const facts = (status: SetupStatus | null, over: Partial<OpeningFacts> = {}): OpeningFacts => ({
  hash: "",
  setup: status && ({ status } as never),
  compact: false,
  startup: { known: true, asks: false },
  ...over,
});

it("waits for compact mode to be known, and for a start-up report to be settled: what was damaged is asked about first", () => {
  expect(openingOf(facts("new", { compact: null }))).toBe("wait");
  expect(openingOf(facts("new", { startup: { known: false, asks: false } }))).toBe("wait");
  expect(openingOf(facts("new", { startup: { known: true, asks: true } }))).toBe("wait");
});
