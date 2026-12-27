/** D-23 Stream info (decision record 38): the title count, tags, languages and what Save sends. */
import { describe, expect, it } from "vitest";
import type { StreamInfo } from "@showsteward/protocol";
import { addTag, draftOf, draftProblem, exactCategory, languageChoices, oneLine, saveParams, titleCount, typedCategory } from "./stream-info-format.js";

const info: StreamInfo = {
  title: "Cosy survival: building the workshop | !commands",
  category: { id: "27471", name: "Minecraft" },
  language: "en",
  tags: ["Cozy", "Building", "Modded"],
  labels: {
    DebatedSocialIssuesAndPolitics: false,
    DrugsIntoxication: false,
    Gambling: false,
    ProfanityVulgarity: true,
    SexualThemes: false,
    ViolentGraphic: false,
  },
  matureGame: false,
  brandedContent: false,
  canSave: true,
};

describe("D-23 stream info", () => {
  it("keeps the title one line: a pasted line break becomes a space (UX-048)", () => {
    expect(oneLine("Cosy survival\nday 212\r\nthe nether\rhub")).toBe("Cosy survival day 212 the nether hub");
    expect(oneLine("No breaks")).toBe("No breaks");
  });
  it("counts the title as the mock-up does, and refuses an empty or too-long one before sending", () => {
    expect(titleCount(info.title)).toEqual({ text: "48 of 140 characters", over: false });
    expect(titleCount("x".repeat(141)).over).toBe(true);
    expect(draftProblem({ ...draftOf(info), title: "  " })).toBe("The title cannot be empty.");
    expect(draftProblem({ ...draftOf(info), title: "x".repeat(141) })).toMatch(/140 characters/);
    expect(draftProblem(draftOf(info))).toBeNull();
  });

  it("adds tags only as Twitch takes them: letters and digits, up to 25 characters and 10 tags, no repeats", () => {
    expect(addTag(info.tags, "Survival")).toEqual({ tags: ["Cozy", "Building", "Modded", "Survival"] });
    expect(addTag(info.tags, "cozy")).toEqual({ problem: '"cozy" is already a tag.' });
    expect(addTag(info.tags, "two words")).toMatchObject({ problem: expect.stringContaining("letters and digits") as unknown });
    expect(addTag(info.tags, "x".repeat(26))).toMatchObject({ problem: expect.stringContaining("25") as unknown });
    expect(
      addTag(
        Array.from({ length: 10 }, (_, i) => `t${i}`),
        "more",
      ),
    ).toMatchObject({ problem: expect.stringContaining("10 tags") as unknown });
  });

  it("never saves the old category for words typed over it: the same name, an exact match, none when emptied, else the list", () => {
    const minecraft = info.category!;
    const found = [
      { id: "1", name: "Just Chatting Extra" },
      { id: "509658", name: "Just Chatting" },
    ];
    expect(typedCategory("minecraft ", minecraft)).toBe(minecraft);
    expect(typedCategory("Just Chatting", minecraft)).toBe("ask");
    expect(typedCategory("Just Chatting", null)).toBe("ask");
    expect(typedCategory(" ", minecraft)).toBeNull();
    expect(exactCategory("just chatting", found)?.id).toBe("509658");
    expect(exactCategory("just chat", found)).toBeNull();
  });

  it("offers the channel's own language when it is not a common one, and Save sends everything at once", () => {
    expect(languageChoices("en").some((l) => l.code === "xx")).toBe(false);
    expect(languageChoices("xx").at(-1)).toEqual({ code: "xx", name: "XX" });
    const draft = { ...draftOf(info), category: null, brandedContent: true };
    expect(saveParams(draft)).toEqual({
      title: info.title,
      categoryId: "",
      language: "en",
      tags: ["Cozy", "Building", "Modded"],
      labels: info.labels,
      brandedContent: true,
    });
  });
});
