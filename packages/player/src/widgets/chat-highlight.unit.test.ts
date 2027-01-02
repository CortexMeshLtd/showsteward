import { describe, expect, it } from "vitest";
import { parseChatHighlightProps } from "./chat-highlight.js";

const message = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  userId: "2002",
  name: "mossy_owl",
  badges: ["subscriber"],
  action: false,
  color: "#1E90FF",
  fragments: [{ text: "the bridge is finally done " }, { text: "PogChamp", emote: "305954156" }],
  ...over,
});

describe("chat highlight widget (O-11)", () => {
  it("refuses settings out of range and a message that is not a chat line", () => {
    expect(parseChatHighlightProps({ fontSize: 400 }).ok).toBe(false);
    expect(parseChatHighlightProps({ message: { text: "<b>hi</b>" } }).ok).toBe(false);
    expect(parseChatHighlightProps({ look: "neon", message: message("m1") })).toMatchObject({ ok: true, value: { look: "neon", autoHide: false } });
  });
});
