import { describe, expect, it } from "vitest";
import type { AssetUse } from "@showsteward/protocol";
import { usedWords, assetUseHref } from "./assets-format.js";

describe("the media library's words (S-A03, S-A04)", () => {
  it("says where a file is used, from its uses when known and its count otherwise", () => {
    const uses: AssetUse[] = [
      { where: "animation", id: "a", name: "A" },
      { where: "animation", id: "b", name: "B" },
      { where: "alert", id: "alert-cheer", name: "Cheer alert" },
    ];
    expect(usedWords(0)).toBe("Not used");
    expect(usedWords(3, uses)).toBe("Used in 2 animations and 1 alert");
    expect(usedWords(1, uses.slice(0, 1))).toBe("Used in 1 animation");
    expect(usedWords(4)).toBe("Used in 4 places");
    const logo: AssetUse = { where: "overlay", id: "w-logo", name: "Image: Channel logo" };
    expect(usedWords(1, [logo])).toBe("Used in 1 overlay widget");
    expect(assetUseHref(logo)).toBe("#overlay-layout/-/w-logo");
    expect(assetUseHref({ where: "timer", id: "t1", name: "Socials" })).toBe("#automation/rule/t1");
  });
});
