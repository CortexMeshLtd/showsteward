/**
 * MV-05 wheels, MV-06 games and points, and their MV-09 forms: the same editors drawn from the sealed copy while
 * ShowSteward is closed, where Save becomes "Save for later" and the change is held for the next start.
 */
import type { ModAction, ModGames, ModWheel } from "@showsteward/protocol/modview";
import { gameSegments, type Area } from "../areas.js";
import { avatar, button, h, icon, input, toggle, type Child } from "../dom.js";
import { cancel, empty, panel, seg, wheel, WHEEL_COLOURS } from "../parts.js";
import type { Screen, Top } from "../screen.js";
import type { Ctl } from "../types.js";
import { ago, avatarColour, initial, num, plural, shortWhen } from "../words.js";

export const isOffline = (ctl: Ctl): boolean => ctl.m.link.status === "offline";

/** Save, or "Save for later" while ShowSteward is closed (MV-09). */
export function saveOrHold(ctl: Ctl, action: ModAction): Promise<boolean> {
  return isOffline(ctl) ? ctl.hold(action) : ctl.act(action);
}

/** MV-09's "1 change waiting" on a thing: held changes whose words start with its name. */
export function waitingFor(ctl: Ctl, name: string): number {
  return ctl.m.offline.held.filter((each) => each.words?.startsWith(`${name}:`)).length;
}

export function waitingChip(ctl: Ctl, name: string): Child {
  const count = isOffline(ctl) ? waitingFor(ctl, name) : 0;
  return count === 0 ? null : h("span", "chip warn", icon("clock", "sm"), ` ${plural(count, "change waiting", "changes waiting")}`);
}

