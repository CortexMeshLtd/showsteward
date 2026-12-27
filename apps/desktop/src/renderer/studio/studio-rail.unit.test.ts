import { describe, expect, it } from "vitest";
import { ICON_NAMES } from "@showsteward/ui";
import { GROUP_ICONS } from "./studio-rail.js";
import { STUDIO_SIDEBAR } from "./studio-routes.js";

describe("the Studio rail's group icons (S-01, UX-148)", () => {
  it("are icons that exist and that no page in the sidebar uses, one for each group", () => {
    const pageIcons = new Set(STUDIO_SIDEBAR.flatMap(({ entries }) => entries.map((e) => e.icon)));
    const icons = STUDIO_SIDEBAR.map(({ group }) => GROUP_ICONS[group]);
    for (const icon of icons) {
      expect(ICON_NAMES).toContain(icon);
      expect(pageIcons.has(icon), icon).toBe(false);
    }
    expect(new Set(icons).size).toBe(icons.length);
  });
});
