/**
 * MV-14: title and category, polls and predictions, clips and markers, and raid suggestions. Done by the streamer's
 * ShowSteward with their own Twitch sign-in; a mod suggests a raid and only the streamer starts it. On a phone the
 * mock-up's three phones are one page, each part only if given.
 */
import { button, h, icon, input, type Child } from "../dom.js";
import { cancel, empty, panel } from "../parts.js";
import type { Screen } from "../screen.js";
import type { Ctl, ViewOf } from "../types.js";
import { liveFor, minutesSeconds, num, plural, shortTime } from "../words.js";

type Stream = ViewOf<"stream">;
type Candidates = { channels: { channel: { id: string; login: string; name: string }; game: string; viewers: number; why: string | null }[] };
type Categories = { categories: { id: string; name: string }[] };

// ---------------------------------------------------------------- title and category

function titleAndCategory(ctl: Ctl, view: Stream, wide: boolean): Child {
  if (!ctl.m.ticks.has("stream.info")) return null;
  const key = "stream.title";
  const title = ctl.draft(key, view.title);
  const picked = ctl.ui<{ id: string; name: string } | null>("stream.category", null);
  const category = picked ?? view.category;
  const changed = title.trim() !== view.title || (picked !== null && picked.id !== view.category?.id);
  const save = (): void => {
    const now = ctl.draft(key, view.title).trim();
    if (now === "") return ctl.toast("A title can't be empty");
    void ctl.act({ type: "stream.info", title: now.slice(0, 140), categoryId: category?.id ?? null, base: view.version }).then((ok) => {
      if (!ok) return;
      ctl.dropDrafts(key);
      ctl.m.ui.delete("stream.category");
      ctl.redraw();
    });
  };
  const box = input({
    key,
    value: title,
    multiline: true,
    max: 140,
    label: "Title",
    className: "titlebox",
    onInput: (value) => {
      ctl.setDraft(key, value);
      const count = document.getElementById("stream-count");
      if (count) count.textContent = `${value.length} of 140`;
      const button = document.getElementById("stream-save");
      if (button instanceof HTMLButtonElement)
        button.disabled = value.trim() === "" || (value.trim() === view.title && (picked === null || picked.id === view.category?.id));
    },
  });
  const art = h("div", "art cat");
  // The press is always wired: typing switches the button on without drawing it again.
  const saveButton = button(`primary${wide ? " sm" : ""}`, "Save to Twitch", save, { attrs: { id: "stream-save", disabled: !changed } });
  if (wide) {
    return panel(
      "Title and category",
      [
        box,
        // One row as MV-14-c draws it; Save goes under when the panel is narrow (chat beside it).
        h(
          "div",
          { class: "row", style: { "flex-wrap": "wrap" } },
          art,
          h("b", { class: "grow", style: { "min-width": "max-content" } }, category?.name ?? "No category"),
          button("ghost sm", "Change", () => categorySheet(ctl)),
          h("div", { style: { "margin-left": "auto" } }, saveButton),
        ),
      ],
      {
        bodyClass: "col tight",
      },
    );
  }
  return [
    h(
      "div",
      { class: "col", style: { gap: "6px" } },
      h("span", "label", "Title"),
      box,
      h("span", { class: "small dim", attrs: { id: "stream-count" } }, `${title.length} of 140`),
    ),
    h(
      "div",
      { class: "col", style: { gap: "6px" } },
      h("span", "label", "Category"),
      h(
        "div",
        { class: "row card", style: { padding: "8px 10px" } },
        art,
        h("b", "grow", category?.name ?? "No category"),
        button("ghost sm", "Change", () => categorySheet(ctl)),
      ),
    ),
    saveButton,
  ];
}

