/**
 * "Show on stream" (S-28, D-27; decision 36): a counter is on stream while a layout has its counter
 * widget, shown. On shows it in every layout that has it, and puts it in the layout showing now when
 * that one has none (decision record 47); off hides it in all of them.
 *
 * S-28's "Where" is one of nine places on the canvas. The widget's box sits a small margin in from
 * that place's edges and its card hugs the same side (the widget's `align` and `valign`), so a card
 * at top right stays at top right as the number grows. S-28's "Line up" is how the label and the
 * number line up inside the card (`textAlign`), and "Number size" the number's size (`fontSize`),
 * which also sizes the box. A widget moved anywhere else (the overlay editor, later) is "custom":
 * changing its size then keeps its top-left corner.
 *
 * Rehearsal (D-47): a counter a rehearsal shows or hides is only shown so, in what goes to the overlay
 * (`withPretend`). The layouts are never changed for it, so nothing is put back when the rehearsal ends.
 */
import { COUNTER_POSITIONS, type CounterAlign, type CounterPlacement, type CounterPosition, type PlayerState, type PlayerWidget } from "@showsteward/protocol";
import type { NewWidget, SavedOverlay, WidgetChanges } from "../overlay/index.js";
import { COUNTER_WIDGET_TYPE } from "./overlay.js";

/** What placing needs from the overlay layout module. */
export interface CounterOverlayPort {
  state(): PlayerState;
  saved(): Pick<SavedOverlay, "layouts" | "groups">;
  find(which: (widget: PlayerWidget) => boolean): { widget: PlayerWidget } | undefined;
  addWidget(widget: NewWidget): Promise<PlayerWidget>;
  updateWidget(id: string, changes: WidgetChanges): Promise<PlayerWidget>;
  updateEvery(which: (widget: PlayerWidget) => boolean, change: (widget: PlayerWidget) => WidgetChanges): Promise<void>;
  removeWidget(id: string, layout: string): Promise<void>;
}

export const DEFAULT_COUNTER_FONT_SIZE = 96;
/** Between the widget's box and the canvas edge; the widget keeps its own room inside for the glow. */
export const COUNTER_EDGE_MARGIN = 24;
/** Above chat (5), below the alert and effect stages (10, 11). */
export const COUNTER_LAYER = 6;
/** The order free places are offered in for a new counter: down the right, then down the left. */
const FREE_ORDER: readonly CounterPosition[] = ["top-right", "right", "bottom-right", "top-left", "left", "bottom-left", "top", "bottom", "middle"];

/** The widget's id for a counter. */
export const counterWidgetId = (counter: string): string => `counter-${counter}`;

/** The box for a number of this size: room for about nine digits with separators, the label and the bump. */
export function counterBoxSize(fontSize: number): { width: number; height: number } {
  return { width: Math.round(fontSize * 4.6 + 96), height: Math.round(fontSize * 1.1 + 120) };
}

/** Where the box goes for a place on the canvas. */
export function counterBoxAt(
  position: CounterPosition,
  size: { width: number; height: number },
  canvas: { width: number; height: number },
): { x: number; y: number } {
  const [row, column] = parts(position);
  const m = COUNTER_EDGE_MARGIN;
  const x = column === "left" ? m : column === "right" ? canvas.width - size.width - m : Math.round((canvas.width - size.width) / 2);
  const y = row === "top" ? m : row === "bottom" ? canvas.height - size.height - m : Math.round((canvas.height - size.height) / 2);
  return { x, y };
}

/** "top-right" -> ["top", "right"]; "right" -> ["middle", "right"]; "top" -> ["top", "center"]. */
function parts(position: CounterPosition): ["top" | "middle" | "bottom", "left" | "center" | "right"] {
  switch (position) {
    case "top":
      return ["top", "center"];
    case "bottom":
      return ["bottom", "center"];
    case "left":
      return ["middle", "left"];
    case "right":
      return ["middle", "right"];
    case "middle":
      return ["middle", "center"];
    default: {
      const [row, column] = position.split("-") as ["top" | "bottom", "left" | "right"];
      return [row, column];
    }
  }
}

const fontSizeOf = (widget: PlayerWidget): number => (typeof widget.props.fontSize === "number" ? widget.props.fontSize : DEFAULT_COUNTER_FONT_SIZE);
const textAlignOf = (widget: PlayerWidget): CounterAlign =>
  widget.props.textAlign === "left" || widget.props.textAlign === "right" ? widget.props.textAlign : "center";

