import { describe, expect, it } from "vitest";
import { pageAfter, pageAfterStep, pageBefore, setupHash, setupPage, SETUP_PAGES } from "./routes.js";

describe("the setup wizard's pages", () => {
  it("reads a hash, and sends anything it does not know to the start", () => {
    expect(setupPage("#setup")).toBe("start");
    expect(setupPage("#setup/obs/scenes")).toBe("obs/scenes");
    expect(setupPage("#setup/nonsense")).toBe("start");
    expect(setupPage("#setupx")).toBeNull();
    expect(setupPage("#dashboard")).toBeNull();
    for (const page of SETUP_PAGES) expect(setupPage(setupHash(page))).toBe(page);
  });

  it("goes back to the welcome from the first page", () => {
    expect(pageBefore("from", [])).toBe("start");
  });

  it("passes the steps left out, with every page of theirs, both ways (decision 85)", () => {
    const out = ["family", "music", "donations"] as const;
    expect(pageAfterStep("commands", out)).toBe("finish");
    expect(pageAfter("commands", ["plex"], out)).toBe("finish");
    expect(pageBefore("finish", ["plex"], out)).toBe("commands");
  });
});
