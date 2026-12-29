/**
 * Draws the whole page from the model, each time something changes. What a person is doing survives a redraw:
 * the focused field (by its key) with its caret, the focused button (by what it says), what was typed (drafts), and each
 * scrolled list's place, with chat kept at its newest line while it was there.
 */
import { AREA_INFO, moreFor, navFor, phoneTabs, tabOf, type Area, type OfflineArea } from "./areas.js";
import { append, avatar, button, h, icon, type Child } from "./dom.js";
import { panicButton } from "./panic.js";
import { bannersFor, cancel, channelAvatar, channelRows, DEVICE_CHECK_NOTE, deviceLine, liveChip } from "./parts.js";
import type { Screen } from "./screen.js";
import { activityScreen, deckScreen } from "./screens/activity.js";
import { chatPanel, chatScreen } from "./screens/chat.js";
import { filtersScreen } from "./screens/filters.js";
import { gamesScreen, pointsScreen, wheelsScreen } from "./screens/games.js";
import { giveawaysScreen, phaseChip } from "./screens/giveaways.js";
import { homeScreen } from "./screens/home.js";
import { liveScreen } from "./screens/live.js";
import { offlineAside, offlineHomeScreen, waitingScreen } from "./screens/offline.js";
import { quotesScreen } from "./screens/quotes.js";
import { rewardsScreen } from "./screens/rewards.js";
import { stageView } from "./screens/stages.js";
import { streamScreen } from "./screens/stream.js";
import { viewersScreen } from "./screens/viewers.js";
import type { App } from "./app.js";
import type { Ctl } from "./types.js";
import { avatarColour, initial, LEVEL_WORDS, liveFor, minutesSeconds, plural, youAre } from "./words.js";

const SCREENS: Readonly<Record<Area | OfflineArea, Screen>> = {
  home: homeScreen,
  chat: chatScreen,
  viewers: viewersScreen,
  quotes: quotesScreen,
  filters: filtersScreen,
  wheels: wheelsScreen,
  games: gamesScreen,
  giveaways: giveawaysScreen,
  points: pointsScreen,
  rewards: rewardsScreen,
  stream: streamScreen,
  live: liveScreen,
  activity: activityScreen,
  deck: deckScreen,
  waiting: waitingScreen,
};

/** The buttons on the page that say the same as this one, in order. A button has no key, so that is how it is known again. */
function alike(root: HTMLElement, button: HTMLElement): HTMLElement[] {
  const says = (each: HTMLElement): string => each.getAttribute("aria-label") ?? each.textContent;
  return [...root.querySelectorAll("button")].filter((each) => says(each) === says(button));
}

