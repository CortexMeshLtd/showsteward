import { describe, expect, it } from "vitest";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { createThemeInUse } from "./theme-in-use.js";

type Asks = Pick<ShowStewardBridge, "request" | "subscribe" | "onConnectionChange">;
/** Every answer that is ready has been taken in: one turn of the event loop. */
const settle = (): Promise<void> => new Promise((done) => setImmediate(done));

function made() {
  const it = {
    theme: "marquee",
    down: false,
    asked: 0,
    stopped: 0,
    changed: (_: { area: string }): void => undefined,
    connection: (_: string): void => undefined,
  };
  const bridge = {
    request: (method: string) => {
      it.asked++;
      if (it.down) return Promise.reject(new Error("away"));
      return Promise.resolve(method === "overlayTheme.get" ? { theme: it.theme, tweaks: {} } : { themes: [] });
    },
    subscribe: (_topic: string, listener: typeof it.changed) => {
      it.changed = listener;
      return () => void it.stopped++;
    },
    onConnectionChange: (listener: typeof it.connection) => {
      it.connection = listener;
      return () => void it.stopped++;
    },
  } as unknown as Asks;
  return { it, store: createThemeInUse(bridge) };
}

describe("the theme on stream, for the small pictures", () => {
  it("is asked for once however many pictures there are, and followed while any is there", async () => {
    const { it: core, store } = made();
    const heard: string[] = [];
    const leave = ["a", "b", "c"].map((name) => store.subscribe(() => heard.push(name)));
    expect(store.now()).toBeNull();
    await settle();
    expect(store.now()).toMatchObject({ look: "marquee" });
    expect([core.asked, heard]).toEqual([2, ["a", "b", "c"]]);

    core.theme = "cosy";
    core.changed({ area: "rules" });
    await settle();
    expect(store.now()).toMatchObject({ look: "marquee" });
    core.changed({ area: "overlay-theme" });
    await settle();
    expect(store.now()).toMatchObject({ look: "cosy" });

    leave.forEach((stop) => stop());
    expect(core.stopped).toBe(2);
  });

  it("keeps the last one while the Core is away, and asks again when it is back", async () => {
    const { it: core, store } = made();
    store.subscribe(() => undefined);
    await settle();
    core.down = true;
    core.changed({ area: "overlay-theme" });
    await settle();
    expect(store.now()).toMatchObject({ look: "marquee" });
    Object.assign(core, { down: false, theme: "bramble" });
    core.connection("connected");
    await settle();
    expect(store.now()).toMatchObject({ look: "bramble" });
  });
});