/** MV-09-c's banner over each form while ShowSteward is closed. */
export function copyBanner(ctl: Ctl): Child {
  const copy = ctl.m.offline.copy;
  if (!isOffline(ctl) || copy === null || ctl.m.phone) return null;
  const glyph = icon("moon");
  return h(
    "div",
    "banner info",
    glyph,
    h(
      "div",
      "grow",
      h("b", null, `ShowSteward is closed on ${ctl.m.channel ?? ""}'s PC`),
      h("span", null, `You're changing your copy from ${shortWhenLong(copy.at)}. What you save is held and made when ShowSteward next starts.`),
    ),
  );
}
const shortWhenLong = (at: number): string => {
  const date = new Date(at);
  return `${date.getDate()} ${date.toLocaleDateString("en-GB", { month: "long" })}, ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

/** MV-09-p3's note above a form on a phone. */
export function holdNote(ctl: Ctl, what: string): Child {
  if (!isOffline(ctl)) return null;
  const glyph = icon("clock", "sm");
  glyph.style.setProperty("color", "var(--warn)");
  return h(
    "div",
    "held",
    h("div", "row", glyph, h("b", "grow", "Saving holds this change")),
    h("span", "small", `It's made when ShowSteward next starts, if ${ctl.m.channel ?? ""} hasn't changed ${what} since. If they have, they choose.`),
  );
}

/** The phone's segments over wheels, games and points (MV-05, MV-06). */
function segments(ctl: Ctl, area: Area): Child {
  if (!ctl.m.phone) return null;
  const areas = isOffline(ctl) ? offlineGameAreas(ctl) : gameSegments(ctl.m.ticks);
  if (areas.length < 2) return null;
  const labels: Record<string, string> = { wheels: "Wheels", games: "Games", points: "Points" };
  return seg({ key: "games.seg", value: area, choices: areas.map((each) => ({ value: each, label: labels[each]! })), onPick: (value) => ctl.go(value) });
}

function offlineGameAreas(ctl: Ctl): Area[] {
  const copy = ctl.m.offline.copy;
  const areas: Area[] = [];
  if (copy?.wheels) areas.push("wheels");
  if (copy?.games) areas.push("games");
  if (copy?.points) areas.push("points");
  return areas;
}

const gamesTop = (ctl: Ctl): Top => ({ title: "Games", sub: "Wheels, games and points", live: !isOffline(ctl) });

// ---------------------------------------------------------------- wheels (MV-05)

type Wheel = ModWheel & { id: string; version: number; lastSpin?: { at: number; choice: string } | null };
interface WheelDraft {
  name: string;
  on: boolean;
  choices: { id?: string | undefined; text: string; share: number; added?: boolean }[];
}

function wheelsOf(ctl: Ctl): Wheel[] {
  if (isOffline(ctl)) return ctl.m.offline.copy?.wheels ?? [];
  return ctl.m.views.wheels?.wheels ?? [];
}

const mayChangeWheels = (ctl: Ctl): boolean => ctl.m.ticks.has("wheels.change");
const maySpin = (ctl: Ctl): boolean => !isOffline(ctl) && ctl.m.ticks.has("wheels.spin");

/** The wheel being changed: its id, "new", or null. On a computer the first is open by default. */
function openWheel(ctl: Ctl): string | null {
  const open = ctl.ui<string | null>("wheels.open", null);
  if (open === "new") return mayChangeWheels(ctl) ? "new" : null;
  const wheels = wheelsOf(ctl);
  if (open !== null && wheels.some((each) => each.id === open)) return open;
  if (!ctl.m.phone && mayChangeWheels(ctl) && wheels.length > 0) return wheels[0]!.id;
  return null;
}

function draftOf(ctl: Ctl, id: string): WheelDraft {
  const key = `wheels.edit.${id}`;
  const kept = ctl.ui<WheelDraft | null>(key, null);
  if (kept) return kept;
  const from = wheelsOf(ctl).find((each) => each.id === id);
  const draft: WheelDraft = from
    ? { name: from.name, on: from.on, choices: from.choices.map((choice) => ({ id: choice.id, text: choice.text, share: choice.share })) }
    : { name: "", on: true, choices: [] };
  ctl.m.ui.set(key, draft);
  return draft;
}

function closeWheel(ctl: Ctl, id: string): void {
  ctl.m.ui.delete(`wheels.edit.${id}`);
  ctl.dropDrafts(`wheels.${id}.`);
  ctl.setUi("wheels.open", ctl.m.phone ? null : id === "new" ? null : id);
}

function spin(ctl: Ctl, each: Wheel): void {
  void ctl.act({ type: "wheels.spin", wheelId: each.id });
}

function wheelLine(each: Wheel, withOn: boolean): string {
  const parts = [plural(each.choices.length, "choice", "choices")];
  if (withOn) parts.push(each.on ? "on" : "off");
  return parts.join(" · ");
}

function onChip(on: boolean): HTMLElement {
  return h("span", `chip${on ? " good" : ""}`, on ? "On" : "Off");
}

function spinningBanner(ctl: Ctl): Child {
  const spinning = ctl.m.views.wheels?.spinning;
  if (!spinning || isOffline(ctl)) return null;
  const name = wheelsOf(ctl).find((each) => each.id === spinning.wheelId)?.name ?? "The wheel";
  return h(
    "div",
    { class: "banner info", attrs: { role: "status" } },
    icon("info"),
    h(
      "div",
      "grow",
      h("b", null, `${name} waits its turn`),
      h(
        "span",
        null,
        spinning.waiting <= 1
          ? "An alert is playing. It spins straight after."
          : `${plural(spinning.waiting, "alert is", "alerts are")} ahead of it. It spins straight after.`,
      ),
    ),
  );
}

function wheelCards(ctl: Ctl): Child {
  const wheels = wheelsOf(ctl);
  if (wheels.length === 0) return empty(isOffline(ctl) ? "Your copy has no wheels." : "No wheels yet.");
  return wheels.map((each, index) =>
    h(
      "div",
      { class: "card col", style: { gap: "10px" } },
      h(
        "div",
        "row",
        wheelArt(each, 56, index),
        h("div", "grow", h("b", null, each.name), h("div", "small muted", wheelLine(each, true))),
        waitingChip(ctl, each.name) ?? onChip(each.on),
      ),
      h(
        "div",
        { class: "row", style: { gap: "8px" } },
        maySpin(ctl) ? button(`${each.on ? "primary " : ""}grow`, "Spin", each.on ? () => spin(ctl, each) : null) : null,
        mayChangeWheels(ctl) ? button(maySpin(ctl) ? "" : "grow", "Change", () => ctl.setUi("wheels.open", each.id)) : null,
      ),
    ),
  );
}

function wheelArt(each: { choices: { share: number }[]; on: boolean }, size: number, index: number): HTMLElement {
  const art = wheel(each.choices, size, each.on);
  if (index % 2 === 1 && each.on) art.style.setProperty("filter", "hue-rotate(90deg)");
  return art;
}

function wheelList(ctl: Ctl, open: string | null): HTMLElement {
  const wheels = wheelsOf(ctl);
  return panel(
    null,
    wheels.length === 0
      ? empty(isOffline(ctl) ? "Your copy has no wheels." : "No wheels yet.")
      : h(
          "div",
          "list",
          wheels.map((each, index) =>
            h(
              mayChangeWheels(ctl) ? "button" : "div",
              {
                class: `item${each.id === open ? " on" : ""}`,
                attrs: mayChangeWheels(ctl) ? { type: "button" } : {},
                on: mayChangeWheels(ctl) ? { click: () => ctl.setUi("wheels.open", each.id) } : {},
              },
              wheelArt(each, 36, index),
              h(
                "div",
                "grow",
                h("div", "t", each.name),
                h("div", "s", [wheelLine(each, false), !isOffline(ctl) && each.lastSpin ? ` · spun ${ago(each.lastSpin.at, ctl.m.now)}` : ""].join("")),
              ),
              waitingChip(ctl, each.name) ?? onChip(each.on),
              maySpin(ctl)
                ? h(
                    "span",
                    { on: { click: (event) => event.stopPropagation() } },
                    button(`${each.on ? "primary " : ""}sm`, "Spin", each.on ? () => spin(ctl, each) : null),
                  )
                : null,
            ),
          ),
        ),
    { flush: true },
  );
}

function sharesWords(draft: WheelDraft): string {
  if (draft.choices.length === 0) return "";
  const first = draft.choices[0]!.share;
  return draft.choices.every((choice) => choice.share === first) ? `1 in ${draft.choices.length} each by default` : "";
}

function choiceRows(ctl: Ctl, id: string, draft: WheelDraft): Child {
  return draft.choices.map((choice, index) => {
    const swatch = h("span", "sw");
    swatch.style.setProperty("background", WHEEL_COLOURS[index % WHEEL_COLOURS.length]!);
    return h(
      "div",
      `ch${choice.added ? " new" : ""}`,
      swatch,
      h("span", "truncate", choice.added ? [h("b", null, choice.text), " ", h("span", "small newword", isOffline(ctl) ? "new, waiting" : "new")] : choice.text),
      h(
        "span",
        { class: "steps5", attrs: { role: "group", "aria-label": `${choice.text}: share` } },
        [1, 2, 3, 4, 5].map((step) =>
          h("button", {
            class: step <= Math.min(choice.share, 5) ? "on" : "",
            key: `wheels.${id}.share.${index}.${step}`,
            attrs: { type: "button", "aria-label": `Share ${step}`, "aria-pressed": step <= choice.share ? "true" : "false" },
            on: {
              click: () => {
                choice.share = step;
                ctl.redraw();
              },
            },
          }),
        ),
      ),
      button(
        "ghost icon sm",
        icon("x", "sm"),
        () => {
          draft.choices.splice(index, 1);
          ctl.redraw();
        },
        { attrs: { "aria-label": `Remove ${choice.text}` } },
      ),
    );
  });
}

function addChoiceRow(ctl: Ctl, id: string, draft: WheelDraft): HTMLElement {
  const key = `wheels.${id}.add`;
  const add = (): void => {
    const text = ctl.draft(key, "").trim().slice(0, 100);
    if (text === "" || draft.choices.length >= 100) return;
    draft.choices.push({ text, share: 1, added: true });
    ctl.setDraft(key, "");
    ctl.redraw();
  };
  return h(
    "div",
    "row",
    input({
      key,
      value: ctl.draft(key, ""),
      onInput: (value) => ctl.setDraft(key, value),
      placeholder: "Add a choice",
      max: 100,
      className: "grow",
      onEnter: add,
    }),
    button("", "Add", add),
  );
}

function saveWheel(ctl: Ctl, id: string): void {
  const draft = draftOf(ctl, id);
  const nameKey = `wheels.${id}.name`;
  const name = ctl.draft(nameKey, draft.name).trim();
  if (name === "") return ctl.toast("Give the wheel a name");
  if (draft.choices.length < 2) return ctl.toast("A wheel needs two choices or more");
  const from = wheelsOf(ctl).find((each) => each.id === id);
  const action: ModAction = {
    type: "wheels.save",
    wheel: {
      ...(id === "new" ? {} : { id }),
      name: name.slice(0, 60),
      on: draft.on,
      choices: draft.choices.map((choice) => ({ ...(choice.id ? { id: choice.id } : {}), text: choice.text, share: Math.max(1, Math.min(100, choice.share)) })),
    },
    base: from ? from.version : null,
  };
  void saveOrHold(ctl, action).then((ok) => {
    if (ok) closeWheel(ctl, id);
  });
}

function wheelEditorBody(ctl: Ctl, id: string, wide: boolean): Child {
  const draft = draftOf(ctl, id);
  const nameKey = `wheels.${id}.name`;
  const nameField = h(
    "div",
    { class: "col", style: { gap: "6px" } },
    h("span", "label", "Name"),
    input({ key: nameKey, value: ctl.draft(nameKey, draft.name), onInput: (value) => ctl.setDraft(nameKey, value), max: 60, label: "Name" }),
  );
  const offlineNew = isOffline(ctl) && id === "new";
  if (wide) {
    return [
      id === "new" || !isOffline(ctl) ? nameField : null,
      h(
        "div",
        "wed",
        wheel(draft.choices, 120, draft.on),
        h(
          "div",
          { class: "grow col", style: { gap: "0", "min-width": "260px" } },
          draft.choices.length === 0 ? h("div", "empty", "Add two choices or more.") : choiceRows(ctl, id, draft),
        ),
      ),
      addChoiceRow(ctl, id, draft),
      h(
        "div",
        "row end",
        button("ghost", "Cancel", () => closeWheel(ctl, id)),
        button("primary", isOffline(ctl) ? "Save for later" : "Save", offlineNew && draft.choices.length < 2 ? null : () => saveWheel(ctl, id)),
      ),
    ];
  }
  return [
    holdNote(ctl, "this wheel"),
    !isOffline(ctl) || id === "new" ? nameField : null,
    h("div", { class: "row", style: { "justify-content": "center" } }, wheel(draft.choices, isOffline(ctl) ? 130 : 150, draft.on)),
    h(
      "div",
      { class: "col", style: { gap: "0" } },
      h("div", "row", h("span", "label grow", "Choices and their shares"), h("span", "small dim", sharesWords(draft))),
      draft.choices.length === 0 ? h("div", "empty", "Add two choices or more.") : choiceRows(ctl, id, draft),
    ),
    addChoiceRow(ctl, id, draft),
    isOffline(ctl)
      ? null
      : h(
          "p",
          { class: "small dim", style: { margin: "0" } },
          `Who can spin it, what happens when it lands and how it looks are set by ${ctl.m.channel ?? ""} in ShowSteward.`,
        ),
  ];
}

function onSwitch(ctl: Ctl, id: string): HTMLElement {
  const draft = draftOf(ctl, id);
  return toggle(draft.on, draft.on ? "Wheel on" : "Wheel off", (on) => {
    draft.on = on;
    ctl.redraw();
  });
}

function newWheel(ctl: Ctl): void {
  ctl.m.ui.delete("wheels.edit.new");
  ctl.dropDrafts("wheels.new.");
  ctl.setUi("wheels.open", "new");
}

export const wheelsScreen: Screen = {
  top(ctl) {
    const open = ctl.m.phone ? openWheel(ctl) : null;
    if (open === null) return gamesTop(ctl);
    const draft = draftOf(ctl, open);
    const copy = ctl.m.offline.copy;
    return {
      title: open === "new" ? "New wheel" : draft.name,
      sub: isOffline(ctl) && copy ? `From your copy of ${shortWhen(copy.at)}` : "Changes save when you press Save",
      back: () => closeWheel(ctl, open),
      extra: onSwitch(ctl, open),
      live: false,
    };
  },
  body(ctl) {
    const open = openWheel(ctl);
    const canMake = mayChangeWheels(ctl);
    if (ctl.m.phone) {
      if (open !== null) return wheelEditorBody(ctl, open, false);
      return [
        segments(ctl, "wheels"),
        wheelCards(ctl),
        canMake ? button("", [icon("plus", "sm"), " New wheel"], () => newWheel(ctl)) : null,
        spinningBanner(ctl),
      ];
    }
    const editing = open === null ? null : draftOf(ctl, open);
    return [
      copyBanner(ctl),
      h("div", "row", h("h1", "grow", "Wheels"), canMake ? button("", [icon("plus", "sm"), " New wheel"], () => newWheel(ctl)) : null),
      spinningBanner(ctl),
      h(
        "div",
        "g2c",
        wheelList(ctl, open),
        open !== null && editing
          ? panel(h("h3", null, open === "new" ? "New wheel" : editing.name), wheelEditorBody(ctl, open, true), {
              head: [waitingChip(ctl, editing.name), h("span", "spacer"), h("span", "small muted", editing.on ? "On" : "Off"), onSwitch(ctl, open)],
              bodyClass: "col editor",
            })
          : null,
      ),
    ];
  },
  foot(ctl) {
    const open = openWheel(ctl);
    if (open === null) return null;
    return h(
      "div",
      "composer",
      button("ghost grow", "Cancel", () => closeWheel(ctl, open)),
      button("primary grow", isOffline(ctl) ? "Save for later" : "Save", () => saveWheel(ctl, open)),
    );
  },
};

// ---------------------------------------------------------------- games (MV-06)

type GameName = keyof ModGames;
const GAME_NAMES: readonly GameName[] = ["slots", "heist", "duel"];
const GAME_TITLES: Record<GameName, string> = { slots: "Slots", heist: "Heist", duel: "Duel" };

function gamesOf(ctl: Ctl): { games: ModGames; version: number; currency: string } | null {
  if (isOffline(ctl)) return ctl.m.offline.copy?.games ?? null;
  const view = ctl.m.views.games;
  return view ? { games: view.games, version: view.version, currency: view.currency } : null;
}

/** One number field of a game: its draft holds what was typed; Save reads them all. */
interface Field {
  path: string;
  label: string;
  value: number;
  min: number;
  max: number;
}

function fieldsOf(name: GameName, games: ModGames, currency: string): Field[] {
  switch (name) {
    case "slots": {
      const slots = games.slots;
      return [
        { path: "slots.bets.min", label: `Least to bet (${currency})`, value: slots.bets.min, min: 1, max: 1_000_000_000 },
        { path: "slots.bets.max", label: `Most to bet (${currency})`, value: slots.bets.max, min: 1, max: 1_000_000_000 },
        { path: "slots.waitSeconds", label: "Wait between spins (seconds)", value: slots.waitSeconds, min: 0, max: 3600 },
        { path: "slots.jackpot.oneIn", label: "Jackpot: 1 in", value: slots.jackpot.oneIn, min: 1, max: 1_000_000 },
        { path: "slots.jackpot.pays", label: "Jackpot pays (times the bet)", value: slots.jackpot.pays, min: 1, max: 1000 },
        { path: "slots.three.oneIn", label: "Three the same: 1 in", value: slots.three.oneIn, min: 1, max: 1_000_000 },
        { path: "slots.three.pays", label: "Three the same pays (times)", value: slots.three.pays, min: 1, max: 1000 },
        { path: "slots.two.oneIn", label: "Two the same: 1 in", value: slots.two.oneIn, min: 1, max: 1_000_000 },
        { path: "slots.two.pays", label: "Two the same pays (times)", value: slots.two.pays, min: 1, max: 1000 },
      ];
    }
    case "heist": {
      const heist = games.heist;
      return [
        { path: "heist.bets.min", label: "Least to join", value: heist.bets.min, min: 1, max: 1_000_000_000 },
        { path: "heist.bets.max", label: "Most to join", value: heist.bets.max, min: 1, max: 1_000_000_000 },
        { path: "heist.gatherSeconds", label: "Time to gather a crew (seconds)", value: heist.gatherSeconds, min: 10, max: 600 },
        { path: "heist.waitMinutes", label: "Wait between heists (minutes)", value: heist.waitMinutes, min: 0, max: 240 },
        { path: "heist.chances.small", label: "A small crew gets away (out of 10)", value: heist.chances.small, min: 0, max: 10 },
        { path: "heist.chances.medium", label: "A medium crew gets away (out of 10)", value: heist.chances.medium, min: 0, max: 10 },
        { path: "heist.chances.large", label: "A large crew gets away (out of 10)", value: heist.chances.large, min: 0, max: 10 },
        { path: "heist.pays", label: "Each who gets away gets (times what they put in)", value: heist.pays, min: 1, max: 1000 },
      ];
    }
    case "duel": {
      const duel = games.duel;
      return [
        { path: "duel.bets.min", label: `Least to bet (${currency})`, value: duel.bets.min, min: 1, max: 1_000_000_000 },
        { path: "duel.bets.max", label: `Most to bet (${currency})`, value: duel.bets.max, min: 1, max: 1_000_000_000 },
        { path: "duel.waitSeconds", label: "Wait between duels (seconds)", value: duel.waitSeconds, min: 0, max: 3600 },
        { path: "duel.acceptSeconds", label: "Time to accept (seconds)", value: duel.acceptSeconds, min: 10, max: 600 },
      ];
    }
  }
}

function gameLine(name: GameName, games: ModGames, currency: string): string {
  switch (name) {
    case "slots":
      return `!slots · ${num(games.slots.bets.min)} to ${num(games.slots.bets.max)} ${currency} · ${games.slots.waitSeconds > 0 ? `${everyWords(games.slots.waitSeconds)} each` : "no wait"}`;
    case "heist":
      return `!heist · ${num(games.heist.bets.min)} to ${num(games.heist.bets.max)} ${currency} · ${games.heist.waitMinutes > 0 ? everyWords(games.heist.waitMinutes * 60) : "no wait"}`;
    case "duel":
      return `!duel · ${num(games.duel.bets.min)} to ${num(games.duel.bets.max)} ${currency}`;
  }
}
const waitWords = (seconds: number): string => (seconds % 60 === 0 ? plural(seconds / 60, "minute", "minutes") : plural(seconds, "second", "seconds"));

const onKey = (name: GameName): string => `games.on.${name}`;

/** "once a minute" (MV-06), "every 10 minutes", "every 30 seconds". */
const everyWords = (seconds: number): string => (seconds === 60 ? "once a minute" : seconds === 3600 ? "once an hour" : `every ${waitWords(seconds)}`);

/** The games as they would be saved: the view's, with every draft over it. Null when a number isn't one. */
function gamesFromDrafts(ctl: Ctl, from: { games: ModGames; currency: string }): ModGames | null {
  const games = structuredClone(from.games);
  for (const name of GAME_NAMES) {
    const on = ctl.m.drafts.get(onKey(name));
    if (on !== undefined) games[name].on = on === "1";
    for (const field of fieldsOf(name, from.games, from.currency)) {
      const typed = ctl.m.drafts.get(`games.${field.path}`);
      if (typed === undefined) continue;
      const value = Number(typed.replace(/[ ,]/g, ""));
      if (!Number.isSafeInteger(value) || value < field.min || value > field.max) return null;
      const parts = field.path.split(".");
      let at: Record<string, unknown> = games;
      for (const part of parts.slice(0, -1)) at = at[part] as Record<string, unknown>;
      at[parts.at(-1)!] = value;
    }
  }
  for (const name of GAME_NAMES) if (games[name].bets.min > games[name].bets.max) return null;
  return games;
}

function gamesChanged(ctl: Ctl): boolean {
  return [...ctl.m.drafts.keys()].some((key) => key.startsWith("games."));
}

function saveGames(ctl: Ctl): void {
  const from = gamesOf(ctl);
  if (!from) return;
  const games = gamesFromDrafts(ctl, from);
  if (games === null) return ctl.toast("A number there isn't one the game can use");
  void saveOrHold(ctl, { type: "games.save", games, base: from.version }).then((ok) => {
    if (ok) {
      ctl.dropDrafts("games.");
      ctl.redraw();
    }
  });
}

function gameSwitches(ctl: Ctl, from: { games: ModGames; currency: string }): HTMLElement {
  const open = ctl.ui<GameName | null>("games.open", null);
  return h(
    "div",
    { class: "card", style: { padding: "4px 14px" } },
    GAME_NAMES.map((name) => {
      const on = (ctl.m.drafts.get(onKey(name)) ?? (from.games[name].on ? "1" : "0")) === "1";
      return h(
        "div",
        "setting",
        h(
          "button",
          {
            class: "grow linkrow",
            attrs: { type: "button", "aria-expanded": open === name ? "true" : "false" },
            on: { click: () => ctl.setUi("games.open", open === name ? null : name) },
          },
          h("b", null, GAME_TITLES[name]),
          h("span", null, gameLine(name, from.games, from.currency)),
        ),
        waitingChip(ctl, GAME_TITLES[name]),
        toggle(on, `${GAME_TITLES[name]} ${on ? "on" : "off"}`, (value) => {
          ctl.setDraft(onKey(name), value ? "1" : "0");
          ctl.redraw();
        }),
      );
    }),
  );
}

function gameCard(ctl: Ctl, name: GameName, from: { games: ModGames; currency: string }): HTMLElement {
  const fields = fieldsOf(name, from.games, from.currency);
  return h(
    "div",
    { class: "card col", style: { gap: "10px" } },
    h("b", null, GAME_TITLES[name]),
    h(
      "div",
      { class: "grid g2", style: { gap: "8px" } },
      fields.map((field) => {
        const key = `games.${field.path}`;
        return h(
          "div",
          { class: "col", style: { gap: "4px" } },
          h("span", "label", field.label),
          input({
            key,
            value: ctl.draft(key, String(field.value)),
            type: "number",
            className: "num",
            label: field.label,
            onInput: (value) => {
              if (value === String(field.value)) ctl.m.drafts.delete(key);
              else ctl.setDraft(key, value);
              ctl.redraw();
            },
          }),
        );
      }),
    ),
  );
}

function saveRow(ctl: Ctl): HTMLElement {
  const changed = gamesChanged(ctl);
  return h(
    "div",
    "row",
    h("span", "small dim grow", `The lines it says in chat are ${ctl.m.channel ?? ""}'s.`),
    changed ? button("ghost sm", "Cancel", () => (ctl.dropDrafts("games."), ctl.redraw())) : null,
    button("primary sm", isOffline(ctl) ? "Save for later" : "Save", changed ? () => saveGames(ctl) : null),
  );
}

