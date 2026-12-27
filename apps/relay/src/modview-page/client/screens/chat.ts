/**
 * MV-04: chat with ShowSteward's extras, a message's menu, the viewer's card, and moderating as the mod (straight to
 * Twitch, then a did.* line for the streamer's Activity). Ban asks first; delete and time-outs don't. MV-15: shield
 * mode, asked both ways. The computer's chat beside every area (MV-03-c) is `chatPanel`.
 */
import type { ModChatLine, ModViewerCard } from "@showsteward/protocol/modview";
import { avatar, button, h, icon, input, safeColour, type Child } from "../dom.js";
import { bannerView, cancel, chatLine, empty, seg } from "../parts.js";
import type { Screen } from "../screen.js";
import { pointsSheet } from "./games.js";
import type { Ctl } from "../types.js";
import { avatarColour, dayWords, howLong, initial, num, TIMEOUTS, timeoutWords, watchWords } from "../words.js";

type Person = { id?: string | undefined; login: string; name: string };
const viewerOf = (person: Person): { id?: string; login: string } =>
  person.id === undefined ? { login: person.login } : { id: person.id, login: person.login };

const youName = (ctl: Ctl): string => ctl.m.user?.name ?? "you";

// ---------------------------------------------------------------- chat itself

export function chatList(ctl: Ctl, key: string, onPress: (line: ModChatLine) => void): HTMLElement {
  const lines = ctl.m.chat;
  return h(
    "div",
    { class: "chat", attrs: { "data-scroll": key, "data-stick": "bottom", role: "log", "aria-live": "polite", "aria-label": "Chat" } },
    lines.length === 0 ? empty(ctl.m.views.chat ? "Nobody has said anything yet." : "Getting chat…") : lines.map((line) => chatLine(line, onPress)),
  );
}

export function composer(ctl: Ctl, placeholder: string): HTMLElement {
  const key = "chat.compose";
  const send = (): void => {
    const text = ctl.draft(key, "").trim();
    if (text === "") return;
    void ctl.twitch({ call: "chat.send", text: text.slice(0, 500) }, null, "").then((ok) => {
      if (ok) {
        ctl.setDraft(key, "");
        ctl.redraw();
      }
    });
  };
  return h(
    "div",
    "composer",
    input({ key, value: ctl.draft(key, ""), onInput: (value) => ctl.setDraft(key, value), placeholder, max: 500, onEnter: send }),
    button("primary", "Chat", send),
  );
}

function shieldButton(ctl: Ctl, words: string, sm = true): Child {
  if (!ctl.m.ticks.has("chat.shield")) return null;
  const on = ctl.m.views.chat?.shield === true;
  return button(`${on ? "primary" : "ghost"}${sm ? " sm" : ""}`, [icon("shield", "sm"), words === "" ? null : ` ${words}`], () => shieldSheet(ctl, !on), {
    attrs: { title: on ? "Shield mode is on" : "Shield mode", "aria-label": words === "" ? "Shield mode" : null, "aria-pressed": on ? "true" : "false" },
  });
}

/** MV-15: shield mode on or off, as the mod, with the streamer's own shield settings. */
function shieldSheet(ctl: Ctl, on: boolean): void {
  const channel = ctl.m.channel ?? "";
  ctl.openSheet("shield", () => [
    h("h3", null, on ? "Turn on shield mode?" : "Turn off shield mode?"),
    h(
      "p",
      null,
      on
        ? `${channel}'s shield settings apply: new followers can't chat, and messages are checked more strictly. Done as you, ${youName(ctl)}.`
        : `Chat goes back to ${channel}'s usual settings. Done as you, ${youName(ctl)}.`,
    ),
    button("primary", on ? "Turn on shield mode" : "Turn off shield mode", () => {
      ctl.closeSheet();
      void ctl.twitch({ call: "shield", on }, { type: "did.shield", on }, on ? "Shield mode is on" : "Shield mode is off");
    }),
    cancel(ctl),
  ]);
}

function chatWords(ctl: Ctl): string {
  const chat = ctl.m.views.chat;
  if (!chat) return "";
  return `${num(chat.inChat)} in chat`;
}

function settingsWords(ctl: Ctl): string {
  const chat = ctl.m.views.chat;
  if (!chat) return "";
  return `Slow mode ${chat.slowSeconds > 0 ? `${chat.slowSeconds} s` : "off"} · followers only ${chat.followersOnly ? "on" : "off"}`;
}

