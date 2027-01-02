import { describe, expect, it } from "vitest";
import type { DiscordState } from "@showsteward/protocol";
import { asDiscordShows, waitingLine } from "./discord-format.js";

const off = { on: false, words: "x" };
const state = (over: Partial<DiscordState> = {}): DiscordState => ({
  hook: { name: "Stream news", ending: "x9Qe" },
  needs: null,
  posts: { live: { on: true, words: "x" }, recap: { on: true, words: "x" }, schedule: off, clip: off },
  ping: { who: "nobody", role: null },
  waiting: 0,
  failed: null,
  available: true,
  ...over,
});

describe("S-47's words", () => {
  it("says what waits, but not once the address is gone", () => {
    expect(waitingLine(state())).toBeNull();
    expect(waitingLine(state({ waiting: 2 }))).toBe("2 posts are waiting to go to Discord.");
    expect(waitingLine(state({ waiting: 2, needs: "gone" }))).toBeNull();
  });

  it("shows a post as Discord does, without the marks that keep names as typed", () => {
    expect(asDiscordShows("Thank you to dee\\_dee and \\*Sam\\*")).toBe("Thank you to dee_dee and *Sam*");
    expect(asDiscordShows("<@&912345678901234567> We are live")).toBe("@your role We are live");
  });
});
