/** The now-playing card on the overlay page (O-04): what it draws in each look, and when it comes and goes. */
import { describe, expect, it } from "vitest";
import { widgetHarness, type FakeElement } from "../testing/fake-dom.js";
import { NOW_PLAYING_MOVE_MS, nowPlaying, TITLE_WAIT_MS } from "./now-playing.js";

const PLAYING = {
  id: "1",
  title: "Paperweight Waltz",
  artist: "Hold Music Heroes",
  art: true,
  artwork: "/music-art/a",
  requested: "Requested by Rookwood",
  until: null,
};
const theme = (look: string) => ({ look, accent: null, font: "theme" });
const harness = () => widgetHarness([nowPlaying]);
const cards = (root: FakeElement) => root.find("ss-np__card").filter((c) => !c.classList.contains("is-going"));
const notes = (root: FakeElement) => root.all().filter((e) => e.attributes.get("class") === "ss-np__note");
const title = (root: FakeElement) => cards(root)[0]?.one("ss-np__title")?.textContent ?? null;

describe("the now-playing widget (O-04)", () => {
  it("draws the cover, the words and who asked, with bars in Marquee and Neon and no empty picture in Clean", () => {
    const h = harness();
    for (const look of ["marquee", "clean", "neon", "cosy"]) {
      h.place(look, "now-playing", { theme: theme(look), playing: PLAYING });
      const root = h.root(look);
      expect(root.dataset.look).toBe(look);
      expect(["ss-np__label", "ss-np__title", "ss-np__artist", "ss-np__asked"].map((c) => root.one(c)?.textContent)).toEqual([
        "Now playing",
        "Paperweight Waltz",
        "Hold Music Heroes",
        "Requested by Rookwood",
      ]);
      expect(root.one("ss-np__cover")?.src).toBe("/music-art/a");
      expect(root.find("ss-np__eq")).toHaveLength(look === "marquee" || look === "neon" ? 1 : 0);

      h.place(look, "now-playing", { theme: theme(look), playing: { ...PLAYING, artwork: null, artist: "", requested: "" } });
      expect(notes(h.root(look))).toHaveLength(look === "clean" ? 0 : 1);
      expect(h.root(look).find("ss-np__artist")).toHaveLength(0);
      expect(h.root(look).find("ss-np__asked")).toHaveLength(0);
      h.place(look, "now-playing", { theme: theme(look), playing: { ...PLAYING, art: false } });
      expect(h.root(look).find("ss-np__art")).toHaveLength(0);
    }
    h.place("bad", "now-playing", { playing: { ...PLAYING, artwork: "http://elsewhere/a.png" } });
    expect(h.reports.at(-1)).toContain("playing must be a track");
  });

  it("shows a track already playing without sliding in, tucks away on time, and slides in for the next one", () => {
    const h = harness();
    h.place("w", "now-playing", { playing: { ...PLAYING, until: 5_000 } });
    expect(cards(h.root("w"))[0]?.classList.contains("is-coming")).toBe(false);
    h.timers.advance(4_999);
    expect(title(h.root("w"))).toBe("Paperweight Waltz");
    h.timers.advance(1);
    expect(h.root("w").find("is-going")).toHaveLength(1);
    h.timers.advance(NOW_PLAYING_MOVE_MS);
    expect(h.root("w").find("ss-np__card")).toHaveLength(0);
    // The same state again (a reconnect, another widget's change): its time is up.
    h.place("w", "now-playing", { playing: { ...PLAYING, until: 5_000 } });
    expect(title(h.root("w"))).toBeNull();

    h.place("w", "now-playing", { playing: { ...PLAYING, id: "2", title: "Second" } });
    expect(cards(h.root("w"))[0]?.classList.contains("is-coming")).toBe(true);
    h.place("w", "now-playing", { playing: { ...PLAYING, id: "3", title: "Third" } });
    expect(h.root("w").find("is-going")).toHaveLength(1);
    expect(title(h.root("w"))).toBe("Third");
    // The artist came a moment later: the same card, no second entrance.
    h.place("w", "now-playing", { playing: { ...PLAYING, id: "3", title: "Third", artist: "Late" } });
    expect(cards(h.root("w"))).toHaveLength(1);
    expect(cards(h.root("w"))[0]?.classList.contains("is-coming")).toBe(false);
    expect(h.root("w").one("ss-np__artist")).toBeDefined();
    // Paused: the Core takes the track away.
    h.place("w", "now-playing", {});
    expect(title(h.root("w"))).toBeNull();
  });

  it("scrolls a title that does not fit to its end once, then shortens it, and leaves one that fits alone", () => {
    const h = harness();
    h.place("w", "now-playing", { playing: PLAYING });
    const box = h.root("w").one("ss-np__title")! as FakeElement & { scrollWidth: number; clientWidth: number };
    const run = h.root("w").one("ss-np__run")!;
    Object.assign(box, { scrollWidth: 500, clientWidth: 300 });
    h.timers.advance(TITLE_WAIT_MS);
    expect(run.styles.get("transform")).toBe("translateX(-200px)");
    h.timers.advance(10_000);
    expect(run.styles.get("transform")).toBeUndefined();
    expect(box.classList.contains("is-short")).toBe(true);
    h.timers.advance(60_000);
    expect(run.styles.get("transform")).toBeUndefined();

    h.place("w", "now-playing", { playing: { ...PLAYING, id: "2" } });
    const next = cards(h.root("w"))[0]!.one("ss-np__title")!;
    Object.assign(next, { scrollWidth: 300, clientWidth: 300 });
    h.timers.advance(20_000);
    expect(next.className).toBe("ss-np__title");
  });

  it("puts the theme's drawing where a cover will not load", () => {
    const h = harness();
    h.place("w", "now-playing", { theme: theme("marquee"), playing: PLAYING });
    h.root("w").one("ss-np__cover")!.dispatch("error");
    expect(h.root("w").find("ss-np__cover")).toHaveLength(0);
    expect(notes(h.root("w"))).toHaveLength(1);
    h.place("c", "now-playing", { theme: theme("clean"), playing: PLAYING });
    h.root("c").one("ss-np__cover")!.dispatch("error");
    expect(h.root("c").find("ss-np__art")).toHaveLength(0);
  });
});
