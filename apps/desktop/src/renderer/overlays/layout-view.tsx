/**
 * S-O02 Overlay layouts, at #overlay-layout: a layout for each scene, each with its own address and
 * source in OBS (decision records 47 and 61). Drag each element of the open layout to where it
 * should sit on stream. The toolbar starts with S-O81 (layout-groups.tsx, decision 77): which group of
 * layouts is being edited, which needn't be the one on stream. Under it:
 *
 *   The swap line    S-O22 after "Not now": the old shared source is still in OBS (layout-source.tsx)
 *   The layouts      a tab for each, the scenes it shows on, and Scenes and address… (layout-bar.tsx); the
 *                    dialogs they open are in layout-dialogs.tsx (S-O19 to S-O21, S-O28) and
 *                    layout-source.tsx (S-O22, S-O27)
 *   Canvas           the overlay itself, standing still over a drawn game (still-overlay.tsx, decision 93), with
 *                    every widget's sample. An element shows an outline and its name under the mouse; the one
 *                    selected has a corner to size it by. Drag it to move it; it snaps to the edges, the middle, the
 *                    safe area and the other elements (guides, and a note saying what it snapped to), and stays where
 *                    it was put while that is saved. Arrow keys nudge it by 1 px, Shift for 10; Delete removes it.
 *                    Over it: Play (a few alerts in turn, without a sound), Test (a sample to OBS, layout-test.tsx)
 *                    and Seen in: another theme, in this drawing only.
 *   In this layout   every element, front first ("top is in front"): drag a row (or Alt+Up/Down) to
 *                    change the order; the eye shows or hides it, the lock stops it being moved.
 *                    Effects fill the canvas, so they have their own row with only the eye.
 *   Selected         everything the picked one has to set (S-O03, widget-panel.tsx), with its place and size
 *                    folded, Look closer, Copy to other layouts (S-O21) and Remove.
 *
 * With room for it the settings and the list are both beside the canvas. In a middling window they take turns: a press on
 * an element opens its settings, and "All widgets" goes back. In portrait both are under the canvas (overlay-layouts.css).
 *
 * Toolbar: Undo and Redo (Ctrl+Z, Ctrl+Y), one history for each layout; Snapping, Safe area, Demo in OBS
 * (decision 90: while this page is open the layout plays there with made-up content), the
 * canvas size from OBS, and Add widget. Every change is saved at once (`overlayLayout.*`, which name
 * the layout) and shows in OBS straight away when that layout is showing.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from "react";
import { ADDABLE_WIDGET_TYPES, type AddableWidgetType, type CounterView, type PlayerWidget, type WidgetPlace } from "@showsteward/protocol";
import { Banner, Button, Chip, Dialog, Icon, MenuButton, Tooltip, useToaster, spell, type MenuItem } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useCountersData } from "../counters/counters-data.js";
import { useGameLayouts } from "./game-layouts-data.js";
import { crowdedWords } from "./game-layouts-format.js";
import { LayoutBar, type LayoutDialogKind } from "./layout-bar.js";
import { layoutDemoTip } from "./layout-demo-format.js";
import { CopyDialog, DeleteDialog, NewLayoutDialog, RenameDialog, ScenesDialog } from "./layout-dialogs.js";
import { LayoutGroups } from "./layout-groups.js";
import { swapAsksItself } from "./layout-obs-format.js";
import { SourceDialog, SwapDialog, SwapLine } from "./layout-source.js";
import { LayoutTest } from "./layout-test.js";
import { THEMES_ROUTE } from "./look-routes.js";
import { isAlertsStage } from "./alerts-widget-format.js";
import {
  ADD_MENU,
  ALERTS_MENU,
  chatHighlightAdded,
  liveCardAdded,
  ONE_PER_MENU,
  canvasChip,
  countersToAdd,
  dropPlaces,
  FIND_AFTER,
  fillsCanvas,
  findsName,
  findWords,
  listedWidgets,
  listParts,
  MIN_SIZE,
  moveInList,
  namePlace,
  nudge,
  playTip,
  rectOf,
  SAFE_INSET,
  snapMove,
  snapResize,
  stepPlace,
  widgetIcon,
  withCounterNames,
  type Canvas,
  type HistoryStep,
  type Rect,
  type Snapped,
} from "./layout-format.js";
import {
  duplicatedToast,
  isEffects,
  layoutInfo,
  layoutName,
  layoutRouteOf,
  layoutWith,
  madeDefaultToast,
  openLayout,
  ownScenes,
  routedWidget,
  showingWords,
  type LayoutRoute,
} from "./layouts-format.js";
import { askOnReturn } from "../shell/on-return.js";
import { groupOfLayout, layoutHistory, useGroupLayouts, useLayoutContents, useOverlayLayout } from "./overlay-frame.js";
import { widgetName, widgetNames } from "./overlays-format.js";
import { useThemeData } from "./own-themes-data.js";
import { themeNameOf } from "./own-themes-format.js";
import { SoundsWidgetTried, type TriedVideo } from "./sounds-widget.js";
import { emptyWords } from "./still-overlay-format.js";
import { StillOverlay, useLayoutDrawing } from "./still-overlay.js";
import { ThemeOptions } from "./theme-games.js";
import { useWidgetSettings } from "./use-widget-settings.js";
import { MissingWidget, WidgetPanel } from "./widget-panel.js";

/** Kept while the window is open: the toolbar's two switches, the group of layouts being edited (undefined: not known yet) and the layout. */
const view: { snapping: boolean; safe: boolean; group: string | null | undefined; layout: string | null } = {
  snapping: true,
  safe: false,
  group: undefined,
  layout: null,
};

const NONE_HELD: ReadonlyMap<string, Rect> = new Map();

const isAddable = (type: string): type is AddableWidgetType => (ADDABLE_WIDGET_TYPES as readonly string[]).includes(type);
const pct = (n: number, of: number): string => `${(n / of) * 100}%`;
/** A widget as `overlayLayout.add` takes it back: its own id, place and settings. */
const asAdded = (w: PlayerWidget): PlayerWidget & { type: AddableWidgetType } => ({ ...w, type: w.type as AddableWidgetType });

interface Drag {
  layout: string;
  id: string;
  mode: "move" | "size";
  startX: number;
  startY: number;
  from: Rect;
  /** Canvas pixels per screen pixel. */
  scale: number;
  moved: boolean;
}

