/**
 * MV-09: ShowSteward is closed. Home from the sealed copy, what is waiting (with Withdraw) and what happened to the
 * last ones at the start before. The forms themselves are the usual ones (games.ts, rewards.ts) in their held mode.
 */
import { button, h, icon, type Child } from "../dom.js";
import { empty, panel } from "../parts.js";
import type { Screen } from "../screen.js";
import type { Ctl } from "../types.js";
import { clock, dayAndTime, longWhen } from "../words.js";
import { hasArea } from "../areas.js";

function closedBanner(ctl: Ctl): HTMLElement {
  const channel = ctl.m.channel ?? "";
  return h(
    "div",
    "banner info",
    icon("moon"),
    h(
      "div",
      "grow",
      h("b", null, `ShowSteward is closed on ${channel}'s PC`),
      h(
        "span",
        null,
        `You can prepare changes. They wait on our server, locked so only ${channel}'s ShowSteward can read them (we can't), and are made when it next starts.`,
      ),
    ),
  );
}

function heldBox(ctl: Ctl): Child {
  const count = ctl.m.offline.held.length;
  if (count === 0) return null;
  const glyph = icon("clock", "sm");
  glyph.style.setProperty("color", "var(--warn)");
  return h(
    "div",
    "held",
    h(
      "div",
      "row",
      glyph,
      h("b", "grow", `Waiting for ShowSteward · ${count}`),
      button("ghost sm", "See them", () => ctl.go("waiting")),
    ),
  );
}

function tiles(ctl: Ctl, wide: boolean): HTMLElement {
  const copy = ctl.m.offline.copy;
  const tile = (area: "wheels" | "games" | "giveaways" | "points" | "rewards", iconName: string, title: string, line: string): HTMLElement =>
    h("button", { class: "atile", attrs: { type: "button" }, on: { click: () => ctl.go(area) } }, icon(iconName), h("b", null, title), h("span", null, line));
  const off = (iconName: string, title: string): HTMLElement =>
    h("div", { class: "atile off", attrs: { "aria-disabled": "true" } }, icon(iconName), h("b", null, title), h("span", null, "Needs ShowSteward"));
  return h(
    "div",
    wide ? "g3c" : "tiles",
    copy?.wheels ? tile("wheels", "repeat", "Wheels", "Prepare changes") : null,
    copy?.games ? tile("games", "dice", "Games", "Prepare changes") : null,
    copy?.giveaways ? tile("giveaways", "gift", "Giveaways", "Prepare saved giveaways") : null,
    copy?.points ? tile("points", "coin", "Points", "Add or take away by name") : null,
    copy?.rewards ? tile("rewards", "award", "Channel rewards", "Prepare changes") : null,
    hasArea(ctl.m.ticks, "chat") ? off("chat", "Chat") : null,
    hasArea(ctl.m.ticks, "live") ? off("sliders", "Live controls") : null,
  );
}

function twitchLink(ctl: Ctl): HTMLElement {
  return h(
    "a",
    { class: "btn ghost", attrs: { href: ctl.openTwitchMod(), target: "_blank", rel: "noopener noreferrer" } },
    icon("external", "sm"),
    " Chat: Twitch's own mod view",
  );
}

function body(ctl: Ctl, wide: boolean): Child {
  const offline = ctl.m.offline;
  const channel = ctl.m.channel ?? "";
  if (!offline.loaded) return [closedBanner(ctl), empty("Getting your copy…")];
  if (offline.copy === null) {
    return [
      closedBanner(ctl),
      heldBox(ctl),
      h(
        "div",
        "banner warn",
        icon("lock"),
        h(
          "div",
          "grow",
          h("b", null, offline.copyMissing ? "This browser has no copy to prepare changes from" : "Your copy can't be reached"),
          h(
            "span",
            null,
            offline.copyMissing
              ? `Your copy opens only in a browser that has used the mod view while ${channel}'s ShowSteward was on. Open it here once while it is on, and you can prepare changes next time.`
              : "Try again in a moment.",
          ),
        ),
      ),
      twitchLink(ctl),
    ];
  }
  return [
    closedBanner(ctl),
    heldBox(ctl),
    tiles(ctl, wide),
    h("span", "small dim", `Your copy is from ${longWhen(offline.copy.at)}, when ShowSteward closed. ${channel} may have changed things since.`),
    twitchLink(ctl),
  ];
}