export function render(app: App): void {
  const root = document.getElementById("app");
  if (!root) return;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const focusKey = active?.dataset.key;
  const focusButton =
    !focusKey && active instanceof HTMLButtonElement && root.contains(active) ? { button: active, place: alike(root, active).indexOf(active) } : null;
  const caret = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? { start: active.selectionStart, end: active.selectionEnd } : null;
  const scrolls = new Map<string, { top: number; bottom: boolean }>();
  for (const element of root.querySelectorAll<HTMLElement>("[data-scroll]")) {
    scrolls.set(element.dataset.scroll!, { top: element.scrollTop, bottom: element.scrollHeight - element.scrollTop - element.clientHeight < 40 });
  }

  root.replaceChildren();
  append(root, [draw(app)]);
  document.title = app.m.channel === null ? "Mod view · ShowSteward" : `Mod view for ${app.m.channel} · ShowSteward`;

  for (const element of root.querySelectorAll<HTMLElement>("[data-scroll]")) {
    const was = scrolls.get(element.dataset.scroll!);
    if (element.dataset.stick === "bottom" && (was === undefined || was.bottom)) element.scrollTop = element.scrollHeight;
    else if (was !== undefined) element.scrollTop = was.top;
  }
  // Without this, somebody who uses the keyboard would be sent back to the top of the page by each change on it.
  if (focusButton) alike(root, focusButton.button)[focusButton.place]?.focus({ preventScroll: true });
  if (focusKey) {
    const again = root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`);
    if (again) {
      again.focus({ preventScroll: true });
      if (caret && (again instanceof HTMLInputElement || again instanceof HTMLTextAreaElement) && caret.start !== null) {
        try {
          again.setSelectionRange(caret.start, caret.end ?? caret.start);
        } catch {
          // Some input types have no caret.
        }
      }
    }
  }
  tick(app);
}

/** Every running clock on the page ("LIVE 1:42"), kept going without a redraw. */
export function tick(app: App): void {
  const now = Date.now();
  for (const element of document.querySelectorAll<HTMLElement>("[data-since]")) {
    element.textContent = liveFor(Number(element.dataset.since), now, element.dataset.seconds === "1");
  }
  // MV-19: a giveaway's time left, its bar, and a winner's time to answer.
  for (const element of document.querySelectorAll<HTMLElement>("[data-until]")) {
    element.textContent = minutesSeconds(Math.max(0, (Number(element.dataset.until) - now) / 1000));
  }
  for (const element of document.querySelectorAll<HTMLElement>("[data-bar-until]")) {
    const from = Number(element.dataset.barFrom);
    const until = Number(element.dataset.barUntil);
    const gone = until > from ? Math.max(0, Math.min(1, (now - from) / (until - from))) : 1;
    element.style.setProperty("--v", `${Math.round(gone * 100)}%`);
  }
  for (const element of document.querySelectorAll<HTMLElement>("[data-ring-until]")) {
    const left = Math.max(0, Math.min(1, (Number(element.dataset.ringUntil) - now) / Number(element.dataset.ringTotal)));
    element.style.setProperty("--v", `${Math.round(left * 100)}%`);
  }
  app.m.now = now;
}

function draw(app: App): Child {
  const m = app.m;
  if (m.stage.kind !== "channel") return [stageView(app, m.phone), toast(app)];
  const offline = m.link.status === "offline";
  const screen = offline && m.area === "home" ? offlineHomeScreen : (SCREENS[m.area] ?? homeScreen);
  return m.phone ? phoneShell(app, screen, offline) : wideShell(app, screen, offline);
}

/** Banners over a screen with no padding (chat, Activity on a phone). */
function flushBanners(ctl: Ctl): Child {
  const shown = bannersFor(ctl, ctl.m.area);
  return shown.length === 0 ? null : h("div", "col flush-banners", shown);
}

function toast(ctl: Ctl): Child {
  return ctl.m.toast === null
    ? null
    : h("div", { class: "toast", attrs: { role: "status", "aria-live": "polite" } }, icon("check"), h("span", null, ctl.m.toast));
}

function sheet(ctl: Ctl): Child {
  const open = ctl.m.sheet;
  if (open === null) return null;
  return h(
    "div",
    {
      class: "sheet-wrap",
      on: {
        click: (event) => {
          if (event.target === event.currentTarget) ctl.closeSheet();
        },
        keydown: (event) => {
          if (event.key === "Escape") ctl.closeSheet();
        },
      },
    },
    h("div", { class: "sheet", attrs: { role: "dialog", "aria-modal": "true" } }, open.draw()),
  );
}

/** MV-18: the window's top line, in the channel's colour, so it can't be taken for the streamer's own. */
function windowBanner(ctl: Ctl): Child {
  const m = ctl.m;
  if (!m.inWindow || m.channel === null) return null;
  const colour = avatarColour(m.channel);
  const banner = h(
    "div",
    { class: "mv18" },
    avatar(initial(m.channel), colour, "sm"),
    h(
      "div",
      "grow",
      h("b", null, `${m.channel}'s channel`),
      h("span", null, m.level === null ? "Your mod view for their channel." : `You're ${m.level === "helper" ? "a Helper" : LEVEL_WORDS[m.level]} here.`),
    ),
  );
  banner.style.setProperty("background", `color-mix(in srgb, ${colour} 18%, transparent)`);
  banner.style.setProperty("border-bottom-color", `color-mix(in srgb, ${colour} 50%, transparent)`);
  return banner;
}

// ---------------------------------------------------------------- the phone

function phoneShell(app: App, screen: Screen, offline: boolean): Child {
  const m = app.m;
  const top = screen.top(app);
  const flush = screen.flush?.(app) ?? false;
  const showPanic = !offline && m.area === "live" && m.ticks.has("live.panic") && m.views.live !== undefined;
  return h(
    "div",
    "app",
    windowBanner(app),
    top === null ? channelTop(app, offline) : areaTop(app, top, offline),
    h(
      "main",
      { class: `mbody${flush ? " flush" : ""}`, attrs: { "data-scroll": `main.${m.area}` } },
      flush ? flushBanners(app) : bannersFor(app, m.area),
      screen.body(app),
    ),
    screen.foot?.(app) ?? null,
    showPanic ? h("div", "pkey-wrap", panicButton(app, app.holding, hint, false)) : null,
    offline ? offlineTabs(app) : tabs(app),
    sheet(app),
    toast(app),
  );
  function hint(on: boolean): void {
    const element = document.getElementById("panic-hint");
    if (element) element.hidden = !on;
  }
}

