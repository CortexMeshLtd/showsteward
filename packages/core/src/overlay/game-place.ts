/**
 * A game's layouts on their way out of the saved overlay and into another (decision 78), pure.
 *
 * Out: a widget's id becomes a number that means something only in the file, the same in every layout where it is the same
 * widget. In: every number gets a new id, but for what the streamer has already. A widget there is one of (chat, the alerts)
 * is theirs, so it goes on as the game is picked, and a goal bar of the same name that counts the same thing is that goal.
 */
import {
  gameFileSettings,
  isWidgetType,
  PLAYER_LIMITS,
  savedLayoutGroupSchema,
  showsTheSame,
  widgetTypeOf,
  type GameFileList,
  type GameFileWidget,
  type PlayerWidget,
  type SavedLayoutGroup,
} from "@showsteward/protocol";
import type { OverlaySettings, SavedLayout } from "./area.js";
import { isOwnGoal } from "./goal-counts.js";
import { defaultGroupOf, everyLayout } from "./groups.js";
import { fitWidgets } from "./layout-edit.js";
import { inStepWith, type ObsSceneRef } from "./layouts.js";

const nameOfGoal = (props: Readonly<Record<string, unknown>>): string => (typeof props.label === "string" && props.label.trim()) || "Goal";

// ---------------------------------------------------------------- out

export interface LayoutsOut {
  readonly layouts: GameFileList["layouts"];
  readonly defaultLayout: number;
  /** The pictures and counters in use, in the order the file numbers them. */
  readonly media: readonly string[];
  readonly counters: readonly string[];
  /** Each widget's number, by its id. */
  readonly numbers: ReadonlyMap<string, number>;
  /** How many goals with a target of their own. */
  readonly goals: number;
}

/** `has`: whether a picture or a counter is still there. A widget whose own has gone goes without one. */
export function layoutsOut(group: SavedLayoutGroup, has: { media(id: string): boolean; counter(id: string): boolean }): LayoutsOut {
  const media: string[] = [];
  const counters: string[] = [];
  const numbers = new Map<string, number>();
  const goals = new Set<string>();
  /** The place of an id in a list, counted from 1, put there the first time. */
  const placeIn = (list: string[], id: string): number => (list.includes(id) ? list.indexOf(id) : list.push(id) - 1) + 1;
  const out = (w: PlayerWidget): GameFileWidget[] => {
    // One of another ShowSteward's: this one can't say what is in it.
    if (!isWidgetType(w.type)) return [];
    const number = numbers.get(w.id) ?? numbers.size + 1;
    numbers.set(w.id, number);
    if (isOwnGoal(w)) goals.add(w.id);
    const { asset, counter } = w.props;
    return [
      {
        number,
        type: w.type,
        x: w.x,
        y: w.y,
        width: w.width,
        height: w.height,
        layer: w.layer,
        visible: w.visible,
        ...(w.locked === undefined ? {} : { locked: w.locked }),
        ...(w.anchor === undefined ? {} : { anchor: w.anchor }),
        settings: gameFileSettings(w.type, w.props),
        ...(w.type === "image" && typeof asset === "string" && has.media(asset) ? { media: placeIn(media, asset) } : {}),
        ...((w.type === "counter" || w.type === "goal") && typeof counter === "string" && has.counter(counter) ? { counter: placeIn(counters, counter) } : {}),
      },
    ];
  };
  const layouts = group.layouts.map((l) => ({
    name: l.name,
    // The names alone: which scenes they are is this computer's.
    scenes: [...new Set(group.scenes.filter((s) => s.layout === l.id).map((s) => s.name))],
    widgets: l.widgets.flatMap(out),
  }));
  const defaultLayout =
    Math.max(
      0,
      group.layouts.findIndex((l) => l.id === group.defaultLayout),
    ) + 1;
  return { layouts, defaultLayout, media, counters, numbers, goals: goals.size };
}

// ---------------------------------------------------------------- in

export interface PlaceWith {
  readonly group: string;
  readonly name: string;
  /** By its place in the list: the media library's id. */
  media(place: number): string;
  /** By its place in the list: the counter's id here. */
  counter(place: number): string;
  /** One for each layout; null for none. */
  readonly scenes: readonly (ObsSceneRef | null)[];
  newId(kind: string): string;
}

