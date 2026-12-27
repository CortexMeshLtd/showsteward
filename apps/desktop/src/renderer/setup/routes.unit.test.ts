import { describe, expect, it } from "vitest";
import { SETUP_STEPS } from "@showsteward/protocol";
import { pageAfter, pageAfterStep, pageBefore, setupHash, setupPage, SETUP_PAGES, stepOf } from "./routes.js";

describe("the setup wizard's pages", () => {
  it("reads a hash, and sends anything it does not know to the start", () => {
    expect(setupPage("#setup")).toBe("start");
    expect(setupPage("#setup/obs/scenes")).toBe("obs/scenes");
    expect(setupPage("#setup/nonsense")).toBe("start");
    expect(setupPage("#setupx")).toBeNull();
    expect(setupPage("#dashboard")).toBeNull();
    for (const page of SETUP_PAGES) expect(setupPage(setupHash(page))).toBe(page);
  });

  it("has a page for every step, in the steps' order", () => {
    expect([...new Set(SETUP_PAGES.map(stepOf))]).toEqual([null, ...SETUP_STEPS]);
  });

  it("shows the music pages only for the music ticked, both ways", () => {
    expect(pageAfter("music", [])).toBe("donations");
    expect(pageAfter("music", ["plex"])).toBe("music/plex");
    expect(pageAfter("music", ["plex", "folders"])).toBe("music/folders");
    expect(pageBefore("donations", ["folders"])).toBe("music/folders");
    expect(pageBefore("donations", ["websites", "other-app"])).toBe("music");
    // Plex was unticked while its page was open.
    expect(pageAfter("music/plex", [])).toBe("donations");
  });

  it("goes back to the welcome from the first page, and past a whole step when it is skipped", () => {
    expect(pageBefore("from", [])).toBe("start");
    expect([pageAfter("from", []), pageAfter("features", []), pageBefore("twitch", [])]).toEqual(["features", "twitch", "features"]);
    expect(pageAfterStep("obs")).toBe("theme");
    expect(pageAfterStep("music")).toBe("donations");
    expect(pageAfterStep("finish")).toBeNull();
    expect(pageAfter("finish", [])).toBeNull();
  });

  it("passes the steps left out, with every page of theirs, both ways (decision 85)", () => {
    const out = ["family", "music", "donations"] as const;
    expect(pageAfterStep("commands", out)).toBe("finish");
    expect(pageAfter("commands", ["plex"], out)).toBe("finish");
    expect(pageBefore("finish", ["plex"], out)).toBe("commands");
  });
});