function statusLine(ctl: Ctl, offline: boolean): Child {
  const m = ctl.m;
  const level = m.level === null ? "" : ` · ${youAre(m.level)}`;
  if (offline) return [h("span", "dot"), ` ShowSteward is closed${level}`];
  if (m.link.status === "lost") return [h("span", "dot warn"), " Lost touch with ShowSteward"];
  return [h("span", "dot good"), ` ShowSteward on${level}`];
}

/** MV-03's top: the channel (it switches, MV-17), whether ShowSteward is on, LIVE, and your account. */
function channelTop(ctl: Ctl, offline: boolean): Child {
  const m = ctl.m;
  const channel = m.channel ?? "";
  const live = m.welcome?.channel.live ?? null;
  return h(
    "header",
    "mtop",
    channelAvatar(channel),
    h(
      "button",
      { class: "who", attrs: { type: "button", "aria-label": "Switch channel" }, on: { click: () => switcher(ctl) } },
      h("b", null, channel, " ", icon("down", "sm dim")),
      h("span", null, statusLine(ctl, offline)),
    ),
    offline ? h("span", "chip", "Offline") : live ? liveChip(live.since) : null,
    m.inWindow || m.user === null
      ? null
      : button("ghost icon sm", avatar(initial(m.user.name), avatarColour(m.user.login), "sm"), () => account(ctl), {
          attrs: { "aria-label": "Your account" },
        }),
  );
}

function areaTop(ctl: Ctl, top: NonNullable<ReturnType<Screen["top"]>>, offline: boolean): Child {
  const m = ctl.m;
  const live = m.welcome?.channel.live ?? null;
  return h(
    "header",
    "mtop",
    top.back ? button("ghost icon sm", icon("left"), top.back, { attrs: { "aria-label": "Back" } }) : channelAvatar(m.channel ?? ""),
    h("div", "who", h("b", null, top.title), h("span", null, top.sub)),
    top.extra ?? null,
    top.live === false ? null : offline ? h("span", "chip", "Offline") : live ? liveChip(null) : null,
  );
}

function tabs(ctl: Ctl): Child {
  const m = ctl.m;
  const lit = tabOf(m.area as Area);
  const waiting = m.views.rewards?.waiting.length ?? 0;
  const words = { home: "Home", chat: "Chat", viewers: "Viewers", live: "Live", more: "More" } as const;
  const icons = { home: "home", chat: "chat", viewers: "users", live: "sliders", more: "grid" } as const;
  return h(
    "nav",
    { class: "mtabs", attrs: { "aria-label": "Areas" } },
    phoneTabs(m.ticks).map((tab) =>
      h(
        "button",
        {
          class: tab === lit ? "on" : "",
          attrs: { type: "button", "aria-current": tab === lit ? "page" : null },
          on: { click: () => (tab === "more" ? more(ctl) : ctl.go(tab)) },
        },
        icon(icons[tab]),
        words[tab],
        tab === "more" && waiting > 0 ? h("span", "pipn", String(waiting)) : null,
      ),
    ),
  );
}

/** MV-03's third phone: More, the rest of what this mod may use. */
function more(ctl: Ctl): void {
  ctl.openSheet("more", () => {
    const m = ctl.m;
    const waiting = m.views.rewards?.waiting.length ?? 0;
    return [
      h("b", { style: { "font-size": "15px" } }, `More for ${m.channel ?? ""}`),
      moreFor(m.ticks).map((entry) =>
        h(
          "button",
          { class: "opt", attrs: { type: "button" }, on: { click: () => ctl.go(entry.area) } },
          icon(entry.icon),
          ` ${entry.label}`,
          entry.area === "rewards" && waiting > 0 ? h("span", { class: "chip accent", style: { "margin-left": "auto" } }, String(waiting)) : null,
          entry.area === "giveaways" && m.views.home?.giveaway
            ? h("span", { style: { "margin-left": "auto" } }, phaseChip(m.views.home.giveaway, { dot: false }))
            : null,
        ),
      ),
      m.inWindow
        ? null
        : h(
            "button",
            { class: "opt", attrs: { type: "button" }, on: { click: () => switcher(ctl) } },
            icon("repeat"),
            " Switch channel",
            h("span", { class: "small dim", style: { "margin-left": "auto" } }, plural(m.channels.length, "channel", "channels")),
          ),
    ];
  });
}

