import type { ChatPanelEntry } from "@showsteward/protocol";
import { describe, expect, it, vi } from "vitest";
import { ChatStore } from "./chat-store.js";

const entry = (key: string): ChatPanelEntry => ({
  key,
  messageIds: [key],
  user: { id: "42", login: "mossy_owl", displayName: "mossy_owl", roles: [] },
  text: "hello",
  at: 0,
  fromShowSteward: false,
  typedInApp: false,
  status: "delivered",
  failure: null,
  deleted: false,
  test: false,
  display: null,
});

describe("ChatStore", () => {
  it("keeps lines while no view shows, and offers the jump only to someone reading further up", () => {
    const store = new ChatStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.apply({ replace: true, entries: [entry("a")] });
    store.apply({ replace: false, entries: [entry("b")] });
    expect(store.lines.order).toEqual(["a", "b"]);
    expect(store.version).toBe(2);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.jump).toBe(false);

    store.pinned = false;
    store.apply({ replace: false, entries: [entry("c")] });
    expect(store.jump).toBe(true);
  });

  it("tells the view on screen before the change is drawn, and lets it decide", () => {
    const store = new ChatStore();
    const beforeDraw = vi.fn();
    store.view = { beforeDraw };
    store.pinned = false;
    store.apply({ replace: false, entries: [entry("a")] });
    expect(beforeDraw).toHaveBeenCalledWith(expect.objectContaining({ replaced: false, added: ["a"] }));
    expect(store.jump).toBe(false);
  });
});
