/** End credits on the overlay (O-26): what the Core fills in, and covering names for family friendly. */
import { describe, expect, it } from "vitest";
import { END_CREDITS_SAMPLE, NO_CREDITS, ownProps, drawnProps, type PlayerState, type PlayerWidget } from "@showsteward/protocol";
import { coverState } from "../on-stream/index.js";
import { withEndCredits } from "./end-credits.js";

const widget = (id: string, type: string, props: Record<string, unknown> = {}): PlayerWidget => ({
  id,
  type,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  layer: 1,
  visible: true,
  props,
});
const state = (...widgets: PlayerWidget[]): PlayerState => ({ layout: { canvas: { width: 1920, height: 1080 }, widgets } });
const next = { startsAt: Date.UTC(2027, 0, 6, 19), title: "Build night", category: "Minecraft", zone: "Europe/London", holidayUntil: null };

describe("end credits in the overlay state (O-26)", () => {
  it("fills this stream's people and the next stream into each End credits widget, and leaves the rest", () => {
    const before = state(widget("c", "end-credits", { firstLine: "Thanks!" }), widget("t", "text-label", { text: "hi" }));
    const after = withEndCredits(before, END_CREDITS_SAMPLE, next);
    expect(after.layout.widgets[0]).toMatchObject({ props: { firstLine: "Thanks!" }, live: { credits: END_CREDITS_SAMPLE, next } });
    expect(after.layout.widgets[1]).toBe(before.layout.widgets[1]);
    // What the Core fills in is never what a screen saves.
    expect(ownProps("end-credits", { ...drawnProps(after.layout.widgets[0]!), look: "neon" })).toEqual({ firstLine: "Thanks!" });
  });

  it("gives back the same state when no layout widget is End credits", () => {
    const before = state(widget("t", "text-label", { text: "hi" }));
    expect(withEndCredits(before, NO_CREDITS, null)).toBe(before);
  });

  it("covers the names, and the music's titles and artists, when family friendly is on; never the streamer's own words", () => {
    const rude = /rude/i;
    const cover: Parameters<typeof coverState>[1] = {
      on: () => true,
      name: (n) => (rude.test(n) ? "A viewer" : n),
      text: (t) => t.replace(rude, "****"),
      parts: (ts) => ts.map((t) => t.replace(rude, "****")),
    };
    const credits = {
      ...NO_CREDITS,
      followers: [{ name: "RudeName", detail: "" }],
      music: [{ name: "A rude song", detail: "Rude Band" }],
    };
    const covered = coverState(withEndCredits(state(widget("c", "end-credits", { firstLine: "Rude first line" })), credits, null), cover);
    const props = drawnProps(covered.layout.widgets[0]!) as { credits: typeof credits; firstLine: string };
    expect(props.credits.followers).toEqual([{ name: "A viewer", detail: "" }]);
    expect(props.credits.music).toEqual([{ name: "A **** song", detail: "**** Band" }]);
    expect(props.firstLine).toBe("Rude first line");
  });
});
