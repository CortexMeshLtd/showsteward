/** The channel's blocked words (S-36): read from Twitch, kept on this PC, and never another channel's. */
import { describe, expect, it } from "vitest";
import { createFakeTime } from "../twitch-fake/index.js";
import { TwitchApiError, type HelixRequest } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem } from "../settings/index.js";
import { createBlockedTerms } from "./blocked-terms.js";

function setup(fs = createMemoryFileSystem()) {
  const time = createFakeTime();
  const world = {
    channel: "1" as string | null,
    permitted: true,
    pages: [[{ id: "a", text: "badword" }]] as object[][],
    fails: null as Error | null,
    asked: [] as HelixRequest[],
    changes: 0,
  };
  const terms = createBlockedTerms({
    helix: {
      request: ((_slot: string, request: HelixRequest) => {
        world.asked.push(request);
        if (world.fails) return Promise.reject(world.fails);
        if (request.method === "POST") return Promise.resolve({ status: 200, body: { data: [{ id: "new", text: (request.body as { text: string }).text }] } });
        if (request.method === "DELETE") return Promise.resolve({ status: 204, body: null });
        const page = Number(request.query?.after ?? 0);
        const more = page + 1 < world.pages.length;
        return Promise.resolve({ status: 200, body: { data: world.pages[page], pagination: more ? { cursor: String(page + 1) } : {} } });
      }) as never,
    },
    broadcasterId: () => world.channel,
    permitted: () => world.permitted,
    onChange: () => void world.changes++,
    clock: time.clock,
    logger: silentLogger,
    store: { fs, dir: "/d", file: "/d/blocked-terms.json" },
  });
  return { time, world, terms, fs };
}

describe("the channel's blocked words", () => {
  it("reads every page, leaves out one whose time is up, and keeps the last list when Twitch can't be read", async () => {
    const { time, world, terms } = setup();
    const soon = new Date(time.clock.now().getTime() + 60_000).toISOString();
    world.pages = [[{ id: "a", text: "badword" }, { id: "x" }], [{ id: "b", text: "for a while", expires_at: soon }]];
    await terms.refresh();
    expect([terms.words(), terms.known(), world.changes]).toEqual([["badword", "for a while"], true, 1]);
    await terms.refresh(); // the same again tells nobody
    expect(world.changes).toBe(1);
    await time.advance(60_000);
    expect(terms.words()).toEqual(["badword"]);
    world.fails = new Error("no answer");
    await terms.refresh();
    expect(terms.words()).toEqual(["badword"]);
  });

  it("applies the list kept on this PC before Twitch answers, only for its own channel", async () => {
    const first = setup();
    await first.terms.refresh();
    const again = setup(first.fs);
    again.world.fails = new Error("Twitch is down");
    const stop = again.terms.start();
    await again.time.settle();
    expect([again.terms.words(), again.terms.known()]).toEqual([["badword"], false]);
    again.world.channel = "2";
    expect(again.terms.words()).toEqual([]);
    stop();
  });

  it("adds one once, and takes one off that Twitch has lost already", async () => {
    const { world, terms } = setup();
    await terms.refresh();
    await terms.add("Spam");
    await terms.add("spam");
    expect(terms.words()).toEqual(["spam", "badword"]);
    world.fails = new TwitchApiError("request-failed", "gone", { slot: "broadcaster", status: 404 });
    await terms.remove("a");
    expect(terms.words()).toEqual(["spam"]);
    world.fails = new TwitchApiError("twitch-unavailable", "no answer", { slot: "broadcaster", status: 503 });
    await expect(terms.remove("new")).rejects.toThrow("no answer");
    expect(terms.words()).toEqual(["spam"]);
    world.fails = null;
    world.channel = null;
    await expect(terms.add("x")).rejects.toThrow("Connect Twitch first");
  });
});
