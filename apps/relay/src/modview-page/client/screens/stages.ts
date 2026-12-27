/**
 * The screens before a channel's own pages: signing in (MV-01), turned away (MV-02, MV-10's second phone), the list
 * of channels (MV-17), and the few the mock-ups don't draw (opened elsewhere, couldn't sign in), in the same shape.
 */
import { avatar, button, h, icon, type Child } from "../dom.js";
import { channelAvatar, channelName, channelRows, deviceLine } from "../parts.js";
import type { App } from "../app.js";
import type { Ctl } from "../types.js";
import { avatarColour, initial, LEVEL_WORDS, plural, refusedWords } from "../words.js";

const PERMISSIONS =
  "Twitch asks you to let ShowSteward read and send chat, and delete, time out, ban, warn, shout out and use shield mode, as you. Twitch's own logs show your name.";
const PASSWORD = "Your password goes to Twitch only. Your Twitch key stays in this browser.";

/** A message screen (`mmsg`), centred on a phone, in a card on a computer (MV-01-c). */
function message(phone: boolean, ...children: Child[]): HTMLElement {
  if (phone) return h("div", "app", h("main", "mmsg", children));
  return h("div", "app wide-app", h("div", "wrapcard", h("div", "card col msgcard", children)));
}

const lockline = (iconName: string, words: string): HTMLDivElement => h("div", "lockline", icon(iconName, "sm"), h("span", null, words));

function signedInLine(ctl: Ctl): Child {
  const user = ctl.m.user;
  if (user === null || ctl.m.inWindow) return null;
  return h(
    "span",
    "small dim",
    `Signed in as ${user.name} · `,
    h(
      "a",
      {
        class: "linkish",
        attrs: { href: "/mods" },
        on: {
          click: (event) => {
            event.preventDefault();
            void ctl.signOut();
          },
        },
      },
      "Sign out",
    ),
  );
}

const differentAccount = (ctl: Ctl): Child =>
  ctl.m.inWindow
    ? null
    : button("ghost", "Use a different Twitch account", () => {
        void ctl.signOut().then(() => ctl.signIn(true));
      });

export function stageView(app: App, phone: boolean): Child {
  const m = app.m;
  const stage = m.stage;
  const channel = m.channel;
  switch (stage.kind) {
    case "boot":
      return message(phone, h("span", "brand", "SHOWSTEWARD"), h("div", { class: "progress", style: { width: "100%", "--v": "30%" } }, h("i")));
    case "sign-in":
      return signIn(app, phone, stage.note);
    case "checking": {
      const name = stage.name ?? m.user?.name ?? null;
      return message(
        phone,
        name === null ? h("span", "brand", "SHOWSTEWARD") : avatar(initial(name), avatarColour(name.toLowerCase()), "lg"),
        h("h2", null, name === null ? "Signing in" : `Signed in as ${name}`),
        h("p", null, channel === null ? "Getting your channels." : `Asking ${channel}'s ShowSteward whether you can come in.`),
        h("div", { class: "progress", style: { width: "100%", "--v": "55%" } }, h("i")),
        stage.modThere === true ? h("div", "small dim", "Twitch says you're a mod there. Checking what you have been given.") : null,
        differentAccount(app),
      );
    }
    case "welcome":
      return welcome(app, phone);
    case "channels":
      return channels(app, phone);
    case "refused": {
      const words = refusedWords(stage.refused, channel ?? "", stage.at, stage.whileOpen);
      const colour = words.tone === "bad" ? "var(--bad)" : words.tone === "warn" ? "var(--warn)" : "var(--text-3)";
      const glyph = icon(words.icon, "xl");
      glyph.style.setProperty("color", colour);
      return message(
        phone,
        glyph,
        h("h2", null, words.title),
        h("p", null, words.body),
        words.tryAgain === null ? null : button(words.tryAgain === "primary" ? "primary" : "", "Try again", () => app.tryAgain()),
        m.channels.length > 1 && !m.inWindow ? button("ghost", "All your channels", () => app.openChannel(null)) : null,
        differentAccount(app),
        signedInLine(app),
      );
    }
    case "replaced":
      return message(
        phone,
        icon("monitor", "xl"),
        h("h2", null, "Open somewhere else"),
        h("p", null, `${channel ?? "This channel"}'s mod view was opened in another tab or window with this sign-in, so this one stopped.`),
        button("primary", "Use it here", () => app.tryAgain()),
        signedInLine(app),
      );
    case "failed":
      return message(
        phone,
        icon("alert", "xl"),
        h("h2", null, stage.title),
        h("p", null, stage.words),
        button("primary", "Try again", () => app.tryAgain()),
        m.session === null ? null : differentAccount(app),
        signedInLine(app),
      );
    case "channel":
      return null;
  }
}