// ---------------------------------------------------------------- moderating

function canModerate(ctl: Ctl): boolean {
  return ctl.m.ticks.has("chat.moderate");
}

function deleteMessage(ctl: Ctl, line: ModChatLine): void {
  ctl.closeSheet();
  void ctl.twitch(
    { call: "message.delete", messageId: line.id },
    { type: "did.delete", viewer: viewerOf(line.viewer), messageId: line.id, text: line.text.slice(0, 500) },
    `Deleted ${line.viewer.name}'s message`,
  );
}

function timeOut(ctl: Ctl, person: Person, seconds: number): void {
  if (person.id === undefined) return;
  ctl.closeSheet();
  void ctl.twitch(
    { call: "user.timeout", userId: person.id, seconds },
    { type: "did.timeout", viewer: viewerOf(person), seconds, reason: "" },
    `Timed out ${person.name} for ${timeoutWords(seconds)}`,
  );
}

function timeoutPicker(ctl: Ctl, person: Person): Child {
  const seconds = ctl.ui<number>("chat.timeout", 600);
  return h(
    "div",
    { class: "col", style: { gap: "6px" } },
    h("span", "label", "Time out"),
    seg({
      key: "chat.timeout",
      value: String(seconds),
      choices: TIMEOUTS.map((option) => ({ value: String(option.seconds), label: option.label })),
      onPick: (value) => ctl.setUi("chat.timeout", Number(value)),
    }),
    button("primary", `Time out for ${timeoutWords(seconds)}`, person.id === undefined ? null : () => timeOut(ctl, person, seconds)),
  );
}

function timeoutSheet(ctl: Ctl, person: Person): void {
  ctl.openSheet("timeout", () => [h("h3", null, `Time out ${person.name}`), timeoutPicker(ctl, person), cancel(ctl)]);
}

/** Ban asks first (MV-04's fourth phone). */
export function banSheet(ctl: Ctl, person: Person): void {
  const key = `chat.ban.${person.login}`;
  const channel = ctl.m.channel ?? "";
  ctl.openSheet("ban", () => [
    h("h3", null, `Ban ${person.name}?`),
    h("p", null, `They can't chat in ${channel}'s channel until a mod or ${channel} unbans them. You're banning them as ${youName(ctl)}.`),
    h(
      "div",
      { class: "col", style: { gap: "6px" } },
      h("span", "label", "Reason (Twitch keeps it; optional)"),
      input({ key, value: ctl.draft(key, ""), onInput: (value) => ctl.setDraft(key, value), max: 500, label: "Reason" }),
    ),
    button("danger", "Ban", () => {
      const reason = ctl.draft(key, "").trim().slice(0, 500);
      if (person.id === undefined) return;
      ctl.closeSheet();
      ctl.dropDrafts(key);
      void ctl.twitch(
        { call: "user.ban", userId: person.id, ...(reason === "" ? {} : { text: reason }) },
        { type: "did.ban", viewer: viewerOf(person), reason },
        `Banned ${person.name}`,
      );
    }),
    cancel(ctl),
  ]);
}

/** Twitch needs a reason for a warning; they read it and accept it before they can chat again. */
export function warnSheet(ctl: Ctl, person: Person): void {
  const key = `chat.warn.${person.login}`;
  ctl.openSheet("warn", () => {
    // Read again on the press (lesson 309).
    const typed = (): string => ctl.draft(key, "").trim().slice(0, 500);
    return [
      h("h3", null, `Warn ${person.name}?`),
      h("p", null, `They see the reason and must accept it before they can chat again. Done as you, ${youName(ctl)}.`),
      h(
        "div",
        { class: "col", style: { gap: "6px" } },
        h("span", "label", "Reason (they see it)"),
        input({
          key,
          value: ctl.draft(key, ""),
          onInput: (value) => {
            const was = ctl.draft(key, "").trim() === "";
            ctl.setDraft(key, value);
            if (was !== (value.trim() === "")) ctl.redraw();
          },
          max: 500,
          label: "Reason",
        }),
      ),
      button(
        "primary",
        "Warn",
        typed() === "" || person.id === undefined
          ? null
          : () => {
              const reason = typed();
              ctl.closeSheet();
              ctl.dropDrafts(key);
              void ctl.twitch(
                { call: "user.warn", userId: person.id, text: reason },
                { type: "did.warn", viewer: viewerOf(person), reason },
                `Warned ${person.name}`,
              );
            },
      ),
      cancel(ctl),
    ];
  });
}

