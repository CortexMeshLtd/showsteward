/**
 * What the theme editor lists (S-O75): every kind of widget that can have HTML, the widgets on the streamer's layouts and
 * their alerts, each with what it is called and what in the theme styles it. Pure, but for the one that reads the layouts.
 */
import {
  isLookWidgetType,
  LOOK_TYPES,
  lookNamedAt,
  lookPlaceKey,
  lookPlaceType,
  type AlertLookState,
  type LookPlace,
  type LookType,
  type LookWidgetType,
  type OwnTheme,
  type OwnThemePart,
  type PlayerWidget,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { LOOK_KIND_WORDS, type EditorAt } from "./look-routes.js";
import { widgetNames } from "./overlays-format.js";

export const KIND_ICONS: Readonly<Record<LookType, IconName>> = {
  alert: "bell",
  "sound-alert": "volume",
  chat: "chat",
  "now-playing": "music",
  goal: "flag",
  "latest-follower": "heart",
  countdown: "clock",
  "latest-donation": "dollar",
  counter: "hash",
  "event-list": "list",
  leaderboard: "award",
  "stream-tops": "star",
  "next-stream": "calendar",
  "text-label": "type",
  poll: "sliders",
  prediction: "sparkle",
  "hype-train": "zap",
  "chat-highlight": "quote",
  "giveaway-card": "gift",
  "heist-card": "coin",
  "end-credits": "film",
};

/** The part of a theme that styles a kind of widget, its own HTML too. */
export const themePart = (type: LookType): OwnThemePart =>
  type === "alert" || type === "sound-alert" ? "alerts" : type === "chat" || type === "now-playing" ? type : "widgets";
/** Those listed under "Parts": the three with a part to themselves, and the small alert of a sound under the alerts whose part it has. */
const PART_TYPES = ["alert", "sound-alert", "chat", "now-playing"] as const satisfies readonly LookType[];
export const isPartType = (type: LookType): boolean => themePart(type) !== "widgets";

export const typePlace = (type: LookType): LookPlace => ({ kind: "type", type });

/** What a place without HTML of its own has: the nearest of these that has some, or the built-in one. */
export function placesAbove(place: LookPlace): LookPlace[] {
  if (place.kind === "type") return [];
  if (place.kind === "widget") return [typePlace(place.type)];
  return [...(place.variation === null ? [] : [{ ...place, variation: null }]), typePlace("alert")];
}

// ---------------------------------------------------------------- the widgets and alerts there are

export type PlacedWidget = Pick<PlayerWidget, "id" | "type" | "width" | "height" | "props"> & {
  readonly type: LookWidgetType;
  readonly layout: string;
  /** "Goal: Nether fund", and "Goal: Nether fund in Gameplay" when there is more than one layout. */
  readonly name: string;
};

/** Every widget that can have HTML, in every layout, once each. */
export async function placedWidgets(bridge: Pick<ShowStewardBridge, "request">): Promise<PlacedWidget[]> {
  const { layouts } = await bridge.request("overlayLayouts.get", {});
  const each = await Promise.all(
    layouts.map(async ({ id: layout, name }) => {
      const { widgets } = await bridge.request("overlayWidgets.list", { layout });
      const names = widgetNames(widgets);
      return widgets.flatMap((w): PlacedWidget[] =>
        isLookWidgetType(w.type)
          ? [
              {
                id: w.id,
                type: w.type,
                width: w.width,
                height: w.height,
                props: w.props,
                layout,
                name: `${names.get(w.id)!}${layouts.length > 1 ? ` in ${name}` : ""}`,
              },
            ]
          : [],
      );
    }),
  );
  const seen = new Set<string>();
  return each.flat().filter((w) => !seen.has(w.id) && seen.add(w.id));
}

/** One widget, one alert or one variation, as the list and "Give one its own HTML" have it. */
export interface OnePlace {
  readonly place: LookPlace;
  /** "Nether fund", "Cheer", "Cheer, 1,000 or more". */
  readonly name: string;
}

/** "Nether fund" for "Goal: Nether fund": the kind is written over it already. */
const short = (name: string): string => /^[^:]{1,24}: (.+)$/.exec(name)?.[1] ?? name;

/** The widgets of a kind, or the alerts and their variations that have a card. */
export function onesOf(type: LookType, widgets: readonly PlacedWidget[], alerts: Pick<AlertLookState, "alerts"> | null): OnePlace[] {
  if (isLookWidgetType(type))
    return widgets.filter((w) => w.type === type).map((w) => ({ place: { kind: "widget", type, widget: w.id }, name: short(w.name) }));
  // Every sound has the same.
  if (type !== "alert") return [];
  return (alerts?.alerts ?? []).flatMap((a) => [
    ...(a.hasCard ? [{ place: { kind: "alert" as const, alert: a.id, variation: null }, name: a.label }] : []),
    ...a.variations
      .filter((v) => v.hasCard)
      .map((v) => ({ place: { kind: "alert" as const, alert: a.id, variation: v.number }, name: `${a.label}, ${v.words}` })),
  ]);
}

/** What a place is called on its own: "Nether fund". One whose widget or alert has gone says so. */
export function oneName(place: LookPlace, widgets: readonly PlacedWidget[], alerts: Pick<AlertLookState, "alerts"> | null): string {
  const type = lookPlaceType(place);
  if (place.kind === "type") return LOOK_KIND_WORDS[type].one;
  // One whose animation has no card now still has its name.
  const all =
    place.kind === "alert"
      ? { alerts: (alerts?.alerts ?? []).map((a) => ({ ...a, hasCard: true, variations: a.variations.map((v) => ({ ...v, hasCard: true })) })) }
      : alerts;
  return (
    onesOf(type, widgets, all).find((o) => lookPlaceKey(o.place) === lookPlaceKey(place))?.name ?? (type === "alert" ? "A deleted alert" : "A deleted widget")
  );
}

/** "Goal bar", "Goal bar: Nether fund". One with no name of its own is called by its kind already. */
export function placeName(place: LookPlace, one: string): string {
  const kind = LOOK_KIND_WORDS[lookPlaceType(place)].one;
  return place.kind === "type" || one.startsWith(kind) ? one : `${kind}: ${one}`;
}

/** What Undo says it undid: "the HTML of goal bars", "the HTML of Nether fund". */
export const htmlStep = (place: LookPlace, one: string): string =>
  place.kind === "type" ? `the HTML of ${LOOK_KIND_WORDS[place.type].many}` : `the HTML of ${one}`;

// ---------------------------------------------------------------- the list

export interface NavItem {
  readonly at: EditorAt;
  readonly icon: IconName;
  readonly label: string;
  /** The widgets and alerts of this kind to list under it. */
  readonly ones: readonly OnePlace[];
}
export interface NavGroup {
  readonly heading: string;
  readonly items: readonly NavItem[];
}

/** `shown`: the places with HTML of their own, and the one that is open. */
export function navGroups(widgets: readonly PlacedWidget[], alerts: Pick<AlertLookState, "alerts"> | null, shown: readonly LookPlace[]): NavGroup[] {
  const item = (type: LookType): NavItem => ({
    at: typePlace(type),
    icon: KIND_ICONS[type],
    label: LOOK_KIND_WORDS[type].one,
    ones: shown.filter((p) => p.kind !== "type" && lookPlaceType(p) === type).map((place) => ({ place, name: oneName(place, widgets, alerts) })),
  });
  const kinds = LOOK_TYPES.filter((type) => !(PART_TYPES as readonly LookType[]).includes(type));
  // In the order they are on the layouts.
  const on = [...new Set<LookType>(widgets.map((w) => w.type))].filter((type) => kinds.includes(type));
  return [
    { heading: "Parts", items: [...PART_TYPES.map(item), { at: "tags" as const, icon: "tag" as const, label: "Name tags", ones: [] }] },
    { heading: "Widgets on your overlay", items: on.map(item) },
    { heading: "Other widgets", items: kinds.filter((type) => !on.includes(type)).map(item) },
  ].filter((group) => group.items.length > 0);
}

/** How many widgets and alerts of a theme have HTML of their own: "1 widget with its own HTML". Null with none. */
export function htmlCount(theme: Pick<OwnTheme, "looks" | "ones">): string | null {
  const alerts = Object.keys(theme.ones?.alerts ?? {}).length + (lookNamedAt(theme, typePlace("alert")) ? 1 : 0);
  const sounds = lookNamedAt(theme, typePlace("sound-alert")) ? 1 : 0;
  const widgets = Object.keys(theme.looks ?? {}).filter(isLookWidgetType).length + Object.keys(theme.ones?.widgets ?? {}).length;
  const all = alerts + sounds + widgets;
  if (all === 0) return null;
  if (widgets === 0 && sounds === 0) return "Alerts with their own HTML";
  if (widgets === 0) return alerts === 0 ? "Sound alert with its own HTML" : "Alerts and the sound alert with their own HTML";
  return all === 1 ? "1 widget with its own HTML" : `${all} ${alerts + sounds > 0 ? "parts" : "widgets"} with their own HTML`;
}
