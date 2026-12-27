import type { AssistantActivity } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { activityIcon, activityLine, withGroup } from "./assistants-format.js";

const entry = (change: Partial<AssistantActivity>): AssistantActivity => ({
  id: "x",
  at: 0,
  assistant: "a1b2c3d4",
  assistantName: "Claude Desktop",
  tool: "suggest_widget_look",
  group: "html",
  title: "",
  detail: null,
  outcome: "done",
  change: false,
  canUndo: false,
  animation: null,
  open: null,
  ...change,
});

describe("S-O37 on the AI assistants page", () => {
  it("switches Suggest HTML for widgets and alerts off with Set up, and never on without it", () => {
    expect(withGroup(["look", "setup", "html"], "setup", false)).toEqual(["look"]);
    expect(withGroup(["look"], "html", true)).toEqual(["look"]);
    expect(withGroup(["look", "setup"], "html", true)).toEqual(["look", "setup", "html"]);
    expect(withGroup(["look", "setup"], "setup", true)).toEqual(["look", "setup"]);
  });

  it("says which suggestion waits, and draws each kind of line as in the mock-up", () => {
    expect(activityLine(entry({}), true)).toBe("Claude Desktop · waiting for you");
    expect(activityLine(entry({ detail: "you put it on stream" }))).toBe("Claude Desktop · Suggest HTML for widgets and alerts · you put it on stream");
    const icons = [entry({}), entry({ outcome: "failed" }), entry({ tool: "get_widget_look" }), entry({ change: true })].map(activityIcon);
    expect(icons).toEqual(["edit", "shield", "eye", "check"]);
  });
});