function shoutOut(ctl: Ctl, person: Person): void {
  if (person.id === undefined) return;
  ctl.closeSheet();
  void ctl.twitch({ call: "shoutout", userId: person.id }, { type: "did.shoutout", channel: viewerOf(person) }, `Shouted out ${person.name}`);
}

// ---------------------------------------------------------------- a message's menu and the card

function cardOf(ctl: Ctl, person: Person): ModViewerCard | null {
  const key = `chat.card.${person.login}`;
  const card = ctl.ui<ModViewerCard | null | "asking">(key, null);
  if (card === null) {
    ctl.m.ui.set(key, "asking");
    void ctl.ask<ModViewerCard>({ type: "chat.card", viewer: viewerOf(person) }).then((answer) => ctl.setUi(key, answer ?? "none"));
    return null;
  }
  return typeof card === "object" ? card : null;
}

function cardLine(card: ModViewerCard | null, now: number): string | null {
  if (card === null) return null;
  const parts: string[] = [];
  if (card.accountMadeAt !== null) parts.push(`Account made ${howLong(card.accountMadeAt, now)} ago`);
  parts.push(card.followingSince === null ? "not following" : `following ${howLong(card.followingSince, now)}`);
  return parts.join(" · ");
}

function messageMenu(ctl: Ctl, line: ModChatLine): void {
  const person: Person = line.viewer;
  ctl.openSheet("message", () => {
    const card = cardOf(ctl, person);
    const known = (card?.viewer.id ?? person.id) !== undefined;
    const who: Person = card ? card.viewer : person;
    const moderate = canModerate(ctl);
    return [
      h(
        "div",
        "row",
        avatar(initial(person.name), safeColour(line.colour) ?? avatarColour(person.login)),
        h("div", "grow", h("b", null, person.name), h("div", "small muted", `"${line.text}"`)),
      ),
      h(
        "div",
        { class: "row wrap", style: { gap: "6px" } },
        line.newHere ? h("span", "xr new", "First message") : null,
        line.regular ? h("span", "xr reg", "Regular") : null,
        h("span", "small muted", cardLine(card, ctl.m.now) ?? ""),
      ),
      moderate
        ? h("button", { class: "opt", attrs: { type: "button" }, on: { click: () => deleteMessage(ctl, line) } }, icon("trash"), " Delete this message")
        : null,
      moderate ? timeoutPicker(ctl, who) : null,
      moderate
        ? h(
            "div",
            { class: "row", style: { gap: "8px" } },
            h("button", { class: "opt grow", attrs: { type: "button", disabled: !known }, on: { click: () => warnSheet(ctl, who) } }, icon("alert"), " Warn"),
            h(
              "button",
              { class: "opt danger grow", attrs: { type: "button", disabled: !known }, on: { click: () => banSheet(ctl, who) } },
              icon("ban"),
              " Ban",
            ),
          )
        : null,
      h(
        "div",
        { class: "row", style: { gap: "8px" } },
        h("button", { class: "opt grow", attrs: { type: "button" }, on: { click: () => cardSheet(ctl, person) } }, icon("user"), " Their card"),
        ctl.m.ticks.has("chat.shoutouts")
          ? h(
              "button",
              { class: "opt grow", attrs: { type: "button", disabled: !known }, on: { click: () => shoutOut(ctl, who) } },
              icon("megaphone"),
              " Shout out",
            )
          : null,
      ),
      moderate || ctl.m.ticks.has("chat.shoutouts") ? h("p", "small dim", `Done as you, ${youName(ctl)}. Twitch's logs show your name.`) : null,
      cancel(ctl, "Close"),
    ];
  });
}

function cardHead(card: ModViewerCard | null, person: Person, now: number, close: Child): HTMLElement {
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
        card?.newHere ? h("span", "xr new", "New here") : null,
        card?.regular ? h("span", "xr reg", "Regular") : null,
        (card?.roles ?? []).map((role) => h("span", "xr role", role.name)),
        card && card.followingSince !== null && close === null ? h("span", "small muted", `Following ${howLong(card.followingSince, now)}`) : null,
      ),
    ),
    close,
  );
}

