/** Parts more than one screen draws: segments, panels, banners, chat lines and badges, the wheel. */
import type { ModChatLine } from "@showsteward/protocol/modview";
import type { Area, OfflineArea } from "./areas.js";
import { avatar, button, h, icon, safeColour, type Child } from "./dom.js";
import type { Banner, Ctl } from "./types.js";
import { avatarColour, channelLine, clock, initial } from "./words.js";

/** The design system's segmented control; `full` stretches it (the phone's). */
export function seg<T extends string>(options: {
  key: string;
  value: T;
  choices: { value: T; label: string }[];
  full?: boolean;
  onPick: (value: T) => void;
}): HTMLDivElement {
  return h(
    "div",
    { class: `seg${options.full === false ? "" : " full"}`, attrs: { role: "tablist" } },
    options.choices.map((choice) =>
      h(
        "button",
        {
          class: choice.value === options.value ? "on" : "",
          key: `${options.key}.${choice.value}`,
          attrs: { type: "button", role: "tab", "aria-selected": choice.value === options.value ? "true" : "false" },
          on: { click: () => options.onPick(choice.value) },
        },
        choice.label,
      ),
    ),
  );
}

export function panel(title: Child, body: Child, options: { head?: Child; flush?: boolean; bodyClass?: string } = {}): HTMLElement {
  return h(
    "section",
    "panel",
    title === null ? null : h("div", "panel-head", typeof title === "string" ? h("h3", null, title) : title, options.head ?? null),
    h("div", `panel-body${options.flush ? " flush" : ""}${options.bodyClass ? ` ${options.bodyClass}` : ""}`, body),
  );
}

export const label = (text: string): HTMLSpanElement => h("span", "label", text);
export const empty = (text: string): HTMLDivElement => h("div", "empty", text);
export const dim = (text: string): HTMLParagraphElement => h("p", { class: "small dim", style: { margin: "0" } }, text);

export function bannerView(ctl: Ctl, banner: Banner): HTMLDivElement {
  return h(
    "div",
    { class: `banner ${banner.tone}`, attrs: { role: banner.tone === "bad" || banner.tone === "warn" ? "alert" : "status" } },
    icon(banner.icon),
    h("div", "grow", h("b", null, banner.title), h("span", null, banner.body)),
    banner.action
      ? button("sm", banner.action.label, banner.action.run)
      : button("ghost icon sm", icon("x", "sm"), () => ctl.dismiss(banner.id), { attrs: { "aria-label": "Close" } }),
  );
}

/** The banners for this screen: those raised here, and those for everywhere. */
export const bannersFor = (ctl: Ctl, area: Area | OfflineArea): HTMLDivElement[] =>
  ctl.m.banners.filter((banner) => banner.area === null || banner.area === area).map((banner) => bannerView(ctl, banner));

/** "LIVE 1:42" with its clock kept running (render.ts updates every [data-since] each second); an area's top has "LIVE" alone (MV-04, MV-05). */
export function liveChip(since: number | null, seconds = false): HTMLSpanElement {
  return h(
    "span",
    "chip accent",
    h("span", "dot live"),
    "LIVE",
    since === null ? null : [" ", h("span", { class: "num", attrs: { "data-since": since, "data-seconds": seconds ? "1" : null } }, "")],
  );
}

/** A viewer's extras (MV-04): New here, Regular, the streamer's roles. */
export function extras(line: { newHere?: boolean; regular?: boolean; roles?: { name: string }[] }): Child[] {
  return [
    line.newHere ? [h("span", "xr new", "New here"), " "] : null,
    line.regular ? [h("span", "xr reg", "Regular"), " "] : null,
    (line.roles ?? []).map((role) => [h("span", "xr role", role.name), " "]),
  ];
}

/** One chat line (MV-04). A press opens its menu; a deleted one is struck through with who deleted it if the Core said. */
export function chatLine(line: ModChatLine, onPress: ((line: ModChatLine) => void) | null): HTMLElement {
  const colour = safeColour(line.colour);
  return h(
    onPress === null ? "div" : "button",
    {
      class: `chat-line${line.newHere ? " first" : ""}${line.deleted ? " del" : ""}`,
      attrs: { type: onPress === null ? null : "button" },
      on: onPress === null || line.deleted ? {} : { click: () => onPress(line) },
    },
    h("time", null, clock(line.at)),
    h(
      "div",
      null,
      line.badges.map((badge) => [h("span", `badge ${badge}`, badge), " "]),
      extras(line),
      h("span", { class: "who", style: { color: colour } }, line.viewer.name),
      ": ",
      h("span", "msg", line.text),
    ),
  );
}

/** A wheel drawn from its choices and shares, in the mock-up's colours. */
export const WHEEL_COLOURS = ["#ff5fa8", "#6fd8ee", "#f2b84b", "#5fd38d", "#b98cff", "#ff8a5f", "#6b7bff", "#e05a6a", "#2aa7a1", "#d98a3a"];
export function wheel(choices: { share: number }[], size: number, on = true): HTMLDivElement {
  const total = choices.reduce((sum, choice) => sum + choice.share, 0) || 1;
  let at = 0;
  const stops = choices.map((choice, index) => {
    const from = (at / total) * 100;
    at += choice.share;
    return `${WHEEL_COLOURS[index % WHEEL_COLOURS.length]} ${from.toFixed(2)}% ${((at / total) * 100).toFixed(2)}%`;
  });
  return h("div", {
    class: `wheel${on ? "" : " off"}`,
    style: { width: `${size}px`, height: `${size}px`, background: stops.length > 0 ? `conic-gradient(${stops.join(", ")})` : null },
    attrs: { "aria-hidden": "true" },
  });
}

/** The channel's avatar: its letter in a colour of its own. */
export const channelAvatar = (login: string, size = ""): HTMLDivElement => avatar(initial(login), avatarColour(login), size);

/** A sheet's title row and its Cancel, the same everywhere. */
export const cancel = (ctl: Ctl, words = "Cancel"): HTMLButtonElement => button("ghost", words, () => ctl.closeSheet());

/** A channel's name, with its Twitch login beside it: the name is whatever its streamer sent, the login can't be. */
export const channelName = (channel: { login: string; name: string }): Child[] => [h("b", null, channel.name), h("span", "small muted", ` @${channel.login}`)];

/** MV-17's rows: each channel, its line, and what waits there. */
export function channelRows(ctl: Ctl, onPick: (login: string) => void): HTMLElement[] {
  const m = ctl.m;
  return m.channels.map((channel) =>
    h(
      "button",
      { class: `chanrow${channel.login === m.channel ? " on" : ""}`, attrs: { type: "button" }, on: { click: () => onPick(channel.login) } },
      channelAvatar(channel.login),
      h("div", "grow", channelName(channel), h("div", "small muted", channel.live ? [h("span", "dot live"), " "] : null, channelLine(channel))),
      channel.held > 0 ? h("span", "chip warn", `${channel.held} waiting`) : null,
    ),
  );
}

/** Under This device: what the short id is for (15-mod-view-security.md). */
export const DEVICE_CHECK_NOTE = "The streamer sees this id beside your name in ShowSteward. If theirs doesn't show it, tell them before you carry on.";

/** "This device: K7QM-2XRA-9F3T", with what it is for. Nothing until the id is worked out. */
export function deviceLine(check: string | null): Child {
  if (check === null) return null;
  return h("div", { class: "small muted", attrs: { "data-testid": "device-check" } }, h("b", null, `This device: ${check}`), h("div", null, DEVICE_CHECK_NOTE));
}
