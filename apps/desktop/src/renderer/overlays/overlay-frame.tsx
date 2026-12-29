/**
 * The overlay screens' data (S-O02, S-O03, S-O19 to S-O22; decision record 47):
 *
 *   useLayouts         every layout of the group in use, every scene and which is showing (`overlayLayouts.state`)
 *   useGroupLayouts    the same for any group of layouts (decision 77), in use or not
 *   useOverlayLayout   one layout's widgets, followed through `settings.changed`
 *   useLayoutContents  the widgets of every layout, for "which layouts have this one"
 *   layoutHistory      Undo and Redo, one for each layout, kept while the window is open
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameLayoutsState, OverlayLayoutsState, PlayerLayout, PlayerWidget } from "@showsteward/protocol";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { createHistory, type History } from "./layout-format.js";
import { asGroup, type GroupLayoutsState } from "./layouts-format.js";

export interface LayoutsData {
  state: OverlayLayoutsState | null;
  /** Waits for a change made here and shows its answer, unless the topic has spoken since it was asked. */
  settle: <T extends { state: OverlayLayoutsState }>(asked: Promise<T>) => Promise<T>;
}

/** The group (decision 77) these layouts are of; null for Default. */
const groupOf = (state: OverlayLayoutsState): string | null => state.group ?? null;