function cardTiles(card: ModViewerCard, now: number, wide: boolean): HTMLElement {
  const tile = (label: string, value: string): HTMLElement => h("div", "vtile", h("span", null, label), h("b", null, value));
  return h(
    "div",
    { class: "grid g2", style: { gap: "8px" } },
    tile("First seen", dayWords(card.firstSeen, now)),
    tile("Last here", dayWords(card.lastHere, now)),
    tile("Watch time", watchWords(card.watchMinutes)),
    tile("Messages", num(card.messages)),
    wide ? tile("Following", card.followingSince === null ? "Not following" : howLong(card.followingSince, now)) : null,
    wide && card.streams !== null ? tile("Streams", num(card.streams)) : null,
  );
}

function cardPoints(ctl: Ctl, card: ModViewerCard): Child {
  if (card.points === null) return null;
  const coin = icon("coin", "sm");
  coin.style.setProperty("color", "var(--warn)");
  const person: Person = card.viewer;
  const may = ctl.m.ticks.has("points.change");
  return h(
    "div",
    { class: "row card", style: { padding: "10px 12px" } },
    coin,
    h("div", "grow", h("b", "num", num(card.points)), " ", h("span", "muted", card.currency)),
    may ? button("sm", "Add", () => pointsSheet(ctl, person, card.currency, 1)) : null,
    may ? button("sm", "Remove", () => pointsSheet(ctl, person, card.currency, -1)) : null,
  );
}

function cardSheet(ctl: Ctl, person: Person): void {
  ctl.openSheet("card", () => {
    const card = cardOf(ctl, person);
    const who: Person = card ? card.viewer : person;
    const known = who.id !== undefined;
    const moderate = canModerate(ctl);
    const viewers = ctl.m.ticks.has("viewers.look");
    return [
      cardHead(card, who, ctl.m.now, null),
      card === null
        ? h("div", "empty", ctl.ui(`chat.card.${person.login}`, null) === "none" ? "ShowSteward has no record of them yet." : "Getting their card…")
        : cardTiles(card, ctl.m.now, false),
      card ? cardPoints(ctl, card) : null,
      moderate
        ? h(
            "div",
            { class: "row", style: { gap: "8px" } },
            h(
              "button",
              { class: "opt grow", attrs: { type: "button", disabled: !known }, on: { click: () => timeoutSheet(ctl, who) } },
              icon("clock"),
              " Time out",
            ),
            h("button", { class: "opt grow", attrs: { type: "button", disabled: !known }, on: { click: () => warnSheet(ctl, who) } }, icon("alert"), " Warn"),
            h(
              "button",
              { class: "opt danger grow", attrs: { type: "button", disabled: !known }, on: { click: () => banSheet(ctl, who) } },
              icon("ban"),
              " Ban",
            ),
          )
        : null,
      h(
        "div",
        { class: "row", style: { gap: "8px" } },
        ctl.m.ticks.has("chat.shoutouts")
          ? h(
              "button",
              { class: "opt grow", attrs: { type: "button", disabled: !known }, on: { click: () => shoutOut(ctl, who) } },
              icon("megaphone"),
              " Shout out",
            )
          : null,
        viewers
          ? h("button", { class: "opt grow", attrs: { type: "button" }, on: { click: () => openRecord(ctl, who) } }, icon("history"), " Full record")
          : null,
      ),
      h("p", "small dim", `Notes, roles and history are in Full record, if ${ctl.m.channel ?? ""} has given you Viewers.`),
      cancel(ctl, "Close"),
    ];
  });
}

/** The card's Full record: Viewers (MV-11) with this viewer open. */
function openRecord(ctl: Ctl, person: Person): void {
  ctl.m.ui.set("viewers.open", { id: person.id, login: person.login, name: person.name });
  ctl.go("viewers");
}

