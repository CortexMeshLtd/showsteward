import { describe, expect, it } from "vitest";
import type { BlockedWord, ChatCaught, ChatFilterSettings, FamilyPart } from "@showsteward/protocol";
import { studioRouteOf } from "../studio/studio-routes.js";
import {
  automodLine,
  BLOCKED_WORDS_ROUTE,
  blockedLine,
  canUndoTimeout,
  caughtLine,
  chatFiltersPageOf,
  coveredWord,
  familyLine,
  FILTER_TABS,
  filterLine,
  filterRoute,
  readMost,
  withChange,
  wordSource,
} from "./chat-filters-format.js";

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

it("the routes open their pages, and one that is not known opens the first", () => {
  for (const id of FILTER_TABS) expect(chatFiltersPageOf(filterRoute(id))).toBe(id);
  expect(chatFiltersPageOf(BLOCKED_WORDS_ROUTE)).toBe("blocked-words");
  for (const hash of ["#chat-filters", "#chat-filters/", "#chat-filters/nothing"]) expect(chatFiltersPageOf(hash)).toBeNull();
  expect(studioRouteOf(BLOCKED_WORDS_ROUTE)).toBe("chat-filters");
});

it("the links line says what is let through, and nothing that is not", () => {
  expect(filterLine("links", settings, true)).toBe("Blocked, apart from 1 site and anyone a mod types !permit for");
  expect(filterLine("links", settings, false)).toBe("Blocked, apart from 1 site");
  expect(filterLine("links", withChange(settings, { links: { sites: [] } }), false)).toBe("Blocked, every one");
});

it("a change to one setting leaves the others", () => {
  expect(withChange(settings, { links: { permitSeconds: 300 }, cover: false })).toEqual({
    ...settings,
    links: { ...settings.links, permitSeconds: 300 },
    cover: false,
  });
});

describe("family friendly's lines", () => {
  const part = (status: FamilyPart["status"], more: Partial<FamilyPart> = {}): FamilyPart => ({ id: "automod", status, reason: null, feature: null, ...more });

  it("offer what can be done about each", () => {
    expect(familyLine(part("done"), true)).toMatchObject({ look: "done", offer: null });
    expect(familyLine(part("changed"), true)).toMatchObject({ look: "changed", offer: "put-back" });
    expect(familyLine(part("failed", { reason: "Why." }), true)).toMatchObject({ look: "failed", reason: "Why.", offer: "retry" });
    expect(familyLine(part("failed", { feature: "automod" }), true)).toMatchObject({ offer: "allow" });
  });

  it("say what is being put back once the switch is off, and wait for the Core once it is on", () => {
    expect(familyLine(part("working"), false)).toMatchObject({ look: "working", text: "Putting Twitch's AutoMod back" });
    expect(familyLine(part("changed"), false)).toMatchObject({ look: "off", offer: null });
    expect(familyLine(part("off"), true).look).toBe("working");
  });
});

it("AutoMod says what it was before family friendly, and that choosing a level replaces a mix", () => {
  const automod = { level: 3 as const, before: 1 as const, reason: null, feature: null };
  expect(automodLine(automod, true)).toContain("Yours was level 1 before family friendly.");
  expect(automodLine(automod, false)).not.toContain("Yours");
  expect(automodLine({ ...automod, level: "mix", before: null }, false)).toContain("choosing a level here replaces it");
});

it("the blocked words line counts only what Twitch has said", () => {
  expect(blockedLine({ own: null, family: 0, revision: 0 })).not.toMatch(/\d/);
  expect(blockedLine({ own: 1, family: 41, revision: 0 })).toBe("1 word or phrase of your own, 41 from family friendly");
  expect(blockedLine({ own: 0, family: 0, revision: 0 })).toBe("None yet");
});

describe("This stream", () => {
  const at = new Date(2026, 10, 12, 20, 52).getTime();
  const caught: ChatCaught = {
    messageId: "m",
    at,
    userId: "1",
    name: "Cat",
    filter: "links",
    site: null,
    status: "deleted",
    reason: null,
    feature: null,
    timeoutSeconds: 600,
    timeoutUndone: false,
    letThrough: false,
  };

  it("says what was done, and not what was not", () => {
    expect(caughtLine(caught)).toBe("20:52 · a link · 10 minute time-out");
    expect(caughtLine({ ...caught, timeoutSeconds: 0 })).toBe("20:52 · a link · deleted");
    expect(caughtLine({ ...caught, status: "failed" })).toBe("20:52 · a link · not deleted");
    expect(caughtLine({ ...caught, timeoutUndone: true })).toContain("undone");
  });

  it("offers Undo time-out only while there is one", () => {
    expect(canUndoTimeout(caught, at + 1000)).toBe(true);
    expect(canUndoTimeout(caught, at + 600_000)).toBe(false);
    expect(canUndoTimeout({ ...caught, timeoutUndone: true }, at)).toBe(false);
    expect(canUndoTimeout({ ...caught, timeoutSeconds: 0 }, at)).toBe(false);
  });
});

it("a covered word keeps its first letter, its length and its star", () => {
  expect(coveredWord("spoiler")).toBe("s••••••");
  expect(coveredWord("two words*")).toBe("t•• •••••*");
});

it("a blocked word says who added it and when, and until when for AutoMod's", () => {
  const now = new Date(2026, 10, 14, 20, 0).getTime();
  const word: BlockedWord = { id: "1", text: "spoil*", swear: false, from: "mod", by: "PixelWarden", at: new Date(2026, 10, 12).getTime(), until: null };
  expect(wordSource(word, now)).toBe("Added by PixelWarden, 12 November");
  expect(wordSource({ ...word, at: new Date(2025, 10, 12).getTime() }, now)).toBe("Added by PixelWarden, 12 November 2025");
  expect(wordSource({ ...word, by: null }, now)).toBe("Added by a mod, 12 November");
  expect(wordSource({ ...word, from: "automod", until: new Date(2026, 10, 14, 21, 40).getTime() }, now)).toBe("From AutoMod, until 21:40 today");
  expect(wordSource({ ...word, from: "automod", until: new Date(2026, 10, 15, 1, 5).getTime() }, now)).toBe("From AutoMod, until 01:05 on 15 November");
});

it("the most emotes is a whole number from 1 to 50", () => {
  expect(readMost(" 12 ")).toBe(12);
  for (const typed of ["0", "51", "8.5", "", "eight"]) expect(readMost(typed)).toBe("Give a whole number from 1 to 50.");
});
