/**
 * MV-19: giveaways and the Coins raffle (decision 68). A Trusted mod runs the giveaway as the streamer does on the
 * dashboard: run a saved one, close entries, draw, see the winner's chat since the draw with the countdown, accept or
 * draw again, cancel with everything given back, pick someone in chat now and start a Coins raffle. A Helper sees the
 * giveaway and who entered, without the buttons. Saved giveaways are made and changed here with "Make and change saved
 * giveaways", and prepared from the copy while ShowSteward is closed (MV-09); nobody can open or draw one until then.
 *
 * Who entered and a winner's chat are kept only in this page's memory while it is open: never stored on the device.
 */
import {
  MOD_GIVEAWAY_LIMITS,
  MOD_GIVEAWAY_LINES,
  MOD_GIVEAWAY_LINE_LABELS,
  type ModGiveaway,
  type ModGiveawayEntry,
  type ModGiveawayLine,
  type ModGiveawayNow,
} from "@showsteward/protocol/modview";
import { avatar, button, h, icon, input, toggle, type Child } from "../dom.js";
import { cancel, empty, panel, seg } from "../parts.js";
import type { Screen, Top } from "../screen.js";
import type { Ctl, ViewOf } from "../types.js";
import { avatarColour, clock, initial, minutesSeconds, num, plural, shortWhen } from "../words.js";
import { copyBanner, holdNote, isOffline, saveOrHold, waitingChip } from "./games.js";

const L = MOD_GIVEAWAY_LIMITS;
/** A rehearsal's raffle, as the dashboard's Giveaway panel says it. */
const RAFFLE_PRETEND = "A rehearsal: pretend viewers, no Coins move and nothing goes to Twitch chat.";
type View = ViewOf<"giveaways">;
interface Saved {
  id: string;
  name: string;
  prize: string;
  line: string;
  version: number;
  edit: (ModGiveaway & { id: string }) | null;
}

const view = (ctl: Ctl): View | null => (isOffline(ctl) ? null : (ctl.m.views.giveaways ?? null));
const mayRun = (ctl: Ctl): boolean => !isOffline(ctl) && ctl.m.ticks.has("giveaways.run");
const mayChange = (ctl: Ctl): boolean => ctl.m.ticks.has("giveaways.change");
/** The giveaway running now; one that is done shows as such until another runs. */
const nowOf = (ctl: Ctl): ModGiveawayNow | null => view(ctl)?.now ?? null;
const running = (now: ModGiveawayNow | null): now is ModGiveawayNow => now !== null && now.phase !== "done";

/** "!join · 1 winner" for a giveaway from the copy (its price is the streamer's, so not in it). */
function copyLine(g: ModGiveaway): string {
  const ways: string[] = [];
  if (g.enter.command.on) ways.push(`!${g.enter.command.word}`);
  if (g.enter.reward.on) ways.push(`the reward "${g.enter.reward.title}"`);
  if (g.enter.anywhere.on) ways.push(`"${g.enter.anywhere.word}"`);
  return [ways.join(" or ") || "no way to enter", plural(g.winners.count, "winner", "winners")].join(" · ");
}

function savedOf(ctl: Ctl): Saved[] {
  if (isOffline(ctl)) {
    return (ctl.m.offline.copy?.giveaways ?? []).map(({ version, ...g }) => ({ id: g.id, name: g.name, prize: g.prize, line: copyLine(g), version, edit: g }));
  }
  return view(ctl)?.saved ?? [];
}

// ---------------------------------------------------------------- words

const PHASE_CHIPS: Record<ModGiveawayNow["phase"], { words: string; tone: string; dot: boolean }> = {
  open: { words: "Open", tone: "accent", dot: true },
  closed: { words: "Entries closed", tone: "", dot: false },
  drawing: { words: "Drawing", tone: "accent", dot: false },
  winner: { words: "Winner drawn", tone: "accent", dot: false },
  done: { words: "Done", tone: "good", dot: false },
};

/** The phase as a chip: with the live dot on the screen, without it in the side list (MV-19). */
export function phaseChip(phase: ModGiveawayNow["phase"], options: { cancelled?: boolean; dot?: boolean } = {}): HTMLElement {
  const chip = options.cancelled ? { words: "Cancelled", tone: "", dot: false } : PHASE_CHIPS[phase];
  return h("span", `chip ${chip.tone}`.trim(), chip.dot && options.dot !== false ? [h("span", "dot live"), " "] : null, chip.words);
}

/** "now", "4 s", "2 min": how long ago someone came in. */
function since(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 2) return "now";
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  return clock(at);
}

/** "1 winner, 60 s to answer". */
function winnersWords(now: ModGiveawayNow): string {
  const parts = [plural(now.winnersWanted, "winner", "winners")];
  if (now.claimSeconds !== null) parts.push(`${num(now.claimSeconds)} s to answer`);
  return parts.join(", ");
}

/** How much of the time has gone, kept running by render.ts's tick (MV-19's bar). */
function progress(from: number, until: number, now: number): HTMLElement {
  const gone = until > from ? Math.max(0, Math.min(1, (now - from) / (until - from))) : 1;
  return h("div", "progress", h("i", { attrs: { "data-bar-from": from, "data-bar-until": until }, style: { "--v": `${Math.round(gone * 100)}%` } }));
}

