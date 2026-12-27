import type { WebPlayerState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createSiteList } from "./site-list.js";

const state = (ids: string[], more: Partial<WebPlayerState> = {}): WebPlayerState =>
  ({ on: true, sites: ids.map((id) => ({ id, withdrawn: null })), ...more }) as unknown as WebPlayerState;

describe("the web player's list of sites", () => {
  it("clears a site that was taken away, and closes it when it was open", () => {
    const list = createSiteList();
    expect(list.take(state(["a", "b"]), "b")).toEqual({ close: false, gone: [] });
    expect(list.take(state(["a"]), "b")).toEqual({ close: true, gone: ["b"] });
    expect(list.take(state(["a"]), "a")).toEqual({ close: false, gone: [] });
    expect(list.take(state(["a"], { on: false }), "a").close).toBe(true);
    const withdrawn = state(["a"]);
    withdrawn.sites[0]!.withdrawn = "It asked not to be here.";
    expect(list.take(withdrawn, "a").close).toBe(true);
  });

  it("takes no site for gone while the list can't be read, and judges by the last good one afterwards (FIXB3-4)", () => {
    const list = createSiteList();
    list.take(state(["built-in", "mine", "other"]), "mine");
    expect(list.take(state(["built-in"], { sitesUnread: true }), "mine")).toEqual({ close: false, gone: [] });
    expect(list.take(state(["built-in"], { sitesUnread: true, on: false }), "mine").close).toBe(true);
    expect(list.take(state(["built-in", "mine"]), "mine")).toEqual({ close: false, gone: ["other"] });
  });
});