export const gamesScreen: Screen = {
  top: gamesTop,
  body(ctl) {
    const from = gamesOf(ctl);
    const open = ctl.ui<GameName | null>("games.open", ctl.m.phone ? null : "slots");
    const body: Child = from
      ? [ctl.m.phone ? holdNote(ctl, "these games") : null, gameSwitches(ctl, from), open ? gameCard(ctl, open, from) : null, saveRow(ctl)]
      : empty(isOffline(ctl) ? "Your copy has no games." : "Getting the games…");
    if (ctl.m.phone) return [segments(ctl, "games"), body];
    return [copyBanner(ctl), h("h1", null, "Games"), h("div", { class: "col", style: { "max-width": "760px" } }, body)];
  },
};

// ---------------------------------------------------------------- points (MV-06)

type Named = { id?: string | undefined; login: string; name: string };
const viewerOf = (person: Named): { id?: string; login: string } =>
  person.id === undefined ? { login: person.login } : { id: person.id, login: person.login };

/** Add or take away, with a reason for the streamer's Activity. Offline it is held (MV-09). */
export function pointsSheet(ctl: Ctl, person: Named, currency: string, sign: 1 | -1): void {
  const key = `points.amount.${person.login}`;
  const reasonKey = `points.reason.${person.login}`;
  ctl.openSheet("points", () => {
    const amount = Number(ctl.draft(key, ""));
    const valid = Number.isSafeInteger(amount) && amount > 0 && amount <= 1_000_000_000;
    const verb = sign > 0 ? "Add" : "Take away";
    return [
      h("h3", null, sign > 0 ? `Add ${currency} to ${person.name}` : `Take ${currency} from ${person.name}`),
      h(
        "div",
        { class: "col", style: { gap: "6px" } },
        h("span", "label", "How many"),
        input({
          key,
          value: ctl.draft(key, ""),
          type: "number",
          className: "num",
          label: "How many",
          onInput: (value) => {
            ctl.setDraft(key, value.replace(/[^0-9]/g, "").slice(0, 10));
            ctl.redraw();
          },
        }),
      ),
      h(
        "div",
        { class: "col", style: { gap: "6px" } },
        h("span", "label", `Why (goes in ${ctl.m.channel ?? ""}'s Activity)`),
        input({ key: reasonKey, value: ctl.draft(reasonKey, ""), onInput: (value) => ctl.setDraft(reasonKey, value), max: 200, label: "Why" }),
      ),
      sign < 0 ? h("p", null, "Taking away never goes below nothing.") : null,
      button(
        "primary",
        valid ? `${verb} ${num(amount)} ${currency}` : `${verb} ${currency}`,
        valid
          ? () => {
              const action: ModAction = {
                type: "points.change",
                viewer: viewerOf(person),
                amount: sign * amount,
                reason: ctl.draft(reasonKey, "").trim().slice(0, 200),
              };
              ctl.closeSheet();
              ctl.dropDrafts(`points.amount.${person.login}`);
              ctl.dropDrafts(`points.reason.${person.login}`);
              void saveOrHold(ctl, action);
            }
          : null,
      ),
      cancel(ctl),
    ];
  });
}

