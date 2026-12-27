import { ASSISTANT_TOOL_INPUTS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { readArguments } from "./arguments.js";

const HTML = { place: "goal", html: "<p>{name}</p>", css: "" };

describe("a tool call's arguments", () => {
  it("reads nothing, numbers and lists sent as text", () => {
    for (const revision of ["null", "", "None", null])
      expect(readArguments("suggest_widget_look", { ...HTML, revision, ownWay: "null" })).toEqual({ ...HTML, revision: null, ownWay: null });
    const files = [{ name: "lava.png", asset: "a1" }];
    expect(readArguments("suggest_widget_look", { ...HTML, revision: "3", files: JSON.stringify(files), ownWay: '{"inMs":"600","outMs":600}' })).toEqual({
      ...HTML,
      revision: 3,
      files,
      ownWay: { inMs: 600, outMs: 600 },
    });
    expect(readArguments("use_game_layout", { game: "null" })).toEqual({ game: null });
    expect(readArguments("create_channel_reward", { title: "500", cost: "500" })).toEqual({ title: "500", cost: 500 });
  });

  it("leaves text as text, and what it can't read for the tool to refuse", () => {
    const words = { ...HTML, html: "null", css: "12", note: "[not a list]" };
    expect(readArguments("suggest_widget_look", words)).toEqual(words);
    for (const revision of ["three", "1e3", "[1", {}, true]) expect(readArguments("suggest_widget_look", { ...HTML, revision })).toEqual({ ...HTML, revision });
    expect(readArguments("suggest_widget_look", { ...HTML, unknown: "null" })).toEqual({ ...HTML, unknown: "null" });
    expect(ASSISTANT_TOOL_INPUTS.suggest_widget_look.safeParse(readArguments("suggest_widget_look", { ...HTML, revision: "-1" })).success).toBe(false);
  });
});
