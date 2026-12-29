/**
 * Every page of the Studio opened in a real page (renderer/testing/parts-page.tsx) before anything is known, and kept up
 * while the background service goes away and comes back. A browser is opened unseen; the page has no network.
 * (The rest of the window parts are in window-parts.int.test.ts.)
 */
import { describe, expect, it } from "vitest";
import { broken, page, parts, usePartsPage } from "./window-parts-page.test.js";

usePartsPage();

describe("every page of the Studio", () => {
  const ROUTES = [
    ...[
      "alerts",
      "alerts/taking-turns",
      "commands",
      "automation",
      "rewards",
      "counters",
      "read-aloud",
      "read-aloud/make",
      "chat-filters",
      "chat-filters/links",
      "chat-filters/blocked-words",
      "panic-button",
      "twitch",
      "obs",
      "decks",
      "mod-view",
      "mixer",
    ],
    ...["decks/layout", "assistants", "overlay-themes", "overlay-layout", "game-layouts", "music", "animations", "animations/new"],
    ...["animations/new-set", "animations/assets", "animations/assets/add", "general", "hotkeys", "diagnostics", "import-export"],
    ...[
      "import-export/backups",
      "import-export/restore-whole",
      "import-export/firebot",
      "warnings",
      "warnings/ad-breaks",
      "about",
      "about/notices",
      "overlay-themes/marquee",
      "overlay-themes/marquee/alerts",
      "alerts/alert-cheer",
    ],
  ];
  it.each(ROUTES)("#%s opens before anything is known, and stays up when the background service goes", async (route) => {
    await page.evaluate((hash) => {
      (globalThis as unknown as { location: { hash: string } }).location.hash = hash;
    }, route);
    await parts("show", "studio");
    const content = page.getByRole("main");
    await content.waitFor();
    await expect.poll(() => content.innerText().then((t) => t.trim().length)).toBeGreaterThan(0);
    await parts("connection", "closed");
    await parts("connection", "connected");
    await expect.poll(() => content.innerText().then((t) => t.trim().length)).toBeGreaterThan(0);
    expect(broken).toEqual([]);
  });
});
