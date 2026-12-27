/** MV-03: the channel's home. Only what this mod has been given; "Waiting for you", the areas, who else is here, what you did. */
import { hasArea, AREA_INFO, type Area } from "../areas.js";
import { button, h, icon, type Child } from "../dom.js";
import { panel } from "../parts.js";
import type { Screen } from "../screen.js";
import type { Ctl } from "../types.js";
import { clock, DEVICE_WORDS, LEVEL_WORDS, num } from "../words.js";

interface Tile {
  area: Area;
  icon: string;
  title: string;
  line: string;
}

function summaryOf(ctl: Ctl, view: Area): string | null {
  return ctl.m.views.home?.summary.find((each) => each.view === view)?.line ?? null;
}

/** What a tile says when the Core sent no line for it. */
const FALLBACK: Partial<Record<Area, string>> = {
  chat: "Read and moderate chat",
  viewers: "Look anyone up, roles, notes",
  quotes: "The quote book",
  filters: "Held messages and blocked words",
  wheels: "Spin and change wheels",
  games: "Slots, heist and duel",
  giveaways: "Run and draw giveaways",
  points: "Give or take away points",
  rewards: "Redemptions and rewards",
  stream: "Title, polls, clips and raids",
  live: "Alerts, music and counters",
  activity: "What happened on stream",
  deck: "The streamer's shared buttons",
};

function tile(ctl: Ctl, area: Area, title: string, iconName: string, line?: string | null): Tile {
  return { area, icon: iconName, title, line: line ?? summaryOf(ctl, area) ?? FALLBACK[area] ?? "" };
}

/** The phone's six (MV-03-p1, p2): wheels, games, giveaways and points share one; a Helper's are named for what they can do. */
function phoneTiles(ctl: Ctl): Tile[] {
  const ticks = ctl.m.ticks;
  const tiles: Tile[] = [];
  if (hasArea(ticks, "chat")) tiles.push(tile(ctl, "chat", "Chat", "chat"));
  if (hasArea(ticks, "viewers")) tiles.push(tile(ctl, "viewers", "Viewers", "users"));
  const games = (["wheels", "games", "giveaways", "points"] as const).filter((area) => hasArea(ticks, area));
  if (games.length === 1)
    tiles.push(
      tile(
        ctl,
        games[0]!,
        AREA_INFO[games[0]!].label,
        AREA_INFO[games[0]!].icon,
        ticks.has("wheels.change") ? null : games[0] === "wheels" ? "Spin only" : null,
      ),
    );
  else if (games.length > 1)
    tiles.push(
      tile(ctl, games[0]!, games.includes("wheels") ? "Wheels and games" : "Games and points", "dice", games.includes("points") ? "Points too" : null),
    );
  if (hasArea(ticks, "rewards")) {
    const waiting = ctl.m.views.rewards?.waiting.length ?? 0;
    tiles.push(tile(ctl, "rewards", ticks.has("rewards.change") ? "Channel rewards" : "Redemptions", "award", waiting > 0 ? `${num(waiting)} waiting` : null));
  }
  if (hasArea(ticks, "stream")) tiles.push(tile(ctl, "stream", ticks.has("stream.info") || ticks.has("stream.polls") ? "The stream" : "Clips and raids", "tv"));
  if (hasArea(ticks, "live")) tiles.push(tile(ctl, "live", "Live controls", "sliders"));
  for (const area of ["quotes", "filters", "activity", "deck"] as const)
    if (tiles.length < 6 && hasArea(ticks, area)) tiles.push(tile(ctl, area, AREA_INFO[area].more, AREA_INFO[area].icon));
  return tiles;
}

/** The computer's (MV-03-c), in the mock-up's order. */
function wideTiles(ctl: Ctl): Tile[] {
  const order: Area[] = ["wheels", "games", "giveaways", "points", "rewards", "live", "chat", "viewers", "stream", "quotes", "filters", "deck"];
  const titles: Partial<Record<Area, string>> = { stream: "The stream", quotes: "Quote book" };
  return order.filter((area) => hasArea(ctl.m.ticks, area)).map((area) => tile(ctl, area, titles[area] ?? AREA_INFO[area].label, AREA_INFO[area].icon));
}

const tileView = (ctl: Ctl, each: Tile): HTMLElement =>
  h(
    "button",
    { class: "atile", attrs: { type: "button" }, on: { click: () => ctl.go(each.area) } },
    icon(each.icon),
    h("b", null, each.title),
    h("span", null, each.line),
  );