let categoryTimer: ReturnType<typeof setTimeout> | null = null;
function categorySheet(ctl: Ctl): void {
  const key = "stream.categoryFind";
  ctl.openSheet("category", () => {
    const found = ctl.ui<Categories | "asking" | null>("stream.categories", null);
    return [
      h("h3", null, "Change the category"),
      h(
        "div",
        "search",
        icon("search", "sm"),
        input({
          key,
          value: ctl.draft(key, ""),
          type: "search",
          placeholder: "Find a category",
          max: 100,
          onInput: (value) => {
            ctl.setDraft(key, value);
            if (categoryTimer) clearTimeout(categoryTimer);
            categoryTimer = setTimeout(() => {
              const find = value.trim();
              if (find === "") return ctl.setUi("stream.categories", null);
              ctl.setUi("stream.categories", "asking");
              void ctl.ask<Categories>({ type: "stream.categories", find }).then((answer) => {
                if (ctl.draft(key, "").trim() === find) ctl.setUi("stream.categories", answer);
              });
            }, 350);
          },
        }),
      ),
      found === "asking"
        ? h("div", "empty", "Looking…")
        : found === null
          ? null
          : found.categories.length === 0
            ? h("div", "empty", "No category matches that.")
            : found.categories.map((category) =>
                h(
                  "button",
                  {
                    class: "opt",
                    attrs: { type: "button" },
                    on: {
                      click: () => {
                        ctl.m.ui.set("stream.category", category);
                        ctl.closeSheet();
                      },
                    },
                  },
                  category.name,
                ),
              ),
      cancel(ctl),
    ];
  });
}

// ---------------------------------------------------------------- polls and predictions

function poll(ctl: Ctl, view: Stream): Child {
  const p = view.poll;
  if (p === null) return null;
  const total = p.choices.reduce((sum, choice) => sum + choice.votes, 0);
  const left = Math.max(0, Math.round((p.endsAt - ctl.m.now) / 1000));
  return panel(
    h("h3", null, p.title),
    [
      p.choices.map((choice) => {
        const share = total === 0 ? 0 : Math.round((choice.votes / total) * 100);
        return h("div", { class: "bar", style: { "--v": `${share}%` } }, h("span", null, choice.title), h("b", null, `${share}%`));
      }),
      h(
        "div",
        "row",
        h("span", "small dim grow", plural(total, "vote", "votes")),
        button("sm", "End now", () => void ctl.act({ type: "polls.end" })),
      ),
    ],
    { head: [h("span", "spacer"), h("span", "chip accent", `${minutesSeconds(left)} left`)], bodyClass: "poll" },
  );
}

function prediction(ctl: Ctl, view: Stream): Child {
  const p = view.prediction;
  if (p === null) return null;
  const locked = p.status === "locked";
  return panel(
    h("h3", null, p.title),
    [
      h("span", "small muted", p.outcomes.map((outcome) => `${outcome.title} ${num(outcome.points)} points`).join(" · ")),
      locked
        ? h(
            "div",
            { class: "row wrap", style: { gap: "8px" } },
            p.outcomes.map((outcome) => button("grow", `${outcome.title} won`, () => void ctl.act({ type: "predictions.payOut", outcomeId: outcome.id }))),
          )
        : button("", "Lock it now", () => void ctl.act({ type: "predictions.lock" })),
      button("ghost", "Cancel and give points back", () => void ctl.act({ type: "predictions.cancel" })),
    ],
    {
      head: [
        h("span", "spacer"),
        locked ? h("span", "chip", "Locked") : h("span", "chip accent", `Locks in ${minutesSeconds(Math.max(0, Math.round((p.locksAt - ctl.m.now) / 1000)))}`),
      ],
      bodyClass: "col tight",
    },
  );
}

