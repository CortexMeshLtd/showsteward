import { expect, it } from "vitest";
import { ownCopyName } from "./edit-theme-format.js";

it("names the copy of a built-in theme so that no two are the same (S-O76)", () => {
  const own = (...names: string[]) => names.map((name, i) => ({ id: `own-${i}`, name }));
  expect(ownCopyName("Marquee", [])).toBe("My Marquee");
  expect(ownCopyName("Marquee", own("my marquee", "My Marquee 2", "My Neon"))).toBe("My Marquee 3");
});
