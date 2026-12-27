/**
 * What the Core adds to the widgets as it publishes (ARCH-03): it is what widget-types.ts says each type gets, it
 * goes in the widget's `live` part, and the settings are sent just as they are saved.
 */
import { drawnProps, END_CREDITS_SAMPLE, parsePlayerState, WIDGET_TYPES, type PlayerState, type TwitchGoal, type WidgetType } from "@showsteward/protocol";
import { defaultRegistry, resolveView } from "@showsteward/player";
import { describe, expect, it } from "vitest";
import { withCounterValues } from "../counters/index.js";
import { withTwitchGoals } from "../stream-info/index.js";
import { withEmoteWallValues } from "./emote-wall.js";
import { withEndCredits } from "./end-credits.js";
import { withEventListValues } from "./event-list.js";
import { withLatestValues } from "./latest.js";
import { NEW_WIDGETS } from "./layout-edit.js";
import { parseStreamTops, withStreamTops } from "./stream-tops.js";
import { parseOverlayThemeSettings, withTheme } from "./theme.js";

const SETTINGS: Partial<Record<WidgetType, Record<string, unknown>>> = {
  counter: { counter: "deaths" },
  "text-label": { text: "Top: {top_cheerer}", label: "Today" },
  goal: { label: "Followers", follows: "twitch" },
};
const saved: PlayerState = {
  layout: {
    canvas: { width: 1920, height: 1080 },
    widgets: Object.entries(NEW_WIDGETS).map(([type, { props, ...size }]) => ({
      ...{ id: type, type, x: 0, y: 0, ...size, layer: 1, visible: true },
      props: SETTINGS[type as WidgetType] ?? props,
    })),
  },
};
const goal = { type: "follower", description: "Road to 500", current: 412, target: 500 } as unknown as TwitchGoal;
const viewer = { name: "Wren", total: 300, reachedAt: 1 };

function published(): PlayerState {
  const next = { startsAt: 1, title: "Build night", category: "Minecraft", zone: "Europe/London", holidayUntil: null };
  let state = withEndCredits(saved, END_CREDITS_SAMPLE, next);
  state = withCounterValues(state, [{ id: "deaths", label: "Deaths", value: 7 } as never]);
  state = withLatestValues(state, { follower: { name: "Wren" }, donation: { name: "Pip", amount: { value: 5, currency: "GBP" }, at: 1 } });
  state = withEventListValues(state, { items: [{ id: "1", kind: "follow", name: "Wren", amount: "followed", at: 5 }], since: null } as never);
  state = withStreamTops(state, parseStreamTops({ cheerers: { "1": viewer } }));
  state = withTwitchGoals(
    withEmoteWallValues(state, () => ["nightbot"]),
    { pick: () => goal },
  );
  return withTheme(state, parseOverlayThemeSettings({ theme: "neon" }));
}

describe("what the Core adds as it publishes", () => {
  it("is what the list of widget types says each gets, apart from the settings, which are sent as they are saved", () => {
    const state = published();
    for (const [i, widget] of state.layout.widgets.entries()) {
      const { live } = WIDGET_TYPES[widget.type as WidgetType];
      expect(live.strict().safeParse(widget.live ?? {}).error, widget.type).toBeUndefined();
      expect(widget.props, widget.type).toEqual(saved.layout.widgets[i]!.props);
    }
    const drawn = (type: WidgetType) => drawnProps(state.layout.widgets.find((w) => w.type === type)!);
    expect(drawn("text-label")).toEqual({ text: "Top: Wren (300 bits)", label: "Today", look: "neon" });
    expect(drawn("goal")).toMatchObject({ label: "Road to 500", follows: "twitch", current: 412, target: 500 });
  });

  it("reaches the page, which draws every widget from the two parts together", () => {
    const sent = parsePlayerState(JSON.parse(JSON.stringify(published())));
    if (!sent.ok) throw new Error(sent.error);
    const view = resolveView(sent.value, null);
    if (!view.ok) throw new Error(view.error);
    const registry = defaultRegistry();
    for (const w of view.value.widgets) {
      const taken = registry.get(w.type)!.props!(w.props);
      expect(taken.ok ? "" : taken.error, w.type).toBe("");
      if (WIDGET_TYPES[w.type as WidgetType].themed) expect(taken, w.type).toMatchObject({ value: { look: "neon" } });
    }
    expect(view.value.widgets.find((w) => w.type === "counter")?.props).toMatchObject({ counter: "deaths", label: "Deaths", value: 7 });
  });
});