interface Found {
  viewers: { viewer: Named; balance: number }[];
  find: string;
}

function findPoints(ctl: Ctl, find: string): void {
  const asked = ctl.ui<string | null>("points.asked", null);
  if (asked === find) return;
  ctl.m.ui.set("points.asked", find);
  void ctl.ask<{ currency: string; viewers: { viewer: Named; balance: number }[] }>({ type: "points.find", find }).then((answer) => {
    if (ctl.ui<string | null>("points.asked", null) !== find) return;
    ctl.setUi("points.found", answer ? ({ viewers: answer.viewers, find } satisfies Found) : null);
  });
}

let findTimer: ReturnType<typeof setTimeout> | null = null;

function pointsSearch(ctl: Ctl): HTMLElement {
  const key = "points.find";
  return h(
    "div",
    "search",
    icon("search", "sm"),
    input({
      key,
      value: ctl.draft(key, ""),
      type: "search",
      placeholder: "Find a viewer",
      max: 25,
      onInput: (value) => {
        ctl.setDraft(key, value);
        if (findTimer) clearTimeout(findTimer);
        findTimer = setTimeout(() => {
          const find = value.trim();
          if (find === "") ctl.setUi("points.found", null);
          else findPoints(ctl, find);
        }, 300);
      },
    }),
  );
}

