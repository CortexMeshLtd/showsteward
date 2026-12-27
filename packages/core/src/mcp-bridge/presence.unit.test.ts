import { describe, expect, it } from "vitest";
import { holdPresence, presenceUrl } from "./presence.js";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("the bridge's presence line", () => {
  it("holds the line with the key, opens it again when it goes quiet or ShowSteward is away, and stops for a key it does not know", async () => {
    expect(presenceUrl("http://127.0.0.1:5000/mcp")).toBe("http://127.0.0.1:5000/presence");
    const asked: { url: string; auth: string | null }[] = [];
    let endpoint: string | null = null;
    let status = 200;
    const fetch = ((url: string, init: RequestInit) => {
      asked.push({ url, auth: new Headers(init.headers).get("Authorization") });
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
    await wait(30);
    expect(asked).toEqual([]);
    endpoint = "http://127.0.0.1:5000/mcp";
    await wait(30);
    expect(asked[0]).toEqual({ url: "http://127.0.0.1:5000/presence", auth: "Bearer ssk_x" });
    await wait(80);
    expect(asked.length).toBeGreaterThan(1);
    status = 401;
    await wait(100);
    const after = asked.length;
    await wait(60);
    expect(asked.length).toBe(after);
    expect(logged).toEqual(["ShowSteward does not know this key, so it can't show this assistant as connected."]);
    presence.stop();
  });
});
