/**
 * Every event name the protocol gives the feed must pass the feed's own check (eventTypeSchema),
 * or the overlay page throws the message away unseen. "overlay.read-aloud.play" did, so no reading
 * was ever heard in OBS while every test that only watched the feed passed.
 */
import { describe, expect, it } from "vitest";
import * as protocol from "./index.js";

/** Named ...EVENTS but not event names: the kinds of notification the streamer can turn on. */
const NOT_EVENT_NAMES = new Set(["NOTICE_EVENTS"]);

/** The string values of each exported object whose name ends in EVENTS (the feed's event names). */
function eventNames(): { from: string; name: string }[] {
  const found: { from: string; name: string }[] = [];
  for (const [exported, value] of Object.entries(protocol)) {
    if (!/EVENTS$/.test(exported) || NOT_EVENT_NAMES.has(exported) || typeof value !== "object" || value === null) continue;
    for (const name of Object.values(value as Record<string, unknown>)) if (typeof name === "string") found.push({ from: exported, name });
  }
  return found;
}

describe("feed event names", () => {
  it("each one the protocol names passes the feed's check, so the overlay page takes it", () => {
    const names = eventNames();
    expect(names.map((n) => n.from)).toContain("READ_ALOUD_FEED_EVENTS");
    expect(names.map((n) => n.from)).toContain("POINTS_EVENTS");
    const refused = names.filter((n) => !protocol.eventTypeSchema.safeParse(n.name).success).map((n) => `${n.from}: ${n.name}`);
    expect(refused).toEqual([]);
  });
});
