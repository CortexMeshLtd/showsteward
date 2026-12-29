import { describe, expect, it } from "vitest";
import { isActivationLink } from "./twitch-format.js";

describe("the link of a Twitch sign-in", () => {
  it("is only ever to Twitch's own activation page", () => {
    for (const url of ["https://twitch.tv/activate", "https://www.twitch.tv/activate?public=true&device-code=AB"]) expect(isActivationLink(url)).toBe(true);
    for (const url of [
      "http://www.twitch.tv/activate",
      "https://www.twitch.tv.evil.example/activate",
      "https://evil.example/?https://www.twitch.tv/activate",
      "https://www.twitch.tv:8443/activate",
      "https://user@www.twitch.tv/activate",
      "javascript:alert(1)",
    ]) {
      expect(isActivationLink(url)).toBe(false);
    }
  });
});
