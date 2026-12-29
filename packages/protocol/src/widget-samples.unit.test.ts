import { describe, expect, it } from "vitest";
import { WIDGET_SAMPLES } from "./widget-samples.js";
import { WIDGET_TYPES, type WidgetType } from "./widget-types.js";

const NOW = Date.UTC(2026, 11, 18, 20, 0);
const AT = {
  steps: [],
  pressed: [],
  since: NOW,
  began: NOW,
  now: NOW,
  card: { artwork: true, artist: true, requestText: "Asked for by {user}" },
  still: true,
};
/** Shown by an alert, by lines of chat and by the streamer's own picture instead. */
const BY_OTHERS: readonly WidgetType[] = ["animation-stage", "chat", "emote-wall", "image"];

describe("the made-up values of each type of widget (decision 93)", () => {
  it.each(Object.keys(WIDGET_TYPES) as WidgetType[])("has some for %s, as the overlay reads them", (type) => {
    const live = WIDGET_SAMPLES[type].live({}, AT);
    if (BY_OTHERS.includes(type)) return expect(live).toBeNull();
    if (live === null) return expect(type).toBe("text-label");
    expect(WIDGET_TYPES[type].live.safeParse(live).error).toBeUndefined();
  });

  it("puts a goal part of the way there and starts a countdown that has run out, whatever the streamer has set", () => {
    expect(WIDGET_SAMPLES.goal.live({ target: 200, current: 200, hidden: true }, AT)).toMatchObject({ target: 200, current: 128, hidden: false });
    const over = WIDGET_SAMPLES.countdown.live({ endsAt: 1 }, AT);
    expect(over?.endsAt).toBeGreaterThan(AT.now);
  });
});