export function LayoutEditor({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const groups = useGameLayouts();
  const all = groups.state;
  const [chosenGroup, setChosenGroup] = useState(view.group);
  // Default when the one chosen has gone.
  const group = !chosenGroup || !all || all.groups.some((g) => g.id === chosenGroup) ? chosenGroup : null;
  const { state, inUse, settle } = useGroupLayouts(connection, group, all);
  const [chosen, setChosen] = useState(view.layout);
  const layoutId = state ? openLayout(state, chosen) : null;
  const data = useOverlayLayout(connection, layoutId);
  // Counters (S-27): a counter widget is named after its counter, and "Add widget", "Counter" picks one.
  const counters = useCountersData(bridge, connection);
  const counterList = counters.list?.counters ?? null;
  const layout = useMemo(() => (data.layout ? withCounterNames(data.layout, counterList) : null), [data.layout, counterList]);
  const [pickingCounter, setPickingCounter] = useState(false);
  /** What is selected in each layout: a widget's id, or the one a link into this page meant. Null: none, by a click on the empty canvas; nothing here: the first. */
  const [picks, setPicks] = useState<Readonly<Record<string, string | LayoutRoute | null | undefined>>>({});
  /** The picked one's settings are open, where they and the list take turns. */
  const [opened, setOpened] = useState(true);
  /** Where the focus goes once that is drawn: a row that opened its settings may have gone from view. */
  const [goTo, setGoTo] = useState<{ to: "settings" | "settings-if-alone" | "list" } | null>(null);
  const listRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const propsRef = useRef<HTMLElement>(null);
  /** How many links to a widget were followed, and the last whose settings were brought into view. */
  const [arrival, setArrival] = useState(0);
  const arrived = useRef(0);
  const [dialog, setDialog] = useState<{ kind: LayoutDialogKind; layout: string; widget: PlayerWidget | null } | null>(null);
  const [snapping, setSnapping] = useState(view.snapping);
  const [safe, setSafe] = useState(view.safe);
  /** Where the element being dragged is. */
  const [draft, setDraft] = useState<{ id: string; rect: Rect } | null>(null);
  /** Where elements were put, until that is saved. */
  const [held, setHeld] = useState<ReadonlyMap<string, Rect>>(NONE_HELD);
  /** "Seen in": a theme to draw the layout in, here only; null is the one it has on stream. */
  const [theme, setTheme] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  /** Those with more words than there is room for in their box. */
  const [tooLong, setTooLong] = useState<ReadonlySet<string>>(new Set());
  const onTooLong = useCallback(
    (id: string, is: boolean): void =>
      setTooLong((was) => {
        if (was.has(id) === is) return was;
        const now = new Set(was);
        if (is) now.add(id);
        else now.delete(id);
        return now;
      }),
    [],
  );
  /** S-O02-sounds: a video sound tried in a Sounds widget's box, in this window only. */
  const [tried, setTried] = useState<{ layout: string; video: TriedVideo } | null>(null);
  const [guide, setGuide] = useState<Snapped | null>(null);
  const [, setVersion] = useState(0);
  const drag = useRef<Drag | null>(null);
  /** Undos and Redos on their way: until the places they leave are read, nothing can be dragged from one. */
  const stepping = useRef(0);
  /** Where the arrow keys last asked an element to go, while that is being saved. */
  const nudging = useRef<{ layout: string; id: string; x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const optionsButton = useRef<HTMLButtonElement>(null);
  const obsCanvas = useObsCanvas(connection);
  const offline = connection !== "connected";
  // Decision 90: following its state is what keeps the demo playing, so it ends with this page.
  const demo = useTopic("layoutDemo.state");
  useEffect(() => {
    if (offline || layoutId === null) return;
    // One deleted in another window meanwhile is just not played.
    bridge.request("layoutDemo.show", { layout: layoutId }).catch(() => undefined);
  }, [bridge, offline, layoutId]);
  const ids = useId();
  const tabId = (id: string): string => `${ids}-tab-${id}`;

  const show = useCallback((id: string | null): void => {
    view.layout = id;
    setChosen(id);
    // What was half done belongs to the layout just left.
    drag.current = null;
    setDraft(null);
    setHeld(NONE_HELD);
    setGuide(null);
    setPickingCounter(false);
  }, []);
  /** Opens a group of layouts, to edit it: nothing on stream changes. */
  const openGroup = useCallback(
    (to: string | null): void => {
      view.group = to;
      setChosenGroup(to);
      if (to !== group) show(null);
    },
    [group, show],
  );
  /** Opens a layout, and its group with it (an Undo may be of one in another). */
  const open = useCallback(
    (id: string): void => {
      const of = groupOfLayout(all, id);
      if (of !== undefined) openGroup(of);
      show(id);
    },
    [all, openGroup, show],
  );
  // The group in use to begin with, and that one still when another goes on stream.
  const first = chosenGroup === undefined && state ? (state.group ?? null) : undefined;
  useEffect(() => {
    if (first === undefined) return;
    view.group = first;
    setChosenGroup(first);
  }, [first]);
  const select = useCallback((id: string | null | undefined, of = layoutId): void => setPicks((now) => (of === null ? now : { ...now, [of]: id })), [layoutId]);

  // The one showing to begin with, and that one still when the scene changes.
  const showing = state?.showing ?? null;
  useEffect(() => {
    if (chosen === null && showing !== null) open(showing);
  }, [chosen, showing, open]);

  // A link into this page names a layout, a widget, or both; it is followed once.
  const route = useMemo(() => layoutRouteOf(hash), [hash]);
  const [followed, setFollowed] = useState<string | null>(null);
  const wantsWidget = route.widget !== null || route.counter !== null;
  const following = followed !== hash && (wantsWidget || route.layout !== null);
  const many = state !== null && state.layouts.length > 1;
  /** The layout a link names; null for none, or one that has been deleted since. */
  const linked =
    route.layout !== null && state && all && !layoutInfo(state, route.layout) && groupOfLayout(all, route.layout) === undefined ? null : route.layout;
  const contents = useLayoutContents(connection, state, many || (following && linked === null));
  const changes = useWidgetSettings(data, layoutId, state, contents);
  useEffect(() => {
    if (!following || !state) return;
    // A layout says its group. A link that names none means what is on stream.
    if (linked === null || !layoutInfo(state, linked)) {
      if (!all && linked !== null) return;
      const of = linked === null ? all?.group : groupOfLayout(all, linked);
      if (of !== undefined && of !== (state.group ?? null)) {
        openGroup(of);
        return;
      }
    }
    if (linked === null && !contents) return;
    const target = linked ?? layoutWith(state, contents!, (widgets) => routedWidget(route, widgets) !== null) ?? state.showing;
    setFollowed(hash);
    open(target);
    if (wantsWidget) {
      setPicks((now) => ({ ...now, [target]: route }));
      setOpened(true);
      setArrival((n) => n + 1);
    }
  }, [following, state, all, contents, route, linked, hash, wantsWidget, open, openGroup]);

  // S-O22 opens by itself, the first time this page shows after the update. "Not now" is remembered by the Core.
  const swapAsked = useRef(false);
  const asksItself = state !== null && swapAsksItself(state);
  useEffect(() => {
    if (!asksItself || swapAsked.current) return;
    swapAsked.current = true;
    setDialog({ kind: "swap", layout: "", widget: null });
  }, [asksItself]);

  const history = layoutId === null ? null : layoutHistory(bridge, layoutId);
  const changed = (): void => setVersion((v) => v + 1);
  const problem = useCallback(
    (err: unknown): void => {
      toaster.show({ kind: "problem", title: "That change was not made", text: failureText(err, "change") });
      void data.reload();
    },
    [toaster, data],
  );

  /** Makes a change and remembers how to undo it. `key` merges quick repeats (arrow-key nudges). */
  const change = useCallback(
    async (label: string, after: WidgetPlace[], before: WidgetPlace[], key?: string): Promise<void> => {
      if (!after.length || layoutId === null) return;
      const place = (widgets: WidgetPlace[]) => bridge.request("overlayLayout.place", { layout: layoutId, widgets });
      try {
        const made = await layoutHistory(bridge, layoutId).make(place(after), () => ({
          label,
          undo: () => place(before),
          redo: () => place(after),
          ...(key ? { key, at: Date.now() } : {}),
        }));
        data.set(layoutId, made.layout);
        changed();
      } catch (err) {
        problem(err);
      }
    },
    [bridge, data, layoutId, problem],
  );

  /** Keeps an element where it was put while that is being saved, so it doesn't go back first. */
  const hold = (id: string, rect: Rect, saved: Promise<void>): void => {
    setHeld((now) => new Map(now).set(id, rect));
    void saved.finally(() =>
      setHeld((now) => {
        if (now.get(id) !== rect) return now;
        const rest = new Map(now);
        rest.delete(id);
        return rest;
      }),
    );
  };

  const step = useCallback(
    async (way: "undo" | "redo", only?: HistoryStep): Promise<void> => {
      if (layoutId === null) return;
      // Undo or Redo while something is dragged ends the drag: what it was dragged from may be about to change.
      drag.current = null;
      setDraft(null);
      setGuide(null);
      stepping.current++;
      try {
        const history = layoutHistory(bridge, layoutId);
        const label = await (way === "undo" ? history.undo(only) : history.redo());
        if (label) toaster.show({ kind: "done", title: `${way === "undo" ? "Undid" : "Redid"}: ${label}` });
        await data.reload();
      } catch (err) {
        problem(err);
      } finally {
        stepping.current--;
      }
      changed();
    },
    [bridge, data, layoutId, toaster, problem],
  );

  const widgets = useMemo(() => layout?.widgets ?? [], [layout]);
  // The widgets' names (UX-072): two images are "Image" and "Image (2)" here and on S-O03.
  const names = useMemo(() => widgetNames(widgets), [widgets]);
  const nameOf = useCallback((w: PlayerWidget): string => names.get(w.id) ?? widgetName(w), [names]);
  const labelOf = (w: PlayerWidget): string => (isEffects(w) ? "Effects" : nameOf(w));
  const canvas = layout?.canvas ?? { width: 1920, height: 1080 };
  const find = (id: string | null): PlayerWidget | undefined => widgets.find((w) => w.id === id);
  const listed = useMemo(() => listedWidgets(widgets), [widgets]);
  const effects = widgets.find(isEffects);
  const name = state && layoutId !== null ? layoutName(state, layoutId) : "";
  // Chat is selected first, as in the mock-up, when there is one.
  const pick = layoutId === null ? undefined : picks[layoutId];
  const picked = typeof pick === "string" ? find(pick) : pick ? routedWidget(pick, effects ? [...listed, effects] : listed) : undefined;
  /** The kind a link named, when this layout has none. */
  const missing = layout && pick && typeof pick === "object" && !picked && pick.widget !== null && isAddable(pick.widget) ? pick.widget : null;
  // One that has gone (in another window, or by Undo) leaves none picked: its settings don't turn into another's under the pointer.
  const lost = typeof pick === "string" && !picked;
  const current = pick === null || missing || lost ? undefined : (picked ?? listed.find((w) => w.type === "chat") ?? listed[0]);
  const selected = current?.id ?? null;

  /** Opens an element's settings. With a key pressed, the focus goes there. */
  const openSettings = (id: string, key: boolean): void => {
    select(id);
    setOpened(true);
    setGoTo({ to: key ? "settings" : "settings-if-alone" });
  };
  const openList = (): void => {
    setOpened(false);
    setGoTo({ to: "list" });
  };
  useEffect(() => {
    if (!goTo) return;
    if (goTo.to === "list") listRef.current?.querySelector<HTMLElement>('[role="option"][tabindex="0"]')?.focus();
    else if (goTo.to === "settings" || listRef.current?.offsetParent === null) headingRef.current?.focus();
  }, [goTo]);
  // Another widget's settings start at their top, however far down the last one's were read.
  useLayoutEffect(() => {
    if (opened && sideRef.current) sideRef.current.scrollTop = 0;
    if (propsRef.current) propsRef.current.scrollTop = 0;
  }, [layoutId, selected, opened]);
  // Where the settings are under the picture, a link to them has to bring them into view. Beside it they are there already.
  useEffect(() => {
    const heading = headingRef.current;
    // They may not be drawn yet.
    if (arrived.current === arrival || !heading) return;
    arrived.current = arrival;
    const { top } = heading.getBoundingClientRect();
    const over = heading.closest(".ol-cols")?.getBoundingClientRect().top ?? 0;
    if (top < over || top > window.innerHeight * 0.6) heading.scrollIntoView({ block: "start" });
  });

  // ---- actions ----

  const remove = useCallback(
    async (w: PlayerWidget): Promise<void> => {
      if (!isAddable(w.type) || layoutId === null) return;
      const label = nameOf(w);
      const target = { layout: layoutId, id: w.id };
      let made: HistoryStep | undefined;
      /** As it was when it last went: its settings may be others by the time Redo takes it away again. */
      let gone: PlayerWidget;
      try {
        // Ctrl+Z pressed before the answer waits for it, and brings this one back.
        await layoutHistory(bridge, layoutId).make(bridge.request("overlayLayout.remove", target), (removed) => {
          gone = removed.widget;
          return (made = {
            label: `removed ${label}`,
            undo: () => bridge.request("overlayLayout.add", { layout: layoutId, widget: asAdded(gone) }),
            redo: async () => {
              gone = (await bridge.request("overlayLayout.remove", target)).widget;
            },
          });
        });
        changed();
        select(undefined);
        setOpened(false);
        // The box that had the focus is gone: the canvas takes it, so Ctrl+Z is heard.
        stageRef.current?.focus({ preventScroll: true });
        toaster.show({
          kind: "done",
          title: `${label} removed from ${name}. Undo brings it back.`,
          // Only this removal: a Ctrl+Z pressed before the answer has brought it back already.
          action: { label: "Undo", run: () => void step("undo", made) },
        });
        void data.reload();
      } catch (err) {
        problem(err);
      }
    },
    [bridge, toaster, step, problem, data, layoutId, name, select, nameOf],
  );

  /** Adds a widget to the open layout, selects it and remembers how to take it off again. */
  const addWidget = async (widget: { type: AddableWidgetType; props?: PlayerWidget["props"] }, called?: string) => {
    if (layoutId === null) return null;
    const added = await layoutHistory(bridge, layoutId).make(bridge.request("overlayLayout.add", { layout: layoutId, widget }), (added) => {
      /** With the settings it has had since, for Redo. */
      let gone = added.widget;
      return {
        // Named as it is now, among the others: a second image is "Image (2)".
        label: `added ${called ?? widgetNames(added.layout.widgets).get(added.widget.id) ?? widgetName(added.widget)}`,
        undo: async () => {
          gone = (await bridge.request("overlayLayout.remove", { layout: layoutId, id: added.widget.id })).widget;
        },
        redo: () => bridge.request("overlayLayout.add", { layout: layoutId, widget: asAdded(gone) }),
      };
    });
    data.set(layoutId, added.layout);
    select(added.widget.id);
    setOpened(true);
    changed();
    return added;
  };

  /**
   * "Add widget", "Counter": one of the streamer's own counters goes in this layout, or a new one is
   * made and goes in it. Undo takes its widget off again; the counter and its count stay.
   */
  const addCounter = async (choice: { id: string; name: string } | { name: string }): Promise<void> => {
    setPickingCounter(false);
    try {
      // Not put on stream by the Counters page's own rule, which means the layout showing now, not this one.
      const counter = "id" in choice ? choice : await bridge.request("counters.create", { name: choice.name, onStream: false });
      if (!("id" in choice)) counters.put(counter as CounterView);
      await addWidget({ type: "counter", props: { counter: counter.id } }, counter.name);
      toaster.show({ kind: "done", title: `${counter.name} added to ${name}`, text: "Its count and chat command are on the Counters page." });
    } catch (err) {
      problem(err);
    }
    addButton.current?.focus();
  };

  /** `stay`: from its own settings, where the focus stays; else it goes back to Add widget. */
  const add = async (type: AddableWidgetType, words: string, stay = false): Promise<void> => {
    if (type === "counter") {
      setPickingCounter(true);
      return;
    }
    try {
      const added = await addWidget({ type });
      if (added) {
        const title =
          type === "animation-stage"
            ? `Alerts added to ${name}. They play while it's on.`
            : type === "chat-highlight"
              ? chatHighlightAdded(added.widget, added.layout.widgets)
              : liveCardAdded(added.widget, added.layout.widgets, words);
        toaster.show({ kind: "done", title });
        if (stay) {
          setGoTo({ to: "settings" });
          return;
        }
      }
    } catch (err) {
      problem(err);
    }
    if (!stay) addButton.current?.focus();
  };

  const reset = async (w: PlayerWidget): Promise<void> => {
    if (layoutId === null) return;
    const place = (widget: PlayerWidget) => bridge.request("overlayLayout.place", { layout: layoutId, widgets: [{ id: w.id, ...rectOf(widget) }] });
    try {
      const { layout: next } = await layoutHistory(bridge, layoutId).make(
        bridge.request("overlayLayout.reset", { layout: layoutId, id: w.id }),
        ({ widget }) => ({ label: `reset ${nameOf(w)}`, undo: () => place(w), redo: () => place(widget) }),
      );
      data.set(layoutId, next);
      changed();
      toaster.show({ kind: "done", title: `${nameOf(w)} is back in its default place` });
    } catch (err) {
      problem(err);
    }
  };

  /** More than the one: in this group, or in another (decision 77). */
  const several = (state !== null && state.layouts.length > 1) || (all !== null && all.groups.length > 1);
  /** Every layout is fitted, so Undo puts them all back. */
  const fitCanvas = async (to: Canvas): Promise<void> => {
    if (layoutId === null) return;
    const fit = () => bridge.request("overlayLayout.fitCanvas", { layout: layoutId, ...to });
    try {
      const fitted = await layoutHistory(bridge, layoutId).make(fit(), (first) => {
        let result = first;
        return {
          label: "fitted the layouts to OBS",
          undo: () => bridge.request("overlayLayout.unfitCanvas", { layout: layoutId, before: result.before }),
          redo: async () => {
            result = await fit();
          },
        };
      });
      data.set(layoutId, fitted.layout);
      changed();
      toaster.show({
        kind: "done",
        title: `${several ? "Your layouts now fit" : "The layout now fits"} ${to.width} × ${to.height}`,
        text: "Each element kept its distance from its anchor.",
      });
    } catch (err) {
      problem(err);
    }
  };

  const duplicate = async (): Promise<void> => {
    if (layoutId === null) return;
    try {
      const copy = await settle(bridge.request("overlayLayouts.duplicate", { layout: layoutId }));
      open(copy.id);
      toaster.show({ kind: "done", title: duplicatedToast(copy.state.perLayout) });
    } catch (err) {
      problem(err);
    }
  };
  /** A command or a rule hid the whole overlay (decision record 48). */
  const showOverlay = async (): Promise<void> => {
    try {
      await settle(bridge.request("overlayLayouts.show", {}));
      toaster.show({ kind: "done", title: "The overlay is showing again" });
    } catch (err) {
      problem(err);
    }
  };
  const makeDefault = async (): Promise<void> => {
    if (layoutId === null) return;
    try {
      const made = await settle(bridge.request("overlayLayouts.setDefault", { layout: layoutId }));
      toaster.show({ kind: "done", title: madeDefaultToast(made.state.perLayout, name) });
    } catch (err) {
      problem(err);
    }
  };

  const moveTo = (w: PlayerWidget, to: number, label: string): void => {
    const after = moveInList(widgets, w.id, to);
    const before = after.map((p) => ({ id: p.id, layer: find(p.id)!.layer }));
    void change(label, after, before);
  };

  const toggle = (w: PlayerWidget, field: "visible" | "locked"): void => {
    const label = labelOf(w);
    if (field === "visible")
      void change(w.visible ? `hid ${label}` : `showed ${label}`, [{ id: w.id, visible: !w.visible }], [{ id: w.id, visible: w.visible }]);
    else void change(w.locked ? `unlocked ${label}` : `locked ${label}`, [{ id: w.id, locked: !w.locked }], [{ id: w.id, locked: w.locked === true }]);
  };

  // ---- keys: Undo and Redo anywhere in the editor; arrows and Delete on the selected element ----

  const onEditorKey = (event: Pick<globalThis.KeyboardEvent, "target" | "ctrlKey" | "metaKey" | "shiftKey" | "key" | "preventDefault">): void => {
    const target = event.target as HTMLElement;
    // A dialog's keys are its own, though React passes them on from where it is drawn.
    if (target.closest("dialog") || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === "z" && !event.shiftKey) {
      event.preventDefault();
      void step("undo");
    } else if (mod && (key === "y" || (key === "z" && event.shiftKey))) {
      event.preventDefault();
      void step("redo");
    }
  };

  // Undo and Redo switch off when there is no more to take back, and the keyboard is then on nothing in the editor.
  const editorKey = useRef(onEditorKey);
  editorKey.current = onEditorKey;
  useEffect(() => {
    const onNothing = (event: globalThis.KeyboardEvent): void => {
      if (event.target === document.body) editorKey.current(event);
    };
    document.addEventListener("keydown", onNothing);
    return () => document.removeEventListener("keydown", onNothing);
  }, []);

  const onBoxKey = (event: KeyboardEvent<HTMLElement>, w: PlayerWidget): void => {
    if (layoutId === null) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      if (isAddable(w.type)) void remove(w);
      return;
    }
    if (event.key === "Enter" && event.target === event.currentTarget) {
      event.preventDefault();
      openSettings(w.id, true);
      return;
    }
    // A key held down goes on from the place last asked for, then from the one last saved, which may not be drawn yet.
    const saved = rectOf(data.now()?.widgets.find((x) => x.id === w.id) ?? w);
    const held = nudging.current?.layout === layoutId && nudging.current.id === w.id ? nudging.current : null;
    const from = held ? { ...saved, x: held.x, y: held.y } : saved;
    const to = nudge(from, event.key, event.shiftKey);
    if (!to || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (w.locked) {
      toaster.show({ kind: "info", title: `${nameOf(w)} is locked in place`, text: "Unlock it to move it." });
      return;
    }
    const asked = { layout: layoutId, id: w.id, x: to.x, y: to.y };
    nudging.current = asked;
    const saving = change(`moved ${nameOf(w)}`, [{ id: w.id, x: to.x, y: to.y }], [{ id: w.id, x: from.x, y: from.y }], `nudge:${w.id}`).finally(() => {
      if (nudging.current === asked) nudging.current = null;
    });
    hold(w.id, to, saving);
  };

  // ---- dragging on the canvas ----

  const others = (id: string): { rect: Rect; label: string }[] =>
    widgets.filter((o) => o.id !== id && o.visible && !fillsCanvas(o, canvas) && o.type !== "animation-stage").map((o) => ({ rect: at(o), label: nameOf(o) }));

  /** Where an element is on the page: being dragged, just put there, or as saved. */
  const at = (w: PlayerWidget): Rect => (draft?.id === w.id ? draft.rect : (held.get(w.id) ?? rectOf(w)));

  const startDrag = (event: PointerEvent<HTMLElement>, w: PlayerWidget, mode: Drag["mode"]): void => {
    if (event.button !== 0 || layoutId === null) return;
    select(w.id);
    setOpened(true);
    if (w.locked || stepping.current > 0) return;
    const stage = stageRef.current;
    if (!stage) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that is no longer down: the drag still follows moves over the element.
    }
    event.currentTarget.closest<HTMLElement>(".ol-ph")?.focus();
    const scale = canvas.width / stage.clientWidth;
    drag.current = { layout: layoutId, id: w.id, mode, startX: event.clientX, startY: event.clientY, from: at(w), scale, moved: false };
  };

  const onDragMove = (event: PointerEvent<HTMLElement>): void => {
    const d = drag.current;
    if (!d || d.layout !== layoutId) return;
    const dx = (event.clientX - d.startX) * d.scale;
    const dy = (event.clientY - d.startY) * d.scale;
    if (!d.moved && Math.hypot(dx, dy) < 2 * d.scale) return;
    d.moved = true;
    const raw: Rect =
      d.mode === "move"
        ? { ...d.from, x: Math.round(d.from.x + dx), y: Math.round(d.from.y + dy) }
        : { ...d.from, width: Math.max(MIN_SIZE, Math.round(d.from.width + dx)), height: Math.max(MIN_SIZE, Math.round(d.from.height + dy)) };
    // Alt held: no snapping for this move.
    if (snapping && !event.altKey) {
      const snapped = (d.mode === "move" ? snapMove : snapResize)(raw, canvas, others(d.id), true, 8 * d.scale);
      setDraft({ id: d.id, rect: snapped.rect });
      setGuide(snapped.note ? snapped : null);
    } else {
      setDraft({ id: d.id, rect: raw });
      setGuide(null);
    }
  };

  const endDrag = (): void => {
    const d = drag.current;
    drag.current = null;
    setGuide(null);
    const rect = draft?.id === d?.id ? draft?.rect : null;
    setDraft(null);
    if (!d || d.layout !== layoutId || !d.moved || !rect) return;
    const w = data.now()?.widgets.find((x) => x.id === d.id) ?? find(d.id);
    if (!w) return;
    const { after, before } = dropPlaces(w, rect);
    hold(d.id, rect, change(`${d.mode === "move" ? "moved" : "resized"} ${nameOf(w)}`, after, before));
  };

  // ---- the overlay under it (decision 93) ----

  // How many canvas pixels one on the screen is, for the room the names need.
  const [pixel, setPixel] = useState(0);
  const hasStage = layout !== null;
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!hasStage || !stage) return;
    const measure = (): void => setPixel(stage.clientWidth > 0 ? canvas.width / stage.clientWidth : 0);
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(stage);
    return () => sizes.disconnect();
  }, [hasStage, canvas.width]);

  const themes = useThemeData(connection);
  const own = themes.own ?? [];
  // One deleted meanwhile is the one on stream again.
  const seen = theme !== null && themeNameOf(theme, own) !== null ? theme : null;
  const { drawing, failed: notDrawn } = useLayoutDrawing(connection, data.layout, seen, themes);
  const onStream = drawing?.onStream ?? null;
  const seenIn = seen ?? onStream;
  /** A group that isn't in use has the theme of its own game, which isn't the one on stream now. */
  const offStream = group !== undefined && all !== null && group !== all.group;
  const itsOwn = offStream ? "its own" : "on stream";
  const themeName = seenIn === null ? null : themeNameOf(seenIn, own);
  // The same one all through a drag, so the overlay has nothing to draw meanwhile.
  const drawn = useMemo(
    () => layout && (held.size === 0 ? layout : { ...layout, widgets: layout.widgets.map((w) => (held.has(w.id) ? { ...w, ...held.get(w.id) } : w)) }),
    [layout, held],
  );
  const hasAlerts = widgets.some((w) => w.visible && isAlertsStage(w));
  const canPlay = hasAlerts && (drawing?.alerts.length ?? 0) > 0;
  if (playing && drawing && !canPlay) setPlaying(false);

  // ---- render ----

  const chip = canvasChip(canvas, obsCanvas);
  /** "1920 × 1080", then where that is from, which a narrow top leaves to the tip. */
  const [chipSize, chipFrom] = chip.text.split(" · ");
  const parts = listParts(widgets, canvas);
  const wholeIds = new Set(parts.whole.map((w) => w.id));
  const boxes = listed.filter((w) => w.visible);
  // Whole-canvas elements sit underneath; the rest back to front, so the one in front is drawn last.
  const ordered = [...boxes.filter((w) => wholeIds.has(w.id)), ...boxes.filter((w) => !wholeIds.has(w.id)).reverse()];
  const nameRoom = { width: 220 * pixel, height: 24 * pixel };
  const foot = state && layoutId !== null ? showingWords(state, layoutId, widgets) : null;
  const ask = (kind: LayoutDialogKind): void => setDialog({ kind, layout: layoutId ?? "", widget: kind === "copy" ? (current ?? null) : null });
  const asking = state && dialog ? { state, settle, onClose: () => setDialog(null), fallbackFocus: () => optionsButton.current } : null;
  /** The layout a dialog is about was deleted in another window: there is nothing left to ask. */
  const there = state !== null && dialog !== null && layoutInfo(state, dialog.layout) !== null;

  return (
    <div className="ol-ed" onKeyDown={onEditorKey}>
      <div className="ol-toolbar" role="toolbar" aria-label="Overlay layouts">
        <h1 className="ol-title" tabIndex={-1}>
          Overlay layouts
        </h1>
        <LayoutGroups groups={groups} open={group ?? null} offline={offline} onOpen={openGroup} />
        <span className="spacer" />
        <Tooltip text="Undo (Ctrl+Z)">
          <button type="button" className="btn ghost sm" aria-label="Undo" disabled={!history?.canUndo()} onClick={() => void step("undo")}>
            <Icon name="reply" size="sm" /> <span className="ol-tb-word">Undo</span>
          </button>
        </Tooltip>
        <Tooltip text="Redo (Ctrl+Y)">
          <button type="button" className="btn ghost sm" aria-label="Redo" disabled={!history?.canRedo()} onClick={() => void step("redo")}>
            <span className="ol-flip">
              <Icon name="reply" size="sm" />
            </span>{" "}
            <span className="ol-tb-word">Redo</span>
          </button>
        </Tooltip>
        <Tooltip text="Elements snap to edges, centres and each other. Hold Alt while dragging to place freely.">
          <button
            type="button"
            className={snapping ? "btn sm on" : "btn sm"}
            aria-label="Snapping"
            aria-pressed={snapping}
            onClick={() => {
              view.snapping = !snapping;
              setSnapping(!snapping);
            }}
          >
            <Icon name="grid" size="sm" /> <span className="ol-tb-side">Snapping</span>
          </button>
        </Tooltip>
        <Tooltip text="Shows the area that is safe from being cropped">
          <button
            type="button"
            className={safe ? "btn sm on" : "btn sm"}
            aria-label="Safe area"
            aria-pressed={safe}
            onClick={() => {
              view.safe = !safe;
              setSafe(!safe);
            }}
          >
            <Icon name="expand" size="sm" /> <span className="ol-tb-side">Safe area</span>
          </button>
        </Tooltip>
        <Tooltip asWritten text={layoutDemoTip(demo)}>
          <button
            type="button"
            className={demo?.on ? "btn sm on" : "btn sm"}
            aria-label="Demo in OBS"
            aria-pressed={demo?.on ?? false}
            disabled={offline || !demo}
            onClick={() => void bridge.request("layoutDemo.setOn", { on: !demo?.on }).catch(problem)}
          >
            <Icon name="obs" size="sm" /> <span className="ol-tb-side">Demo in OBS</span>
          </button>
        </Tooltip>
        <Tooltip text={chip.tooltip}>
          <span className="ol-chip" tabIndex={0}>
            <Chip tone={chip.tone === "warn" ? "warn" : undefined} icon="obs">
              {chipSize}
              {chipFrom && <span className="ol-chip-from">{` · ${chipFrom}`}</span>}
            </Chip>
          </span>
        </Tooltip>
        {chip.fit && (
          <button type="button" className="btn sm" disabled={offline} onClick={() => void fitCanvas(chip.fit!)}>
            Fit the {several ? "layouts" : "layout"} to it
          </button>
        )}
        <div className="ol-add">
          <MenuButton
            label="Add a widget"
            heading="Add a widget"
            className="ol-add-menu"
            trigger={
              <button ref={addButton} type="button" className="btn sm primary" disabled={offline || !layout}>
                <Icon name="plus" size="sm" /> Add widget
              </button>
            }
            items={() =>
              addMenuItems(
                (type) => widgets.some((w) => w.type === type && !isEffects(w)),
                (type, words) => void add(type, words),
              )
            }
          />
          {pickingCounter && layout && (
            <CounterPicker
              counters={countersToAdd(layout, counterList ?? [])}
              onPick={(choice) => void addCounter(choice)}
              onCancel={() => {
                setPickingCounter(false);
                addButton.current?.focus();
              }}
            />
          )}
        </div>
      </div>

      {state?.hidden && (
        <Banner
          tone="warn"
          icon="eyeoff"
          title="The whole overlay is hidden"
          text="A command or a rule hid it, so nothing on it is seen or heard, and alerts are skipped."
          actions={<Button label="Show it" size="sm" disabled={offline} onClick={() => void showOverlay()} />}
        />
      )}

      {state && <SwapLine state={state} offline={offline} settle={settle} onAsk={() => ask("swap")} />}

      {state && layoutId !== null && (
        <LayoutBar
          state={state}
          open={layoutId}
          offline={offline}
          tabId={tabId}
          panelId={`${ids}-panel`}
          optionsRef={optionsButton}
          crowded={crowdedWords(
            all?.crowded ?? [],
            ownScenes(state, layoutId).map((s) => s.name),
          )}
          settle={settle}
          onOpen={open}
          onDialog={ask}
          onDuplicate={() => void duplicate()}
          onDefault={() => void makeDefault()}
        />
      )}

      <div className="ol-panel" {...(state && layoutId !== null ? { role: "tabpanel", id: `${ids}-panel`, "aria-labelledby": tabId(layoutId) } : {})}>
        {data.problem && !layout ? (
          <p className="ol-problem" role="alert">
            {data.problem}
          </p>
        ) : !layout ? (
          <p className="muted ol-problem">{offline ? "Your layouts show once ShowSteward's background service is connected." : "Reading the overlay…"}</p>
        ) : (
          <div className="ol-cols">
            <div className="ol-canvas-wrap" style={{ ["--op-ratio" as string]: canvas.width / canvas.height }}>
              <div className="row ol-canvas-bar" role="toolbar" aria-label="The drawing">
                <Tooltip text={playTip(hasAlerts, drawing?.alerts.length ?? null)}>
                  <button type="button" className="btn sm" aria-pressed={playing} aria-disabled={!canPlay} onClick={() => canPlay && setPlaying(!playing)}>
                    <Icon name={playing ? "stop" : "play"} size="sm" /> {playing ? "Stop" : "Play"}
                  </button>
                </Tooltip>
                <LayoutTest connection={connection} layout={data.layout} inUse={inUse} counters={counterList} onCounter={counters.put} />
                <span className="spacer" />
                <label className="row small muted ol-seen">
                  Seen in
                  <select
                    className="select"
                    title={themeName === null ? undefined : seenIn === onStream ? `${themeName} (${itsOwn})` : themeName}
                    value={seenIn ?? ""}
                    disabled={offline || seenIn === null}
                    onChange={(e) => setTheme(e.currentTarget.value === onStream ? null : e.currentTarget.value)}
                  >
                    {seenIn === null && <option value="" />}
                    {own.length > 0 && (
                      <optgroup label="Your themes">
                        {own.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.id === onStream ? `${t.name} (${itsOwn})` : t.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <ThemeOptions onStream={onStream} says={itsOwn} />
                  </select>
                </label>
              </div>
              <div
                ref={stageRef}
                className="stage ol-stage"
                tabIndex={-1}
                style={{ aspectRatio: `${canvas.width} / ${canvas.height}` }}
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) select(null);
                }}
              >
                {drawing && drawn && (
                  <StillOverlay key={layoutId} drawing={drawing} layout={drawn} moving={draft?.id ?? null} playing={playing} onTooLong={onTooLong} />
                )}
                {!drawing && notDrawn && <p className="op-note">The overlay couldn't be drawn here. Its elements can still be moved.</p>}
                {safe && (
                  <div className="ol-safe" style={{ inset: `${SAFE_INSET * 100}%` }} aria-hidden="true">
                    <span>Safe area</span>
                  </div>
                )}
                {ordered.map((w) => {
                  const r = at(w);
                  const label = nameOf(w);
                  const whole = wholeIds.has(w.id);
                  const on = w.id === selected;
                  const name = namePlace(r, canvas, nameRoom);
                  const empty = emptyWords(w);
                  return (
                    <div
                      key={`${layoutId}/${w.id}`}
                      className={["ol-ph", on && "sel", whole && "ol-whole", w.locked && "ol-locked", draft?.id === w.id && "moving"].filter(Boolean).join(" ")}
                      style={{
                        left: pct(r.x, canvas.width),
                        top: pct(r.y, canvas.height),
                        width: pct(r.width, canvas.width),
                        height: pct(r.height, canvas.height),
                      }}
                      role="button"
                      tabIndex={whole && !on ? -1 : 0}
                      aria-pressed={on}
                      aria-label={`${label}: ${Math.round(r.x)}, ${Math.round(r.y)}, ${Math.round(r.width)} by ${Math.round(r.height)} pixels${w.locked ? ", locked" : ""}`}
                      aria-describedby={`${ids}-keys`}
                      data-widget={w.id}
                      onPointerDown={(e) => startDrag(e, w, "move")}
                      onPointerMove={onDragMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      onFocus={() => select(w.id)}
                      onKeyDown={(e) => onBoxKey(e, w)}
                    >
                      {empty && <span className="ol-empty">{empty}</span>}
                      {tried?.layout === layoutId && tried.video.widget === w.id && (
                        <SoundsWidgetTried key={tried.video.n} video={tried.video} onEnd={() => setTried(null)} />
                      )}
                      <span className={`ol-name ${name.at}${name.end ? " end" : ""}`} aria-hidden="true">
                        {w.locked && <Icon name="lock" size="sm" />}
                        <span className="t">{label}</span>
                      </span>
                      {on && !w.locked && (
                        <span
                          className="ol-handle"
                          aria-hidden="true"
                          onPointerDown={(e) => startDrag(e, w, "size")}
                          onPointerMove={onDragMove}
                          onPointerUp={endDrag}
                          onPointerCancel={endDrag}
                        />
                      )}
                    </div>
                  );
                })}
                {guide?.vertical != null && <div className="ol-guide-v" style={{ left: pct(guide.vertical, canvas.width) }} aria-hidden="true" />}
                {guide?.horizontal != null && <div className="ol-guide-h" style={{ top: pct(guide.horizontal, canvas.height) }} aria-hidden="true" />}
                {guide?.note && draft && <SnapTip rect={draft.rect} canvas={canvas} note={guide.note} />}
              </div>
              <p className="small muted ol-caption">
                {seen === null || onStream === null
                  ? "Drawn by the overlay itself, with made-up names. Click a widget to set it up."
                  : offStream
                    ? `Only here. On stream these layouts have ${themeNameOf(onStream, own) ?? "their own theme"}.`
                    : `Only here. Your stream stays on ${themeNameOf(onStream, own) ?? "its own theme"}.`}
              </p>
              <div className="row small muted ol-foot">
                <span className="grow ol-foot-words">
                  <b>{foot?.strong}</b>
                  {foot?.text}
                </span>
                <span id={`${ids}-keys`}>Arrow keys nudge by 1 px, Shift for 10. Enter opens its settings</span>
              </div>
            </div>

            <aside ref={sideRef} className="ol-side" data-open={opened && (current !== undefined || missing !== null) ? "" : undefined}>
              <section ref={propsRef} className="ol-props" aria-label={current ? `${labelOf(current)}: settings` : "The selected widget"}>
                {current && changes.layout && state && layoutId !== null ? (
                  <WidgetPanel
                    key={`${layoutId}/${current.id}`}
                    {...{ connection, state, layoutId, contents, themes, drawing, changes, nameOf, headingRef }}
                    counters={counterList}
                    tooLong={tooLong.has(current.id)}
                    layout={changes.layout}
                    widget={current}
                    name={labelOf(current)}
                    theme={themeName === null ? null : { name: themeName, route: `${THEMES_ROUTE}/${seenIn}/alerts` }}
                    onAll={openList}
                    onShow={() => toggle(current, "visible")}
                    onChange={(label, after, before) => void change(label, after, before)}
                    onMove={moveTo}
                    onReset={() => void reset(current)}
                    onCopy={() => ask("copy")}
                    onRemove={isAddable(current.type) && !isEffects(current) ? () => void remove(current) : null}
                    onTry={(video) => setTried({ layout: layoutId, video })}
                  />
                ) : missing !== null ? (
                  <MissingWidget
                    {...{ connection, headingRef }}
                    type={missing}
                    layoutName={name}
                    several={many}
                    onAll={openList}
                    onAdd={() => void add(missing, spell([...ADD_MENU, ...ONE_PER_MENU].find((m) => m.type === missing)?.added ?? ""), true)}
                  />
                ) : (
                  <p className="small muted">Pick one to change what it does.</p>
                )}
              </section>
              <section ref={listRef} className="ol-list-col" aria-labelledby={`${ids}-list`}>
                <div className="row ol-list-head">
                  <h2 id={`${ids}-list`}>In this layout</h2>
                  <span className="spacer" />
                  <span className="small dim">top is in front</span>
                </div>
                {listed.length === 0 && !effects && <p className="small muted ol-list-note">Nothing yet. Add widget puts something in it.</p>}
                <ElementList
                  key={layoutId}
                  layoutName={name}
                  widgets={widgets}
                  placed={parts.placed}
                  whole={parts.whole}
                  effects={effects}
                  nameOf={nameOf}
                  selected={selected}
                  onSelect={select}
                  onOpen={openSettings}
                  onToggle={toggle}
                  onMove={moveTo}
                />
                {listed.length > 0 && <p className="small muted ol-list-note ol-list-hint">Pick one to change what it does.</p>}
              </section>
            </aside>
          </div>
        )}
      </div>

      {asking && dialog && (
        <>
          {dialog.kind === "new" && layoutId !== null && <NewLayoutDialog {...asking} editing={layoutId} onCreated={open} />}
          {dialog.kind === "scenes" && there && <ScenesDialog {...asking} layout={dialog.layout} />}
          {dialog.kind === "rename" && there && <RenameDialog {...asking} layout={dialog.layout} />}
          {dialog.kind === "delete" && <DeleteDialog {...asking} layout={dialog.layout} onRestored={open} />}
          {dialog.kind === "source" && there && (
            <SourceDialog
              {...asking}
              layout={dialog.layout}
              canvas={canvas}
              onScenes={() => setDialog({ kind: "scenes", layout: dialog.layout, widget: null })}
              onSwap={() => setDialog({ kind: "swap", layout: "", widget: null })}
            />
          )}
          {dialog.kind === "swap" && <SwapDialog {...asking} />}
          {dialog.kind === "copy" && there && dialog.widget && (
            <CopyDialog connection={connection} state={asking.state} from={dialog.layout} widget={dialog.widget} onClose={asking.onClose} />
          )}
        </>
      )}
    </div>
  );
}

/** The note beside a dragged element saying what it snapped to. */
function SnapTip({ rect, canvas, note }: { rect: Rect; canvas: Canvas; note: string }): ReactElement {
  const right = (rect.x + rect.width) / canvas.width;
  const left = right > 0.68 ? Math.max(0.01, rect.x / canvas.width - 0.27) : right + 0.015;
  return (
    <span
      className="tip ol-tip"
      role="status"
      style={{ left: `${left * 100}%`, top: `${Math.min(0.85, Math.max(0.02, rect.y / canvas.height + 0.05)) * 100}%` }}
    >
      {note}
    </span>
  );
}

/** The canvas size OBS uses, when OBS is connected (obs.planSources reads it). */
function useObsCanvas(connection: ConnectionState | null): Canvas | null {
  const bridge = useBridge();
  const obs = useTopic("obs.state");
  const [size, setSize] = useState<Canvas | null>(null);
  const connected = obs?.status === "connected";
  useEffect(() => {
    if (connection !== "connected" || !connected) {
      setSize(null);
      return;
    }
    // OBS doesn't say when its canvas changes, so it is asked again on coming back from there.
    return askOnReturn(
      () => bridge.request("obs.planSources", {}),
      (plan) => setSize(plan?.canvas ?? null),
    );
  }, [bridge, connection, connected]);
  return size;
}

// ---------- the list ----------

/** A row's eye or lock: the mouse's way to them. The keyboard's is Space or L on the row, so they are not Tab stops (UX-072). */
function RowButton({
  label,
  tip,
  on,
  icon,
  onPress,
}: {
  label: string;
  tip: string;
  on: boolean;
  icon: "eye" | "eyeoff" | "lock";
  onPress: () => void;
}): ReactElement {
  return (
    <Tooltip text={tip}>
      <button
        type="button"
        tabIndex={-1}
        className={on ? "btn ghost icon sm on" : "btn ghost icon sm"}
        aria-label={label}
        aria-pressed={on}
        // The row keeps the focus, and a press here does not pick the row.
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          onPress();
        }}
      >
        <Icon name={icon} size="sm" />
      </button>
    </Tooltip>
  );
}