/** Which of the nine places a widget sits at, or "custom". */
export function positionOf(widget: PlayerWidget, canvas: { width: number; height: number }): CounterPosition | "custom" {
  const size = { width: widget.width, height: widget.height };
  return (
    COUNTER_POSITIONS.find((p) => {
      const at = counterBoxAt(p, size, canvas);
      return Math.abs(at.x - widget.x) <= 1 && Math.abs(at.y - widget.y) <= 1;
    }) ?? "custom"
  );
}

const isCounter =
  (counter: string) =>
  (w: PlayerWidget): boolean =>
    w.type === COUNTER_WIDGET_TYPE && w.props.counter === counter;

/**
 * The counter's widget in the layout showing, shown or hidden. "Show on stream" off hides the widget
 * rather than removing it, so switching it on again puts the counter back where it was, the same size.
 */
export function counterWidgetOf(state: PlayerState, counter: string): PlayerWidget | undefined {
  return state.layout.widgets.find(isCounter(counter));
}

const placed = (widget: PlayerWidget, canvas: { width: number; height: number }): CounterPlacement => ({
  position: positionOf(widget, canvas),
  align: textAlignOf(widget),
  fontSize: fontSizeOf(widget),
});

/** The widget's own settings for a place, a line-up and a size. */
function widgetProps(counter: string, position: CounterPosition | "custom", textAlign: CounterAlign, fontSize: number, previous: Record<string, unknown> = {}) {
  const [row, column] = position === "custom" ? ["middle", "center"] : parts(position);
  const { label: _l, value: _v, ...own } = previous;
  return {
    ...own,
    counter,
    align: position === "custom" ? (own.align ?? "center") : column,
    valign: position === "custom" ? (own.valign ?? "middle") : row,
    textAlign,
    fontSize,
  };
}

export interface CounterPlaceRequest {
  show: boolean;
  position?: CounterPosition;
  align?: CounterAlign;
  fontSize?: number;
}

export interface CounterPlacer {
  placement(counter: string): CounterPlacement | null;
  isShown(counter: string): boolean;
  /** Puts a counter on stream (where it was, or the first free place, unless given one) or hides it. */
  place(counter: string, request: CounterPlaceRequest): Promise<CounterPlacement | null>;
  /** Takes every widget of a counter off the layout (the counter is being deleted). */
  removeAll(counter: string): Promise<void>;
  /** The first of the nine places no counter uses. */
  firstFree(): CounterPosition;
  /** "Show or hide a counter" in a rehearsal's run: only while the rehearsal lasts, and never saved. Nothing, once it is over. */
  pretend(counter: string, show: boolean): void;
  /** On stream now, a rehearsal's showing and hiding counted: what "toggle" goes by. */
  onStreamNow(counter: string): boolean;
  /** What goes to the overlay, with what a rehearsal has shown and hidden. */
  withPretend(state: PlayerState): PlayerState;
}

export interface CounterPlacerDeps {
  rehearsal: { active(): boolean; subscribe(listener: (active: boolean) => void): () => void };
  /** What `withPretend` gives has changed: the overlay is sent its state again. */
  onPretend: () => void;
}

