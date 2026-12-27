/**
 * MV-16: the streamer's Activity, only what happened on stream and what mods did (the Core sends no more), with Replay on alerts (a replay plays as the real alert and sends nothing to Twitch
 * again), and the deck buttons the streamer shared with mods. On a computer, Activity has the deck beside it.
 */
import { h, icon, safeColour, type Child } from "../dom.js";
import { cancel, empty, panel, seg } from "../parts.js";
import { button } from "../dom.js";
import type { Screen } from "../screen.js";
import type { Ctl } from "../types.js";
import { hasArea } from "../areas.js";
import { plural, shortTime } from "../words.js";

type Show = "all" | "alerts" | "mod";
const GROUP_ICON: Record<string, { name: string; colour: string | null }> = {
  alerts: { name: "bell", colour: "var(--accent)" },
  mod: { name: "shield", colour: "var(--info)" },
  system: { name: "play", colour: null },
  other: { name: "history", colour: null },
};

function feed(ctl: Ctl): Child {
  const view = ctl.m.views.activity;
  if (!view) return empty("Getting Activity…");
  const show = ctl.ui<Show>("activity.show", "all");
  const entries = view.entries.filter((entry) => show === "all" || entry.group === show);
  if (entries.length === 0) return empty(show === "all" ? "Nothing yet." : "Nothing like that yet.");
  return entries.map((entry) => {
    const glyph = GROUP_ICON[entry.group] ?? GROUP_ICON.other!;
    const svg = icon(glyph.name, "sm");
    if (glyph.colour) svg.style.setProperty("color", glyph.colour);
    return h(
      "div",
      "hist",
      svg,
      h("div", "grow", entry.words, h("time", null, shortTime(entry.at, ctl.m.now))),
      entry.replay ? button("ghost sm", "Replay", () => void ctl.act({ type: "activity.replay", entryId: entry.id })) : null,
    );
  });
}

function showSeg(ctl: Ctl, full: boolean): HTMLElement {
  return seg<Show>({
    key: "activity.show",
    value: ctl.ui<Show>("activity.show", "all"),
    full,
    choices: [
      { value: "all", label: "All" },
      { value: "alerts", label: "Alerts" },
      { value: "mod", label: "Mods" },
    ],
    onPick: (value) => ctl.setUi("activity.show", value),
  });
}

/** Pressed at once, or asked about first when the streamer's own deck asks (S-22 "Ask first"), in the deck's words. */
function press(ctl: Ctl, key: { key: string; label: string; askFirst: boolean }): void {
  if (!key.askFirst) return void ctl.act({ type: "deck.press", key: key.key });
  ctl.openSheet("deck-ask", () => [
    h("h3", null, `Run "${key.label}" now?`),
    button("primary", "Run", () => {
      ctl.closeSheet();
      void ctl.act({ type: "deck.press", key: key.key, confirmed: true });
    }),
    cancel(ctl),
  ]);
}

function keys(ctl: Ctl): Child {
  const view = ctl.m.views.deck;
  if (!view) return empty("Getting the deck buttons…");
  if (view.buttons.length === 0) return empty(`${ctl.m.channel ?? ""} hasn't shared any deck buttons with mods yet.`);
  return h(
    "div",
    "dkeys",
    view.buttons.map((key) => {
      const colour = safeColour(key.colour);
      return h(
        "button",
        {
          class: "key-btn",
          attrs: { type: "button" },
          style: { "border-color": colour },
          on: { click: () => press(ctl, key) },
        },
        icon(key.icon || "command"),
        key.label,
      );
    }),
  );
}

const deckNote = (ctl: Ctl): HTMLElement =>
  h(
    "p",
    { class: "small dim", style: { margin: "0" } },
    `${ctl.m.channel ?? ""} chooses which of their deck's buttons mods can press. Each press shows in their Activity with your name.`,
  );

const sharedWords = (ctl: Ctl): string => plural(ctl.m.views.deck?.buttons.length ?? 0, "shared with mods", "shared with mods");

export const activityScreen: Screen = {
  top: () => ({ title: "Activity", sub: "What happened on stream" }),
  flush: () => true,
  body(ctl) {
    if (ctl.m.phone) return [h("div", { style: { padding: "10px 12px" } }, showSeg(ctl, true)), h("div", { attrs: { "data-scroll": "activity" } }, feed(ctl))];
    return [
      h("h1", null, "Activity"),
      h(
        "div",
        "g2c",
        panel(showSeg(ctl, false), feed(ctl), { flush: true }),
        hasArea(ctl.m.ticks, "deck")
          ? panel(h("h3", null, "Deck buttons"), keys(ctl), { head: [h("span", "spacer"), h("span", "small muted", sharedWords(ctl))] })
          : null,
      ),
    ];
  },
};

export const deckScreen: Screen = {
  top: (ctl) => ({ title: "Deck buttons", sub: sharedWords(ctl) }),
  body(ctl) {
    if (ctl.m.phone) return [keys(ctl), deckNote(ctl)];
    return [h("h1", null, "Deck buttons"), h("div", { class: "col", style: { "max-width": "640px" } }, keys(ctl), deckNote(ctl))];
  },
};
