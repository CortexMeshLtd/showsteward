import type { LookPreviewItem } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSheets } from "./look-preview.js";

type Bridge = Parameters<typeof createSheets>[0];

/** The Studio's end alone, with this many small previews in view, and a preview that is there or not. */
function open(count: number, there: () => boolean) {
  const asked: number[] = [];
  const answer = (): Promise<never> => (there() ? Promise.resolve(null as never) : Promise.reject(new Error("The overlay isn't running.")));
  const bridge = {
    request: answer,
    subscribe: () => () => undefined,
    onConnectionChange: () => () => undefined,
    lookPreview: {
      arrange(sheet) {
        asked.push(sheet.widgets.length);
        return answer();
      },
      close: () => undefined,
      onPainted: () => () => undefined,
    },
  } satisfies Bridge as Bridge;
  const sheets = createSheets(bridge);
  for (let i = 0; i < count; i++) {
    const look: LookPreviewItem["look"] = { id: `look-${i}`, hash: "a".repeat(64) };
    const added = sheets.add({
      key: `stage-${i}`,
      canvas: new EventTarget() as HTMLCanvasElement,
      main: false,
      want: { type: "goal", look, width: 560, height: 212 },
      scale: 0.2,
      seen: true,
    });
    added.changed({ scale: 0.2 });
  }
  return { sheets, asked };
}

describe("the Studio's previews trying again", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({}), addEventListener: () => undefined }) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps one timer, the sooner, with more previews than a sheet takes and an overlay that never answers", async () => {
    const { asked } = open(13, () => false);
    let most = 0;
    for (let i = 0; i < 600; i++) {
      await vi.advanceTimersByTimeAsync(100);
      most = Math.max(most, vi.getTimerCount());
    }
    expect(most).toBe(1);
    // The next ones' turn every 1.5 seconds, which tries again as well: 40 in a minute, and the first.
    expect(asked.length).toBeGreaterThan(35);
    expect(asked.length).toBeLessThanOrEqual(41);
    expect(new Set(asked)).toEqual(new Set([12]));
  });

  it("tries again every 3 seconds with no turns to take, until the overlay is there", async () => {
    let there = false;
    const { asked, sheets } = open(3, () => there);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toHaveLength(4);
    expect(sheets.problem()).toContain("isn't running");
    there = true;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(sheets.problem()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
