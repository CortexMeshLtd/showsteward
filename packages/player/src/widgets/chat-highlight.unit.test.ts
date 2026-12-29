import { describe, expect, it } from "vitest";
import { drawnHarness } from "../testing/drawn.js";
import { chatHighlight, parseChatHighlightProps } from "./chat-highlight.js";
import { LIVE_CARD_MOVE_MS } from "./live-card.js";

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
  it("says one message with its badges, name colour and emotes, and another is another card", () => {
    const h = drawnHarness([chatHighlight]);
    h.place("spot", "chat-highlight", {});
    expect(h.shows("spot")).toBeNull();

    h.place("spot", "chat-highlight", { message: message("m1"), nameColours: "viewer", fontSize: 66 });
    expect(h.says("spot")).toMatchObject({
      texts: { name: "mossy_owl", message: "the bridge is finally done PogChamp", test: "" },
      pieces: {
        name: [{ text: "Sub", badge: true, role: "sub" }, "mossy_owl"],
        message: ["the bridge is finally done ", { text: "PogChamp", picture: "/chat-pictures/e.305954156" }],
      },
      colours: { "--name-colour": expect.any(String) as string },
      classes: ["sub"],
      size: 1.5,
    });
    const { card } = h.says("spot");

    // Settings off: no badges, emotes as their words, the theme's name colour. It is the same card.
    h.place("spot", "chat-highlight", { message: message("m1"), showBadges: false, showEmotes: false });
    expect([h.says("spot").pieces, h.says("spot").colours, h.says("spot").card]).toEqual([undefined, undefined, card]);

    h.place("spot", "chat-highlight", { message: message("m2", { test: true }) });
    expect(h.says("spot")).toMatchObject({ texts: { test: "Test" }, classes: ["sub"] });
    expect(h.says("spot").card).not.toBe(card);

    h.place("spot", "chat-highlight", {});
    expect(h.says("spot").classes).toContain("going");
    h.timers.advance(LIVE_CARD_MOVE_MS);
    expect(h.shows("spot")).toBeNull();
  });

  it("refuses settings out of range and a message that is not a chat line", () => {
    expect(parseChatHighlightProps({ fontSize: 400 }).ok).toBe(false);
    expect(parseChatHighlightProps({ message: { text: "<b>hi</b>" } }).ok).toBe(false);
    expect(parseChatHighlightProps({ look: "neon", message: message("m1") })).toMatchObject({ ok: true, value: { look: "neon", autoHide: false } });
  });
});
