import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSavedText, type SavedTextLook } from "./saved-text.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function box(server: string, save: (text: string) => Promise<string | null> = () => Promise.resolve(null)) {
  const sent: string[] = [];
  let look: SavedTextLook = { value: server, error: null };
  const b = createSavedText({
    server,
    save: (text) => {
      sent.push(text);
      return save(text);
    },
    show: (next) => (look = next),
  });
  return { b, sent, look: () => look };
}

describe("a text box that saves itself", () => {
  it("never puts an old count back: clicking in and out while chat moves the count sends nothing", async () => {
    const { b, sent, look } = box("5");
    b.focus();
    b.follow("9");
    expect(look().value).toBe("9");
    b.blur();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toEqual([]);
    expect(b.dirty()).toBe(false);
  });

  it("sends what was typed as the box is left, once, and follows the Core again after that", async () => {
    const { b, sent, look } = box("5");
    b.focus();
    b.type("1");
    b.type("12");
    b.follow("6"); // chat moves the count meanwhile: what is typed stays
    expect(look().value).toBe("12");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(sent).toEqual([]); // however long the caret stays, half-typed words aren't sent
    b.blur();
    b.follow("12");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toEqual(["12"]);
    b.follow("13");
    expect(look().value).toBe("13");
  });

  it("sends words a button put in it, with the focus elsewhere, a moment later", async () => {
    const { b, sent } = box("hug");
    b.type("hug {user}");
    await vi.advanceTimersByTimeAsync(700);
    expect(sent).toEqual(["hug {user}"]);
  });

  it("sends nothing when the text is typed back to what it was", async () => {
    const { b, sent } = box("Deaths");
    b.type("Death");
    b.type("Deaths");
    b.blur();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toEqual([]);
  });

  it("keeps refused text with the reason, and does not ask again until it changes or Enter is pressed", async () => {
    const { b, sent, look } = box("hug", (text) => Promise.resolve(text === "so" ? "Another command is called that." : null));
    b.type("so");
    await vi.advanceTimersByTimeAsync(700);
    b.blur();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(look()).toEqual({ value: "so", error: "Another command is called that." });
    expect(sent).toEqual(["so"]);
    expect(b.dirty()).toBe(true);
    expect(await b.settle()).toBe("Another command is called that.");
    b.focus();
    b.type("sob");
    expect(await b.settle()).toBe(true);
    expect(look()).toEqual({ value: "sob", error: null });
  });

  it("goes back to the Core's text when what was typed is thrown away, and sends nothing more", async () => {
    const { b, sent, look } = box("hug", () => Promise.resolve("No answer."));
    b.type("hugs");
    expect(await b.settle()).toBe("No answer.");
    b.discard();
    expect(look()).toEqual({ value: "hug", error: null });
    expect(b.dirty()).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toEqual(["hugs"]);
  });

  it("sends what was typed while an earlier save was on its way", async () => {
    let answer: (v: null) => void = () => undefined;
    const { b, sent } = box("a", () => new Promise((done) => (answer = done)));
    b.type("ab");
    await vi.advanceTimersByTimeAsync(700);
    b.type("abc");
    const settled = b.settle();
    answer(null);
    await vi.advanceTimersByTimeAsync(0);
    answer(null);
    expect(await settled).toBe(true);
    expect(sent).toEqual(["ab", "abc"]);
  });
});