function offlineTabs(ctl: Ctl): Child {
  const m = ctl.m;
  const copy = m.offline.copy;
  const gamesArea: OfflineArea | null = copy?.wheels ? "wheels" : copy?.games ? "games" : copy?.points ? "points" : null;
  const tabsShown: { area: OfflineArea; label: string; icon: string; lit: boolean }[] = [{ area: "home", label: "Home", icon: "home", lit: m.area === "home" }];
  if (gamesArea) tabsShown.push({ area: gamesArea, label: "Games", icon: "dice", lit: m.area === "wheels" || m.area === "games" || m.area === "points" });
  if (copy?.giveaways) tabsShown.push({ area: "giveaways", label: "Giveaways", icon: "gift", lit: m.area === "giveaways" });
  if (copy?.rewards) tabsShown.push({ area: "rewards", label: "Rewards", icon: "award", lit: m.area === "rewards" });
  tabsShown.push({ area: "waiting", label: "Waiting", icon: "clock", lit: m.area === "waiting" });
  return h(
    "nav",
    { class: "mtabs", attrs: { "aria-label": "Areas" } },
    tabsShown.map((tab) =>
      h(
        "button",
        { class: tab.lit ? "on" : "", attrs: { type: "button", "aria-current": tab.lit ? "page" : null }, on: { click: () => ctl.go(tab.area) } },
        icon(tab.icon),
        tab.label,
        tab.area === "waiting" && m.offline.held.length > 0 ? h("span", "pipn", String(m.offline.held.length)) : null,
      ),
    ),
  );
}

// ---------------------------------------------------------------- the computer

function wideShell(app: App, screen: Screen, offline: boolean): Child {
  const m = app.m;
  const withChat = !offline && m.wide && m.area !== "chat" && m.ticks.has("chat.watch");
  const withWaiting = offline && m.wide && m.area !== "waiting";
  const main = h(
    "main",
    { class: `mmain${screen.flushWide ? " flush" : ""}`, attrs: { "data-scroll": `main.${m.area}` } },
    screen.flushWide ? null : bannersFor(app, m.area),
    screen.body(app),
  );
  return h(
    "div",
    "app wide-app",
    windowBanner(app),
    h(
      "div",
      { class: `mv${withChat || withWaiting ? "" : " nochat"}` },
      offline ? offlineNav(app) : nav(app),
      main,
      withChat ? chatPanel(app) : withWaiting ? offlineAside(app) : null,
      m.menu ? channelMenu(app) : null,
    ),
    sheet(app),
    toast(app),
  );
}

function chanButton(ctl: Ctl, offline: boolean): Child {
  const m = ctl.m;
  const live = m.welcome?.channel.live ?? null;
  const line: Child = offline
    ? [h("span", "dot"), " ShowSteward is closed"]
    : [
        live ? [h("span", "dot live"), " Live ", h("span", { attrs: { "data-since": live.since, "data-seconds": "1" } }, "")] : "Offline",
        " · ",
        m.link.status === "lost" ? "Lost touch" : "ShowSteward on",
      ];
  const inner: Child = [channelAvatar(m.channel ?? ""), h("div", "t", h("b", null, m.channel ?? ""), h("span", null, line))];
  if (m.inWindow || offline) return h("div", "chan", inner);
  return h(
    "button",
    { class: "chan", attrs: { type: "button", title: "Switch channel", "aria-expanded": m.menu ? "true" : "false" }, on: { click: () => switcher(ctl) } },
    inner,
    icon("down", "sm dim"),
  );
}

function meRow(ctl: Ctl, where: string): Child {
  const m = ctl.m;
  if (m.user === null) return null;
  return h(
    "div",
    "me",
    avatar(initial(m.user.name), avatarColour(m.user.login), "sm"),
    h(
      "div",
      { class: "grow", style: { "min-width": "0" } },
      h("b", null, m.user.name),
      h("div", "small dim", m.level === null ? "" : `${LEVEL_WORDS[m.level]}${where}`),
      m.deviceCheck === null ? null : h("div", { class: "small dim", attrs: { title: DEVICE_CHECK_NOTE } }, `This device: ${m.deviceCheck}`),
    ),
    m.inWindow ? null : button("ghost icon sm", icon("power", "sm"), () => void ctl.signOut(), { attrs: { title: "Sign out", "aria-label": "Sign out" } }),
  );
}

