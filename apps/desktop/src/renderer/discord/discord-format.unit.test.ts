import { describe, expect, it } from "vitest";
import type { DiscordState } from "@showsteward/protocol";
import { studioTitle } from "../studio/studio-routes.js";
import { asDiscordShows, cardLine, discordChip, isDiscordRoute, postsTo, waitingLine } from "./discord-format.js";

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
  it("names the webhook, as Discord doesn't tell it its channel's name, and the address by its last four letters", () => {
    expect(postsTo(state())).toBe("The channel of the webhook “Stream news”, with the address ending …x9Qe");
    expect(cardLine(state())).toBe("“Stream news” · 2 of 4 posts on");
    expect(cardLine(state({ needs: "gone" }))).toBe("Discord says the address is gone");
  });

  it("says what waits, but not once the address is gone", () => {
    expect(waitingLine(state())).toBeNull();
    expect(waitingLine(state({ waiting: 2 }))).toBe("2 posts are waiting to go to Discord.");
    expect(waitingLine(state({ waiting: 2, needs: "gone" }))).toBeNull();
  });

  it("shows a post as Discord does, without the marks that keep names as typed", () => {
    expect(asDiscordShows("Thank you to dee\\_dee and \\*Sam\\*")).toBe("Thank you to dee_dee and *Sam*");
    expect(asDiscordShows("<@&912345678901234567> We are live")).toBe("@your role We are live");
  });

  it("is its own page under Integrations", () => {
    expect(isDiscordRoute("#integrations/discord")).toBe(true);
    expect(isDiscordRoute("#integrations/kofi")).toBe(false);
    expect(studioTitle("#integrations/discord", { alertLabel: () => undefined, commandName: () => undefined })).toBe("Studio · Integrations · Discord");
  });
});

describe("Discord's chip on Integrations, and Home's word for it (UX-147)", () => {
  it("says Connected, Nothing is posted or what needs a look, and nothing before a webhook", () => {
    expect(discordChip(state())).toEqual({ tone: "good", icon: "check", text: "Connected" });
    const none = { on: false, words: "x" };
    expect(discordChip(state({ posts: { live: none, recap: none, schedule: none, clip: none } }))).toEqual({ tone: "neutral", text: "Nothing is posted" });
    expect(discordChip(state({ needs: "gone" }))?.text).toBe("Needs you");
    expect(discordChip(state({ hook: null }))).toBeNull();
  });
});