/**
 * "In this layout" (UX-071, UX-072): the elements placed on the canvas, front first, then those that
 * fill the whole canvas with Effects. One Tab stop: Up and Down move between rows (and pick the
 * element), Enter opens its settings, Space shows or hides it, L locks it, Alt+Up and Alt+Down move it forward or back. Rows
 * also drag to change the order. More than 12 elements and a Find box narrows the list by name.
 */
function ElementList({
  layoutName,
  widgets,
  placed,
  whole,
  effects,
  nameOf,
  selected,
  onSelect,
  onOpen,
  onToggle,
  onMove,
}: {
  layoutName: string;
  widgets: readonly PlayerWidget[];
  placed: readonly PlayerWidget[];
  whole: readonly PlayerWidget[];
  effects: PlayerWidget | undefined;
  nameOf: (w: PlayerWidget) => string;
  selected: string | null;
  onSelect: (id: string) => void;
  /** Its settings; `key`: with Enter, so the focus goes to them. */
  onOpen: (id: string, key: boolean) => void;
  onToggle: (w: PlayerWidget, field: "visible" | "locked") => void;
  onMove: (w: PlayerWidget, to: number, label: string) => void;
}): ReactElement {
  const ids = useId();
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  /** A row moved with Alt+Up or Alt+Down: redrawing the list in its new order can take the focus off it. */
  const moved = useRef<{ id: string; until: number } | null>(null);

  const count = placed.length + whole.length;
  const q = count > FIND_AFTER ? query : "";
  const shownPlaced = placed.filter((w) => findsName(nameOf(w), q));
  const shownWhole = whole.filter((w) => findsName(nameOf(w), q));
  const showEffects = effects !== undefined && findsName("Effects", q);
  const order = [...shownPlaced, ...shownWhole, ...(effects && showEffects ? [effects] : [])].map((w) => w.id);
  const active = selected !== null && order.includes(selected) ? selected : (order[0] ?? null);

  useLayoutEffect(() => {
    const m = moved.current;
    if (!m) return;
    if (Date.now() > m.until) moved.current = null;
    else if (!document.activeElement || document.activeElement === document.body) rows.current.get(m.id)?.focus();
  });

  const focusRow = (id: string | undefined): void => {
    if (id !== undefined) rows.current.get(id)?.focus();
  };
  const listedAt = (id: string): number => listedWidgets(widgets).findIndex((w) => w.id === id);

  const onKey = (event: KeyboardEvent<HTMLDivElement>, w: PlayerWidget): void => {
    if (event.target !== event.currentTarget) return;
    const at = order.indexOf(w.id);
    const fx = isEffects(w);
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      if (fx) return;
      const up = event.key === "ArrowUp";
      const part = (shownPlaced.some((x) => x.id === w.id) ? shownPlaced : shownWhole).map((x) => x.id);
      const to = stepPlace(widgets, part, w.id, up ? -1 : 1);
      if (to === null) return;
      moved.current = { id: w.id, until: Date.now() + 3000 };
      onMove(w, to, `moved ${nameOf(w)} ${up ? "forward" : "back"}`);
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const go = (id: string | undefined): void => {
      event.preventDefault();
      focusRow(id);
    };
    if (event.key === "ArrowDown") go(order[at + 1]);
    else if (event.key === "ArrowUp") go(order[at - 1]);
    else if (event.key === "Home") go(order[0]);
    else if (event.key === "End") go(order.at(-1));
    else if (event.key === "Enter") {
      event.preventDefault();
      onOpen(w.id, true);
    } else if (event.key === " ") {
      event.preventDefault();
      onToggle(w, "visible");
    } else if (event.key.toLowerCase() === "l" && !fx) {
      event.preventDefault();
      onToggle(w, "locked");
    }
  };

  const row = (w: PlayerWidget): ReactElement => {
    const fx = isEffects(w);
    const name = fx ? "Effects" : nameOf(w);
    const on = w.id === selected;
    return (
      <div
        key={w.id}
        ref={(el) => {
          if (el) rows.current.set(w.id, el);
          else rows.current.delete(w.id);
        }}
        role="option"
        aria-selected={on}
        aria-label={`${name}${w.visible ? "" : ", hidden"}${w.locked ? ", locked" : ""}`}
        tabIndex={w.id === active ? 0 : -1}
        className={[
          "item",
          "hover",
          "ol-item",
          fx ? "ol-effects" : "",
          on ? "on" : "",
          w.visible ? "" : "ol-hidden",
          over === w.id && dragging ? "ol-drop" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        draggable={!fx}
        onDragStart={(e) => {
          setDragging(w.id);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", w.id);
        }}
        onDragOver={(e) => {
          if (!dragging || fx) return;
          e.preventDefault();
          setOver(w.id);
        }}
        onDragLeave={() => setOver(null)}
        onDrop={(e) => {
          e.preventDefault();
          const moving = widgets.find((x) => x.id === dragging);
          const to = listedAt(w.id);
          if (moving && to >= 0 && moving.id !== w.id) onMove(moving, to, `moved ${nameOf(moving)} ${to < listedAt(moving.id) ? "forward" : "back"}`);
          setDragging(null);
          setOver(null);
        }}
        onDragEnd={() => {
          setDragging(null);
          setOver(null);
        }}
        onClick={() => onOpen(w.id, false)}
        onFocus={(e) => {
          if (e.target === e.currentTarget && !on) onSelect(w.id);
        }}
        onKeyDown={(e) => onKey(e, w)}
      >
        <Icon name={fx ? "expand" : "grip"} size="sm" className="dim ol-grip" />
        <span className="ol-item-name" title={name}>
          <Icon name={fx ? "sparkle" : widgetIcon(w)} size="sm" />
          <span className="grow t truncate">{name}</span>
        </span>
        <RowButton
          label={`Show ${name} in this layout`}
          tip={w.visible ? "Show or hide (Space)" : "Hidden. Click to show"}
          on={w.visible}
          icon={w.visible ? "eye" : "eyeoff"}
          onPress={() => onToggle(w, "visible")}
        />
        {!fx && (
          <RowButton
            label={`Lock ${name} in place`}
            tip={w.locked ? "Locked. Click to unlock" : "Lock in place (L)"}
            on={w.locked === true}
            icon="lock"
            onPress={() => onToggle(w, "locked")}
          />
        )}
      </div>
    );
  };

  return (
    <>
      {count > FIND_AFTER && (
        <div className="search ol-find">
          <Icon name="search" size="sm" />
          <input
            className="input"
            type="search"
            placeholder={findWords(count)}
            aria-label={`Find an element in ${layoutName}`}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowDown" || order.length === 0) return;
              e.preventDefault();
              focusRow(order[0]);
            }}
          />
        </div>
      )}
      {order.length === 0 && q.trim() !== "" && <p className="small muted ol-list-note">No element here has “{q.trim()}” in its name.</p>}
      <div className="ol-list" role="listbox" aria-label={`Elements in ${layoutName}`} aria-describedby={`${ids}-keys`} hidden={order.length === 0}>
        {shownPlaced.map(row)}
        {(shownWhole.length > 0 || showEffects) && (
          <div className="ol-list-whole" role="group" aria-labelledby={`${ids}-whole`}>
            <div className="ovs-cap ol-list-sub" id={`${ids}-whole`}>
              Fills the whole canvas
            </div>
            {shownWhole.map(row)}
            {effects && showEffects && row(effects)}
          </div>
        )}
      </div>
      <span className="sr-only" id={`${ids}-keys`}>
        Up and Down move between elements. Enter opens an element's settings, Space shows or hides one, L locks it, and Alt with Up or Down moves it forward or
        back.
      </span>
      {effects && showEffects && (
        <p className="small dim ol-list-note">
          {effects.visible
            ? "Animations from commands and channel rewards. Hide them in a layout where they'd get in the way."
            : "Hidden here: a command still replies in chat, but its animation and sound don't play."}
        </p>
      )}
    </>
  );
}

