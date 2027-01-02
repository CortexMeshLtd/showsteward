import { expect, it } from "vitest";
import { deletedText } from "./animations-format.js";

it("says once it is deleted what plays instead", () => {
  const raid = { kind: "alert", name: "Raid", theme: "Sunday quilt", now: "Cosy · Raid" } as const;
  expect(deletedText({ changed: [raid] })).toBe("Raid alert now plays Cosy · Raid in Sunday quilt.");
  expect(deletedText({ changed: [{ kind: "command", name: "hype", now: null } as never] })).toBe("!hype plays no animation now.");
  expect(deletedText({ changed: [raid, raid] })).toMatch(/^2 places/);
  expect(deletedText({ changed: [] })).toBeUndefined();
});
