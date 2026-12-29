import { animationSounds, type PlayerState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { MAIN_LAYOUT, setUpOverlay } from "../overlay/testing.js";
import { silentLogger } from "../ports/index.js";
import { createLayoutDrawing, themeOnStream } from "./layout-drawing.js";

const KINDS = ["follow", "raid", "raid", "cheer", "gift", "donation", "resub", "subscription"];

async function start() {
  const h = await setUpOverlay();
  const asked: { id?: string; animation?: string }[] = [];
  const draw = createLayoutDrawing({
    overlay: h.overlay,
    theme: () => "marquee",
    ownThemes: () => [{ id: "own-creeper" }],
    mainIn: (theme) => new Map(KINDS.map((_, i) => [`a${i}`, `${theme === "own-creeper" ? "neon" : theme}-follow`])),
    live: (state, theme): PlayerState => ({ ...state, theme: { look: theme === "own-creeper" ? "cosy" : "clean", accent: null, font: "theme" } }),
    looks: (state) => state,
    alerts: {
      list: () =>
        ({
          alerts: [{ id: "off", type: "ad", enabled: false }, ...KINDS.map((type, i) => ({ id: `a${i}`, type, name: type, enabled: true }))],
        }) as never,
      sampleCard: (ask) => {
        asked.push(ask);
        if (ask.id === "a3") throw new Error("its animation has gone");
        const document = { kind: "html", durationMs: 4_000, html: '<p>Hello</p><ss-sound name="fanfare"></ss-sound>' };
        return { play: { animation: ask.animation, document, durationMs: 4_000, sound: { asset: "ding", volume: 1 } }, values: {} } as never;
      },
    },
    alertLook: (alert, theme) => (theme === "own-creeper" && alert === "a0" ? ({ look: "l-1", hash: "h" } as never) : null),
    hasCard: () => true,
    nowPlaying: () => ({ artwork: true, artist: true, requestText: "" }),
    now: () => 9_000,
    logger: silentLogger,
  });
  return { ...h, draw, asked };
}

describe("a layout as Overlay layouts draws it (decision 93)", () => {
  it("is in the theme it has on stream or in the one asked for, with one alert of each kind and nothing that sounds", async () => {
    const h = await start();
    const drawn = h.draw(MAIN_LAYOUT, null);
    expect(drawn).toMatchObject({ at: 9_000, theme: "marquee", onStream: "marquee", state: { theme: { look: "clean" } } });
    // The cheer's animation has gone, and the second raid is another raid.
    expect(drawn.alerts.map((a) => a.id)).toEqual(["a0", "a1", "a4", "a5", "a6", "a7"]);
    expect(h.asked.every((a) => a.animation === "marquee-follow")).toBe(true);
    for (const { sample } of drawn.alerts) {
      expect(sample.play.sound).toBeNull();
      expect(animationSounds(sample.play.document!)).toEqual([]);
      expect(sample.look).toBeNull();
    }

    const other = h.draw(MAIN_LAYOUT, "own-creeper");
    expect(other).toMatchObject({ theme: "own-creeper", onStream: "marquee", state: { theme: { look: "cosy" } } });
    expect(other.alerts[0]!.sample).toMatchObject({ look: { look: "l-1" }, play: { animation: "neon-follow" } });
    expect(() => h.draw("gone", null)).toThrow("That layout isn't there any more");
  });

  it("knows a game's layouts are in that game's theme on stream, and Default's in the one for no game", () => {
    const layout = (id: string) => ({ id });
    const saved = {
      layouts: [layout("main")],
      groups: [
        { id: "minecraft", layouts: [layout("building")] },
        { id: "spare", layouts: [layout("unused")] },
      ],
      games: [
        { group: "minecraft", theme: "own-gone" },
        { group: "minecraft", theme: "neon" },
      ],
      themeWithoutGame: "cosy",
    } as never;
    const there = (theme: string) => theme !== "own-gone";
    const of = (id: string, isThere = there) => themeOnStream(saved, id, "marquee", isThere);
    expect(of("main")).toBe("marquee");
    // Its first game's theme; one that has been deleted counts for nothing.
    expect(of("building", () => true)).toBe("own-gone");
    expect(of("building")).toBe("cosy");
    expect(of("unused")).toBe("cosy");
  });
});