function pointsRow(ctl: Ctl, person: Named, balance: number | null, currency: string): HTMLElement {
  return h(
    "div",
    "item",
    avatar(initial(person.name), avatarColour(person.login), "sm"),
    h("div", "grow", h("div", "t", person.name), balance === null ? null : h("div", "s num", `${num(balance)} ${currency}`)),
    button("sm", "Add", () => pointsSheet(ctl, person, currency, 1)),
    button("sm", "Remove", () => pointsSheet(ctl, person, currency, -1)),
  );
}

/** MV-09: points by name only (no balances in the copy). */
function byName(ctl: Ctl, currency: string): Child {
  const key = "points.byname";
  // Read again on the press (lesson 309).
  const typed = (): Named => {
    const login = ctl.draft(key, "").trim().toLowerCase().replace(/^@/, "");
    return { login, name: login };
  };
  const valid = /^[a-z0-9_]{1,25}$/.test(typed().login);
  return [
    holdNote(ctl, "their points"),
    h("span", "label", "Add or take away by name"),
    h(
      "div",
      "row",
      input({
        key,
        value: ctl.draft(key, ""),
        placeholder: "Their Twitch name",
        max: 26,
        className: "grow",
        onInput: (value) => {
          const was = /^[a-z0-9_]{1,25}$/.test(ctl.draft(key, "").trim().toLowerCase().replace(/^@/, ""));
          ctl.setDraft(key, value);
          if (was !== /^[a-z0-9_]{1,25}$/.test(value.trim().toLowerCase().replace(/^@/, ""))) ctl.redraw();
        },
      }),
      button("", "Add", valid ? () => pointsSheet(ctl, typed(), currency, 1) : null),
      button("", "Remove", valid ? () => pointsSheet(ctl, typed(), currency, -1) : null),
    ),
    h(
      "p",
      { class: "small dim", style: { margin: "0" } },
      "Balances aren't in your copy. An add or a take-away is made on whatever their balance is when ShowSteward starts.",
    ),
  ];
}

