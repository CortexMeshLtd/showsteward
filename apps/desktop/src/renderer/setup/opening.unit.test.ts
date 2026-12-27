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

it("opens on setup while it is new or open, and on the dashboard once it is put off or finished", () => {
  expect(openingOf(facts("new"))).toBe("setup");
  expect(openingOf(facts("open"))).toBe("setup");
  expect(openingOf(facts("later"))).toBe("dashboard");
  expect(openingOf(facts("finished"))).toBe("dashboard");
});

it("a window with a page of its own, and the compact strip, stay where they are", () => {
  expect(openingOf(facts("new", { hash: "#dashboard" }))).toBe("dashboard");
  expect(openingOf(facts("new", { compact: true }))).toBe("dashboard");
});

it("waits for the Core, for compact mode and for a start-up report to be settled", () => {
  expect(openingOf(facts(null))).toBe("wait");
  expect(openingOf(facts("new", { compact: null }))).toBe("wait");
  expect(openingOf(facts("new", { startup: { known: false, asks: false } }))).toBe("wait");
  expect(openingOf(facts("new", { startup: { known: true, asks: true } }))).toBe("wait");
});
