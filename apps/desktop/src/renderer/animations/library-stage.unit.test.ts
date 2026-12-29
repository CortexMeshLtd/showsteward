import type { AnimationDocument } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ShowStewardBridge } from "../../bridge/api.js";
// What the first use of it loads. Loaded here, the time that takes isn't part of the test's.
import "./library-player.js";
import { createTurns, fetchDocumentById } from "./library-stage.js";

/** A bridge that answers `animations.get` from `docs`, as the Core does, and counts the asks. */
function fakeBridge(docs: Record<string, AnimationDocument>): { bridge: ShowStewardBridge; asked: string[] } {
  const asked: string[] = [];
  const request = (method: string, params: { id: string }): Promise<unknown> => {
    if (method !== "animations.get") return Promise.reject(new Error(`not offered: ${method}`));
    asked.push(params.id);
    const doc = docs[params.id];
    return doc
      ? Promise.resolve(structuredClone(doc))
      : Promise.reject(Object.assign(new Error("That animation is not in your library any more."), { code: "bad_request" }));
  };
  return { bridge: { request } as unknown as ShowStewardBridge, asked };
}

// The alert, variation and command previews know only an animation's id (alert-preview.tsx).
describe("fetchDocumentById", () => {
  it("plays a built-in from this copy's player, and one of the streamer's own (Mine or a set) from the Core, fresh each time", async () => {
    const own = { id: "party-card", name: "Party card", durationMs: 6000 } as unknown as AnimationDocument;
    const { bridge, asked } = fakeBridge({ "party-card": own });

    const builtIn = await fetchDocumentById(bridge, "marquee-follow");
    expect(builtIn?.id).toBe("marquee-follow");
    expect(asked).toEqual([]);

    expect(await fetchDocumentById(bridge, "party-card")).toEqual(own);
    // Changed in the Studio since: asked for again, not kept from before.
    expect(await fetchDocumentById(bridge, "party-card")).toEqual(own);
    expect(asked).toEqual(["party-card", "party-card"]);
  });

  it("is null for one that cannot be had (deleted, or its file set aside as damaged)", async () => {
    const { bridge } = fakeBridge({});
    expect(await fetchDocumentById(bridge, "gone-animation")).toBeNull();
  });
});

describe("a library's pictures", () => {
  it("start one for each spare moment, in order, and never one that was scrolled past", () => {
    const moments: (() => void)[] = [];
    const inTurn = createTurns((run) => void moments.push(run));
    const started: string[] = [];
    inTurn(() => started.push("a"));
    const passed = inTurn(() => started.push("b"));
    inTurn(() => started.push("c"));
    expect(started).toEqual([]);
    expect(moments).toHaveLength(1);
    moments.shift()!();
    expect(started).toEqual(["a"]);
    passed();
    moments.shift()!();
    expect(started).toEqual(["a", "c"]);
    expect(moments).toEqual([]);
    // One that asks later still gets a turn.
    inTurn(() => started.push("d"));
    moments.shift()!();
    expect(started).toEqual(["a", "c", "d"]);
  });
});