function waitingFor(ctl: Ctl, wide: boolean): Child {
  const waiting = (ctl.m.views.home?.waiting ?? []).filter((each) => hasArea(ctl.m.ticks, each.view));
  if (waiting.length === 0) return null;
  const glyph = (view: Area): SVGSVGElement => {
    const svg = icon(AREA_INFO[view].icon);
    svg.style.setProperty("color", "var(--accent)");
    return svg;
  };
  if (wide) {
    return waiting.map((each) =>
      h(
        "div",
        { class: "card row", style: { gap: "12px" } },
        glyph(each.view),
        h("div", "grow", h("b", null, each.title), h("div", "small muted", each.detail)),
        button("sm", "Open", () => ctl.go(each.view)),
      ),
    );
  }
  return h(
    "div",
    { class: "col", style: { gap: "8px" } },
    h("span", "label", "Waiting for you"),
    waiting.map((each) =>
      h(
        "button",
        { class: "item card waitcard", attrs: { type: "button" }, on: { click: () => ctl.go(each.view) } },
        glyph(each.view),
        h("div", "grow", h("b", null, each.title), h("div", "small muted", each.detail)),
        icon("right", "sm dim"),
      ),
    ),
  );
}

function modsHere(ctl: Ctl, wide: boolean): Child {
  const here = ctl.m.welcome?.here ?? [];
  if (here.length === 0) return null;
  if (wide) {
    return panel(
      "Mods here now",
      h(
        "div",
        "list",
        here.map((mod) =>
          h(
            "div",
            "item",
            h("span", "dot good"),
            h(
              "div",
              "grow",
              h("div", "t", mod.name),
              h("div", "s", mod.me ? `You · ${LEVEL_WORDS[mod.level]}` : `${LEVEL_WORDS[mod.level]} · ${DEVICE_WORDS[mod.device]}`),
            ),
          ),
        ),
      ),
      { flush: true },
    );
  }
  return h(
    "div",
    { class: "col", style: { gap: "2px" } },
    h("span", "label", "Mods here now"),
    here.map((mod) =>
      h(
        "div",
        "online",
        h("span", "dot good"),
        h("b", null, mod.name),
        h("span", "muted", mod.me ? "you" : `${LEVEL_WORDS[mod.level]} · ${DEVICE_WORDS[mod.device]}`),
      ),
    ),
  );
}

function today(ctl: Ctl, wide: boolean): Child {
  const done = ctl.m.views.home?.today ?? [];
  if (done.length === 0) return wide ? panel("What you did today", h("div", "empty", "Nothing yet today."), { flush: true }) : null;
  if (wide) {
    return panel(
      "What you did today",
      h(
        "div",
        "list",
        done.map((each) => h("div", "item", h("span", "dim num small", clock(each.at)), h("div", "grow", h("div", "t", each.words)))),
      ),
      { flush: true },
    );
  }
  return h(
    "div",
    { class: "col", style: { gap: "2px" } },
    h("span", "label", "What you did today"),
    done.map((each) =>
      h("div", "online", h("span", { class: "dim num", style: { width: "40px", flex: "none" } }, clock(each.at)), h("span", "grow", each.words)),
    ),
  );
}

function moreNote(ctl: Ctl): Child {
  if (ctl.m.level === "trusted") return null;
  return h("p", { class: "small dim", style: { margin: "0" } }, `Want to do more? ${ctl.m.channel ?? ""} chooses what each mod can use, in ShowSteward.`);
}

/** "comedymonkey is live with Minecraft, 128 watching." */
export function liveLine(ctl: Ctl, own: boolean): string {
  const channel = ctl.m.channel ?? "";
  const live = ctl.m.welcome?.channel.live ?? null;
  const start = own ? (live ? "Live" : "Offline just now") : live ? `${channel} is live` : `${channel} isn't live just now`;
  return live ? `${start} with ${live.category || "no category"}, ${num(live.viewers)} watching.` : `${start}.`;
}

export const homeScreen: Screen = {
  top: () => null,
  body(ctl) {
    if (ctl.m.phone) {
      return [
        waitingFor(ctl, false),
        h(
          "div",
          "tiles",
          phoneTiles(ctl).map((each) => tileView(ctl, each)),
        ),
        modsHere(ctl, false),
        today(ctl, false),
        moreNote(ctl),
      ];
    }
    const name = ctl.m.user?.name ?? "";
    const inWindow = ctl.m.inWindow;
    return [
      h(
        "div",
        null,
        h("h1", null, inWindow ? (ctl.m.channel ?? "") : `Hello, ${name}`),
        h("p", { class: "muted", style: { "margin-top": "4px" } }, `${liveLine(ctl, inWindow)} Everything you change shows in their Activity with your name.`),
      ),
      waitingFor(ctl, true),
      h(
        "div",
        "g3c",
        wideTiles(ctl).map((each) => tileView(ctl, each)),
      ),
      h("div", "g2c", modsHere(ctl, true), today(ctl, true)),
      moreNote(ctl),
    ];
  },
};