function startSheet(ctl: Ctl, kind: "poll" | "prediction"): void {
  const k = (name: string): string => `stream.${kind}.${name}`;
  const most = kind === "poll" ? 5 : 10;
  const titleMax = kind === "poll" ? 60 : 45;
  ctl.openSheet(kind, () => {
    const count = Math.max(2, Number(ctl.draft(k("count"), "2")));
    // Read again on the press (lesson 309).
    const choicesNow = (): string[] => Array.from({ length: count }, (_, index) => ctl.draft(k(`choice.${index}`), "").trim());
    const titleNow = (): string => ctl.draft(k("title"), "").trim();
    const minutes = Number(ctl.draft(k("minutes"), kind === "poll" ? "2" : "5"));
    const seconds = Math.round(minutes * 60);
    const valid =
      titleNow() !== "" &&
      choicesNow().every((choice) => choice !== "") &&
      Number.isFinite(minutes) &&
      seconds >= (kind === "poll" ? 15 : 30) &&
      seconds <= 1800;
    const typed = (key: string, label: string, max: number, initial = ""): HTMLElement =>
      input({
        key,
        value: ctl.draft(key, initial),
        max,
        label,
        placeholder: label,
        onInput: (value) => {
          const was = ctl.draft(key, initial).trim() === "";
          ctl.setDraft(key, value);
          if (was !== (value.trim() === "")) ctl.redraw();
        },
      });
    return [
      h("h3", null, kind === "poll" ? "Start a poll" : "Start a prediction"),
      h("div", { class: "col", style: { gap: "6px" } }, h("span", "label", "Question"), typed(k("title"), "Question", titleMax)),
      h(
        "div",
        { class: "col", style: { gap: "6px" } },
        h("span", "label", kind === "poll" ? "Choices" : "Outcomes"),
        choicesNow().map((_, index) => typed(k(`choice.${index}`), `${kind === "poll" ? "Choice" : "Outcome"} ${index + 1}`, 25)),
        count < most
          ? button(
              "ghost sm",
              [icon("plus", "sm"), kind === "poll" ? " Another choice" : " Another outcome"],
              () => (ctl.setDraft(k("count"), String(count + 1)), ctl.redraw()),
            )
          : null,
      ),
      h(
        "div",
        { class: "col", style: { gap: "6px" } },
        h("span", "label", kind === "poll" ? "How long it runs, in minutes" : "How long people can predict, in minutes"),
        input({
          key: k("minutes"),
          value: ctl.draft(k("minutes"), kind === "poll" ? "2" : "5"),
          type: "number",
          label: "Minutes",
          onInput: (value) => (ctl.setDraft(k("minutes"), value), ctl.redraw()),
        }),
      ),
      h("p", null, `It runs on ${ctl.m.channel ?? ""}'s channel, through their ShowSteward.`),
      button(
        "primary",
        kind === "poll" ? "Start the poll" : "Start the prediction",
        valid
          ? () => {
              const title = titleNow();
              const choices = choicesNow();
              const action =
                kind === "poll"
                  ? ({ type: "polls.start", title: title.slice(0, 60), choices, seconds } as const)
                  : ({ type: "predictions.start", title: title.slice(0, 45), outcomes: choices, seconds } as const);
              void ctl.act(action).then((ok) => {
                if (!ok) return;
                ctl.dropDrafts(`stream.${kind}.`);
                ctl.closeSheet();
              });
            }
          : null,
      ),
      cancel(ctl),
    ];
  });
}

function pollsPart(ctl: Ctl, view: Stream): Child {
  if (!ctl.m.ticks.has("stream.polls")) return null;
  return [
    poll(ctl, view),
    prediction(ctl, view),
    h(
      "div",
      { class: "row", style: { gap: "8px" } },
      view.poll === null ? button("grow", [icon("plus", "sm"), " Poll"], () => startSheet(ctl, "poll")) : null,
      view.prediction === null ? button("grow", [icon("plus", "sm"), " Prediction"], () => startSheet(ctl, "prediction")) : null,
    ),
  ];
}

// ---------------------------------------------------------------- clips and markers

function clips(ctl: Ctl, wide: boolean): Child {
  if (!ctl.m.ticks.has("stream.clips")) return null;
  const live = ctl.m.welcome?.channel.live ?? null;
  const row = h(
    "div",
    { class: "row", style: { gap: "8px" } },
    button("grow", [icon("film", "sm"), " Clip that"], live ? () => void ctl.act({ type: "stream.clip" }) : null),
    button("grow", [icon("flag", "sm"), " Add a marker"], live ? () => void ctl.act({ type: "stream.marker", description: "" }) : null),
  );
  const note = h(
    "span",
    "small dim",
    live ? `The clip is made on ${ctl.m.channel ?? ""}'s account. How it went shows in Activity.` : "Clips and markers work while the stream is live.",
  );
  return wide ? panel("Clips and markers", [row, note], { bodyClass: "col tight" }) : [h("span", "label", "Clips and markers"), row, note];
}

// ---------------------------------------------------------------- raid suggestions