function navLink(ctl: Ctl, area: Area | OfflineArea, words: string, iconName: string, chip: Child): HTMLAnchorElement {
  const m = ctl.m;
  return h(
    "a",
    {
      class: m.area === area ? "on" : "",
      attrs: { href: `/mods/${m.channel ?? ""}${area === "home" ? "" : `/${area}`}`, "aria-current": m.area === area ? "page" : null },
      on: {
        click: (event) => {
          event.preventDefault();
          ctl.go(area);
        },
      },
    },
    icon(iconName),
    ` ${words}`,
    chip,
  );
}

function nav(app: App): Child {
  const m = app.m;
  const waiting = m.views.rewards?.waiting.length ?? 0;
  const giveaway = m.views.home?.giveaway ?? null;
  const chipFor = (area: Area): Child =>
    area === "rewards" && waiting > 0
      ? h("span", "chip accent", String(waiting))
      : area === "giveaways" && giveaway !== null
        ? phaseChip(giveaway, { dot: false })
        : null;
  return h(
    "nav",
    { class: "mnav", attrs: { "aria-label": "Areas" } },
    chanButton(app, false),
    navFor(m.ticks).map((group) => [
      group.heading === null ? null : h("h4", null, group.heading),
      group.areas.map((area) => navLink(app, area, AREA_INFO[area].label, AREA_INFO[area].icon, chipFor(area))),
    ]),
    m.ticks.has("live.panic") && m.views.live !== undefined ? panicButton(app, app.holding, () => undefined, true) : null,
    meRow(app, " here"),
  );
}

function offlineNav(ctl: Ctl): Child {
  const m = ctl.m;
  const copy = m.offline.copy;
  return h(
    "nav",
    { class: "mnav", attrs: { "aria-label": "Areas" } },
    chanButton(ctl, true),
    navLink(ctl, "home", "Home", "home", null),
    copy?.wheels ? navLink(ctl, "wheels", "Wheels", "repeat", null) : null,
    copy?.games ? navLink(ctl, "games", "Games", "dice", null) : null,
    copy?.points ? navLink(ctl, "points", "Points", "coin", null) : null,
    copy?.giveaways ? navLink(ctl, "giveaways", "Giveaways", "gift", null) : null,
    copy?.rewards ? navLink(ctl, "rewards", "Channel rewards", "award", null) : null,
    navLink(ctl, "waiting", "Waiting", "clock", m.offline.held.length > 0 ? h("span", "chip warn", String(m.offline.held.length)) : null),
    meRow(ctl, ""),
  );
}

// ---------------------------------------------------------------- switching channel (MV-17) and your account

function switcher(ctl: Ctl): void {
  const m = ctl.m;
  if (m.inWindow) return;
  const pick = (login: string): void => (login === m.channel ? ctl.closeSheet() : ctl.openChannel(login));
  if (!m.phone) {
    m.menu = !m.menu;
    ctl.redraw();
    return;
  }
  ctl.openSheet("switch", () => [
    h("b", { style: { "font-size": "15px" } }, "Switch channel"),
    h("section", "panel", h("div", "panel-body flush", channelRows(ctl, pick))),
    button("ghost", "All your channels", () => ctl.openChannel(null)),
  ]);
}

function channelMenu(ctl: Ctl): Child {
  const m = ctl.m;
  return h(
    "div",
    { class: "chanmenu", attrs: { role: "menu" }, on: { keydown: (event) => event.key === "Escape" && ((m.menu = false), ctl.redraw()) } },
    h("div", { class: "small muted", style: { padding: "6px 8px" } }, "Switch channel"),
    channelRows(ctl, (login) => (login === m.channel ? ((m.menu = false), ctl.redraw()) : ctl.openChannel(login))),
    h("div", { class: "divider", style: { margin: "4px 0" } }),
    button("ghost sm", "All your channels", () => ctl.openChannel(null), { style: { width: "100%" } }),
  );
}

function account(ctl: Ctl): void {
  const m = ctl.m;
  ctl.openSheet("account", () => [
    h(
      "div",
      "row",
      m.user ? avatar(initial(m.user.name), avatarColour(m.user.login)) : null,
      h("div", "grow", h("b", null, m.user?.name ?? ""), h("div", "small muted", "Signed in with Twitch")),
    ),
    deviceLine(m.deviceCheck),
    button("", "All your channels", () => ctl.openChannel(null)),
    button("ghost", "Use a different Twitch account", () => {
      void ctl.signOut().then(() => ctl.signIn(true));
    }),
    button("ghost", "Sign out", () => void ctl.signOut()),
    cancel(ctl, "Close"),
  ]);
}
