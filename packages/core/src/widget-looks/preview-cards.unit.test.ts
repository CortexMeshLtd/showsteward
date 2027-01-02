/** The Studio's preview of the cards that come and go (decision 72): made up, stage by stage, whatever is really on stream. */
import { isLookCardType, LOOK_TYPES, type LookPreviewItem, type LookStep, type LookType, type PlayerState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createLookPreview } from "./index.js";

const START = 1_000_000;
/** Things only the real poll, message, draw and heist have in them. */
const REAL = {
  poll: { question: "real-secret" },
  prediction: { question: "real-secret" },
  train: { topBits: "real-secret" },
  message: { name: "real-secret", fragments: [{ text: "real-secret" }] },
  giveaway: { phase: "drawing", winner: "real-secret" },
  heist: { phase: "result", gotAway: ["real-secret"] },
};

function studio() {
  let now = START;
  const sent: PlayerState[] = [];
  const waits = new Set<{ at: number; run: () => void }>();
  const preview = createLookPreview({
    looks: {
      ...{ document: () => null, asset: () => null, measured: () => undefined, drawMs: () => undefined, neverDrawn: () => undefined },
      ...{ toSee: { next: () => null, heard: () => undefined }, sizes: () => [] },
    },
    saved: () => ({ canvas: { width: 1920, height: 1080 }, layouts: [] }),
    card: () => ({ artwork: true, artist: true, requestText: "" }),
    live: (state) => ({ ...state, layout: { ...state.layout, widgets: state.layout.widgets.map((w) => ({ ...w, live: { ...REAL } })) } }),
    publish: (state) => void sent.push(state),
    now: () => now,
    schedule(run, ms) {
      const mine = { at: now + ms, run };
      waits.add(mine);
      return () => void waits.delete(mine);
    },
  });
  const item = (type: LookType, step?: LookStep): LookPreviewItem => ({
    ...{ key: type, type, x: 0, y: 0, look: "empty" },
    ...(step ? { test: { steps: [step] } } : {}),
  });
  return {
    preview,
    sent,
    item,
    waiting: () => waits.size,
    show: (...items: LookPreviewItem[]) => preview.show({ canvas: { width: 900, height: 900 }, items }),
    live: (type: string) => sent.at(-1)!.layout.widgets.find((w) => w.type === type)!.live as Record<string, Record<string, unknown> | null>,
    pass: (ms: number): void => {
      const until = now + ms;
      for (;;) {
        const next = [...waits].filter((w) => w.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        waits.delete(next);
        now = next.at;
        next.run();
      }
      now = until;
    },
  };
}
const PROPS = {
  poll: "poll",
  prediction: "prediction",
  "hype-train": "train",
  "chat-highlight": "message",
  "giveaway-card": "giveaway",
  "heist-card": "heist",
};

describe("the Studio's preview of cards that come and go", () => {
  it("never has the real one in what is sent, or in what the Studio is told", () => {
    const { show, item, sent, preview, live, pass } = studio();
    const cards = LOOK_TYPES.filter(isLookCardType);
    show(...cards.map((type) => item(type)));
    pass(400_000);
    show(...cards.map((type) => item(type, { id: "away", n: 1 })));
    pass(5_000);
    expect(sent.length).toBeGreaterThan(5);
    for (const type of cards) {
      const own = PROPS[type];
      expect(live(type)[own], type).not.toBeNull();
      for (const state of sent) expect(JSON.stringify(state.layout.widgets.find((w) => w.type === type)!.live![own])).not.toContain("real-secret");
      expect(JSON.stringify(preview.state().items.find((i) => i.key === type)!.props[own])).not.toContain("real-secret");
    }
  });

  it("goes from one stage to the next by itself, and waits for nothing once it is closed", () => {
    const { show, item, live, pass, waiting, sent } = studio();
    show(item("giveaway-card"));
    expect(live("giveaway-card").giveaway).toMatchObject({ phase: "open", count: 214 });
    show(item("giveaway-card", { id: "draw", n: 1 }));
    const phases = [live("giveaway-card").giveaway!.phase];
    for (let i = 0; i < 8; i++) {
      pass(1_000);
      phases.push(live("giveaway-card").giveaway!.phase);
    }
    expect(phases).toEqual(["closed", "closed", "drawing", "drawing", "drawing", "drawing", "drawing", "winner", "winner"]);
    // Asking again for what is there (another stage came into view) restarts nothing.
    const before = sent.length;
    show(item("giveaway-card", { id: "draw", n: 1 }));
    expect([sent.length - before, live("giveaway-card").giveaway!.phase]).toEqual([0, "winner"]);
    show(item("giveaway-card", { id: "away", n: 2 }));
    pass(1_000);
    expect(live("giveaway-card")).toMatchObject({ giveaway: null });
    pass(1_000);
    expect(live("giveaway-card").giveaway).toMatchObject({ phase: "open" });
    expect(waiting()).toBe(1);
    show();
    expect(waiting()).toBe(0);
  });
});
