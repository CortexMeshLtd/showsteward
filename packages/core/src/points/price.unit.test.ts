/**
 * A command's price (S-13 "Costs points"; decision record 60): read back from the command's rule by the simple form, and
 * when a run counts as seen. Paying it is in tests/features.
 */
import { commandPriceShortLine } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { commandRuleParts, parseCommand, readCommand } from "../commands/index.js";
import { type Rule } from "../engine/index.js";
import { runPlays } from "./price.js";

const NO_SHARED = { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0 };
const price = { on: true, amount: 100, currency: "coins", short: commandPriceShortLine("hype") };

describe("the simple form", () => {
  it("reads a price back from the command's rule, on or switched off", () => {
    for (const p of [price, { ...price, on: false }, null]) {
      const command = parseCommand({ id: "c1", name: "hype", reply: "Hype!", cooldownSeconds: 30, userCooldownSeconds: 0, price: p });
      const rule = { id: "c1", ...commandRuleParts(command, NO_SHARED), meta: { tags: [], createdAt: 0, updatedAt: 0 } } as unknown as Rule;
      const read = readCommand(rule, NO_SHARED);
      expect(read.editable).toBe(true);
      expect(read.command.price).toEqual(p);
      // The price check is the last: nothing else is stopped by it.
      expect(rule.conditions.at(-1)?.kind === "points").toBe(p?.on === true);
    }
  });
});

describe("paying for a command", () => {
  it("counts a run as seen when one play had its turn, and as dropped when none did or Panic stopped it first", () => {
    expect(runPlays(["dropped", "played"], "completed")).toBe("shown");
    expect(runPlays(["bundled"], "completed")).toBe("shown");
    expect(runPlays(["dropped", "timed-out", "not-shown"], "completed-with-failures")).toBe("dropped");
    expect(runPlays([], "cancelled")).toBe("dropped");
    // A command with nothing on stream (a reply sent straight away) is not refunded.
    expect(runPlays([], "completed")).toBe("none");
  });
});
