/** What the now-playing card shows and for how long (O-04, S-M11), with the music and the clock as plain values. */
import {
  MUSIC_SETTINGS_DEFAULTS,
  drawnProps,
  resolveOverlayTheme,
  type NowPlayingOnStream,
  type OtherAppsState,
  type OverlayThemeSettings,
  type PlayerWidget,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { pageState } from "../overlay-fake/index.js";
import { silentLogger } from "../ports/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createNowPlaying, LOADING_MS, type OwnMusic } from "./index.js";

const widget: PlayerWidget = { id: "np", type: "now-playing", x: 0, y: 0, width: 860, height: 300, layer: 1, visible: true, props: { textSize: 120 } };
const overlay = pageState([widget]);
const song = (id: string) => ({ provider: "folder", id, title: `Song ${id}`, artist: "Band", artwork: `/music-art/${id}` });
const THEME: OverlayThemeSettings = { theme: "marquee", tweaks: {}, picks: {} };
const silent: OwnMusic = { status: "stopped", onStream: false, requestedBy: null, track: null };

function setup() {
  const time = createFakeTime();
  let own: OwnMusic = silent;
  let app: OtherAppsState["now"] = null;
  let card = { ...MUSIC_SETTINGS_DEFAULTS.card, seconds: 8, always: false };
  let cannot: string | null = null;
  let changes = 0;
  const np = createNowPlaying({
    own: () => own,
    otherApp: () => app,
    card: () => card,
    cannotShow: () => cannot,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
  });
  np.subscribe(() => changes++);
  const props = (): Record<string, unknown> => drawnProps(np.withNowPlaying(overlay, THEME, []).layout.widgets[0]!);
  return {
    time,
    np,
    changes: () => changes,
    props,
    onFeed: () => props().playing as NowPlayingOnStream | undefined,
    title: () => np.current()?.title ?? null,
    music(next: Partial<OwnMusic>) {
      own = { ...own, ...next };
      np.refresh();
    },
    play(id: string, onStream = true) {
      own = { status: "playing", onStream, requestedBy: null, track: song(id) };
      np.refresh();
    },
    app(next: OtherAppsState["now"]) {
      app = next;
      np.refresh();
    },
    card(next: Partial<typeof card>) {
      card = { ...card, ...next };
      np.refresh();
    },
    cannot: (why: string | null) => (cannot = why),
  };
}

describe("the now-playing card, Core side (O-04)", () => {
  it("puts a new track on the feed for the chosen seconds, with nothing that is not on stream", async () => {
    const h = setup();
    expect(h.onFeed()).toBeUndefined();
    h.play("a");
    const until = h.time.clock.now().getTime() + 8_000;
    // Exactly these keys: never the track's id, which can be a path on this PC.
    expect(h.onFeed()).toEqual({ id: expect.any(String) as string, title: "Song a", artist: "Band", art: true, artwork: "/music-art/a", requested: "", until });
    expect(h.props().textSize).toBe(120);
    await h.time.advance(7_999);
    expect(h.title()).toBe("Song a");
    await h.time.advance(1);
    expect(h.onFeed()).toBeUndefined();
    // Paused and played again, it stays away; the next track comes in.
    h.music({ status: "paused" });
    h.music({ status: "playing" });
    expect(h.title()).toBeNull();
    h.play("b");
    expect(h.title()).toBe("Song b");
  });

  it("never shows a Do not stream track, or another app's while one plays", () => {
    const h = setup();
    h.card({ always: true });
    h.app({ app: "Spotify", title: "Elsewhere", artist: "X", playing: true });
    expect(h.title()).toBe("Elsewhere");
    h.play("private", false);
    expect(h.title()).toBeNull();
    expect(JSON.stringify(h.props())).not.toContain("private");
    h.play("a");
    h.music({ onStream: false }); // marked Do not stream while it plays
    expect(h.title()).toBeNull();
  });

  it("hides while paused and comes back when it always shows, and does not blink while the next track loads", async () => {
    const h = setup();
    h.card({ always: true });
    h.play("a");
    const id = h.np.current()?.id;
    h.music({ status: "paused" });
    expect(h.title()).toBeNull();
    h.music({ status: "playing" });
    expect(h.np.current()).toMatchObject({ id, until: null });

    h.music({ status: "loading", track: song("b") });
    expect(h.title()).toBe("Song a");
    await h.time.advance(LOADING_MS);
    expect(h.title()).toBeNull();
    h.play("b");
    expect(h.title()).toBe("Song b");
    expect(h.np.current()?.id).not.toBe(id);
  });

  it("shows each song of the web player once, and waits for its title (MUS2-2)", async () => {
    const h = setup();
    const site = "Epidemic Sound";
    const plays = (title: string, artist = "", onStream = true): void =>
      h.music({ status: "playing", onStream, track: { provider: "web", id: site, title, artist, artwork: null } });
    plays(site);
    expect(h.onFeed()).toBeUndefined();
    await h.time.advance(20_000);
    plays("Golden Hour");
    const first = h.onFeed()!;
    expect(first).toMatchObject({ title: "Golden Hour", artist: "" });
    await h.time.advance(2_000);
    plays("Golden Hour", "Ava Low"); // the same card, with its artist
    expect(h.onFeed()).toMatchObject({ id: first.id, until: first.until, artist: "Ava Low" });
    await h.time.advance(6_000);
    expect(h.onFeed()).toBeUndefined();

    plays("Night Bus", "Kato");
    const second = h.onFeed()!;
    expect(second.title).toBe("Night Bus");
    expect(second.id).not.toBe(first.id);
    await h.time.advance(1_000);
    plays(site); // between two songs
    expect(h.onFeed()).toBeUndefined();
    plays("Intro", "Kato");
    plays("Intro", "Someone Else"); // another song with the same title
    const last = h.onFeed()!;
    expect(last).toMatchObject({ title: "Intro", artist: "Someone Else", until: h.time.clock.now().getTime() + 8_000 });
    plays("Intro", "Someone Else", false);
    expect(h.onFeed()).toBeUndefined();
    await h.time.advance(1_000);
    plays("Intro", "Someone Else");
    expect(h.onFeed()).toEqual(last); // on stream again: not a new card

    h.card({ always: true });
    plays(site);
    expect(h.onFeed()).toBeUndefined();
  });

  it("shows a followed app only while ShowSteward's own music does not play", () => {
    const h = setup();
    h.app({ app: "Spotify", title: "Elsewhere", artist: "X", playing: true });
    expect(h.np.current()).toMatchObject({ title: "Elsewhere", artist: "X", artwork: null });
    h.play("a");
    expect(h.title()).toBe("Song a");
    h.music({ status: "paused" });
    expect(h.title()).toBe("Elsewhere");
    h.app({ app: "Spotify", title: "Elsewhere", artist: "X", playing: false });
    expect(h.title()).toBeNull();
  });

  it("leaves the artwork and the artist out when they are off, and names who asked in the streamer's words", () => {
    const h = setup();
    h.play("a");
    h.music({ requestedBy: "Rookwood" });
    expect(h.np.current()?.requested).toBe("Requested by Rookwood");
    // O-23: a name covered on stream is in the streamer's words, and the card itself keeps who it was.
    const covered = h.np.withNowPlaying(overlay, THEME, [], () => "A viewer").layout.widgets[0]!.live?.playing as NowPlayingOnStream;
    expect(covered).toEqual({ ...h.onFeed(), requested: "Requested by A viewer" });
    h.card({ artwork: false, artist: false, requestText: "{name} picked this" });
    expect(h.np.current()).toMatchObject({ art: false, artwork: null, artist: "", requested: "Rookwood picked this" });
    // A cover that is not on this overlay server is not passed on.
    h.card({ artwork: true });
    h.music({ track: { ...song("a"), artwork: "http://plex.local/x?X-Plex-Token=secret" } });
    expect(h.np.current()?.artwork).toBeNull();
  });

  it("Show it now brings the track back, shows a marked sample with no music, or says why it can't", async () => {
    const h = setup();
    h.play("a");
    await h.time.advance(10_000);
    expect(h.title()).toBeNull();
    expect(h.np.showNow()).toEqual({ ok: true, message: "Showing the widget on your overlay for 8 seconds" });
    expect(h.title()).toBe("Song a");

    h.music(silent);
    h.np.showNow();
    expect(h.np.current()).toMatchObject({ title: "Paperweight Waltz", test: true });
    await h.time.advance(8_000);
    expect(h.title()).toBeNull();

    h.cannot("Your overlay is hidden.");
    expect(h.np.showNow()).toEqual({ ok: false, message: "Your overlay is hidden." });
    expect(h.title()).toBeNull();
  });

  it("is drawn in the overlay's theme with its own colours, whatever theme an old card had, and leaves a layout without the widget alone", () => {
    const h = setup();
    const cosy: OverlayThemeSettings = { theme: "cosy", tweaks: { cosy: { accent: "#33cc99", font: "theme" } }, picks: {} };
    const themeIn = (theme: OverlayThemeSettings): unknown => drawnProps(h.np.withNowPlaying(overlay, theme, []).layout.widgets[0]!).theme;
    expect([themeIn(THEME), themeIn(cosy)]).toEqual([resolveOverlayTheme(THEME, []), resolveOverlayTheme(cosy, [])]);
    const before = h.changes();
    h.card({ theme: "neon" } as object);
    expect(h.changes()).toBe(before);
    expect(themeIn(cosy)).toEqual(resolveOverlayTheme(cosy, []));
    const without = pageState([{ ...widget, type: "chat" }]);
    expect(h.np.withNowPlaying(without, THEME, [])).toBe(without);
  });
});
