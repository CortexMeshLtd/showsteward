/**
 * MV-11: look anyone up who has been in chat; their record (facts, roles, notes marked with whose they are, history
 * as ShowSteward saw it). Roles and the mod's own note only with their ticks; a Helper gets the lookup and history.
 */
import type { ModViewerRecord, ModViewersFound } from "@showsteward/protocol/modview";
import { avatar, button, h, icon, input, type Child } from "../dom.js";
import { cancel, empty, panel, seg } from "../parts.js";
import type { Screen } from "../screen.js";
import type { Ctl } from "../types.js";
import { avatarColour, dayWords, howLong, initial, num, shortTime, watchWords } from "../words.js";

type Show = "here" | "regulars" | "new" | "all";
type Person = { id?: string | undefined; login: string; name: string };
const viewerOf = (person: Person): { id?: string; login: string } =>
  person.id === undefined ? { login: person.login } : { id: person.id, login: person.login };

const HISTORY_ICONS: Record<string, string> = {
  points: "coin",
  redemption: "award",
  quote: "quote",
  timeout: "clock",
  ban: "ban",
  raid: "users",
  game: "dice",
  role: "user",
  other: "history",
};

let findTimer: ReturnType<typeof setTimeout> | null = null;

function find(ctl: Ctl, force = false): void {
  const text = ctl.draft("viewers.find", "").trim().slice(0, 25);
  const show = ctl.ui<Show>("viewers.show", "here");
  const asking = `${show}|${text}`;
  if (!force && ctl.ui<string | null>("viewers.asked", null) === asking) return;
  ctl.m.ui.set("viewers.asked", asking);
  void ctl.ask<ModViewersFound>({ type: "viewers.find", find: text, show }).then((answer) => {
    if (ctl.ui<string | null>("viewers.asked", null) !== asking) return;
    ctl.setUi("viewers.found", answer ?? "none");
  });
}

function openRecord(ctl: Ctl, person: Person): void {
  ctl.m.ui.set("viewers.open", person);
  ctl.m.ui.delete("viewers.record");
  ctl.m.ui.delete("viewers.history");
  ctl.redraw();
}

function recordOf(ctl: Ctl, person: Person, force = false): ModViewerRecord | null {
  const kept = ctl.ui<{ login: string; record: ModViewerRecord | "asking" | "none" } | null>("viewers.record", null);
  if (!force && kept && kept.login === person.login) return typeof kept.record === "object" ? kept.record : null;
  ctl.m.ui.set("viewers.record", { login: person.login, record: "asking" });
  void ctl.ask<ModViewerRecord>({ type: "viewers.record", viewer: viewerOf(person) }).then((answer) => {
    const now = ctl.ui<{ login: string } | null>("viewers.record", null);
    if (now?.login !== person.login) return;
    ctl.setUi("viewers.record", { login: person.login, record: answer ?? "none" });
  });
  return null;
}

// ---------------------------------------------------------------- the list

function list(ctl: Ctl): Child {
  find(ctl);
  const found = ctl.ui<ModViewersFound | "none" | null>("viewers.found", null);
  if (found === null) return empty("Looking…");
  if (found === "none") return empty("ShowSteward didn't answer that. Try again in a moment.");
  if (found.viewers.length === 0) return empty(ctl.draft("viewers.find", "").trim() === "" ? "Nobody here yet." : "Nobody who has been in chat matches that.");
  const open = ctl.ui<Person | null>("viewers.open", null);
  return panel(
    null,
    h(
      "div",
      "list",
      found.viewers.map((each) => {
        const person: Person = each.viewer;
        const line = each.banned
          ? `Banned ${dayWords(each.banned.at, ctl.m.now).toLowerCase()} by ${each.banned.by}`
          : each.newHere && each.firstSeen !== null
            ? `First seen ${dayWords(each.firstSeen, ctl.m.now).toLowerCase()} · ${num(each.messages)} messages`
            : `${watchWords(each.watchMinutes)} watched · ${each.messages === 0 ? "never chatted" : `${num(each.messages)} messages`}`;
        return h(
          "button",
          { class: `item${open?.login === person.login ? " on" : ""}`, attrs: { type: "button" }, on: { click: () => openRecord(ctl, person) } },
          avatar(initial(person.name), avatarColour(person.login), "sm"),
          h(
            "div",
            { class: "grow", style: { "min-width": "0" } },
            h(
              "div",
              "t",
              person.name,
              " ",
              each.regular ? [h("span", "xr reg", "Regular"), " "] : null,
              each.newHere ? [h("span", "xr new", "New here"), " "] : null,
              each.roles.map((role) => [h("span", "xr role", role.name), " "]),
            ),
            h("div", "s", line),
          ),
          icon("right", "sm dim"),
        );
      }),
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
      key: "viewers.find",
      value: ctl.draft("viewers.find", ""),
      type: "search",
      placeholder: "Find anyone who has been in chat",
      max: 25,
      onInput: (value) => {
        ctl.setDraft("viewers.find", value);
        if (findTimer) clearTimeout(findTimer);
        findTimer = setTimeout(() => find(ctl), 300);
      },
    }),
  );
}

