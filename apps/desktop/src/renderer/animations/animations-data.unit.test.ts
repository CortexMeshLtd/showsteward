import { describe, expect, it } from "vitest";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { createAnimationsStore, folderTheme } from "./animations-data.js";

type Asks = Pick<ShowStewardBridge, "request" | "subscribe" | "onConnectionChange">;
/** Every answer that is ready has been taken in: one turn of the event loop. */
const settle = (): Promise<void> => new Promise((done) => setImmediate(done));

function made() {
  const it = { down: false, lists: 0, topics: new Map<string, (payload: { area: string }) => void>(), connection: (_: string): void => undefined };
  const bridge = {
    request: (method: string) => {
      if (method === "animations.list") it.lists++;
      if (it.down) return Promise.reject(new Error("away"));
      return Promise.resolve(
        method === "animations.list"
          ? { animations: [{ id: `n${it.lists}` }] }
          : method === "overlayTheme.get"
            ? { theme: "cosy", tweaks: {} }
            : { themes: [] },
      );
    },
    subscribe: (topic: string, listener: (payload: { area: string }) => void) => {
      it.topics.set(topic, listener);
      return () => void it.topics.delete(topic);
    },
    onConnectionChange: (listener: typeof it.connection) => {
      it.connection = listener;
      return () => undefined;
    },
  } as unknown as Asks;
  return { it, store: createAnimationsStore(bridge) };
}

describe("the animations, for every page that shows them", () => {
  it("are asked for once, again after a change, and once more for changes that come meanwhile", async () => {
    const { it: core, store } = made();
    const stops = [store.subscribe(() => undefined), store.subscribe(() => undefined)];
    await settle();
    expect(core.lists).toBe(1);
    core.topics.get("animations.changed")!({ area: "" });
    core.topics.get("settings.changed")!({ area: "rules" });
    core.topics.get("settings.changed")!({ area: "overlay-theme" });
    await settle();
    expect([core.lists, store.now().entries?.[0]?.id]).toEqual([3, "n3"]);
    core.topics.get("settings.changed")!({ area: "scheduler" });
    expect(core.lists).toBe(3);
    stops.forEach((stop) => stop());
    expect(core.topics.size).toBe(0);
  });

  it("stay as they are while the Core is away, and say why when there are none", async () => {
    const { it: core, store } = made();
    core.down = true;
    store.subscribe(() => undefined);
    await settle();
    expect(store.now()).toMatchObject({ entries: null, problem: expect.any(String) as string });
    core.down = false;
    core.connection("connected");
    await settle();
    core.down = true;
    await store.load();
    expect(store.now()).toMatchObject({ entries: [{ id: "n2" }], problem: null });
  });

  it("are drawn in their folder's theme, and Base's in the one on stream", async () => {
    const { store } = made();
    store.subscribe(() => undefined);
    await settle();
    expect(folderTheme("base", store.now())?.look).toBe("cosy");
    expect(folderTheme("neon", store.now())?.look).toBe("neon");
    expect(folderTheme("own-gone", store.now())?.look).toBe("cosy");
  });
});
