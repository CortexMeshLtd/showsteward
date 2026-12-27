/**
 * MV-13: what ShowSteward's chat filters caught (Show it, Let them post it), permit a link, and the blocked words
 * (a Trusted mod), hidden behind "Show them". The family friendly list and the filters' switches stay with the streamer.
 */
import { button, h, icon, input, type Child } from "../dom.js";
import { empty, panel, seg } from "../parts.js";
import type { Screen } from "../screen.js";
import type { Ctl } from "../types.js";
import { clock, plural } from "../words.js";

type Tab = "caught" | "words";

const mayCaught = (ctl: Ctl): boolean => ctl.m.ticks.has("chat.filters");
const mayWords = (ctl: Ctl): boolean => ctl.m.ticks.has("chat.blockedWords");

function tabOf(ctl: Ctl): Tab {
  if (!mayCaught(ctl)) return "words";
  if (!mayWords(ctl)) return "caught";
  return ctl.ui<Tab>("filters.tab", "caught");
}

function caughtIcon(why: string): { name: string; colour: string } {
  const lower = why.toLowerCase();
  if (lower.includes("link")) return { name: "link", colour: "var(--warn)" };
  if (lower.includes("ban")) return { name: "ban", colour: "var(--bad)" };
  return { name: "filter", colour: "var(--warn)" };
}

function caught(ctl: Ctl): Child {
  const view = ctl.m.views.filters;
  if (!view) return empty("Getting what the filters caught…");
  if (view.caught.length === 0) return panel(null, empty("Nothing caught this stream."), { flush: true });
  return panel(
    null,
    view.caught.map((each) => {
      const glyph = caughtIcon(each.why);
      const svg = icon(glyph.name);
      svg.style.setProperty("color", glyph.colour);
      return h(
        "div",
        "rdm",
        svg,
        h(
          "div",
          "grow",
          h("b", null, each.viewer.login),
          " ",
          h("span", "small muted", `· ${each.why}`),
          h("div", { class: "small muted", style: { "overflow-wrap": "anywhere" } }, `"${each.text}" · ${clock(each.at)}`),
          h(
            "div",
            { class: "row", style: { gap: "6px", "margin-top": "6px" } },
            button("sm", "Show it", () => void ctl.act({ type: "filters.show", caughtId: each.id })),
            button("sm", "Let them post it", () => void ctl.act({ type: "filters.letPost", caughtId: each.id })),
          ),
        ),
      );
    }),
    { flush: true },
  );
}

function permit(ctl: Ctl): Child {
  const key = "filters.permit";
  // Read again on the press (lesson 309).
  const typed = (): string => ctl.draft(key, "").trim().toLowerCase().replace(/^@/, "");
  const valid = /^[a-z0-9_]{1,25}$/.test(typed());
  const span = ctl.ui<"next" | "minute">("filters.for", "next");
  return h(
    "div",
    { class: "card col", style: { gap: "10px" } },
    h("b", null, "Permit a link"),
    input({
      key,
      value: ctl.draft(key, ""),
      placeholder: "Their Twitch name",
      max: 26,
      label: "Their Twitch name",
      onInput: (value) => {
        const was = /^[a-z0-9_]{1,25}$/.test(ctl.draft(key, "").trim().toLowerCase().replace(/^@/, ""));
        ctl.setDraft(key, value);
        if (was !== /^[a-z0-9_]{1,25}$/.test(value.trim().toLowerCase().replace(/^@/, ""))) ctl.redraw();
      },
    }),
    seg({
      key: "filters.for",
      value: span,
      choices: [
        { value: "next", label: "Their next message" },
        { value: "minute", label: "For 1 minute" },
      ],
      onPick: (value) => ctl.setUi("filters.for", value),
    }),
    button(
      "primary",
      "Permit",
      valid
        ? () => void ctl.act({ type: "filters.permit", viewer: { login: typed() }, for: span }).then((ok) => ok && (ctl.setDraft(key, ""), ctl.redraw()))
        : null,
    ),
  );
}