/** MV-01's first screen; /mods with no channel says the same without one. */
function signIn(ctl: Ctl, phone: boolean, note: string | null): Child {
  const channel = ctl.m.channel;
  const areas = phone
    ? "chat, wheels, games, points, channel rewards and live controls"
    : "chat, viewers, wheels, games, channel rewards, the stream and live controls";
  return message(
    phone,
    h("span", "brand", "SHOWSTEWARD"),
    channel === null ? icon("shield", "xl") : channelAvatar(channel, "lg"),
    h("h2", null, channel === null ? "Mod view" : `Mod view for ${channel}`),
    h(
      "p",
      phone ? null : "muted",
      channel === null
        ? `Help run the streams you mod for from here: ${areas}, whichever each streamer has given you.`
        : `Help run ${channel}'s stream from here: ${areas}, whichever they have given you.`,
    ),
    note === null ? null : h("div", { class: "banner warn", attrs: { role: "alert" } }, icon("alert"), h("div", "grow", h("span", null, note))),
    button(`primary lg${phone ? " bigbtn" : " signin"}`, [icon("tv"), " Sign in with Twitch"], () => ctl.signIn(false)),
    h(
      "div",
      { class: "col", style: { gap: "8px", "text-align": "left", width: phone ? "100%" : null } },
      lockline("check", PERMISSIONS),
      lockline("check", PASSWORD),
      lockline(
        "check",
        phone && channel !== null ? `Only mods ${channel} has chosen can go further.` : "A mod for several channels? One sign-in covers them all.",
      ),
    ),
    // A phone has the link (MV-01-p1); a computer says it straight out (MV-01-c).
    phone && !ctl.ui("signin.keeps", false)
      ? button("textlink small", "What this website keeps", () => ctl.setUi("signin.keeps", true))
      : h(
          "span",
          "small dim",
          `This website keeps your Twitch name and ID, the channels that chose you, and a fingerprint of each sign-in and device you use, for ${channel === null ? "each streamer" : channel}'s ShowSteward. What you see and do here passes through locked, with no key to it on the website, and isn't kept; only changes you make while ShowSteward is closed wait here, locked, for up to 7 days.`,
        ),
  );
}

/** MV-01's third screen: the first time, every channel and its level. */
function welcome(ctl: Ctl, phone: boolean): Child {
  const m = ctl.m;
  const channel = m.channel;
  const tick = icon("check", "xl");
  tick.style.setProperty("color", "var(--good)");
  return message(
    phone,
    tick,
    h("h2", null, `Welcome, ${m.user?.name ?? ""}`),
    h("p", null, `You have the mod view for ${plural(m.channels.length, "channel", "channels")}. Each chooses what you can use there.`),
    m.channels.length === 0
      ? null
      : h(
          "section",
          { class: "panel", style: { width: "100%", "text-align": "left" } },
          h(
            "div",
            "panel-body flush",
            m.channels.map((each) =>
              h(
                "button",
                { class: `chanrow${each.login === channel ? " on" : ""}`, attrs: { type: "button" }, on: { click: () => ctl.openChannel(each.login) } },
                channelAvatar(each.login),
                h("div", "grow", channelName(each), h("div", "small muted", `${LEVEL_WORDS[each.level]} · ${each.live ? "live now" : "offline"}`)),
                icon("right", "sm dim"),
              ),
            ),
          ),
        ),
    h(
      "div",
      { class: "lockline", style: { "text-align": "left" } },
      (() => {
        const glyph = icon("info", "sm");
        glyph.style.setProperty("color", "var(--info)");
        return glyph;
      })(),
      h(
        "span",
        null,
        `Everything you change shows in ${channel ?? "each streamer"}'s Activity with your name. Add this page to your home screen to open it like an app.`,
      ),
    ),
    channel === null ? null : button(`primary lg${phone ? " bigbtn" : ""}`, `Open ${channel}`, () => ctl.openChannel(channel)),
  );
}

const NO_CHANNELS =
  "No channel has given you the mod view yet. When a streamer you mod for switches it on for you, it shows here. If one has already, open the link they gave you.";
const CHANNELS_UNCHECKED =
  "Twitch couldn't say which channels you mod for just now, so none are listed. Open a streamer's own link, or load this page again in a minute.";

/** MV-17: showsteward.com/mods, every channel that has given this mod the mod view. */
function channels(ctl: Ctl, phone: boolean): Child {
  const m = ctl.m;
  const user = m.user;
  const list: Child =
    m.channels.length === 0
      ? h("div", "empty", m.channelsUnchecked ? CHANNELS_UNCHECKED : NO_CHANNELS)
      : h(
          "section",
          "panel",
          h(
            "div",
            "panel-body flush",
            channelRows(ctl, (login) => ctl.openChannel(login)),
          ),
        );
  const body: Child = [
    h("span", "label", "Your channels"),
    list,
    h(
      "p",
      { class: "small dim", style: { "margin-block": "0" } },
      "Only channels that have given you the mod view are here. Each one chooses what you can use.",
    ),
    deviceLine(m.deviceCheck),
  ];
  const top = h(
    "header",
    "mtop",
    user ? avatar(initial(user.name), avatarColour(user.login)) : null,
    h("div", "who", h("b", null, user?.name ?? ""), h("span", null, "Mod view")),
    m.inWindow ? null : button("ghost sm", "Sign out", () => void ctl.signOut()),
  );
  if (phone) return h("div", "app", top, h("main", "mbody", body));
  return h("div", "app wide-app", h("div", "wrapcard", h("div", "card col msgcard listcard", top, body)));
}