/** The computer's card beside chat (MV-04-c). */
function cardSide(ctl: Ctl, line: ModChatLine): HTMLElement {
  const person: Person = line.viewer;
  const card = cardOf(ctl, person);
  const who: Person = card ? card.viewer : person;
  const known = who.id !== undefined;
  const moderate = canModerate(ctl);
  return h(
    "aside",
    { class: "cardside", attrs: { "aria-label": `${person.name}'s card` } },
    cardHead(
      card,
      who,
      ctl.m.now,
      button("ghost icon sm", icon("x", "sm"), () => ctl.setUi("chat.selected", null), { attrs: { "aria-label": "Close" } }),
    ),
    h("div", { class: "small muted", style: { "overflow-wrap": "anywhere" } }, `"${line.text}"`),
    card === null
      ? h("div", "empty", ctl.ui(`chat.card.${person.login}`, null) === "none" ? "ShowSteward has no record of them yet." : "Getting their card…")
      : cardTiles(card, ctl.m.now, true),
    card ? cardPoints(ctl, card) : null,
    h(
      "div",
      { class: "row wrap", style: { gap: "6px" } },
      moderate && !line.deleted ? button("sm", [icon("trash", "sm"), " Delete"], () => deleteMessage(ctl, line)) : null,
      moderate ? button("sm", [icon("clock", "sm"), " Time out"], known ? () => timeoutSheet(ctl, who) : null) : null,
      moderate ? button("sm", [icon("alert", "sm"), " Warn"], known ? () => warnSheet(ctl, who) : null) : null,
      moderate ? button("sm danger", [icon("ban", "sm"), " Ban"], known ? () => banSheet(ctl, who) : null) : null,
      ctl.m.ticks.has("chat.shoutouts") ? button("sm", [icon("megaphone", "sm"), " Shout out"], known ? () => shoutOut(ctl, who) : null) : null,
      ctl.m.ticks.has("viewers.look") ? button("sm", [icon("history", "sm"), " Full record"], () => openRecord(ctl, who)) : null,
    ),
    h(
      "p",
      { class: "small dim", style: { margin: "0" } },
      `Done as you, ${youName(ctl)}: Twitch's logs show your name, and ${ctl.m.channel ?? ""}'s Activity shows it too.`,
    ),
  );
}

// ---------------------------------------------------------------- the screens

function placeholder(ctl: Ctl, wide: boolean): string {
  const name = youName(ctl);
  if (ctl.m.inWindow) return `Send to ${ctl.m.channel ?? ""}'s chat as ${name}`;
  return wide ? `Send a message as ${name}` : `Send as ${name}`;
}

export const chatScreen: Screen = {
  top: (ctl) => ({
    title: "Chat",
    sub: [chatWords(ctl), ctl.m.views.chat?.shield ? " · shield mode on" : ""].join(""),
    extra: shieldButton(ctl, "Shield"),
  }),
  flush: () => true,
  flushWide: true,
  body(ctl) {
    if (ctl.m.phone) return chatList(ctl, "chat.phone", (line) => messageMenu(ctl, line));
    const selectedId = ctl.ui<string | null>("chat.selected", null);
    const selected = selectedId === null ? null : (ctl.m.chat.find((line) => line.id === selectedId) ?? null);
    return [
      h(
        "div",
        "chatcol",
        h(
          "div",
          "panel-head",
          h("h3", null, ctl.m.inWindow ? `${ctl.m.channel ?? ""}'s chat` : "Chat"),
          ctl.m.views.chat ? h("span", "chip", chatWords(ctl)) : null,
          h("span", "spacer"),
          h("span", "small muted", settingsWords(ctl)),
          shieldButton(ctl, "Shield mode"),
        ),
        bannerSlot(ctl),
        chatList(ctl, "chat.wide", (line) => ctl.setUi("chat.selected", line.id)),
        composer(ctl, placeholder(ctl, true)),
      ),
      selected ? cardSide(ctl, selected) : null,
    ];
  },
  foot: (ctl) => composer(ctl, placeholder(ctl, false)),
};

/** Banners above chat on a computer (the main area is flush there). */
function bannerSlot(ctl: Ctl): Child {
  const here = ctl.m.banners.filter((banner) => banner.area === null || banner.area === "chat");
  if (here.length === 0) return null;
  return h(
    "div",
    { class: "col", style: { padding: "10px 12px 0", gap: "8px" } },
    here.map((banner) => bannerView(ctl, banner)),
  );
}

/** MV-03-c: chat beside every other area on a wide computer. */
export function chatPanel(ctl: Ctl): HTMLElement {
  return h(
    "aside",
    { class: "mchat", attrs: { "aria-label": "Chat" } },
    h(
      "div",
      "panel-head",
      h("h3", null, ctl.m.inWindow ? `${ctl.m.channel ?? ""}'s chat` : "Chat"),
      ctl.m.views.chat ? h("span", "chip", num(ctl.m.views.chat.inChat)) : null,
      h("span", "spacer"),
      // Shield mode, as MV-14-c draws it (MV-03-c draws a cog there; MV-07-c nothing).
      shieldButton(ctl, ""),
    ),
    chatList(ctl, "chat.beside", (line) => messageMenu(ctl, line)),
    composer(ctl, placeholder(ctl, true)),
  );
}
