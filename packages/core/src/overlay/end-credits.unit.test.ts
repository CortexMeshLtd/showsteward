/** End credits on the overlay (O-26): what the Core fills in, and covering names for family friendly. */
import { describe, expect, it } from "vitest";
import { NO_CREDITS, drawnProps, type PlayerState, type PlayerWidget } from "@showsteward/protocol";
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

describe("end credits in the overlay state (O-26)", () => {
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
