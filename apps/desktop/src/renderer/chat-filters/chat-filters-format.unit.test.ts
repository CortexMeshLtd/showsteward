import { describe, expect, it } from "vitest";
import type { BlockedWord, ChatCaught, ChatFilterSettings, FamilyPart } from "@showsteward/protocol";
import { automodLine, blockedLine, canUndoTimeout, caughtLine, familyLine, filterLine, readMost, withChange, wordSource } from "./chat-filters-format.js";

const settings: ChatFilterSettings = {
  swearing: { on: true, level: "everyday", never: [], says: "" },
  links: { on: true, sites: ["example.com"], permitSeconds: 120, disguised: true, says: "" },
  capitals: { on: false, percent: 70, shortest: 12, says: "" },
  emotes: { on: false, most: 8, says: "" },
  steps: [0, 60, 600],
  sayWhy: "sometimes",
  leaveAlone: { vips: true, subscribers: false },
  cover: true,
};

it("the links line says what is let through, and nothing that is not", () => {
  expect(filterLine("links", settings, true)).toBe("Blocked, apart from 1 site and anyone a mod types !permit for");
  expect(filterLine("links", settings, false)).toBe("Blocked, apart from 1 site");
  expect(filterLine("links", withChange(settings, { links: { sites: [] } }), false)).toBe("Blocked, every one");
});

describe("family friendly's lines", () => {
  const part = (status: FamilyPart["status"], more: Partial<FamilyPart> = {}): FamilyPart => ({ id: "automod", status, reason: null, feature: null, ...more });

  it("say what is being put back once the switch is off, and offer nothing then", () => {
    expect(familyLine(part("working"), false)).toMatchObject({ look: "working", text: "Putting Twitch's AutoMod back" });
    expect(familyLine(part("changed"), false)).toMatchObject({ look: "off", offer: null });
  });
});

it("AutoMod says that choosing a level replaces a mix", () => {
  expect(automodLine({ level: "mix", before: null, reason: null, feature: null }, false)).toContain("choosing a level here replaces it");
});

it("the blocked words line counts only what Twitch has said", () => {
  expect(blockedLine({ own: null, family: 0, revision: 0 })).not.toMatch(/\d/);
  expect(blockedLine({ own: 1, family: 41, revision: 0 })).toBe("1 word or phrase of your own, 41 from family friendly");
  expect(blockedLine({ own: 0, family: 0, revision: 0 })).toBe("None yet");
});

it("a blocked word says the year once it isn't this one, and the day once AutoMod's lasts past midnight", () => {
  const now = new Date(2026, 10, 14, 20, 0).getTime();
  const word: BlockedWord = { id: "1", text: "spoil*", swear: false, from: "mod", by: "PixelWarden", at: new Date(2025, 10, 12).getTime(), until: null };
  expect(wordSource(word, now)).toBe("Added by PixelWarden, 12 November 2025");
  expect(wordSource({ ...word, from: "automod", until: new Date(2026, 10, 15, 1, 5).getTime() }, now)).toBe("From AutoMod, until 01:05 on 15 November");
});

it("a caught message offers Undo time-out only while there is one", () => {
  const at = new Date(2026, 10, 14, 20, 0).getTime();
  const caught = { status: "deleted", at, timeoutSeconds: 600, timeoutUndone: false } as ChatCaught;
  expect(canUndoTimeout(caught, at + 1000)).toBe(true);
  expect(canUndoTimeout(caught, at + 600_000)).toBe(false);
  expect(canUndoTimeout({ ...caught, timeoutUndone: true }, at)).toBe(false);
  expect(canUndoTimeout({ ...caught, timeoutSeconds: 0 }, at)).toBe(false);
});

it("a caught message says when it was not deleted, and when its time-out was undone", () => {
  const caught = { filter: "links", status: "deleted", at: new Date(2026, 10, 14, 20, 52).getTime(), timeoutSeconds: 600, timeoutUndone: false } as ChatCaught;
  expect(caughtLine({ ...caught, status: "failed" })).toBe("20:52 · a link · not deleted");
  expect(caughtLine({ ...caught, timeoutUndone: true })).toContain("undone");
});

it("the most emotes is a whole number, or says so", () => {
  expect(readMost(" 12 ")).toBe(12);
  for (const typed of ["8.5", "", "eight"]) expect(readMost(typed)).toBe("Give a whole number from 1 to 50.");
});
