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
import { createNowPlaying, type OwnMusic } from "./index.js";

const widget: PlayerWidget = { id: "np", type: "now-playing", x: 0, y: 0, width: 860, height: 300, layer: 1, visible: true, props: { textSize: 120 } };
const overlay = pageState([widget]);
const song = (id: string) => ({ provider: "folder", id, title: `Song ${id}`, artist: "Band", artwork: `/music-art/${id}` });
const THEME: OverlayThemeSettings = { theme: "marquee", tweaks: {}, picks: {} };
const silent: OwnMusic = { status: "stopped", onStream: false, requestedBy: null, track: null };

function setup() {
  const time = createFakeTime();
  let own: OwnMusic = silent;
  let app: OtherAppsState["now"] = null;
  const card = { ...MUSIC_SETTINGS_DEFAULTS.card, seconds: 8, always: false };
  const np = createNowPlaying({
    own: () => own,
    otherApp: () => app,
    card: () => card,
    cannotShow: () => null,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
  });
  const props = (): Record<string, unknown> => drawnProps(np.withNowPlaying(overlay, THEME, []).layout.widgets[0]!);
  return {
    time,
    np,
    onFeed: () => props().playing as NowPlayingOnStream | undefined,
    music(next: Partial<OwnMusic>) {
      own = { ...own, ...next };
      np.refresh();
    },
    app(next: OtherAppsState["now"]) {
      app = next;
      np.refresh();
    },
    play(id: string) {
      own = { status: "playing", onStream: true, requestedBy: null, track: song(id) };
      np.refresh();
    },
  };
}

describe("the now-playing card, Core side (O-04)", () => {
  it("sends the overlay only what the card shows", () => {
    const h = setup();
    expect(h.onFeed()).toBeUndefined();
    h.play("a");
    const until = h.time.clock.now().getTime() + 8_000;
    // Exactly these keys: never the track's id, which can be a path on this PC.
    expect(h.onFeed()).toEqual({ id: expect.any(String) as string, title: "Song a", artist: "Band", art: true, artwork: "/music-art/a", requested: "", until });
  });

  it("takes away a followed app's song while the app is paused", () => {
    const h = setup();
    const song = { app: "Spotify", title: "Elsewhere", artist: "X" };
    h.app({ ...song, playing: true });
    expect(h.np.current()?.title).toBe("Elsewhere");
    h.app({ ...song, playing: false });
    expect(h.np.current()).toBeNull();
  });

  it("is drawn with the colours the streamer gave the overlay's theme", () => {
    const own: OverlayThemeSettings = { theme: "cosy", tweaks: { cosy: { accent: "#33cc99", font: "theme" } }, picks: {} };
    expect(drawnProps(setup().np.withNowPlaying(overlay, own, []).layout.widgets[0]!).theme).toEqual(resolveOverlayTheme(own, []));
  });

  it("never passes on a cover's address that is not on this overlay server", () => {
    const h = setup();
    h.play("a");
    h.music({ track: { ...song("a"), artwork: "http://plex.local/x?X-Plex-Token=secret" } });
    expect(h.np.current()?.artwork).toBeNull();
  });
});
