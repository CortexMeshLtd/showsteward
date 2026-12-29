/** The now-playing card (O-04): what it says, and when it comes and goes. */
import { describe, expect, it } from "vitest";
import { drawnHarness, fakeDraw } from "../testing/drawn.js";
import { widgetHarness } from "../testing/fake-dom.js";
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
  it("says the track, who asked and its cover, by the side of the canvas it is on", () => {
    const h = harness();
    h.place("w", "now-playing", { playing: PLAYING, textSize: 150, at: { side: "left", edge: "top" } });
    expect(h.says("w")).toMatchObject({
      texts: { title: "Paperweight Waltz", artist: "Hold Music Heroes", requested: "Requested by Rookwood" },
      pieces: { cover: [{ text: "", picture: "/music-art/a", cover: true }] },
      classes: ["artwork", "at-left", "at-top"],
      size: 1.5,
      align: "left",
    });
    // No cover, and then covers switched off.
    h.place("w", "now-playing", { playing: { ...PLAYING, artwork: null } });
    expect([h.says("w").pieces, h.says("w").classes.includes("artwork")]).toEqual([{ cover: [] }, true]);
    h.place("w", "now-playing", { playing: { ...PLAYING, art: false } });
    expect([h.says("w").pieces, h.says("w").classes.includes("artwork")]).toEqual([{ cover: [] }, false]);
    h.place("w", "now-playing", { playing: { ...PLAYING, artwork: "http://elsewhere/a.png" } });
    expect(h.reports.at(-1)).toContain("playing must be a track");
  });

  it("is drawn in the theme it is sent with", () => {
    const drawn = fakeDraw();
    const h = widgetHarness([nowPlaying], drawn.draw);
    const theme = { look: "cosy", accent: null, font: "theme" } as const;
    h.host.theme({ look: "neon", accent: null, font: "theme" });
    h.place("w", "now-playing", { theme, playing: PLAYING });
    expect(drawn.of(h.root("w"))?.theme).toEqual(theme);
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