/**
 * "Add widget", "Counter": which counter goes in the layout. The streamer's counters that are not
 * in it yet, or a new one by name (S-27's New counter, with the rest set on the Counters page).
 */
function CounterPicker({
  counters,
  onPick,
  onCancel,
}: {
  counters: readonly CounterView[];
  onPick: (choice: { id: string; name: string } | { name: string }) => void;
  onCancel: () => void;
}): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<string>(counters[0]?.id ?? "new");
  const [name, setName] = useState("");
  const picked = counters.find((c) => c.id === chosen);
  const ready = picked !== undefined || name.trim().length > 0;
  const result = useRef<{ id: string; name: string } | { name: string } | null>(null);
  const finish = (): void => {
    if (!ready) return;
    result.current = picked ? { id: picked.id, name: picked.name } : { name: name.trim() };
    dialog.current?.close("add");
  };
  return (
    <Dialog
      ref={dialog}
      labelledBy={`${ids}-title`}
      onClose={() => {
        if (result.current) onPick(result.current);
        else onCancel();
      }}
    >
      <h2 id={`${ids}-title`}>Which counter?</h2>
      <form
        className="col ol-counter-pick"
        onSubmit={(e) => {
          e.preventDefault();
          finish();
        }}
      >
        <div role="radiogroup" aria-labelledby={`${ids}-title`} className="col">
          {counters.map((c) => (
            <label key={c.id} className="row">
              <input type="radio" className="radio" name={`${ids}-counter`} checked={chosen === c.id} onChange={() => setChosen(c.id)} />
              <span className="grow">{c.name}</span>
              <span className="muted small">{c.value.toLocaleString("en-GB")}</span>
            </label>
          ))}
          <label className="row">
            <input type="radio" className="radio" name={`${ids}-counter`} checked={chosen === "new"} onChange={() => setChosen("new")} />
            <span className="grow">A new counter</span>
          </label>
        </div>
        {chosen === "new" && (
          <div className="field">
            <label htmlFor={`${ids}-name`}>Name</label>
            <input
              id={`${ids}-name`}
              className="input"
              value={name}
              maxLength={40}
              placeholder="Deaths"
              autoFocus
              onChange={(e) => setName(e.currentTarget.value)}
            />
            <span className="help">It starts at 0. Its chat command and the rest are on the Counters page.</span>
          </div>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("")}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!ready}>
            Add
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * "Add a widget": the mock-up's menu, in the shared menu (UX-004), so it stays inside the window and scrolls
 * when the window is short. `has` says whether the layout has one of a kind already (those can't be added twice).
 */
function addMenuItems(has: (type: AddableWidgetType) => boolean, onPick: (type: AddableWidgetType, words: string) => void): MenuItem[] {
  const items: MenuItem[] = [];
  if (!has(ALERTS_MENU.type))
    items.push({ label: ALERTS_MENU.label, icon: ALERTS_MENU.icon, hint: ALERTS_MENU.hint, onSelect: () => onPick(ALERTS_MENU.type, "") });
  for (const item of ADD_MENU) items.push({ label: item.label, icon: item.icon, onSelect: () => onPick(item.type, spell(item.added)) });
  ONE_PER_MENU.forEach((item, i) =>
    items.push(
      has(item.type)
        ? { label: item.label, icon: item.icon, divider: i === 0, later: "already in this layout" }
        : { label: item.label, icon: item.icon, divider: i === 0, hint: item.hint, onSelect: () => onPick(item.type, spell(item.added)) },
    ),
  );
  items.push({ label: "Another chat box", icon: "chat", divider: true, onSelect: () => onPick("chat", "A second chat box added") });
  return items;
}
