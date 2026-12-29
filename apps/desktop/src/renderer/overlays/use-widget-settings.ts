/**
 * Changing a widget's settings in the layout that is open (S-O03, on Overlay layouts). Each change saves at once and shows at
 * once: the ones on their way to the Core lie over what it last said, and an answer to an older change never replaces a
 * newer one's.
 */
import { useMemo, useRef, useState } from "react";
import type { PlayerLayout, PlayerWidget } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { layoutName, showingNow, type GroupLayoutsState } from "./layouts-format.js";
import type { LayoutData } from "./overlay-frame.js";
import { withPatches, type SentPatch } from "./overlays-format.js";
import type { Save } from "./widget-rows.js";

export interface WidgetChanges {
  /** The open layout with what is being saved. */
  readonly layout: PlayerLayout | null;
  readonly save: (id: string) => Save;
  /** Starts a countdown, or stops it (null). */
  readonly setCountdown: (id: string, seconds: number | null) => Promise<void>;
}

export function useWidgetSettings(
  data: LayoutData,
  layoutId: string | null,
  state: GroupLayoutsState | null,
  contents: ReadonlyMap<string, readonly PlayerWidget[]> | null,
): WidgetChanges {
  const bridge = useBridge();
  const toaster = useToaster();
  /** On their way to the Core, oldest first. */
  const [sending, setSending] = useState<readonly (SentPatch & { layout: string })[]>([]);
  const sent = useRef(0);
  /** The newest change each widget of each layout has had an answer to. */
  const answered = useRef(new Map<string, number>());

  /** Its settings as the Core saved them; where it is, is the canvas's to say. */
  const take = (of: string, { id, props }: PlayerWidget): void => {
    const now = data.now();
    if (now?.id !== of) return;
    data.set(of, { ...now, widgets: now.widgets.map((w) => (w.id === id ? { ...w, props } : w)) });
    // That is newer than a reading on its way, which would have had what another window changed: it is read again.
    void data.reload();
  };

  const save =
    (id: string): Save =>
    async (patch) => {
      if (layoutId === null) return false;
      const n = ++sent.current;
      setSending((all) => [...all, { n, layout: layoutId, id, patch }]);
      const props = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
      const remove = Object.keys(patch).filter((key) => patch[key] === undefined);
      try {
        const saved = await bridge.request("overlayWidgets.setProps", { layout: layoutId, id, props, merge: true, ...(remove.length ? { remove } : {}) });
        const key = `${layoutId}/${id}`;
        if (n > (answered.current.get(key) ?? 0)) {
          answered.current.set(key, n);
          take(layoutId, saved);
        }
        return true;
      } catch (err) {
        toaster.show({ kind: "problem", title: "Not saved", text: failureText(err, "save") });
        return false;
      } finally {
        setSending((all) => all.filter((s) => s.n !== n));
      }
    };

  const setCountdown = async (id: string, seconds: number | null): Promise<void> => {
    if (layoutId === null || !state) return;
    try {
      take(layoutId, await bridge.request("overlayWidgets.setCountdown", { layout: layoutId, id, seconds }));
      // A countdown that is in several layouts runs in all of them.
      const on = showingNow(state);
      const live = on !== null && (on === layoutId || contents?.get(on)?.some((w) => w.id === id) === true);
      const text = live ? "It is live in OBS." : on === null ? undefined : `${layoutName(state, layoutId)} isn't showing at the moment.`;
      toaster.show({ kind: "done", title: seconds === null ? "Countdown stopped" : "Countdown started", ...(text ? { text } : {}) });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Nothing changed", text: failureText(err, "change") });
    }
  };

  const layout = useMemo(() => {
    const now = data.layout;
    const mine = sending.filter((s) => s.layout === now?.id);
    return now && mine.length > 0 ? { ...now, widgets: withPatches(now.widgets, mine) } : now;
  }, [data.layout, sending]);
  return { layout, save, setCountdown };
}