/** Every layout of the group in use and every scene, as the Core has them, asked for again after each reconnect. */
export function useLayouts(connection: ConnectionState | null): LayoutsData {
  const bridge = useBridge();
  const [state, setState] = useState<OverlayLayoutsState | null>(null);
  const heard = useRef(0);
  const latest = useRef<OverlayLayoutsState | null>(null);
  const take = useCallback((next: OverlayLayoutsState): void => {
    heard.current += 1;
    latest.current = next;
    setState(next);
  }, []);
  useEffect(() => bridge.subscribe("overlayLayouts.state", take), [bridge, take]);
  useEffect(() => {
    if (connection !== "connected") return;
    let live = true;
    const before = heard.current;
    bridge.request("overlayLayouts.get", {}).then(
      (now) => live && heard.current === before && take(now),
      // The topic says it when it can; until then the page says it is reading.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, connection, take]);
  const settle = useCallback<LayoutsData["settle"]>(
    async (asked) => {
      const before = heard.current;
      const result = await asked;
      // An answer about a layout of a group that isn't in use has that group's state, which isn't this one.
      if (heard.current === before && (latest.current === null || groupOf(latest.current) === groupOf(result.state))) take(result.state);
      return result;
    },
    [take],
  );
  return { state, settle };
}

export interface GroupLayoutsData extends LayoutsData {
  state: GroupLayoutsState | null;
  /** The layouts of the group in use, whichever `state` is of. */
  inUse: OverlayLayoutsState | null;
}

/**
 * The layouts of one group (decision 77); `group` undefined is the one in use, whichever that is. `all` is
 * `gameLayouts.state`. The topic only has the group in use, so another is read, and read again whenever
 * either topic says something changed.
 */
export function useGroupLayouts(connection: ConnectionState | null, group: string | null | undefined, all: GameLayoutsState | null): GroupLayoutsData {
  const bridge = useBridge();
  const { state: inUse, settle: settleInUse } = useLayouts(connection);
  const offStream = group !== undefined && inUse !== null && groupOf(inUse) !== group;
  /** The last this group's layouts were known to be, from the topic while it is in use. */
  const [kept, setKept] = useState<OverlayLayoutsState | null>(null);
  const asked = useRef(0);
  const wanted = useRef(group);
  useEffect(() => {
    wanted.current = group;
  }, [group]);
  useEffect(() => {
    const n = ++asked.current;
    if (!offStream) {
      setKept(inUse);
      return;
    }
    if (connection !== "connected") return;
    bridge.request("overlayLayouts.get", { group }).then(
      (now) => {
        if (asked.current === n) setKept(now);
      },
      // Deleted meanwhile: gameLayouts.state says so, and the page goes to another.
      () => undefined,
    );
  }, [bridge, connection, group, offStream, inUse, all]);
  const settle = useCallback<LayoutsData["settle"]>(
    async (change) => {
      const result = await settleInUse(change);
      if (groupOf(result.state) === wanted.current) {
        asked.current += 1;
        setKept(result.state);
      }
      return result;
    },
    [settleInUse],
  );
  const state = useMemo((): GroupLayoutsState | null => {
    const now = offStream ? (kept && groupOf(kept) === group ? kept : null) : inUse;
    return now && asGroup(now, all, offStream);
  }, [offStream, kept, group, inUse, all]);
  return { state, inUse, settle };
}

/** The group a layout is in: null for Default, undefined when no group has it or the groups aren't known yet. */
export const groupOfLayout = (all: GameLayoutsState | null, layout: string | null): string | null | undefined =>
  layout === null ? undefined : all?.groups.find((g) => g.layouts.some((l) => l.id === layout))?.id;

export interface LayoutData {
  layout: PlayerLayout | null;
  /** The same, as it is this instant: `layout` is the one last drawn, so a quick key press can be ahead of it. */
  now: () => PlayerLayout | null;
  /** Why it could not be read, in plain words. */
  problem: string | null;
  /** After a change made here: that layout as the Core saved it (which may not be the one open any more). */
  set: (id: string, layout: PlayerLayout) => void;
  reload: () => Promise<void>;
}

/** One layout as the Core has it, read again whenever it changes (here, in another window, or by a rule). */
export function useOverlayLayout(connection: ConnectionState | null, id: string | null): LayoutData {
  const bridge = useBridge();
  const [layouts, setLayouts] = useState<ReadonlyMap<string, PlayerLayout>>(new Map());
  const latest = useRef(layouts);
  const asked = useRef(0);
  /** The newest answer each layout has had: an older one that comes later is dropped. */
  const answered = useRef(new Map<string, number>());
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null);
  const take = useCallback((of: string, layout: PlayerLayout, n: number): void => {
    if (n < (answered.current.get(of) ?? 0)) return;
    answered.current.set(of, n);
    latest.current = new Map(latest.current).set(of, layout);
    setLayouts(latest.current);
  }, []);
  const set = useCallback((of: string, layout: PlayerLayout): void => take(of, layout, ++asked.current), [take]);
  const now = useCallback(() => (id === null ? null : (latest.current.get(id) ?? null)), [id]);
  const reload = useCallback(async (): Promise<void> => {
    if (id === null) return;
    const n = ++asked.current;
    try {
      const result = await bridge.request("overlayLayout.get", { layout: id });
      take(id, result.layout, n);
      setFailed(null);
    } catch (err) {
      setFailed({ id, text: failureText(err, "change").replace("Nothing was changed", "The overlay could not be read") });
    }
  }, [bridge, id, take]);
  useEffect(() => {
    if (connection === "connected") void reload();
  }, [connection, reload]);
  useEffect(
    () =>
      bridge.subscribe("settings.changed", ({ area }) => {
        if (area === "overlay-layout") void reload();
      }),
    [bridge, reload],
  );
  return { layout: id === null ? null : (layouts.get(id) ?? null), now, problem: failed?.id === id ? failed.text : null, set, reload };
}

/** Changes close together (a slider, a held arrow key) read the layouts once. */
const CONTENTS_WAIT_MS = 200;

/** The widgets of every layout, while `on`; null until they are all read. One that could not be read is left out. */
export function useLayoutContents(
  connection: ConnectionState | null,
  state: OverlayLayoutsState | null,
  on = true,
): ReadonlyMap<string, readonly PlayerWidget[]> | null {
  const bridge = useBridge();
  const [known, setKnown] = useState<{ ids: string; contents: ReadonlyMap<string, readonly PlayerWidget[]> } | null>(null);
  const ids = state?.layouts.map((l) => l.id).join(" ") ?? "";
  useEffect(() => {
    if (!on || connection !== "connected" || ids === "") return;
    let newest = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async (): Promise<void> => {
      const n = ++newest;
      const all = await Promise.all(
        ids.split(" ").map((id) =>
          bridge.request("overlayLayout.get", { layout: id }).then(
            (result) => [[id, result.layout.widgets]] as const,
            () => [],
          ),
        ),
      );
      if (n === newest) setKnown({ ids, contents: new Map(all.flat()) });
    };
    void read();
    const stop = bridge.subscribe("settings.changed", ({ area }) => {
      if (area !== "overlay-layout") return;
      clearTimeout(timer);
      timer = setTimeout(() => void read(), CONTENTS_WAIT_MS);
    });
    return () => {
      newest = Infinity;
      clearTimeout(timer);
      stop();
    };
  }, [bridge, connection, ids, on]);
  // Another group's, or from before a layout was made, says nothing of these.
  return on && known?.ids === ids ? known.contents : null;
}

// ---------- Undo, for each layout ----------

const histories = new WeakMap<ShowStewardBridge, Map<string, History>>();

/** A change the layout can no longer take (its widget or layout has gone): trying again never helps. */
const neverWorks = (err: unknown): boolean => {
  const code = typeof err === "object" && err !== null && "code" in err ? err.code : null;
  return code === "bad_request" || code === "not_found";
};

/**
 * One layout's Undo and Redo. Kept for as long as the window is open, so leaving the editor, or a
 * copy made in another layout (S-O21), does not lose it. Its steps only ask the Core; the
 * editor reads the layout again after one.
 */
export function layoutHistory(bridge: ShowStewardBridge, layout: string): History {
  const all = histories.get(bridge) ?? new Map<string, History>();
  histories.set(bridge, all);
  const history = all.get(layout) ?? createHistory(100, neverWorks);
  all.set(layout, history);
  return history;
}
