import { describe, expect, it } from "vitest";
import { lowerFirst } from "./in-a-sentence.js";

describe("a title inside a sentence", () => {
  it.each([
    ["Someone follows", "someone follows"],
    ["Twitchy viewer", "twitchy viewer"],
    ["Hype Train started", "Hype Train started"],
    ["Twitch goal starts", "Twitch goal starts"],
    ["Twitch's own reward", "Twitch's own reward"],
    ["OBS scene changed", "OBS scene changed"],
    ["ShowSteward starts", "ShowSteward starts"],
    ["Switch the OBS scene", "switch the OBS scene"],
    ["Suggest HTML for a widget", "suggest HTML for a widget"],
  ])("%s", (title, inside) => {
    expect(lowerFirst(title)).toBe(inside);
  });
});
