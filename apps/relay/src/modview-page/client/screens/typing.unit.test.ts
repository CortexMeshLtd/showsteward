/**
 * What is typed is what is sent. The page draws a form again only when its button has to go on or off, so a press
 * that used the words from when it was drawn sent the first letter of a new quote, warning, poll or name, and the old
 * words of a changed one (MODPAGE-1, found with a real mod's account on 2026-12-27). Everything here is typed one key at a time.
 */
import { describe, expect, it } from "vitest";
import { buttonNamed, enabled, page, typeInto, useFakeDom } from "../fake-dom.js";
import { warnSheet } from "./chat.js";
import { filtersScreen } from "./filters.js";
import { pointsScreen } from "./games.js";
import { quotesScreen } from "./quotes.js";
import { streamScreen } from "./stream.js";

useFakeDom();

const QUOTE = { number: 1, text: "Mind the owl", who: "sam", game: "", addedBy: null, at: 1_800_000_000_000 };

describe("what is typed is what is sent", () => {
  it("adds the whole quote", () => {
    const p = page(quotesScreen, ["quotes.add"], { quotes: { view: "quotes", count: 0, version: 1 } });
    buttonNamed(p.now(), "Add a quote").click();
    typeInto(p.now, "quotes.new.text", "Testing");
    buttonNamed(p.now(), "Add it").click();
    expect(p.acted).toEqual([{ type: "quotes.add", text: "Testing", who: "comedymonkey", game: "" }]);
  });

  it("saves a quote's changed words", () => {
    const p = page(quotesScreen, ["quotes.change"], { quotes: { view: "quotes", count: 1, version: 4 } });
    p.ctl.setUi("quotes.found", { quotes: [QUOTE], version: 4 });
    // The three dots have no words.
    buttonNamed(p.now(), "").click();
    typeInto(p.now, "quotes.1.text", ", he said");
    buttonNamed(p.now(), "Save").click();
    expect(p.acted).toEqual([{ type: "quotes.edit", number: 1, text: "Mind the owl, he said", who: "sam", game: "", base: 4 }]);
  });

  it("warns somebody with the whole reason, on Twitch and in the streamer's Activity", () => {
    const p = page(null, ["chat.warn"]);
    warnSheet(p.ctl, { id: "7", login: "late_larry", name: "late_larry" });
    typeInto(p.now, "chat.warn.late_larry", "No spoilers");
    buttonNamed(p.now(), "Warn").click();
    expect(p.twitch).toEqual([
      [
        { call: "user.warn", userId: "7", text: "No spoilers" },
        { type: "did.warn", viewer: { id: "7", login: "late_larry" }, reason: "No spoilers" },
        "Warned late_larry",
      ],
    ]);
  });

  it("permits a link for the person typed, not for their first letter", () => {
    const p = page(filtersScreen, ["chat.filters"], { filters: { view: "filters", caught: [], blockedWords: null } });
    typeInto(p.now, "filters.permit", "@Mossy_Owl");
    buttonNamed(p.now(), "Permit").click();
    expect(p.acted).toEqual([{ type: "filters.permit", viewer: { login: "mossy_owl" }, for: "next" }]);
  });

  it("holds points for the person typed while ShowSteward is closed", () => {
    const p = page(pointsScreen, ["points.change"], {}, true);
    typeInto(p.now, "points.byname", "mossy_owl");
    buttonNamed(p.now(), "Add").click();
    typeInto(p.now, "points.amount.mossy_owl", "50");
    buttonNamed(p.now(), "Add 50 points").click();
    expect(p.acted).toEqual([{ type: "points.change", viewer: { login: "mossy_owl" }, amount: 50, reason: "" }]);
  });

  const stream = {
    view: "stream",
    title: "Time to get good",
    category: { id: "27471", name: "Minecraft" },
    version: 2,
    poll: null,
    prediction: null,
    live: null,
    raids: [],
    suggestions: [],
  };

  it("starts a poll with the whole question and choices", () => {
    const p = page(streamScreen, ["stream.polls"], { stream });
    buttonNamed(p.now(), "Poll").click();
    typeInto(p.now, "stream.poll.title", "Next game?");
    typeInto(p.now, "stream.poll.choice.0", "Minecraft");
    typeInto(p.now, "stream.poll.choice.1", "Hades");
    buttonNamed(p.now(), "Start the poll").click();
    expect(p.acted).toEqual([{ type: "polls.start", title: "Next game?", choices: ["Minecraft", "Hades"], seconds: 120 }]);
  });

  it("saves a title typed since the page was drawn, and has nothing to save before", () => {
    const p = page(streamScreen, ["stream.info"], { stream });
    expect(enabled(buttonNamed(p.now(), "Save to Twitch"))).toBe(false);
    typeInto(p.now, "stream.title", "er");
    buttonNamed(p.now(), "Save to Twitch").click();
    expect(p.acted).toEqual([{ type: "stream.info", title: "Time to get gooder", categoryId: "27471", base: 2 }]);
  });
});