export function createCounterPlacer(overlay: CounterOverlayPort, deps?: CounterPlacerDeps): CounterPlacer {
  /** Counters the rehearsal running now has shown (true) or hidden. */
  const pretended = new Map<string, boolean>();
  // A rehearsal starting or ending drops what the last one did.
  deps?.rehearsal.subscribe(() => {
    if (pretended.size === 0) return;
    pretended.clear();
    deps.onPretend();
  });

  /** A counter's new widget in the layout `state` shows, with the size and line-up it has in another one. */
  function newWidget(counter: string, state: PlayerState, position: CounterPosition, like: PlayerWidget | undefined, request: Partial<CounterPlaceRequest>) {
    const fontSize = request.fontSize ?? (like ? fontSizeOf(like) : DEFAULT_COUNTER_FONT_SIZE);
    const textAlign = request.align ?? (like ? textAlignOf(like) : "center");
    const size = counterBoxSize(fontSize);
    return {
      type: COUNTER_WIDGET_TYPE,
      ...counterBoxAt(position, size, state.layout.canvas),
      ...size,
      layer: COUNTER_LAYER,
      visible: true,
      props: widgetProps(counter, position, textAlign, fontSize),
    };
  }

  const firstFree = (): CounterPosition => {
    const state = overlay.state();
    const used = new Set(state.layout.widgets.filter((w) => w.type === COUNTER_WIDGET_TYPE && w.visible).map((w) => positionOf(w, state.layout.canvas)));
    return FREE_ORDER.find((p) => !used.has(p)) ?? "top-right";
  };

  const canvas = (): { width: number; height: number } => overlay.state().layout.canvas;
  /** How a counter shows on stream, or null when it does not: in the layout showing, else another one that has it. */
  const placement = (counter: string): CounterPlacement | null => {
    const found = overlay.find((w) => isCounter(counter)(w) && w.visible);
    return found ? placed(found.widget, canvas()) : null;
  };

  return {
    placement,
    isShown: (counter) => placement(counter) !== null,
    firstFree,

    pretend(counter, show) {
      // Late, after its rehearsal ended.
      if (!deps || !deps.rehearsal.active()) return;
      if (pretended.get(counter) === show) return;
      pretended.set(counter, show);
      deps.onPretend();
    },

    onStreamNow: (counter) => pretended.get(counter) ?? placement(counter) !== null,

    withPretend(state) {
      if (pretended.size === 0) return state;
      let widgets = state.layout.widgets.map((w) => {
        const show = w.type === COUNTER_WIDGET_TYPE && typeof w.props.counter === "string" ? pretended.get(w.props.counter) : undefined;
        return show === undefined || show === w.visible ? w : { ...w, visible: show };
      });
      for (const [counter, show] of pretended) {
        if (!show || widgets.some(isCounter(counter))) continue;
        const used = new Set(widgets.filter((w) => w.type === COUNTER_WIDGET_TYPE && w.visible).map((w) => positionOf(w, state.layout.canvas)));
        const position = FREE_ORDER.find((p) => !used.has(p)) ?? "top-right";
        const like = overlay.find(isCounter(counter))?.widget;
        widgets = [...widgets, { id: `rehearsal-${counter}`, ...newWidget(counter, state, position, like, {}) }];
      }
      return { ...state, layout: { ...state.layout, widgets } };
    },

    async place(counter, request) {
      // The streamer's own press, or a real viewer's: it is how things are, in the rehearsal too.
      if (pretended.delete(counter)) deps?.onPretend();
      if (!request.show) {
        await overlay.updateEvery(isCounter(counter), () => ({ visible: false }));
        return null;
      }
      const here = counterWidgetOf(overlay.state(), counter);
      // Its size and line-up in another layout come with it to this one.
      const like = here ?? overlay.find(isCounter(counter))?.widget;
      const fontSize = request.fontSize ?? (like ? fontSizeOf(like) : DEFAULT_COUNTER_FONT_SIZE);
      const textAlign = request.align ?? (like ? textAlignOf(like) : "center");
      const size = counterBoxSize(fontSize);
      if (!here) {
        const position = request.position ?? firstFree();
        const taken = new Set(overlay.state().layout.widgets.map((w) => w.id));
        const id = like?.id ?? counterWidgetId(counter);
        await overlay.addWidget({ ...(taken.has(id) ? {} : { id }), ...newWidget(counter, overlay.state(), position, like, request) });
      } else {
        const was = positionOf(here, canvas());
        const position = request.position ?? was;
        const at = position === "custom" ? { x: here.x, y: here.y } : counterBoxAt(position, size, canvas());
        await overlay.updateWidget(here.id, { ...at, ...size, visible: true, props: widgetProps(counter, position, textAlign, fontSize, here.props) });
      }
      await overlay.updateEvery(isCounter(counter), () => ({ visible: true }));
      return placement(counter);
    },

    async removeAll(counter) {
      pretended.delete(counter);
      // Those of every layout group (decision 77): the counter has gone, whichever game is picked.
      const { layouts, groups = [] } = overlay.saved();
      for (const layout of [...layouts, ...groups.flatMap((g) => g.layouts)]) {
        for (const widget of layout.widgets.filter(isCounter(counter))) await overlay.removeWidget(widget.id, layout.id);
      }
    },
  };
}
