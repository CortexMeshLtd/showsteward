import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdPresence, presenceUrl } from "./presence.js";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
afterEach(() => void vi.useRealTimers());

describe("the bridge's presence line", () => {
  it("holds the line with the key, opens it again when it goes quiet or ShowSteward is away, and stops for a key it does not know", async () => {
    expect(presenceUrl("http://127.0.0.1:5000/mcp")).toBe("http://127.0.0.1:5000/presence");
    const from = Date.now();
    /** `at`: milliseconds of pretend time since the start. */
    const asked: { at: number; url: string; auth: string | null }[] = [];
    let endpoint: string | null = null;
    let status = 200;
    const fetch = ((url: string, init: RequestInit) => {
      asked.push({ at: Date.now() - from, url, auth: new Headers(init.headers).get("Authorization") });
      if (status !== 200) return Promise.resolve(new Response(null, { status }));
      // A line that says one thing and then nothing: given up once silent.
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("connected\n"));
          init.signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
        },
      });
      return Promise.resolve(new Response(body));
    }) as typeof globalThis.fetch;
    const logged: string[] = [];
    const presence = holdPresence({ key: "ssk_x", endpoint: () => Promise.resolve(endpoint), fetch, log: (l) => logged.push(l), silentMs: 40, retryMs: 10 });
    await vi.advanceTimersByTimeAsync(35);
    expect(asked).toEqual([]);
    endpoint = "http://127.0.0.1:5000/mcp";
    // At its next try, and again a try after the line has been silent for 40 ms.
    await vi.advanceTimersByTimeAsync(60);
    const line = { url: "http://127.0.0.1:5000/presence", auth: "Bearer ssk_x" };
    expect(asked).toEqual([
      { at: 40, ...line },
      { at: 90, ...line },
    ]);
    status = 401;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(asked.map((a) => a.at)).toEqual([40, 90, 140]);
    expect(logged).toEqual(["ShowSteward does not know this key, so it can't show this assistant as connected."]);
    presence.stop();
  });
});
