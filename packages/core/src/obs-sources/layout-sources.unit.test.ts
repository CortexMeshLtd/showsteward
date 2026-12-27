/**
 * Decision 61, pure: which overlay address a browser source shows, what each scene holds, and what to do to a
 * scene so it holds one layout's source (or none).
 */
import { describe, expect, it } from "vitest";
import { holdingsOf, layoutsIn, overlayAddressOf, placeIn, type ObsOverlayRead, type ReadItem } from "./layout-sources.js";

const input = (uuid: string, url: string) => ({ uuid, name: uuid, url, address: overlayAddressOf(url)!, width: 1920, height: 1080 });
const item = (id: number, sourceUuid: string, index: number, more: Partial<ReadItem> = {}): ReadItem => ({
  id,
  sourceUuid,
  sourceName: sourceUuid,
  enabled: true,
  locked: false,
  index,
  transform: { positionX: id },
  isGroup: false,
  ...more,
});

function read(items: ObsOverlayRead["items"], scenes = ["game", "brb", "chat", "group-scene"]): ObsOverlayRead {
  return {
    canvas: { width: 1920, height: 1080 },
    programUuid: "game",
    scenes: scenes.map((uuid) => ({ name: uuid.toUpperCase(), uuid })),
    inputs: [
      input("l1", "http://127.0.0.1:38951/overlay/1"),
      input("l2", "http://127.0.0.1:1/overlay/2"),
      input("old", "http://127.0.0.1:38951/overlay/"),
      input("view", "http://127.0.0.1:38951/overlay/?view=chat"),
    ],
    muted: {},
    items,
  };
}

describe("an overlay address", () => {
  it("is known by its path on this computer, whatever its port; anything else is not ShowSteward's", () => {
    expect(overlayAddressOf("http://127.0.0.1:38951/overlay/3")).toEqual({ kind: "layout", number: 3 });
    expect(overlayAddressOf("http://127.0.0.1:1/overlay/")).toEqual({ kind: "shared" });
    expect(overlayAddressOf("http://127.0.0.1:1/overlay/?view=goals")).toEqual({ kind: "view", view: "goals" });
    for (const other of [
      "http://127.0.0.1:1/overlay/0",
      "http://127.0.0.1:1/overlay/3/",
      "https://127.0.0.1/overlay/3",
      "http://example.com/overlay/3",
      "http://127.0.0.1:1/music/",
      "not a url",
    ])
      expect(overlayAddressOf(other), other).toBeNull();
  });
});

describe("what a scene holds", () => {
  it("counts its own items, those in its groups, and those it shows through a nested scene, top first", () => {
    const held = holdingsOf(
      read({
        game: [item(1, "l1", 0), item(2, "box", 1, { isGroup: true }), item(3, "brb", 2, { enabled: false })],
        box: [item(4, "l2", 0)],
        brb: [item(5, "old", 0)],
        chat: [],
        "group-scene": [],
      }),
    );
    const game = held.get("game")!;
    expect(game.direct.map((d) => [d.input.uuid, d.parent, d.visible])).toEqual([
      ["l2", "box", true],
      ["l1", "game", true],
    ]);
    expect(game.nested).toEqual([{ input: expect.objectContaining({ uuid: "old" }) as unknown, via: "BRB", visible: false }]);
    expect(layoutsIn(game)).toEqual([2, 1]);
    expect(layoutsIn(held.get("chat"))).toEqual([]);
  });
});

describe("putting one layout's source in a scene", () => {
  const held = holdingsOf(
    read({
      game: [item(1, "l1", 0), item(2, "l2", 1)],
      brb: [item(3, "old", 0), item(4, "view", 1)],
      chat: [item(5, "webcam", 0)],
      "group-scene": [item(6, "game", 0)],
    }),
  );

  it("keeps it where it is, and takes another layout's out", () => {
    const plan = placeIn(held.get("game"), [1]);
    expect([plan.adds, plan.remove.map((d) => d.input.uuid)]).toEqual([[], ["l2"]]);
  });

  it("leaves another group's source that is to be there, and puts a missing one in place of what goes or just above what stays", () => {
    // Decision 77: Minecraft's layout there has number 2, so both stay; 3 goes just above the one there.
    expect(placeIn(held.get("game"), [1, 2])).toEqual({ adds: [], remove: [] });
    expect(placeIn(held.get("game"), [1], [2])).toEqual({ adds: [], remove: [] });
    const beside = placeIn(held.get("game"), [1, 2, 3]);
    expect(beside.adds.map((a) => [a.number, a.replace, a.beside?.input.uuid])).toEqual([[3, null, "l2"]]);
    // The one in use changes: its new source takes the old one's place, and the other group's isn't touched.
    const moved = placeIn(held.get("game"), [3, 2]);
    expect(moved.adds.map((a) => [a.number, a.replace?.input.uuid])).toEqual([[3, "l1"]]);
    expect(moved.remove).toEqual([]);
  });

  it("goes in place of the overlay source that was there, or on top over the whole canvas when there was none", () => {
    const swap = placeIn(held.get("brb"), [2]);
    expect([swap.adds.map((a) => [a.number, a.replace?.input.uuid]), swap.remove.map((d) => d.input.uuid)]).toEqual([[[2, "view"]], ["old"]]);
    expect(placeIn(held.get("chat"), [2])).toEqual({ adds: [{ number: 2, replace: null, beside: null }], remove: [] });
  });

  it("adds nothing to a scene that shows it through a nested scene, and takes only layouts' sources out for none", () => {
    expect(placeIn(held.get("group-scene"), [1])).toEqual({ adds: [], remove: [] });
    expect(placeIn(held.get("game"), []).remove.map((d) => d.input.uuid)).toEqual(["l2", "l1"]);
    expect(placeIn(held.get("brb"), []).remove).toEqual([]);
  });
});
