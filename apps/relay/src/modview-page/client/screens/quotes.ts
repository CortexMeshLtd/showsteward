/**
 * MV-12: the quote book. Find and add (a Helper too); change and delete with "quotes.change". The Core keeps Undo for
 * a delete in the streamer's Activity; the page says it was deleted.
 */
import type { ModQuotesFound } from "@showsteward/protocol/modview";
import { button, h, icon, input, type Child } from "../dom.js";
import { cancel, empty, panel } from "../parts.js";
import type { Screen } from "../screen.js";
import type { Ctl } from "../types.js";
import { plural, quoteDay } from "../words.js";

type Quote = ModQuotesFound["quotes"][number];
let findTimer: ReturnType<typeof setTimeout> | null = null;

function find(ctl: Ctl, force = false): void {
  const text = ctl.draft("quotes.find", "").trim().slice(0, 100);
  const version = ctl.m.views.quotes?.version ?? -1;
  const asking = `${version}|${text}`;
  if (!force && ctl.ui<string | null>("quotes.asked", null) === asking) return;
  ctl.m.ui.set("quotes.asked", asking);
  void ctl.ask<ModQuotesFound>({ type: "quotes.find", find: text }).then((answer) => {
    if (ctl.ui<string | null>("quotes.asked", null) !== asking) return;
    ctl.setUi("quotes.found", answer ?? "none");
  });
}

function quoteLine(ctl: Ctl, quote: Quote): string {
  const parts = [quote.who || "Someone", quoteDay(quote.at, ctl.m.now)];
  if (quote.game) parts.push(quote.game);
  if (quote.addedBy) parts.push(`added by ${quote.addedBy}`);
  return parts.join(" · ");
}

function editor(ctl: Ctl, quote: Quote | null, version: number): void {
  const id = quote === null ? "new" : String(quote.number);
  const k = (name: string): string => `quotes.${id}.${name}`;
  const game = ctl.m.welcome?.channel.live?.category ?? "";
  ctl.openSheet("quote", () => {
    // Read again on the press (lesson 309).
    const typed = (): string =>
      ctl
        .draft(k("text"), quote?.text ?? "")
        .trim()
        .slice(0, 500);
    return [
      h("h3", null, quote === null ? "Add a quote" : `Quote #${quote.number}`),
      h(
        "div",
        { class: "col", style: { gap: "6px" } },
        h("span", "label", "What was said"),
        input({
          key: k("text"),
          value: ctl.draft(k("text"), quote?.text ?? ""),
          multiline: true,
          max: 500,
          label: "What was said",
          onInput: (value) => {
            const was = ctl.draft(k("text"), quote?.text ?? "").trim() === "";
            ctl.setDraft(k("text"), value);
            if (was !== (value.trim() === "")) ctl.redraw();
          },
        }),
      ),
      h(
        "div",
        { class: "grid g2", style: { gap: "8px" } },
        h(
          "div",
          { class: "col", style: { gap: "4px" } },
          h("span", "label", "Who said it"),
          input({
            key: k("who"),
            value: ctl.draft(k("who"), quote?.who ?? ctl.m.channel ?? ""),
            max: 25,
            label: "Who said it",
            onInput: (value) => ctl.setDraft(k("who"), value),
          }),
        ),
        h(
          "div",
          { class: "col", style: { gap: "4px" } },
          h("span", "label", "Game"),
          input({
            key: k("game"),
            value: ctl.draft(k("game"), quote?.game ?? game),
            max: 100,
            label: "Game",
            onInput: (value) => ctl.setDraft(k("game"), value),
          }),
        ),
      ),
      button(
        "primary",
        quote === null ? "Add it" : "Save",
        typed() === ""
          ? null
          : () => {
              const text = typed();
              const who = ctl
                .draft(k("who"), quote?.who ?? ctl.m.channel ?? "")
                .trim()
                .slice(0, 25);
              const gameNow = ctl
                .draft(k("game"), quote?.game ?? game)
                .trim()
                .slice(0, 100);
              const action =
                quote === null
                  ? ({ type: "quotes.add", text, who, game: gameNow } as const)
                  : ({ type: "quotes.edit", number: quote.number, text, who, game: gameNow, base: version } as const);
              void ctl.act(action).then((ok) => {
                if (!ok) return;
                ctl.dropDrafts(`quotes.${id}.`);
                ctl.closeSheet();
                find(ctl, true);
              });
            },
      ),
      quote !== null && ctl.m.ticks.has("quotes.change")
        ? button("ghost danger", `Delete quote #${quote.number}`, () => {
            ctl.closeSheet();
            void ctl.act({ type: "quotes.remove", number: quote.number }).then((ok) => ok && find(ctl, true));
          })
        : null,
      cancel(ctl),
    ];
  });
}

function rows(ctl: Ctl): Child {
  find(ctl);
  const found = ctl.ui<ModQuotesFound | "none" | null>("quotes.found", null);
  if (found === null) return empty("Looking…");
  if (found === "none") return empty("ShowSteward didn't answer that. Try again in a moment.");
  if (found.quotes.length === 0) return empty(ctl.draft("quotes.find", "").trim() === "" ? "No quotes yet." : "No quote matches that.");
  const mayChange = ctl.m.ticks.has("quotes.change");
  return panel(
    null,
    found.quotes.map((quote) =>
      h(
        "div",
        "qrow",
        h("span", "n", `#${quote.number}`),
        h("div", "grow", `"${quote.text}"`, h("div", "s", quoteLine(ctl, quote))),
        mayChange
          ? button("ghost icon sm", icon("more", "sm"), () => editor(ctl, quote, found.version), { attrs: { "aria-label": `Change quote #${quote.number}` } })
          : null,
      ),
    ),
    { flush: true },
  );
}

function searchBox(ctl: Ctl): HTMLElement {
  return h(
    "div",
    "search",
    icon("search", "sm"),
    input({
      key: "quotes.find",
      value: ctl.draft("quotes.find", ""),
      type: "search",
      placeholder: "A word, or who said it",
      max: 100,
      onInput: (value) => {
        ctl.setDraft("quotes.find", value);
        if (findTimer) clearTimeout(findTimer);
        findTimer = setTimeout(() => find(ctl), 300);
      },
    }),
  );
}

const addButton = (ctl: Ctl): Child =>
  ctl.m.ticks.has("quotes.add") ? button("primary", [icon("plus", "sm"), " Add a quote"], () => editor(ctl, null, ctl.m.views.quotes?.version ?? 0)) : null;

export const quotesScreen: Screen = {
  top: (ctl) => ({ title: "Quote book", sub: ctl.m.views.quotes ? plural(ctl.m.views.quotes.count, "quote", "quotes") : "" }),
  body(ctl) {
    if (ctl.m.phone) return [searchBox(ctl), rows(ctl), addButton(ctl)];
    return [
      h(
        "div",
        "row",
        h("h1", "grow", "Quote book"),
        ctl.m.views.quotes ? h("span", "muted", plural(ctl.m.views.quotes.count, "quote", "quotes")) : null,
        addButton(ctl),
      ),
      h("div", { class: "col", style: { "max-width": "760px" } }, searchBox(ctl), rows(ctl)),
    ];
  },
};