function showSeg(ctl: Ctl): HTMLElement {
  return seg<Show>({
    key: "viewers.show",
    value: ctl.ui<Show>("viewers.show", "here"),
    choices: [
      { value: "here", label: "Here now" },
      { value: "regulars", label: "Regulars" },
      { value: "new", label: "New" },
      { value: "all", label: "All" },
    ],
    onPick: (value) => {
      ctl.m.ui.set("viewers.show", value);
      ctl.m.ui.delete("viewers.found");
      find(ctl, true);
      ctl.redraw();
    },
  });
}

// ---------------------------------------------------------------- the record

function facts(ctl: Ctl, record: ModViewerRecord): HTMLElement {
  const tile = (label: string, value: string): HTMLElement => h("div", "vtile", h("span", null, label), h("b", null, value));
  return h(
    "div",
    { class: "grid g3", style: { gap: "8px" } },
    tile("First seen", dayWords(record.firstSeen, ctl.m.now)),
    tile("Last here", dayWords(record.lastHere, ctl.m.now)),
    record.streams === undefined ? null : tile("Streams", num(record.streams)),
    tile("Watch time", watchWords(record.watchMinutes)),
    tile("Messages", num(record.messages)),
    record.points === null ? null : tile(record.currency ?? "Points", num(record.points)),
  );
}

function head(ctl: Ctl, record: ModViewerRecord | null, person: Person): HTMLElement {
  const line: string[] = [];
  if (record?.hereNow) line.push("Here now");
  if (record?.followingSince) line.push(`following ${howLong(record.followingSince, ctl.m.now)}`);
  const words = line.join(" · ");
  return h(
    "div",
    "row",
    avatar(initial(person.name), avatarColour(person.login), "lg"),
    h(
      "div",
      "grow",
      h("b", { style: { "font-size": "16px" } }, person.name),
      h(
        "div",
        { class: "row wrap", style: { gap: "6px", "margin-top": "4px" } },
        record?.regular ? h("span", "xr reg", "Regular") : null,
        words === "" ? null : h("span", "small muted", words.charAt(0).toUpperCase() + words.slice(1)),
      ),
    ),
  );
}

function roles(ctl: Ctl, record: ModViewerRecord, person: Person): Child {
  const may = ctl.m.ticks.has("viewers.roles");
  if (record.roles.length === 0 && !may) return null;
  return h(
    "div",
    { class: "col", style: { gap: "6px" } },
    h("span", "label", "Roles"),
    h(
      "div",
      { class: "row wrap", style: { gap: "6px" } },
      record.roles.map((role) =>
        h(
          "span",
          "xr role big",
          role.name,
          may
            ? h(
                "button",
                {
                  class: "linkish",
                  attrs: { type: "button", "aria-label": `Take away ${role.name}` },
                  on: {
                    click: () =>
                      void ctl
                        .act({ type: "viewers.giveRole", viewer: viewerOf(person), roleId: role.id, give: false })
                        .then(() => recordOf(ctl, person, true)),
                  },
                },
                icon("x", "sm"),
              )
            : null,
        ),
      ),
      may ? button("ghost sm", [icon("plus", "sm"), " Give a role"], () => giveRole(ctl, record, person)) : null,
    ),
  );
}

function giveRole(ctl: Ctl, record: ModViewerRecord, person: Person): void {
  const all = ctl.m.views.viewers?.roles ?? [];
  const has = new Set(record.roles.map((role) => role.id));
  ctl.openSheet("role", () => [
    h("h3", null, `Give ${person.name} a role`),
    all.filter((role) => !has.has(role.id)).length === 0
      ? h("p", null, `${person.name} has every role ${ctl.m.channel ?? ""} has made.`)
      : all
          .filter((role) => !has.has(role.id))
          .map((role) =>
            h(
              "button",
              {
                class: "opt",
                attrs: { type: "button" },
                on: {
                  click: () => {
                    ctl.closeSheet();
                    void ctl.act({ type: "viewers.giveRole", viewer: viewerOf(person), roleId: role.id, give: true }).then(() => recordOf(ctl, person, true));
                  },
                },
              },
              h("span", "xr role", role.name),
            ),
          ),
    cancel(ctl),
  ]);
}