function raids(ctl: Ctl, view: Stream, wide: boolean): Child {
  if (!ctl.m.ticks.has("stream.raids")) return null;
  const kept = ctl.ui<Candidates | "asking" | "none" | null>("stream.candidates", null);
  if (kept === null) {
    ctl.m.ui.set("stream.candidates", "asking");
    void ctl.ask<Candidates>({ type: "raids.candidates" }).then((answer) => ctl.setUi("stream.candidates", answer ?? "none"));
  }
  const key = "stream.raidFind";
  const find = ctl.draft(key, "").trim().toLowerCase();
  const suggested = new Map(view.suggestions.map((each) => [each.channel.login, each]));
  const list =
    typeof kept === "object" && kept !== null
      ? kept.channels.filter((each) => find === "" || each.channel.login.includes(find) || each.channel.name.toLowerCase().includes(find))
      : [];
  const rows =
    kept === "asking" || kept === null
      ? empty("Looking for live channels…")
      : kept === "none"
        ? empty("ShowSteward didn't answer that. Try again in a moment.")
        : list.length === 0
          ? empty("No live channel to suggest.")
          : list.map((each) => {
              const already = suggested.get(each.channel.login);
              return h(
                "div",
                "rdm",
                h("div", "art raid"),
                h(
                  "div",
                  "grow",
                  h("b", null, each.channel.name),
                  h("div", "small muted", [each.game, `${num(each.viewers)} watching`, each.why].filter(Boolean).join(" · ")),
                ),
                already?.answer === "waiting"
                  ? h("span", "chip warn", "Suggested")
                  : button("sm primary", "Suggest", () => void ctl.act({ type: "raids.suggest", channel: { id: each.channel.id, login: each.channel.login } })),
              );
            });
  const search = h(
    "div",
    "search",
    icon("search", "sm"),
    input({
      key,
      value: ctl.draft(key, ""),
      type: "search",
      placeholder: "Find a live channel",
      max: 25,
      onInput: (value) => (ctl.setDraft(key, value), ctl.redraw()),
    }),
  );
  const yours =
    view.suggestions.length === 0
      ? null
      : [
          h("span", "label", "Your suggestions"),
          view.suggestions.map((each) =>
            h(
              "div",
              "online",
              h("span", { class: "dim num small", style: { width: "40px", flex: "none" } }, shortTime(each.at, ctl.m.now)),
              `${each.channel.name} · ${each.answer === "waiting" ? "waiting" : each.answer === "raided" ? `${ctl.m.channel ?? ""} raided them` : "not now"}`,
            ),
          ),
        ];
  const note = h("span", "small dim", `${ctl.m.channel ?? ""} sees it on their dashboard. Only they can start the raid.`);
  if (wide)
    return panel(
      "Suggest a raid",
      [h("div", { style: { padding: "10px 12px 0" } }, search), rows, h("div", { class: "col", style: { padding: "10px 12px", gap: "4px" } }, yours, note)],
      { flush: true },
    );
  return [h("span", "label", "Suggest a raid"), search, panel(null, rows, { flush: true }), note, yours];
}

export const streamScreen: Screen = {
  top(ctl) {
    const live = ctl.m.welcome?.channel.live ?? null;
    const view = ctl.m.views.stream;
    return {
      title: "The stream",
      sub: view?.poll
        ? "Poll running"
        : live
          ? [
              `${view?.category?.name ?? live.category} · `,
              h("span", { attrs: { "data-since": live.since, "data-seconds": "1" } }, liveFor(live.since, ctl.m.now, true)),
            ]
          : "Offline",
    };
  },
  body(ctl) {
    const view = ctl.m.views.stream;
    if (!view) return empty("Getting the stream…");
    if (ctl.m.phone) {
      return [titleAndCategory(ctl, view, false), h("div", "divider"), clips(ctl, false), pollsPart(ctl, view), raids(ctl, view, false)];
    }
    return [
      h("h1", null, "The stream"),
      h(
        "div",
        "g2c",
        titleAndCategory(ctl, view, true),
        ctl.m.ticks.has("stream.polls") ? h("div", "col", pollsPart(ctl, view)) : null,
        clips(ctl, true),
        raids(ctl, view, true),
      ),
    ];
  },
};