/** A countdown kept running by render.ts's tick: "3:12". */
const countdown = (until: number, now: number): HTMLElement =>
  h("b", { class: "num", attrs: { "data-until": until } }, minutesSeconds(Math.max(0, (until - now) / 1000)));

// ---------------------------------------------------------------- the running giveaway

function entryRows(ctl: Ctl, rows: ModGiveawayEntry[], longWhy: boolean): HTMLElement {
  const now = ctl.m.now;
  return h(
    "div",
    `ent${ctl.m.phone ? "" : " flat"}`,
    rows.map((row) =>
      row.refused === null
        ? h("div", null, h("b", null, row.user.name), h("span", "h", `${row.via} · ${since(row.at, now)}`))
        : h("div", "no", h("s", null, row.user.name), h("span", "h", longWhy ? `not let in: ${row.refused}` : row.refused)),
    ),
  );
}

interface Found {
  find: string;
  rows: ModGiveawayEntry[];
}
let findTimer: ReturnType<typeof setTimeout> | null = null;

function findEntrants(ctl: Ctl, find: string): void {
  ctl.m.ui.set("gw.asked", find);
  void ctl.ask<{ entrants: ModGiveawayEntry[] }>({ type: "giveaways.find", find }).then((answer) => {
    if (ctl.ui<string | null>("gw.asked", null) !== find) return;
    ctl.setUi("gw.found", answer ? ({ find, rows: answer.entrants } satisfies Found) : null);
  });
}

function search(ctl: Ctl, placeholder: string, width?: string): HTMLElement {
  const key = "gw.find";
  return h(
    "div",
    { class: "search", style: width ? { width } : {} },
    icon("search", "sm"),
    input({
      key,
      value: ctl.draft(key, ""),
      type: "search",
      placeholder,
      max: 25,
      onInput: (value) => {
        ctl.setDraft(key, value);
        if (findTimer) clearTimeout(findTimer);
        findTimer = setTimeout(() => {
          const find = value.trim();
          if (find === "") ctl.setUi("gw.found", null);
          else findEntrants(ctl, find);
        }, 300);
      },
    }),
  );
}

/** Who entered: the newest (those not let in included), or what a search found. */
function entrants(ctl: Ctl, now: ModGiveawayNow, longWhy: boolean): Child {
  if (!ctl.m.ticks.has("giveaways.see")) return null;
  const typed = ctl.draft("gw.find", "").trim();
  const found = typed === "" ? null : ctl.ui<Found | null>("gw.found", null);
  if (found && found.find === typed) return found.rows.length === 0 ? empty(`Nobody who entered matches "${typed}".`) : entryRows(ctl, found.rows, longWhy);
  const rows = ctl.m.phone ? now.recent.slice(0, 6) : now.recent;
  if (rows.length === 0) return empty(now.kind === "pick" ? "Everyone in chat is in the draw." : "Nobody has entered yet.");
  return entryRows(ctl, rows, longWhy);
}

