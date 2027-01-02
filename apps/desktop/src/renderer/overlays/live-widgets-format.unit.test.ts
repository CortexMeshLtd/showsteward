import type { TwitchAuthState } from "@showsteward/protocol";
import { expect, it } from "vitest";
import { liveWidgetNeeds } from "./live-widgets-format.js";

it("a poll widget asks for the polls permission, and says it needs an Affiliate only once Twitch says the channel isn't one", () => {
  const needs = (type: "poll" | "hype-train", granted: string[], broadcasterType: string | null) =>
    liveWidgetNeeds(type, { broadcaster: { status: "signed-in", granted, broadcasterType } } as unknown as TwitchAuthState);
  expect(needs("poll", ["polls"], "")).toEqual({ permission: true, affiliate: false });
  expect(needs("poll", ["alerts"], null)).toEqual({ permission: false, affiliate: true });
  expect(needs("hype-train", ["alerts"], "")).toEqual({ permission: true, affiliate: true });
});
