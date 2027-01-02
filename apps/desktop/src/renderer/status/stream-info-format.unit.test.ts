/** D-23 Stream info (decision record 38): the title count, tags, languages and what Save sends. */
import { describe, expect, it } from "vitest";
import type { StreamInfo } from "@showsteward/protocol";
import { addTag, draftOf, draftProblem, languageChoices, saveParams } from "./stream-info-format.js";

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
  it("refuses a title that is too long, and a tag Twitch would, before sending", () => {
    expect(draftProblem({ ...draftOf(info), title: "x".repeat(141) })).toMatch(/140 characters/);
    expect(addTag(info.tags, "x".repeat(26))).toMatchObject({ problem: expect.stringContaining("25") as unknown });
  });

  it("sends Twitch that the stream has a paid promotion", () => {
    expect(saveParams({ ...draftOf(info), brandedContent: true })).toMatchObject({ title: info.title, categoryId: "27471", brandedContent: true });
  });

  it("offers the channel's own language when it is not a common one", () => {
    expect(languageChoices("en").some((l) => l.code === "xx")).toBe(false);
    expect(languageChoices("xx").at(-1)).toEqual({ code: "xx", name: "XX" });
  });
});