/** The count, the time left and its bar, and how to get in. */
function openCard(ctl: Ctl, now: ModGiveawayNow, wide: boolean): Child {
  const t = ctl.m.now;
  const left = now.phase === "open" && now.endsAt !== null ? h("span", "small", icon("clock", "sm"), " ", countdown(now.endsAt, t), " left") : null;
  const bar = now.phase === "open" && now.endsAt !== null ? progress(now.openedAt, now.endsAt, t) : null;
  const what = [
    now.ways,
    now.whoWords.charAt(0).toLowerCase() + now.whoWords.slice(1),
    now.price ? `costs ${now.price}` : null,
    wide ? winnersWords(now) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const counted = wide && now.lastMinute > 0 ? `entered · ${num(now.lastMinute)} in the last minute` : now.kind === "pick" ? "in chat" : "entered";
  return [
    h("div", "row", h("div", "gbig grow", h("b", null, num(now.count)), h("span", null, counted)), left),
    bar,
    h("div", "small muted", what),
    now.pretend ? h("div", "small dim", "Pretend entrants: nothing is said in chat, no Coins move and Twitch isn't asked.") : null,
  ];
}

function confirmCancel(ctl: Ctl, now: ModGiveawayNow): void {
  ctl.openSheet("gw.cancel", () => [
    h("b", { style: { "font-size": "15px" } }, `Cancel ${now.prize || now.name}?`),
    h("p", "small muted", now.cancelWords),
    button("danger", "Cancel the giveaway", () => {
      ctl.closeSheet();
      void ctl.act({ type: "giveaways.cancel", run: now.run });
    }),
    cancel(ctl, "Keep it running"),
  ]);
}

/** The phone's More (MV-19-p1): Send a reminder, Add 5 minutes, Open again, Cancel. */
function moreSheet(ctl: Ctl, now: ModGiveawayNow): void {
  ctl.openSheet("gw.more", () => [
    h("b", { style: { "font-size": "15px" } }, now.prize || now.name),
    now.phase === "open" ? opt(ctl, "megaphone", "Send a reminder", () => void ctl.act({ type: "giveaways.remind", run: now.run })) : null,
    now.phase === "open" && now.endsAt !== null
      ? opt(ctl, "clock", `Add ${L.addMinutes} minutes`, () => void ctl.act({ type: "giveaways.addTime", run: now.run }))
      : null,
    now.phase === "closed" && now.kind === "entries" && now.winners.length === 0
      ? opt(ctl, "repeat", "Open entries again", () => void ctl.act({ type: "giveaways.reopen", run: now.run }))
      : null,
    h("button", { class: "opt danger", attrs: { type: "button" }, on: { click: () => confirmCancel(ctl, now) } }, icon("x"), " Cancel…"),
    cancel(ctl, "Close"),
  ]);
}

const opt = (ctl: Ctl, iconName: string, words: string, run: () => void): HTMLElement =>
  h(
    "button",
    {
      class: "opt",
      attrs: { type: "button" },
      on: {
        click: () => {
          ctl.closeSheet();
          run();
        },
      },
    },
    icon(iconName),
    ` ${words}`,
  );

/** What the main button does now: Close entries while open, then Draw. */
function mainAction(ctl: Ctl, now: ModGiveawayNow): HTMLElement {
  if (now.phase === "open") return button("primary", "Close entries", () => void ctl.act({ type: "giveaways.close", run: now.run }));
  const accepted = now.winners.filter((w) => w.state === "accepted").length;
  const words =
    accepted > 0
      ? `Draw winner ${accepted + 1} of ${now.winnersWanted}`
      : now.winnersWanted > 1 && now.mode === "allAtOnce"
        ? `Draw ${now.winnersWanted} winners`
        : "Draw a winner";
  return button("primary", words, now.count > 0 ? () => void ctl.act({ type: "giveaways.draw", run: now.run }) : null);
}

/** The latest winners still waiting: one, or several drawn at once. */
const waiting = (now: ModGiveawayNow) => now.winners.filter((w) => w.state === "waiting" || w.state === "answered" || w.state === "timedOut");

function winnerCard(ctl: Ctl, now: ModGiveawayNow, w: ModGiveawayNow["winners"][number]): HTMLElement {
  const t = ctl.m.now;
  const ring =
    w.claimUntil !== null && now.claimSeconds !== null
      ? h(
          "div",
          {
            class: `ring${w.state === "timedOut" ? " out" : ""}`,
            attrs: { "data-ring-until": w.claimUntil, "data-ring-total": now.claimSeconds * 1000, "aria-label": "Time to answer" },
            style: { "--v": `${Math.round(Math.max(0, Math.min(1, (w.claimUntil - t) / (now.claimSeconds * 1000))) * 100)}%` },
          },
          w.state === "timedOut" ? h("b", null, "0:00") : countdown(w.claimUntil, t),
        )
      : null;
  const see = ctl.m.ticks.has("giveaways.see");
  const of = now.winnersWanted > 1 ? `${w.place} of ${now.winnersWanted} · ` : "";
  return h(
    "div",
    "win",
    h(
      "div",
      "who",
      avatar(initial(w.user.name), avatarColour(w.user.login || w.user.name)),
      h("div", "grow", h("b", null, w.user.name), h("div", "small muted", [`${of}1 of ${num(w.inDraw)}`, w.facts].filter(Boolean).join(" · "))),
      ring,
    ),
    w.state === "timedOut" ? h("div", "small", "The time to answer ran out. Draw again, or accept them anyway.") : null,
    see
      ? [
          h("span", "label", "Their chat since the draw"),
          w.chatSince.length === 0
            ? h("div", "small dim", "Nothing yet.")
            : h(
                "div",
                { class: "card", style: { padding: "4px 0" } },
                w.chatSince.map((line) => h("div", "chat-line", h("time", null, clock(line.at)), h("div", null, line.text))),
              ),
        ]
      : null,
  );
}

function winnerButtons(ctl: Ctl, now: ModGiveawayNow): Child {
  if (!mayRun(ctl)) return null;
  const shown = waiting(now);
  const place = shown.length === 1 ? shown[0]!.place : null;
  return h(
    "div",
    "twobtn",
    button("", [icon("refresh", "sm"), " Draw again"], () => void ctl.act({ type: "giveaways.redraw", run: now.run, place })),
    button("primary", shown.length > 1 ? `Accept all ${shown.length}` : "Accept", () => void ctl.act({ type: "giveaways.accept", run: now.run, place: null })),
  );
}

function drawnNote(now: ModGiveawayNow): Child {
  const by = now.drawnBy === null ? null : now.drawnBy === "you" ? "Drawn by you." : `Drawn by ${now.drawnBy}.`;
  return h("p", { class: "small dim", style: { margin: "0" } }, [by, "Nothing is drawn again by itself when the time runs out."].filter(Boolean).join(" "));
}

function acceptedLine(now: ModGiveawayNow): Child {
  const accepted = now.winners.filter((w) => w.state === "accepted");
  if (accepted.length === 0) return null;
  return h("div", "small muted", `Accepted: ${accepted.map((w) => w.user.name).join(", ")}`);
}

/** The giveaway as it is now, for a phone (MV-19-p1, p2) or the computer's panel (MV-19-c). */
function runningBody(ctl: Ctl, now: ModGiveawayNow, wide: boolean): Child {
  if (now.phase === "drawing")
    return [
      h(
        "div",
        { class: "card col", style: { gap: "8px" } },
        h("b", null, "Drawing…"),
        h("span", "small muted", `From ${num(now.count)}. The winner shows on stream and here in a moment.`),
      ),
      acceptedLine(now),
    ];
  if (now.phase === "winner") {
    const shown = waiting(now);
    return [acceptedLine(now), shown.map((w) => winnerCard(ctl, now, w)), winnerButtons(ctl, now), drawnNote(now)];
  }
  const card = wide ? openCard(ctl, now, true) : h("div", { class: "card col", style: { gap: "10px" } }, openCard(ctl, now, false));
  const buttons = !mayRun(ctl)
    ? null
    : wide
      ? h(
          "div",
          "row wrap",
          mainAction(ctl, now),
          now.phase === "open" ? button("", "Send a reminder", () => void ctl.act({ type: "giveaways.remind", run: now.run })) : null,
          now.phase === "open" && now.endsAt !== null
            ? button("", `Add ${L.addMinutes} minutes`, () => void ctl.act({ type: "giveaways.addTime", run: now.run }))
            : null,
          now.phase === "closed" && now.kind === "entries" && now.winners.length === 0
            ? button("", "Open entries again", () => void ctl.act({ type: "giveaways.reopen", run: now.run }))
            : null,
          h("span", "spacer"),
          button("ghost danger", "Cancel…", () => confirmCancel(ctl, now)),
        )
      : h(
          "div",
          "twobtn",
          button("", "More", () => moreSheet(ctl, now)),
          mainAction(ctl, now),
        );
  return [card, acceptedLine(now), buttons];
}

function doneBody(now: ModGiveawayNow): Child {
  const accepted = now.winners.filter((w) => w.state === "accepted");
  return h(
    "div",
    { class: "card col", style: { gap: "6px" } },
    h("div", "row", h("b", "grow", now.prize || now.name), phaseChip("done", { cancelled: now.cancelled })),
    h(
      "span",
      "small muted",
      now.cancelled
        ? "Cancelled. Everything spent to enter was given back."
        : accepted.length > 0
          ? `Won by ${accepted.map((w) => w.user.name).join(", ")}.`
          : "Ended with no winner.",
    ),
  );
}

// ---------------------------------------------------------------- nothing open: saved giveaways, Pick, the raffle

function pickSheet(ctl: Ctl): void {
  const key = "gw.pick.prize";
  ctl.openSheet("gw.pick", () => [
    h("b", { style: { "font-size": "15px" } }, "Pick someone in chat now"),
    h("p", "small muted", "One person is drawn at once from everyone in chat. The streamer and bots are never picked."),
    h(
      "div",
      { class: "col", style: { gap: "6px" } },
      h("span", "label", "Prize (you can leave it empty)"),
      input({ key, value: ctl.draft(key, ""), onInput: (value) => ctl.setDraft(key, value), max: L.prize, label: "Prize" }),
    ),
    button("primary", "Pick someone", () => {
      const prize = ctl.draft(key, "").trim().slice(0, L.prize);
      ctl.closeSheet();
      ctl.dropDrafts(key);
      void ctl.act({ type: "giveaways.pick", prize });
    }),
    cancel(ctl),
  ]);
}

function raffleSheet(ctl: Ctl, raffle: View["raffle"]): void {
  ctl.openSheet("gw.raffle", () => [
    h("b", { style: { "font-size": "15px" } }, "Start a Coins raffle"),
    h(
      "p",
      "small muted",
      `A raffle for ${num(raffle.pot)} ${raffle.currency}, open for ${plural(raffle.seconds, "second", "seconds")}. Free to enter with !join. The pot is split between the winners.`,
    ),
    button("primary", "Start the raffle", () => {
      ctl.closeSheet();
      void ctl.act({ type: "giveaways.raffle" });
    }),
    cancel(ctl),
  ]);
}

function raffleLine(ctl: Ctl, raffle: View["raffle"]): Child {
  if (raffle.running)
    return [
      h(
        "div",
        "small muted",
        `A ${raffle.running.pretend ? "pretend " : ""}raffle for ${num(raffle.running.pot)} ${raffle.currency} is open: ${plural(raffle.running.joined, "has joined", "have joined")}.`,
      ),
      // As a rehearsal's giveaway says so (runningBody), a rehearsal's raffle does too.
      raffle.running.pretend ? h("div", "small dim", RAFFLE_PRETEND) : null,
    ];
  if (!mayRun(ctl) || raffle.why === null) return null;
  return h("div", "small dim", raffle.why);
}

function savedCard(ctl: Ctl, saved: Saved, now: ModGiveawayNow | null, raffle: View["raffle"] | null): HTMLElement {
  const busy = running(now) || raffle?.running != null;
  return h(
    "div",
    { class: "card col", style: { gap: "10px" } },
    h(
      "div",
      "row",
      icon("gift"),
      h("div", "grow", h("b", null, saved.name), h("div", "small muted", saved.line)),
      waitingChip(ctl, saved.name),
      mayChange(ctl) && saved.edit ? button("sm", "Change", () => openEditor(ctl, saved.id)) : null,
      mayRun(ctl) ? button("primary sm", "Run", busy ? null : () => void ctl.act({ type: "giveaways.run", giveawayId: saved.id })) : null,
    ),
  );
}

function savedList(ctl: Ctl, now: ModGiveawayNow | null): Child {
  const saved = savedOf(ctl);
  const raffle = view(ctl)?.raffle ?? null;
  const channel = ctl.m.channel ?? "";
  return [
    h(
      "div",
      "row",
      h("span", "label grow", mayRun(ctl) ? `Run one of ${channel}'s` : "Saved giveaways"),
      mayChange(ctl) ? button("ghost sm", [icon("plus", "sm"), " New giveaway"], () => openEditor(ctl, "new")) : null,
    ),
    saved.length === 0
      ? empty(isOffline(ctl) ? "Your copy has no saved giveaways." : `${channel} has no saved giveaways yet.`)
      : saved.map((each) => savedCard(ctl, each, now, raffle)),
  ];
}

function quickButtons(ctl: Ctl, now: ModGiveawayNow | null, raffle: View["raffle"] | null, wide: boolean): Child {
  if (!mayRun(ctl)) return null;
  const busy = running(now) || raffle?.running != null;
  const pick = button("", [icon("users", "sm"), " Pick someone in chat now"], busy ? null : () => pickSheet(ctl));
  const coins =
    raffle && raffle.on
      ? button("", [icon("coin", "sm"), wide ? " Coins raffle" : " Start a Coins raffle"], raffle.why === null ? () => raffleSheet(ctl, raffle) : null)
      : null;
  return wide ? [pick, coins] : [pick, coins, raffle ? raffleLine(ctl, raffle) : null];
}

function helperBanner(ctl: Ctl): Child {
  if (isOffline(ctl) || ctl.m.ticks.has("giveaways.run")) return null;
  return h(
    "div",
    "banner info",
    icon("eye"),
    h(
      "div",
      "grow",
      h("b", null, ctl.m.level === "helper" ? "As a Helper" : "To look at"),
      h("span", null, "You see the giveaway and who entered. Running it is for Trusted mods."),
    ),
  );
}

function offlineNote(ctl: Ctl): Child {
  if (!isOffline(ctl)) return null;
  return h(
    "p",
    { class: "small dim", style: { margin: "0" } },
    "Nobody can open or draw a giveaway until ShowSteward starts. What you save here is held until then.",
  );
}

const FOOTNOTE =
  'Saved giveaways can be changed here by Trusted mods with "Make and change saved giveaways". While ShowSteward is off they can be prepared, held sealed until it starts; nobody can open or draw one until then.';

// ---------------------------------------------------------------- the editor (make and change a saved giveaway)

type NumField = "cost" | "followDays" | "accountDays" | "watchMinutes" | "closeMinutes" | "remindMinutes" | "count" | "claimSeconds";
interface Draft {
  g: ModGiveaway;
  nums: Record<NumField, string>;
  touched: Set<ModGiveawayLine>;
  lines: boolean;
}
const NUMS: Record<NumField, { label: string; min: number; max: number; off: boolean }> = {
  cost: { label: "Cost in channel points", min: L.rewardCost.min, max: L.rewardCost.max, off: false },
  followDays: { label: "Following for at least (days)", min: L.days.min, max: L.days.max, off: true },
  accountDays: { label: "Twitch account at least (days old)", min: L.days.min, max: L.days.max, off: true },
  watchMinutes: { label: "Watched at least (minutes this stream)", min: L.watchMinutes.min, max: L.watchMinutes.max, off: true },
  closeMinutes: { label: "Close entries by itself after (minutes)", min: L.closeMinutes.min, max: L.closeMinutes.max, off: true },
  remindMinutes: { label: "Remind chat every (minutes)", min: L.remindMinutes.min, max: L.remindMinutes.max, off: true },
  count: { label: "Winners", min: L.winners.min, max: L.winners.max, off: false },
  claimSeconds: { label: "Seconds to answer (empty: no timer)", min: L.claimSeconds.min, max: L.claimSeconds.max, off: true },
};

/** A new giveaway, as the streamer's ShowSteward makes one (decision 68's defaults). */
const fresh = (): ModGiveaway => ({
  name: "",
  prize: "",
  how: "",
  enter: { command: { on: true, word: "join" }, reward: { on: false, title: "Enter the giveaway", cost: 1000 }, anywhere: { on: false, word: "giveaway" } },
  who: { who: "anyone", followDays: null, mods: false, vips: false, accountDays: null, watchMinutes: null, leaveOutPastWinners: true },
  timer: { closeMinutes: 5, remindMinutes: null },
  winners: { count: 1, mode: "oneByOne", inChat: true, claimSeconds: null },
  lineSet: "friendly",
  lines: {},
});

const text = (n: number | null): string => (n === null ? "" : String(n));
function withoutId(g: ModGiveaway & { id: string }): ModGiveaway {
  const copy: ModGiveaway = { ...g };
  delete copy.id;
  return copy;
}

function openEditor(ctl: Ctl, id: string): void {
  ctl.m.ui.delete(`gw.edit.${id}`);
  ctl.dropDrafts(`gw.${id}.`);
  ctl.setUi("gw.open", id);
}

function closeEditor(ctl: Ctl, id: string): void {
  ctl.m.ui.delete(`gw.edit.${id}`);
  ctl.dropDrafts(`gw.${id}.`);
  ctl.setUi("gw.open", null);
}

function openId(ctl: Ctl): string | null {
  const open = ctl.ui<string | null>("gw.open", null);
  if (open === null || !mayChange(ctl)) return null;
  if (open === "new") return open;
  return savedOf(ctl).some((each) => each.id === open && each.edit) ? open : null;
}

function draftOf(ctl: Ctl, id: string): Draft {
  const key = `gw.edit.${id}`;
  const kept = ctl.m.ui.get(key) as Draft | undefined;
  if (kept) return kept;
  const from = savedOf(ctl).find((each) => each.id === id)?.edit;
  const g: ModGiveaway = from ? structuredClone(withoutId(from)) : fresh();
  const draft: Draft = {
    g,
    nums: {
      cost: text(g.enter.reward.cost),
      followDays: text(g.who.followDays),
      accountDays: text(g.who.accountDays),
      watchMinutes: text(g.who.watchMinutes),
      closeMinutes: text(g.timer.closeMinutes),
      remindMinutes: text(g.timer.remindMinutes),
      count: text(g.winners.count),
      claimSeconds: text(g.winners.claimSeconds),
    },
    touched: new Set(),
    lines: false,
  };
  ctl.m.ui.set(key, draft);
  return draft;
}

/** A number field's value, or why it can't be used. */
function numberOf(draft: Draft, field: NumField): number | null | string {
  const typed = draft.nums[field].replace(/[ ,]/g, "");
  const spec = NUMS[field];
  if (typed === "") return spec.off ? null : `${spec.label}: write a number.`;
  const value = Number(typed);
  if (!Number.isSafeInteger(value) || value < spec.min || value > spec.max) return `${spec.label}: ${num(spec.min)} to ${num(spec.max)}.`;
  return value;
}

/** The giveaway as it would be saved, or why not. */
export function giveawayFromDraft(draft: Draft): ModGiveaway | string {
  const g = structuredClone(draft.g);
  g.name = g.name.trim();
  g.prize = g.prize.trim();
  g.how = g.how.trim();
  if (g.name === "") return "Give it a name.";
  if (!/^[a-z0-9_]{1,50}$/.test(g.enter.command.word)) return "The command: letters, digits or _, with no spaces.";
  if (!/^[\p{L}\p{N}_]{1,30}$/u.test(g.enter.anywhere.word)) return "The word: one word, letters or digits.";
  if (g.enter.reward.title.trim() === "") return "Give the reward a name.";
  g.enter.reward.title = g.enter.reward.title.trim();
  const read: Partial<Record<NumField, number | null>> = {};
  for (const field of Object.keys(NUMS) as NumField[]) {
    const value = numberOf(draft, field);
    if (typeof value === "string") return value;
    read[field] = value;
  }
  g.enter.reward.cost = read.cost!;
  g.who.followDays = read.followDays ?? null;
  g.who.accountDays = read.accountDays ?? null;
  g.who.watchMinutes = read.watchMinutes ?? null;
  g.timer = { closeMinutes: read.closeMinutes ?? null, remindMinutes: read.remindMinutes ?? null };
  g.winners.count = read.count!;
  g.winners.claimSeconds = read.claimSeconds ?? null;
  return g;
}

function saveEditor(ctl: Ctl, id: string): void {
  const draft = draftOf(ctl, id);
  const g = giveawayFromDraft(draft);
  if (typeof g === "string") return ctl.toast(g);
  const from = savedOf(ctl).find((each) => each.id === id);
  void saveOrHold(ctl, { type: "giveaways.save", giveaway: { ...(id === "new" ? {} : { id }), ...g }, base: from ? from.version : null }).then((ok) => {
    if (ok) closeEditor(ctl, id);
  });
}

const field = (labelText: string, control: Child): HTMLElement => h("div", { class: "col", style: { gap: "4px" } }, h("span", "label", labelText), control);

function textField(id: string, name: string, labelText: string, value: string, max: number, set: (value: string) => void, multiline = false): HTMLElement {
  return field(labelText, input({ key: `gw.${id}.${name}`, value, onInput: set, max, label: labelText, multiline }));
}

function numField(ctl: Ctl, id: string, draft: Draft, name: NumField): HTMLElement {
  return field(
    NUMS[name].label,
    input({
      key: `gw.${id}.${name}`,
      value: draft.nums[name],
      type: "number",
      className: "num",
      label: NUMS[name].label,
      onInput: (value) => (draft.nums[name] = value),
    }),
  );
}

function switchRow(words: string, on: boolean, set: (on: boolean) => void, ctl: Ctl): HTMLElement {
  return h(
    "div",
    "row",
    h("span", "grow", words),
    toggle(on, words, (value) => {
      set(value);
      ctl.redraw();
    }),
  );
}

function editorBody(ctl: Ctl, id: string): Child {
  const draft = draftOf(ctl, id);
  const g = draft.g;
  return h(
    "div",
    "gform",
    holdNote(ctl, "this giveaway"),
    textField(id, "name", "Name (only you and the streamer see it)", g.name, L.name, (v) => (g.name = v)),
    textField(id, "prize", "Prize, as chat sees it", g.prize, L.prize, (v) => (g.prize = v)),
    textField(id, "how", "How the winner gets it (said after Accept)", g.how, L.how, (v) => (g.how = v), true),
    h("span", "label", "How to enter"),
    switchRow("A chat command", g.enter.command.on, (on) => (g.enter.command.on = on), ctl),
    g.enter.command.on ? textField(id, "word", "Command, without the !", g.enter.command.word, L.word, (v) => (g.enter.command.word = v.toLowerCase())) : null,
    switchRow("A channel point reward", g.enter.reward.on, (on) => (g.enter.reward.on = on), ctl),
    g.enter.reward.on
      ? h(
          "div",
          "two",
          textField(id, "title", "Reward name", g.enter.reward.title, L.rewardTitle, (v) => (g.enter.reward.title = v)),
          numField(ctl, id, draft, "cost"),
        )
      : null,
    switchRow("A word anywhere in a message", g.enter.anywhere.on, (on) => (g.enter.anywhere.on = on), ctl),
    g.enter.anywhere.on ? textField(id, "anywhere", "The word", g.enter.anywhere.word, 30, (v) => (g.enter.anywhere.word = v)) : null,
    h("span", "label", "Who can enter"),
    seg({
      key: `gw.${id}.who`,
      value: g.who.who,
      choices: [
        { value: "anyone", label: "Anyone in chat" },
        { value: "followers", label: "Followers" },
        { value: "only", label: "Only…" },
      ],
      onPick: (value) => {
        g.who.who = value;
        ctl.redraw();
      },
    }),
    g.who.who === "followers" ? numField(ctl, id, draft, "followDays") : null,
    g.who.who === "only"
      ? [
          switchRow("Mods", g.who.mods, (on) => (g.who.mods = on), ctl),
          switchRow("VIPs", g.who.vips, (on) => (g.who.vips = on), ctl),
          h("span", "small dim", `${ctl.m.channel ?? ""}'s own roles stay as they chose them.`),
        ]
      : null,
    h("div", "two", numField(ctl, id, draft, "accountDays"), numField(ctl, id, draft, "watchMinutes")),
    switchRow("Leave out past winners of this giveaway", g.who.leaveOutPastWinners, (on) => (g.who.leaveOutPastWinners = on), ctl),
    h("span", "label", "Timer"),
    h("div", "two", numField(ctl, id, draft, "closeMinutes"), numField(ctl, id, draft, "remindMinutes")),
    h("span", "label", "Winners"),
    h("div", "two", numField(ctl, id, draft, "count"), numField(ctl, id, draft, "claimSeconds")),
    seg({
      key: `gw.${id}.mode`,
      value: g.winners.mode,
      choices: [
        { value: "oneByOne", label: "One at a time" },
        { value: "allAtOnce", label: "All at once" },
      ],
      onPick: (value) => {
        g.winners.mode = value;
        ctl.redraw();
      },
    }),
    switchRow("Must still be in chat at the draw", g.winners.inChat, (on) => (g.winners.inChat = on), ctl),
    linesPart(ctl, id, draft),
    isOffline(ctl)
      ? null
      : h(
          "p",
          { class: "small dim", style: { margin: "0" } },
          `What entering costs, the pin and the look at the draw are set by ${ctl.m.channel ?? ""} in ShowSteward.`,
        ),
  );
}

function linesPart(ctl: Ctl, id: string, draft: Draft): Child {
  const g = draft.g;
  const head = h(
    "button",
    {
      class: "linkrow row",
      attrs: { type: "button", "aria-expanded": draft.lines ? "true" : "false" },
      on: {
        click: () => {
          draft.lines = !draft.lines;
          ctl.redraw();
        },
      },
    },
    h("b", "grow", "What it says in chat"),
    icon(draft.lines ? "down" : "right", "sm"),
  );
  if (!draft.lines) return head;
  return [
    head,
    seg({
      key: `gw.${id}.set`,
      value: g.lineSet,
      choices: [
        { value: "friendly", label: "Friendly" },
        { value: "plain", label: "Short and plain" },
      ],
      onPick: (value) => {
        if (value === g.lineSet) return;
        g.lineSet = value;
        // Lines not written here follow the set.
        for (const key of MOD_GIVEAWAY_LINES) if (!draft.touched.has(key)) delete g.lines[key];
        ctl.redraw();
      },
    }),
    h("span", "small dim", "Leave a line as the set says it, or write your own. A line you empty says nothing."),
    MOD_GIVEAWAY_LINES.map((key) =>
      field(
        MOD_GIVEAWAY_LINE_LABELS[key],
        input({
          key: `gw.${id}.line.${key}`,
          value: g.lines[key] ?? "",
          placeholder: g.lines[key] === undefined ? "As the set says it" : "Says nothing",
          max: L.line,
          multiline: true,
          label: MOD_GIVEAWAY_LINE_LABELS[key],
          onInput: (value) => {
            draft.touched.add(key);
            g.lines[key] = value;
          },
        }),
      ),
    ),
  ];
}

function editorButtons(ctl: Ctl, id: string, grow: boolean): HTMLElement[] {
  return [
    button(`ghost${grow ? " grow" : ""}`, "Cancel", () => closeEditor(ctl, id)),
    button(`primary${grow ? " grow" : ""}`, isOffline(ctl) ? "Save for later" : "Save", () => saveEditor(ctl, id)),
  ];
}

function editorPanel(ctl: Ctl, id: string): HTMLElement {
  const draft = draftOf(ctl, id);
  return panel(
    h("h3", null, id === "new" ? "New giveaway" : draft.g.name || "Giveaway"),
    [editorBody(ctl, id), h("div", "row end", editorButtons(ctl, id, false))],
    {
      head: [h("span", "spacer"), waitingChip(ctl, draft.g.name)],
      bodyClass: "col editor",
    },
  );
}

// ---------------------------------------------------------------- the screen

function top(ctl: Ctl): Top {
  const open = ctl.m.phone ? openId(ctl) : null;
  if (open !== null) {
    const copy = ctl.m.offline.copy;
    return {
      title: open === "new" ? "New giveaway" : draftOf(ctl, open).g.name || "Giveaway",
      sub: isOffline(ctl) && copy ? `From your copy of ${shortWhen(copy.at)}` : "Changes save when you press Save",
      back: () => closeEditor(ctl, open),
      live: false,
    };
  }
  const now = nowOf(ctl);
  const shown = running(now) ? now : null;
  return {
    title: "Giveaways",
    sub: shown ? shown.prize || shown.name : isOffline(ctl) ? "Prepare saved giveaways" : "Nothing open",
    extra: shown ? phaseChip(shown.phase) : undefined,
    live: shown === null && !isOffline(ctl),
  };
}

function phoneBody(ctl: Ctl): Child {
  const open = openId(ctl);
  if (open !== null) return editorBody(ctl, open);
  const now = nowOf(ctl);
  const raffle = view(ctl)?.raffle ?? null;
  if (running(now))
    return [
      runningBody(ctl, now, false),
      now.phase === "open" || now.phase === "closed"
        ? ctl.m.ticks.has("giveaways.see")
          ? [h("span", "label", now.kind === "pick" ? "In the draw" : "Just entered"), entrants(ctl, now, false), search(ctl, "Find someone who entered")]
          : null
        : null,
      helperBanner(ctl),
    ];
  return [now ? doneBody(now) : null, offlineNote(ctl), savedList(ctl, now), quickButtons(ctl, now, raffle, false), helperBanner(ctl)];
}

function wideBody(ctl: Ctl): Child {
  const now = nowOf(ctl);
  const raffle = view(ctl)?.raffle ?? null;
  const open = openId(ctl);
  const live = running(now);
  const nowPanel = live
    ? panel(h("h3", null, now.prize || now.name), runningBody(ctl, now, true), {
        head: [h("span", "spacer"), phaseChip(now.phase)],
        bodyClass: "col",
      })
    : null;
  const who =
    live && ctl.m.ticks.has("giveaways.see")
      ? panel(h("h3", null, now.kind === "pick" ? "In the draw" : "Who entered"), entrants(ctl, now, true), {
          head: [h("span", "spacer"), search(ctl, "Find someone", "160px")],
          flush: true,
        })
      : null;
  const saved = panel(null, [now && !live ? doneBody(now) : null, savedList(ctl, now), raffle ? raffleLine(ctl, raffle) : null], { bodyClass: "col" });
  return [
    copyBanner(ctl),
    h("div", "row", h("h1", "grow", "Giveaways"), quickButtons(ctl, now, raffle, true)),
    helperBanner(ctl),
    offlineNote(ctl),
    live ? h("div", "g2c", nowPanel, who) : null,
    // While one runs, the screen is about it (MV-19-c); the saved ones come back once it is done.
    open !== null ? h("div", "g2c", saved, editorPanel(ctl, open)) : live ? null : saved,
    mayChange(ctl) && !isOffline(ctl) ? h("p", { class: "small dim", style: { margin: "0" } }, FOOTNOTE) : null,
  ];
}

export const giveawaysScreen: Screen = {
  top,
  body(ctl) {
    if (!isOffline(ctl) && ctl.m.views.giveaways === undefined) return empty("Getting the giveaways…");
    return ctl.m.phone ? phoneBody(ctl) : wideBody(ctl);
  },
  foot(ctl) {
    if (!ctl.m.phone) return null;
    const open = openId(ctl);
    return open === null ? null : h("div", "composer", editorButtons(ctl, open, true));
  },
};