export const offlineHomeScreen: Screen = {
  top: () => null,
  body: (ctl) => body(ctl, !ctl.m.phone),
};

// ---------------------------------------------------------------- what is waiting

function iconForHeld(ctl: Ctl, words: string | null): string {
  const name = words?.split(":")[0] ?? "";
  const copy = ctl.m.offline.copy;
  if (copy?.wheels?.some((each) => each.name === name)) return "repeat";
  if (copy?.rewards?.some((each) => each.title === name)) return "award";
  if (copy?.giveaways?.some((each) => each.name === name) || words?.includes(": a new giveaway")) return "gift";
  if (name === "Slots" || name === "Heist" || name === "Duel" || name === "Games") return "dice";
  return "coin";
}

/** "Punishments: add …" with the name in bold, as the mock-up draws it. */
function heldWordsView(words: string | null): Child {
  if (words === null) return h("span", "dim", "A change this browser can't read");
  const at = words.indexOf(": ");
  return at < 0 ? words : [h("b", null, words.slice(0, at)), words.slice(at)];
}

function heldRows(ctl: Ctl): Child {
  const held = ctl.m.offline.held;
  if (held.length === 0) return empty("Nothing waiting.");
  return held.map((each) =>
    h(
      "div",
      "hrow",
      icon(iconForHeld(ctl, each.words), "sm"),
      h("div", "grow", heldWordsView(each.words), h("div", null, h("time", null, dayAndTime(each.at ?? each.storedAt, ctl.m.now)))),
      button("ghost sm", "Withdraw", () => void ctl.withdraw(each.id)),
    ),
  );
}

function madeWhen(at: number, now: number): string {
  const day = dayAndTime(at, now);
  const [first, time] = day.includes(", ") ? day.split(", ") : [day, clock(at)];
  const when = first === "Today" ? "today" : first === "Yesterday" ? "yesterday" : `on ${first}`;
  return `Made ${when} at ${time ?? clock(at)}, when ShowSteward started`;
}

function handledRows(ctl: Ctl): Child {
  return ctl.m.offline.handled.map((each) => {
    const glyph = icon(each.made ? "check" : each.expired ? "x" : "info", "sm");
    glyph.style.setProperty("color", each.made ? "var(--good)" : each.expired ? "var(--bad)" : "var(--info)");
    const line = each.made ? madeWhen(each.at, ctl.m.now) : each.expired ? "Not made within 7 days, so it was dropped" : (each.detail ?? "It wasn't made");
    return h("div", "hrow", glyph, h("div", "grow", heldWordsView(each.words), h("div", null, h("time", null, line))));
  });
}

const sealedLine = (ctl: Ctl, aside: boolean): HTMLElement =>
  h(
    "span",
    { class: "lockline", style: aside ? { padding: "12px" } : {} },
    icon("lock", "sm"),
    h(
      "span",
      null,
      aside
        ? `Locked: only ${ctl.m.channel ?? ""}'s ShowSteward can read them, not us. Chat and live controls come back when it starts.`
        : `Locked: only ${ctl.m.channel ?? ""}'s ShowSteward can read them, not us. They wait for 7 days; one not made by then is dropped and you're told.`,
    ),
  );

export const waitingScreen: Screen = {
  top: () => ({ title: "Waiting for ShowSteward", sub: "Made when it next starts" }),
  body(ctl) {
    const handled = ctl.m.offline.handled.length > 0;
    const parts: Child = [
      panel(null, heldRows(ctl), { flush: true }),
      sealedLine(ctl, false),
      handled ? [h("span", { class: "label", style: { "margin-top": "6px" } }, "After the next start"), panel(null, handledRows(ctl), { flush: true })] : null,
    ];
    if (ctl.m.phone) return parts;
    return [h("h1", null, "Waiting for ShowSteward"), h("div", { class: "col", style: { "max-width": "640px" } }, parts)];
  },
};

/** MV-09-c: what is waiting, beside the forms on a computer. */
export function offlineAside(ctl: Ctl): HTMLElement {
  const count = ctl.m.offline.held.length;
  return h(
    "aside",
    { class: "mchat", attrs: { "aria-label": "Waiting for ShowSteward" } },
    h("div", "panel-head", h("h3", null, "Waiting for ShowSteward"), count > 0 ? h("span", "chip warn", String(count)) : null),
    h("div", { class: "chat", attrs: { "data-scroll": "waiting.aside" } }, heldRows(ctl), sealedLine(ctl, true)),
  );
}
