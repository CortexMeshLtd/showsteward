/**
 * Which areas a mod sees, from their ticks (MV-03: "an area they haven't been given isn't shown at all"), and where
 * each sits: the computer's grouped list, the phone's tabs and its More sheet. Nothing here knows the DOM.
 */
import { MOD_VIEW_TICKS, type ModTick, type ModView } from "@showsteward/protocol/modview";

export type Area = ModView;
/** MV-09's own list while ShowSteward is closed. */
export type OfflineArea = "home" | "wheels" | "games" | "points" | "giveaways" | "rewards" | "waiting";

export interface AreaInfo {
  /** The computer's list (MV-03-c). */
  label: string;
  /** The phone's More sheet (MV-03-p3), where it differs. */
  more: string;
  icon: string;
  /** In the address: /mods/<channel>/<path>. */
  path: string;
}

export const AREA_INFO: Readonly<Record<Area, AreaInfo>> = {
  home: { label: "Home", more: "Home", icon: "home", path: "" },
  activity: { label: "Activity", more: "Activity", icon: "history", path: "activity" },
  chat: { label: "Chat", more: "Chat", icon: "chat", path: "chat" },
  viewers: { label: "Viewers", more: "Viewers", icon: "users", path: "viewers" },
  quotes: { label: "Quotes", more: "Quote book", icon: "quote", path: "quotes" },
  filters: { label: "Blocked words", more: "Blocked words and filters", icon: "filter", path: "filters" },
  wheels: { label: "Wheels", more: "Wheels, games and points", icon: "repeat", path: "wheels" },
  games: { label: "Games", more: "Wheels, games and points", icon: "dice", path: "games" },
  points: { label: "Points", more: "Wheels, games and points", icon: "coin", path: "points" },
  giveaways: { label: "Giveaways", more: "Giveaways", icon: "gift", path: "giveaways" },
  rewards: { label: "Channel rewards", more: "Channel rewards", icon: "award", path: "rewards" },
  stream: { label: "Title, polls and raids", more: "Title, polls, clips and raids", icon: "tv", path: "stream" },
  live: { label: "Live controls", more: "Live controls", icon: "sliders", path: "live" },
  deck: { label: "Deck buttons", more: "Deck buttons", icon: "grid", path: "deck" },
};

const ALL_AREAS = Object.keys(AREA_INFO) as Area[];

/**
 * Whether a mod with these ticks has this area: Home always, the rest by MOD_VIEW_TICKS. Anything else (MV-09's
 * "waiting", which is only there while ShowSteward is closed) is not a live area.
 */
export function hasArea(ticks: ReadonlySet<ModTick>, area: string): boolean {
  if (!Object.hasOwn(MOD_VIEW_TICKS, area)) return false;
  const needs = MOD_VIEW_TICKS[area as Area];
  return needs.length === 0 || needs.some((tick) => ticks.has(tick));
}

export const areasFor = (ticks: ReadonlySet<ModTick>): Area[] => ALL_AREAS.filter((area) => hasArea(ticks, area));

/** The area named in an address; null for one that isn't an area. */
export function areaOfPath(path: string | null): Area | null {
  if (path === null || path === "" || path === "home") return "home";
  return ALL_AREAS.find((area) => AREA_INFO[area].path === path) ?? null;
}

/** The computer's list at the left (MV-03-c), grouped; a group with nothing given isn't shown. */
export interface NavGroup {
  heading: string | null;
  areas: Area[];
}
const NAV: readonly NavGroup[] = [
  { heading: null, areas: ["home", "activity"] },
  { heading: "Chat and viewers", areas: ["chat", "viewers", "quotes", "filters"] },
  { heading: "Games and rewards", areas: ["wheels", "games", "giveaways", "points", "rewards"] },
  { heading: "The stream", areas: ["stream", "live", "deck"] },
];
export function navFor(ticks: ReadonlySet<ModTick>): NavGroup[] {
  return NAV.map((group) => ({ heading: group.heading, areas: group.areas.filter((area) => hasArea(ticks, area)) })).filter((group) => group.areas.length > 0);
}

/** The phone's tabs (MV-03): Home, Chat, Viewers, Live and More, each only if given; More when anything is left for it. */
export type PhoneTab = "home" | "chat" | "viewers" | "live" | "more";
export function phoneTabs(ticks: ReadonlySet<ModTick>): PhoneTab[] {
  const tabs: PhoneTab[] = (["home", "chat", "viewers", "live"] as const).filter((area) => hasArea(ticks, area));
  if (moreFor(ticks).length > 0) tabs.push("more");
  return tabs;
}

/** The phone's More sheet (MV-03-p3), in its order; wheels, games and points are one entry. */
export interface MoreEntry {
  area: Area;
  label: string;
  icon: string;
}
export function moreFor(ticks: ReadonlySet<ModTick>): MoreEntry[] {
  const entries: MoreEntry[] = [];
  const games = (["wheels", "games", "points"] as const).filter((area) => hasArea(ticks, area));
  if (games.length > 0) entries.push({ area: games[0]!, label: "Wheels, games and points", icon: "dice" });
  for (const area of ["giveaways", "rewards", "stream", "quotes", "filters", "activity", "deck"] as const) {
    if (hasArea(ticks, area)) entries.push({ area, label: AREA_INFO[area].more, icon: AREA_INFO[area].icon });
  }
  return entries;
}

/** Which phone tab is lit for an area. */
export const tabOf = (area: Area): PhoneTab => (area === "home" || area === "chat" || area === "viewers" || area === "live" ? area : "more");

/** The phone's segments at the top of Wheels, Games and Points (MV-05, MV-06): only those given. */
export const gameSegments = (ticks: ReadonlySet<ModTick>): Area[] => (["wheels", "games", "points"] as const).filter((area) => hasArea(ticks, area));

/**
 * The views to watch (the "watch" frame) while an area is on screen: Home's for the switcher's counts and the home
 * screen, the area's own, chat beside it on a wide computer, and live when the panic button is shown (its state is
 * on every page). Only views the mod has; the Core sends nothing else anyway.
 */
export function viewsToWatch(area: Area, ticks: ReadonlySet<ModTick>, chatBeside: boolean): ModView[] {
  const wanted = new Set<ModView>(["home", area]);
  if (chatBeside) wanted.add("chat");
  if (ticks.has("live.panic")) wanted.add("live");
  if (hasArea(ticks, "rewards")) wanted.add("rewards");
  // A computer's Activity has the deck buttons beside it (MV-16-c).
  if (area === "activity") wanted.add("deck");
  return [...wanted].filter((view) => hasArea(ticks, view));
}

/** MV-09: what can be prepared from the copy, by the copy's parts and the ticks it carries. */
export interface CopyParts {
  wheels: boolean;
  games: boolean;
  points: boolean;
  giveaways: boolean;
  rewards: boolean;
}
export function offlineAreas(parts: CopyParts): OfflineArea[] {
  const areas: OfflineArea[] = ["home"];
  if (parts.wheels) areas.push("wheels");
  if (parts.games) areas.push("games");
  if (parts.points) areas.push("points");
  if (parts.giveaways) areas.push("giveaways");
  if (parts.rewards) areas.push("rewards");
  areas.push("waiting");
  return areas;
}