export interface Placed {
  readonly group: SavedLayoutGroup;
  /** Each widget's id here, by its number. */
  readonly ids: ReadonlyMap<number, string>;
  /** The names of the goals that weren't there. */
  readonly goals: readonly string[];
}

/** The layouts as a group for this overlay, fitted to its canvas. Null when one of them can't be: they don't fit any more. */
export function placeLayouts(list: GameFileList, saved: OverlaySettings, how: PlaceWith): Placed | null {
  // Default's first: the alerts there are the ones that play when no game is picked.
  const usual = defaultGroupOf(saved);
  const first = usual.layouts.filter((l) => l.id === usual.defaultLayout);
  const here = [...first, ...everyLayout(usual)].flatMap((l: SavedLayout) => l.widgets);
  const ids = new Map<number, string>();
  const used = new Set<string>();
  const goals: string[] = [];

  const idFor = (w: GameFileWidget, props: PlayerWidget["props"]): string => {
    const known = ids.get(w.number);
    if (known !== undefined) return known;
    const goal = isOwnGoal({ type: w.type, props });
    const same = (one: PlayerWidget): boolean => {
      if (one.type !== w.type || used.has(one.id)) return false;
      if (goal)
        return (
          isOwnGoal(one) && nameOfGoal(one.props).toLowerCase() === nameOfGoal(props).toLowerCase() && showsTheSame(one, { id: one.id, type: w.type, props })
        );
      return widgetTypeOf(w.type)?.oneOfAKind === true && (w.type !== "animation-stage" || (one.props.lane ?? "alerts") === (props.lane ?? "alerts"));
    };
    const found = here.find(same);
    const id = found?.id ?? how.newId(w.type);
    ids.set(w.number, id);
    used.add(id);
    if (goal && !found) goals.push(nameOfGoal(props));
    return id;
  };

  const { canvas } = saved;
  const sameCanvas = canvas.width === list.canvas.width && canvas.height === list.canvas.height;
  /** What scaling made too small to be there at all is still there, and what it put beyond the furthest place is at it. */
  const kept = (w: PlayerWidget): PlayerWidget => {
    const far = PLAYER_LIMITS.maxCoordinate;
    const within = (n: number, least: number): number => Math.min(far, Math.max(least, n));
    return { ...w, x: within(w.x, -far), y: within(w.y, -far), width: within(w.width, 1), height: within(w.height, 1) };
  };
  const layouts = list.layouts.map((l) => {
    const widgets = l.widgets.map(({ number: _number, settings, media, counter, ...place }, i): PlayerWidget => {
      const props = {
        ...settings,
        ...(media === undefined ? {} : { asset: how.media(media) }),
        ...(counter === undefined ? {} : { counter: how.counter(counter) }),
        // It starts from nothing, unless it is a goal there is already (`inStepWith`).
        ...(place.type === "goal" ? { current: 0 } : {}),
      };
      return inStepWith(saved, { ...place, id: idFor(l.widgets[i]!, props), props });
    });
    return { id: how.newId("l"), name: l.name, widgets: sameCanvas ? widgets : fitWidgets(widgets, list.canvas, canvas).map(kept) };
  });
  const group: SavedLayoutGroup = {
    id: how.group,
    name: how.name,
    layouts,
    defaultLayout: layouts[list.defaultLayout - 1]!.id,
    scenes: how.scenes.flatMap((scene, i) => (scene && layouts[i] ? [{ uuid: scene.uuid, name: scene.name, layout: layouts[i].id }] : [])),
  };
  return savedLayoutGroupSchema.safeParse(group).success ? { group, ids, goals } : null;
}

/** Whether a group is as it was, but for what moves by itself: a goal's amount, a countdown's times, its numbers and its scenes. */
export function printOfGroup(group: SavedLayoutGroup): string {
  return JSON.stringify(
    group.layouts.map((l) => [
      l.id,
      l.name,
      l.widgets.map(({ props, ...w }) => {
        const { current: _current, endsAt: _endsAt, startedAt: _startedAt, ...set } = props;
        return [w.id, w.type, w.x, w.y, w.width, w.height, w.layer, w.visible, Object.entries(set).sort(([a], [b]) => (a < b ? -1 : 1))];
      }),
    ]),
  );
}
