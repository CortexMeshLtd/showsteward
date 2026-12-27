import { describe, expect, it } from "vitest";
import { widgetHarness } from "../testing/fake-dom.js";
import { chatHighlight, CHAT_HIGHLIGHT_MOVE_MS, parseChatHighlightProps } from "./chat-highlight.js";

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
  it("shows one message on a card with its badges, name colour and emotes, and a new one replaces it", () => {
    const h = widgetHarness([chatHighlight]);
    h.place("spot", "chat-highlight", {});
    expect(h.root("spot").find("ss-hl__card")).toHaveLength(0);

    h.place("spot", "chat-highlight", { message: message("m1"), nameColours: "viewer", fontSize: 50 });
    const card = () => h.root("spot").find("ss-hl__card");
    expect(card()).toHaveLength(1);
    expect(card()[0]!.one("ss-hl__name")?.textContent).toBe("mossy_owl");
    expect(card()[0]!.one("ss-hl__name")?.style.getPropertyValue("color")).not.toBe("");
    expect(card()[0]!.find("ss-chat__badge")).toHaveLength(1);
    expect(card()[0]!.find("ss-chat__emote")).toHaveLength(1);
    expect(h.root("spot").style.getPropertyValue("--ss-hl-font-size")).toBe("50px");

    // Settings off: no badges, emotes as their words, the theme's name colour.
    h.place("spot", "chat-highlight", { message: message("m1"), showBadges: false, showEmotes: false });
    expect(card()).toHaveLength(1);
    expect(card()[0]!.find("ss-chat__badge")).toHaveLength(0);
    expect(card()[0]!.one("ss-hl__msg")?.textContent).toBe("the bridge is finally done PogChamp");

    // A new message slides in while the old one drops out, then the old one goes.
    h.place("spot", "chat-highlight", { message: message("m2", { test: true }) });
    expect(card().map((c) => c.classList.contains("is-going"))).toEqual([true, false]);
    expect(card()[1]!.one("ss-hl__test")?.textContent).toBe("Test");
    h.timers.advance(CHAT_HIGHLIGHT_MOVE_MS);
    expect(card()).toHaveLength(1);

    h.place("spot", "chat-highlight", {});
    h.timers.advance(CHAT_HIGHLIGHT_MOVE_MS);
    expect(card()).toHaveLength(0);
  });

  it("refuses settings out of range and a message that is not a chat line", () => {
    expect(parseChatHighlightProps({ fontSize: 400 }).ok).toBe(false);
    expect(parseChatHighlightProps({ message: { text: "<b>hi</b>" } }).ok).toBe(false);
    expect(parseChatHighlightProps({ look: "neon", message: message("m1") })).toMatchObject({ ok: true, value: { look: "neon", autoHide: false } });
  });
});