export const pointsScreen: Screen = {
  top: gamesTop,
  body(ctl) {
    let body: Child;
    if (isOffline(ctl)) {
      const currency = ctl.m.offline.copy?.points?.currency ?? "points";
      body = byName(ctl, currency);
    } else {
      const view = ctl.m.views.points;
      const currency = view?.currency ?? "points";
      const found = ctl.ui<Found | null>("points.found", null);
      const typed = ctl.draft("points.find", "").trim();
      body = [
        pointsSearch(ctl),
        typed !== "" && found
          ? found.viewers.length === 0
            ? empty(`Nobody with points matches "${found.find}".`)
            : panel(
                null,
                h(
                  "div",
                  "list",
                  found.viewers.map((each) => pointsRow(ctl, each.viewer, each.balance, currency)),
                ),
                { flush: true },
              )
          : null,
        view ? h("span", "label", `Most ${currency}`) : null,
        view
          ? panel(
              null,
              view.top.length === 0
                ? empty(`Nobody has any ${currency} yet.`)
                : h(
                    "div",
                    "list",
                    view.top.map((each, index) =>
                      h(
                        "button",
                        { class: "item", attrs: { type: "button" }, on: { click: () => pointsSheet(ctl, each.viewer, currency, 1) } },
                        h("b", "num", String(index + 1)),
                        h("div", "grow t", each.viewer.name),
                        h("span", "num", num(each.balance)),
                      ),
                    ),
                  ),
              { flush: true },
            )
          : empty("Getting points…"),
        view
          ? h(
              "p",
              { class: "small dim", style: { margin: "0" } },
              `${plural(view.viewersWithPoints, "viewer has", "viewers have")} some. Resetting everyone and the currency itself stay in ShowSteward.`,
            )
          : null,
      ];
    }
    if (ctl.m.phone) return [segments(ctl, "points"), body];
    return [copyBanner(ctl), h("h1", null, "Points"), h("div", { class: "col", style: { "max-width": "640px" } }, body)];
  },
};
