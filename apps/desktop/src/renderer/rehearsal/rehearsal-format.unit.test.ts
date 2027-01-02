import { describe, expect, it } from "vitest";
import { composerLook } from "../chat/chat-format.js";
import { questionTitle, summaryHead } from "./rehearsal-format.js";

describe("a rehearsal (D-47)", () => {
  it("with no show, or over at once, is still said in words", () => {
    expect(questionTitle(null)).toBe("Rehearse without a running order?");
    expect(summaryHead({ minutes: 1, parts: 1 })).toBe("1 minute, 1 part.");
    expect(summaryHead({ minutes: 0, parts: null })).toBe("Under a minute.");
  });

  it("lets the streamer type in chat without Twitch", () => {
    expect(composerLook("connected", null, null, true)).toEqual({ canSend: true, reason: null });
    expect(composerLook("connected", null, null).canSend).toBe(false);
  });
});
