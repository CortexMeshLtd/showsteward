import { describe, expect, it } from "vitest";
import { featuresFor, scopesFor, scopesToRequest } from "./scopes.js";

// The scopes "moderation" asked for until 2026-12-22, when adding VIPs and moderators became S-03's own row.
const OLD_MODERATION = [
  "channel:moderate",
  "moderator:manage:banned_users",
  "moderator:manage:chat_messages",
  "moderator:manage:chat_settings",
  "moderator:manage:shoutouts",
  "moderator:manage:announcements",
  "moderator:manage:warnings",
  "channel:manage:vips",
  "channel:manage:moderators",
];

describe("VIPs and moderators, its own permission (S-03)", () => {
  it("a sign-in made before keeps both moderation and VIPs and moderators, without asking again", () => {
    const { granted, missing } = featuresFor("broadcaster", [...scopesFor(["chat-read", "chat-send", "alerts", "chatters"]), ...OLD_MODERATION]);
    expect(granted).toEqual(expect.arrayContaining(["moderation", "vips"]));
    expect(missing).not.toContain("vips");
    expect(missing).not.toContain("moderation");
  });

  it("moderation alone no longer brings VIPs and moderators, and asking for it adds only its two scopes", () => {
    const moderation = scopesFor(["moderation"]);
    expect(moderation).not.toContain("channel:manage:vips");
    expect(moderation).not.toContain("channel:manage:moderators");
    const { granted, missing } = featuresFor("broadcaster", moderation);
    expect(granted).toContain("moderation");
    expect(missing).toContain("vips");
    const without = scopesToRequest("broadcaster", moderation, []);
    expect(without).toEqual(expect.arrayContaining(moderation));
    expect(scopesToRequest("broadcaster", moderation, ["vips"])).toEqual([...without, "channel:manage:vips", "channel:manage:moderators"].sort());
  });

  it("the bot account is never asked for it", () => {
    expect(scopesToRequest("bot", OLD_MODERATION, ["vips"])).toEqual(["user:write:chat"]);
    expect(featuresFor("bot", OLD_MODERATION).granted).not.toContain("vips");
  });
});
