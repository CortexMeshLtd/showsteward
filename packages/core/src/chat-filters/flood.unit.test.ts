/**
 * A raid of bots: the chat filters and the real Helix client against a Twitch that counts points as
 * Twitch does (800 a minute, refilling all the time). What a person presses must go through all along.
 */
import type { ChatCaught } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createTwitchHarness } from "../twitch-fake/index.js";
import { chatFiltersArea, familyFriendlyArea } from "./area.js";
import { createChatFilters, type FilteredMessage } from "./chat-filters.js";

const LIMIT = 800;

async function raid(perSecond: number) {
  const h = await createTwitchHarness();
  await h.signIn({ id: "1001", login: "bonesy", displayName: "Bonesy" }, ["moderation"]);
  const now = (): number => h.time.clock.now().getTime();
  let points = LIMIT;
  let countedAt = now();
  let deleted = 0;
  const spend = (answer: () => void): HttpResponse => {
    points = Math.min(LIMIT, points + ((now() - countedAt) / 60_000) * LIMIT);
    countedAt = now();
    const enough = points >= 1;
    if (enough) {
      points--;
      answer();
    }
    const headers = {
      "ratelimit-limit": String(LIMIT),
      "ratelimit-remaining": String(Math.floor(points)),
      "ratelimit-reset": String(Math.ceil((now() + ((LIMIT - points) / LIMIT) * 60_000) / 1000)),
    };
    return { status: enough ? 204 : 429, headers, body: enough ? "" : JSON.stringify({ message: "Too Many Requests" }) };
  };
  h.twitch.route("DELETE /helix/moderation/chat", () => spend(() => deleted++));
  h.twitch.route("PUT /helix/moderation/shield_mode", () => spend(() => undefined));
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const settings = createSettings({
    root: "/s",
    clock: h.time.clock,
    logger: silentLogger,
    areas: [chatFiltersArea, familyFriendlyArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  let floods = 0;
  const left = new Set<string>();
  const filters = createChatFilters({
    settings,
    helix,
    blockedTerms: {
      words: () => [],
      list: () => [],
      known: () => true,
      refresh: () => Promise.resolve(),
      add: () => Promise.reject(new Error("not asked for")),
      remove: () => Promise.resolve(),
    },
    channelId: () => "1001",
    hasFeature: (feature) => feature === "moderation",
    usualSites: () => [],
    permitCommand: () => ({ on: true, clash: null }),
    panel: {
      add: () => undefined,
      update: (caught: ChatCaught) => void (caught.flood && left.add(caught.messageId)),
      allowed: () => undefined,
      forget: () => undefined,
      allowedByHand: () => false,
    },
    moderate: () => Promise.resolve({ ok: true, done: "Done" }),
    say: () => Promise.resolve(),
    note: () => undefined,
    noteFlood: () => void floods++,
    clock: h.time.clock,
    logger: silentLogger,
    schedule: h.time.schedule,
  });
  filters.start();
  await filters.save({ links: { on: true }, steps: [0, 0, 0] });
  let sent = 0;
  return {
    deleted: () => deleted,
    floods: () => floods,
    left,
    async seconds(count: number): Promise<void> {
      for (let i = 0; i < count; i++) {
        for (let j = 0; j < perSecond; j++) {
          const name = `bot${++sent}`;
          filters.check(
            { messageId: `m${sent}`, text: "imgur.com/a", user: { id: name, login: name, displayName: name, roles: [] } } as unknown as FilteredMessage,
            now(),
          );
        }
        await h.time.advance(1_000);
      }
    },
    /** Shield mode, as a person presses it: how long it took. */
    async shield(): Promise<number> {
      const from = now();
      await helix.request("broadcaster", { method: "PUT", path: "moderation/shield_mode", body: { is_active: true } });
      return now() - from;
    },
  };
}

describe("a raid of bots", () => {
  it.each([50, 100])("%i messages a second: shield mode still goes through at once, and it is said when there are too many to delete", async (perSecond) => {
    const r = await raid(perSecond);
    await r.seconds(30);
    expect(await r.shield()).toBe(0);
    await r.seconds(15);
    expect(await r.shield()).toBe(0);
    expect(r.deleted()).toBeGreaterThan(500);
    expect(r.floods()).toBe(1);
    expect(r.left.size).toBeGreaterThan(0);
  });

  it("a busy chat that Twitch's allowance covers is deleted whole, with nothing left", async () => {
    const r = await raid(5);
    await r.seconds(60);
    expect([r.deleted(), r.floods(), r.left.size]).toEqual([300, 0, 0]);
  });
});
