/** A one-layout overlay in memory, for tests of what uses the overlay module. Not exported from the package. */
import type { PlayerState, PlayerWidget } from "@showsteward/protocol";
import { MAIN_LAYOUT, type SavedOverlay } from "../overlay/index.js";
import type { FoundWidget, NewWidget, OnOverlay, WidgetChanges } from "../overlay/index.js";

export const pageState = (widgets: readonly PlayerWidget[], id = MAIN_LAYOUT): PlayerState => ({
  layout: { id, canvas: { width: 1920, height: 1080 }, widgets: [...widgets] },
});

export function memoryOverlay(widgets: readonly PlayerWidget[] = []) {
  let now: readonly PlayerWidget[] = widgets;
  let hidden = false;
  const listeners = new Set<(state: PlayerState) => void>();
  const state = (): PlayerState => ({ ...pageState(now), ...(hidden ? { hidden: true } : {}) });
  const changed = (): void => {
    for (const listener of listeners) listener(state());
  };
  const set = (next: readonly PlayerWidget[]): void => {
    now = next;
    changed();
  };
  const unseen = (what: OnOverlay): boolean => hidden || (what !== "sounds" && !now.some((w) => w.type === what && w.visible));
  return {
    widgets: (): readonly PlayerWidget[] => now,
    set,
    state,
    /** Hides or shows the whole overlay. */
    hide(to = true): void {
      hidden = to;
      changed();
    },
    cannotShow: (what: OnOverlay): string | null => (unseen(what) ? `Not shown: ${what} can't be seen` : null),
    notOnStream: (what: OnOverlay): string | null => (unseen(what) ? `Viewers can't see ${what} now.` : null),
    saved: (): SavedOverlay => ({
      canvas: { width: 1920, height: 1080 },
      layouts: [{ id: MAIN_LAYOUT, name: "Main", widgets: [...now], number: 1 }],
      defaultLayout: MAIN_LAYOUT,
      scenes: [],
      perLayout: true,
    }),
    subscribe: (listener: (state: PlayerState) => void) => (listeners.add(listener), () => void listeners.delete(listener)),
    find(which: (widget: PlayerWidget) => boolean): FoundWidget | undefined {
      const widget = now.find(which);
      return widget && { layout: MAIN_LAYOUT, widget };
    },
    addWidget(input: NewWidget): Promise<PlayerWidget> {
      const widget: PlayerWidget = { layer: 0, visible: true, props: {}, ...input, id: input.id ?? "added" };
      set([...now, widget]);
      return Promise.resolve(widget);
    },
    updateWidget(id: string, changes: WidgetChanges): Promise<PlayerWidget> {
      set(now.map((w) => (w.id === id ? { ...w, ...changes } : w)));
      return Promise.resolve(now.find((w) => w.id === id)!);
    },
    updateEvery(which: (widget: PlayerWidget) => boolean, change: (widget: PlayerWidget) => WidgetChanges): Promise<void> {
      set(now.map((w) => (which(w) ? { ...w, ...change(w) } : w)));
      return Promise.resolve();
    },
    removeWidget(id: string): Promise<void> {
      set(now.filter((w) => w.id !== id));
      return Promise.resolve();
    },
  };
}
