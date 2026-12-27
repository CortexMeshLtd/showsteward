import { describe, expect, it } from "vitest";
import { composerLook, notSentInRehearsal } from "../chat/chat-format.js";
import { questionTitle, rehearsalTitle, summaryHead, summaryTitle } from "./rehearsal-format.js";

describe("rehearsal's words (D-47)", () => {
  it("names the show, the time and the parts as the drawing does", () => {
    expect(questionTitle("Normal stream")).toBe("Rehearse Normal stream?");
    expect(questionTitle(null)).toBe("Rehearse without a running order?");
    expect(summaryHead({ minutes: 18, parts: 4 })).toBe("18 minutes, 4 parts.");
    expect(summaryHead({ minutes: 1, parts: 1 })).toBe("1 minute, 1 part.");
    expect(summaryHead({ minutes: 0, parts: null })).toBe("Under a minute.");
    expect(summaryTitle({ ended: "done" })).toBe("That was the rehearsal");
    expect(summaryTitle({ ended: "live" })).toBe("Your stream went live, so the rehearsal ended");
    expect(rehearsalTitle("comedymonkey")).toBe("comedymonkey · Rehearsal");
  });

  it("lets the streamer type without Twitch, and marks their lines as not sent", () => {
    expect(composerLook("connected", null, null, true)).toEqual({ canSend: true, reason: null });
    expect(composerLook("connected", null, null).canSend).toBe(false);
    expect(notSentInRehearsal({ rehearsal: true, typedInApp: true, fromShowSteward: true })).toBe(true);
    expect(notSentInRehearsal({ rehearsal: true, typedInApp: false, fromShowSteward: false })).toBe(false);
    expect(notSentInRehearsal({ typedInApp: true, fromShowSteward: true })).toBe(false);
  });
});
