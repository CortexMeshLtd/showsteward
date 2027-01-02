/** The now-playing card (O-04): when it comes and goes. What it says is in tests/features/overlays/now-playing-card.feature. */
import { describe, expect, it } from "vitest";
import { drawnHarness } from "../testing/drawn.js";
import { LIVE_CARD_MOVE_MS } from "./live-card.js";
import { nowPlaying } from "./now-playing.js";

const PLAYING = {
  id: "1",
  title: "Paperweight Waltz",
  artist: "Hold Music Heroes",
  art: true,
  artwork: "/music-art/a",
  requested: "Requested by Rookwood",
  until: null,
};
const harness = () => drawnHarness([nowPlaying]);

describe("the now-playing widget (O-04)", () => {
  it("takes no cover from elsewhere", () => {
    const h = harness();
    h.place("w", "now-playing", { playing: { ...PLAYING, artwork: "http://elsewhere/a.png" } });
    expect(h.reports.at(-1)).toContain("playing must be a track");
  });

  it("tucks away on time and stays away, and comes in for the next track", () => {
    const h = harness();
    h.place("w", "now-playing", { playing: { ...PLAYING, until: 5_000 } });
    const first = h.says("w");
    expect(first).toMatchObject({ comes: "new", staysMs: 5_000 });
    h.timers.advance(4_999);
    expect(h.says("w").classes).not.toContain("leaving");
    h.timers.advance(1);
    expect(h.says("w").classes).toContain("leaving");
    h.timers.advance(LIVE_CARD_MOVE_MS);
    expect(h.shows("w")).toBeNull();
    // The same state again (a reconnect, another widget's change): its time is up.
    h.place("w", "now-playing", { playing: { ...PLAYING, until: 5_000 } });
    expect(h.shows("w")).toBeNull();

    h.place("w", "now-playing", { playing: { ...PLAYING, id: "2", title: "Second" } });
    const second = h.says("w");
    expect(second.card).not.toBe(first.card);
    h.place("w", "now-playing", { playing: { ...PLAYING, id: "3", title: "Third", artist: "" } });
    const third = h.says("w");
    expect(third.card).not.toBe(second.card);
    // The artist came a moment later: the same card, no second entrance.
    h.place("w", "now-playing", { playing: { ...PLAYING, id: "3", title: "Third", artist: "Late" } });
    expect(h.says("w")).toMatchObject({ card: third.card, texts: { title: "Third", artist: "Late" } });
    // Paused: the Core takes the track away.
    h.place("w", "now-playing", {});
    expect(h.says("w").classes).toContain("leaving");
  });
});