function words(ctl: Ctl): Child {
  const view = ctl.m.views.filters;
  const key = "filters.word";
  const add = (): void => {
    const word = ctl.draft(key, "").trim().slice(0, 100);
    if (word === "") return;
    void ctl.act({ type: "blockedWords.add", word }).then((ok) => {
      if (!ok) return;
      ctl.setDraft(key, "");
      ctl.redraw();
    });
  };
  const list = view?.blockedWords ?? null;
  // Hidden until asked for (the owner, 2026-12-27).
  const shown = ctl.ui("filters.words", false);
  const channel = ctl.m.channel ?? "";
  return [
    h(
      "div",
      "row",
      input({
        key,
        value: ctl.draft(key, ""),
        onInput: (value) => ctl.setDraft(key, value),
        placeholder: "Add a word or phrase",
        max: 100,
        className: "grow",
        onEnter: add,
      }),
      button("", "Add", add),
    ),
    list === null
      ? empty(view ? "The blocked words list is off." : "Getting the blocked words…")
      : list.length === 0
        ? empty("No blocked words yet.")
        : [
            h(
              "div",
              "row",
              h("span", "grow", plural(list.length, "blocked word or phrase", "blocked words and phrases")),
              button("sm", shown ? "Hide them" : "Show them", () => ctl.setUi("filters.words", !shown), {
                key: "filters.words",
                attrs: { "aria-expanded": shown ? "true" : "false" },
              }),
            ),
            shown &&
              h(
                "div",
                "wchips",
                list.map((word) =>
                  h(
                    "span",
                    null,
                    word.word,
                    h(
                      "button",
                      {
                        attrs: { type: "button", "aria-label": `Take away ${word.word}` },
                        on: { click: () => void ctl.act({ type: "blockedWords.remove", id: word.id }) },
                      },
                      icon("x", "sm"),
                    ),
                  ),
                ),
              ),
          ],
    view?.familyFriendly
      ? h(
          "div",
          "banner info",
          icon("info"),
          h(
            "div",
            "grow",
            h("b", null, "Family friendly is on"),
            h("span", null, `Its own list applies as well. Only ${channel} can change it, or the filters' switches.`),
          ),
        )
      : null,
    h(
      "p",
      { class: "small dim", style: { margin: "0" } },
      `A word you add catches the next message. ${channel} sees it in Activity with your name, with Undo.`,
    ),
  ];
}

export const filtersScreen: Screen = {
  top(ctl) {
    const count = ctl.m.views.filters?.caught.length ?? 0;
    return {
      title: "Blocked words and filters",
      sub: tabOf(ctl) === "caught" ? `${plural(count, "caught", "caught")} this stream` : "ShowSteward's chat filters",
    };
  },
  body(ctl) {
    const count = ctl.m.views.filters?.caught.length ?? 0;
    if (ctl.m.phone) {
      const tab = tabOf(ctl);
      return [
        mayCaught(ctl) && mayWords(ctl)
          ? seg<Tab>({
              key: "filters.tab",
              value: tab,
              choices: [
                { value: "caught", label: `Caught · ${count}` },
                { value: "words", label: "Blocked words" },
              ],
              onPick: (value) => ctl.setUi("filters.tab", value),
            })
          : null,
        tab === "caught" ? [caught(ctl), permit(ctl)] : words(ctl),
      ];
    }
    return [
      h("h1", null, "Blocked words and filters"),
      h(
        "div",
        "g2c",
        mayCaught(ctl) ? h("div", "col", h("span", "label", `Caught this stream · ${count}`), caught(ctl), permit(ctl)) : null,
        mayWords(ctl) ? h("div", "col", h("span", "label", "Blocked words"), words(ctl)) : null,
      ),
    ];
  },
};