function notes(ctl: Ctl, record: ModViewerRecord, person: Person): Child {
  const mayWrite = ctl.m.ticks.has("viewers.ownNotes");
  const mine = record.notes.find((note) => note.mine) ?? null;
  if (record.notes.length === 0 && !mayWrite) return null;
  return h(
    "div",
    { class: "col", style: { gap: "6px" } },
    h("span", "label", "Notes"),
    record.notes.map((note) =>
      h(
        "div",
        `note64${note.byStreamer ? "" : " mod"}`,
        h("span", null, note.text),
        h(
          "span",
          "by",
          note.byStreamer ? note.by : `${note.by} (mod view)`,
          note.at === null ? "" : ` · ${shortTime(note.at, ctl.m.now)}`,
          note.mine && mayWrite
            ? [" · ", h("button", { class: "linkish", attrs: { type: "button" }, on: { click: () => noteSheet(ctl, person, note.text) } }, "Change")]
            : null,
        ),
      ),
    ),
    mayWrite && mine === null ? button("ghost sm", [icon("plus", "sm"), " Add a note"], () => noteSheet(ctl, person, "")) : null,
  );
}

function noteSheet(ctl: Ctl, person: Person, was: string): void {
  const key = `viewers.note.${person.login}`;
  const me = ctl.m.user?.name ?? "";
  ctl.openSheet("note", () => [
    h("h3", null, `A note on ${person.name}`),
    input({ key, value: ctl.draft(key, was), onInput: (value) => ctl.setDraft(key, value), max: 500, multiline: true, label: "Note" }),
    h("p", null, `${ctl.m.channel ?? ""} and the other mods with Viewers see it, marked "${me}". Viewers never do.`),
    button("primary", "Save note", () => {
      const text = ctl.draft(key, was).trim().slice(0, 500);
      ctl.closeSheet();
      ctl.dropDrafts(key);
      void ctl.act({ type: "viewers.note", viewer: viewerOf(person), note: text === "" ? null : text }).then(() => recordOf(ctl, person, true));
    }),
    was === ""
      ? null
      : button("ghost", "Delete my note", () => {
          ctl.closeSheet();
          ctl.dropDrafts(key);
          void ctl.act({ type: "viewers.note", viewer: viewerOf(person), note: null }).then(() => recordOf(ctl, person, true));
        }),
    cancel(ctl),
  ]);
}

function history(ctl: Ctl, record: ModViewerRecord): Child {
  return [
    panel(
      null,
      record.history.length === 0
        ? empty("Nothing yet.")
        : record.history.map((line) =>
            h(
              "div",
              "hist",
              icon(HISTORY_ICONS[line.kind ?? "other"] ?? "history", "sm"),
              h("div", "grow", line.words, h("time", null, shortTime(line.at, ctl.m.now))),
            ),
          ),
      { flush: true },
    ),
    h("p", { class: "small dim", style: { margin: "0" } }, "Only what happened through ShowSteward. Twitch's own mod logs are on Twitch."),
  ];
}

function recordBody(ctl: Ctl, person: Person, wide: boolean): Child {
  const record = recordOf(ctl, person);
  const kept = ctl.ui<{ record: unknown } | null>("viewers.record", null);
  if (record === null) return [head(ctl, null, person), empty(kept?.record === "none" ? "ShowSteward has no record of them." : "Getting their record…")];
  return [
    head(ctl, record, person),
    facts(ctl, record),
    roles(ctl, record, person),
    notes(ctl, record, person),
    wide ? [h("span", "label", "History"), history(ctl, record)] : button("", [icon("history", "sm"), " History"], () => ctl.setUi("viewers.history", true)),
  ];
}

export const viewersScreen: Screen = {
  top(ctl) {
    const open = ctl.m.phone ? ctl.ui<Person | null>("viewers.open", null) : null;
    if (open === null) return { title: "Viewers", sub: "Everyone seen in chat" };
    const inHistory = ctl.ui<boolean>("viewers.history", false);
    return {
      title: open.name,
      sub: inHistory ? "History" : "Viewer record",
      live: false,
      back: () => (inHistory ? ctl.setUi("viewers.history", false) : ctl.setUi("viewers.open", null)),
    };
  },
  body(ctl) {
    const open = ctl.ui<Person | null>("viewers.open", null);
    if (ctl.m.phone) {
      if (open === null) return [searchBox(ctl), showSeg(ctl), list(ctl)];
      if (ctl.ui<boolean>("viewers.history", false)) {
        const record = recordOf(ctl, open);
        return record ? history(ctl, record) : empty("Getting their record…");
      }
      return recordBody(ctl, open, false);
    }
    return [
      h("div", "row", h("h1", "grow", "Viewers")),
      h(
        "div",
        "g2c",
        h("div", { class: "col", style: { gap: "12px" } }, searchBox(ctl), showSeg(ctl), list(ctl)),
        open === null ? null : h("section", "panel", h("div", { class: "panel-body col", style: { gap: "12px" } }, recordBody(ctl, open, true))),
      ),
    ];
  },
};
