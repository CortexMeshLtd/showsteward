/**
 * The Alerts screens, built to the approved mock-ups (docs/v2/mockups/redesign/studio.js):
 *   #alerts                   the Alerts list (S-09)
 *   #alerts/taking-turns      its second tab, Taking turns (S-18, studio/queues-view.tsx)
 *   #alerts/<id>              the alert editor (S-10)
 *   #alerts/<id>/variations   the alert's sizes (S-11; "variations" is the address and the Core's word)
 *
 * Everything comes from the Core (`alerts.*`); the Core checks every value and its words are shown
 * as they are. Changes from anywhere arrive as `settings.changed` for the area "rules" (app.tsx
 * calls `load()`). The catalogue (alert types, animations, sounds) is read once, and again
 * (`refresh()`) when the window comes back into focus, as the streamer's own animations and sound files
 * may have changed. What each alert looks like is the theme's (overlays/theme-alerts-tab.tsx, decision 92).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { AlertsCatalogue, AlertsList } from "@showsteward/protocol";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { TakingTurns } from "../studio/queues-view.js";
import { TAKING_TURNS } from "../studio/studio-routes.js";
import { AlertEditor } from "./alert-editor.js";
import { AlertVariations } from "./alert-variations.js";
import { AlertsListView } from "./alerts-list.js";

export interface AlertsReady {
  list: AlertsList;
  catalogue: AlertsCatalogue;
}

export type AlertsLoad = { kind: "loading" } | { kind: "error" } | { kind: "ready"; data: AlertsReady };

export interface AlertsData {
  state: AlertsLoad;
  /** The list and catalogue as last loaded, or null. */
  data: () => AlertsReady | null;
  /** Fetches the list again (and the catalogue, if it has not come yet). */
  load: () => Promise<void>;
  /** Fetches the list and the catalogue again: the streamer's own animations may have changed. */
  refresh: () => Promise<void>;
}

/** What the Alerts screens keep while another screen shows: the sample viewer and "Try an amount", per alert. */
export interface AlertsMemory {
  samples: Map<string, Record<string, string>>;
  tryAmounts: Map<string, string>;
}

export function useAlertsData(bridge: ShowStewardBridge, connection: ConnectionState | null): AlertsData {
  const [state, setState] = useState<AlertsLoad>({ kind: "loading" });
  const store = useRef({
    data: null as AlertsReady | null,
    catalogue: null as AlertsCatalogue | null,
    stale: false,
    failed: false,
    loading: null as Promise<void> | null,
    again: false,
  });

  const load = useCallback((): Promise<void> => {
    const s = store.current;
    if (s.loading) {
      s.again = true;
      return s.loading;
    }
    s.loading = (async () => {
      do {
        s.again = false;
        const fresh = s.stale;
        s.stale = false;
        try {
          const [list, catalogue] = await Promise.all([bridge.request("alerts.list", {}), (!fresh && s.catalogue) || bridge.request("alerts.catalogue", {})]);
          s.catalogue = catalogue;
          s.data = { list, catalogue };
          s.failed = false;
        } catch {
          s.failed = true;
          if (fresh) s.stale = true;
        }
        setState(s.data ? { kind: "ready", data: s.data } : s.failed ? { kind: "error" } : { kind: "loading" });
      } while (s.again);
    })().finally(() => {
      s.loading = null;
    });
    return s.loading;
  }, [bridge]);

  const refresh = useCallback((): Promise<void> => {
    store.current.stale = true;
    return load();
  }, [load]);

  const was = useRef<ConnectionState>("connecting");
  useEffect(() => {
    if (connection === null) return;
    const before = was.current;
    was.current = connection;
    if (connection === "connected" && before !== "connected") void load();
  }, [connection, load]);

  return useMemo(() => ({ state, data: () => store.current.data, load, refresh }), [state, load, refresh]);
}

type Shown =
  { kind: "none" } | { kind: "list" } | { kind: "turns" } | { kind: "editor"; seq: number; id: string } | { kind: "variations"; seq: number; id: string };

/** "#alerts/abc/variations" -> the screen and alert it names. */
export function alertsRoute(hash: string): { screen: "list" | "turns" } | { screen: "editor" | "variations"; id: string } {
  if (hash === TAKING_TURNS) return { screen: "turns" };
  const rest = hash.startsWith("#alerts/") ? hash.slice("#alerts/".length) : "";
  if (!rest) return { screen: "list" };
  const [id = "", sub] = rest.split("/");
  return { screen: sub === "variations" ? "variations" : "editor", id: decodeURIComponent(id) };
}

export interface AlertsViewProps {
  hash: string;
  alerts: AlertsData;
  connection: ConnectionState | null;
  memory: AlertsMemory;
}

export function AlertsView({ hash, alerts, connection, memory }: AlertsViewProps): ReactElement {
  const [shown, setShown] = useState<Shown>({ kind: "none" });
  const seq = useRef(0);
  const latest = useRef(alerts);
  latest.current = alerts;

  useEffect(() => {
    const route = alertsRoute(hash);
    if ("id" in route) setShown({ kind: route.screen, seq: ++seq.current, id: route.id });
    else setShown({ kind: route.screen });
    void latest.current.load();
  }, [hash]);

  // From one tab to the other the keyboard stays on the tabs.
  const page = shown.kind === "list" || shown.kind === "turns";
  useLayoutEffect(() => {
    if (page) document.getElementById("alerts-title")?.focus({ preventScroll: true });
  }, [page]);

  const stale = connection === null ? undefined : String(connection !== "connected");
  return (
    <div className="alerts-host" data-stale={stale}>
      {shown.kind === "list" && <AlertsListView state={alerts.state} reload={alerts.load} />}
      {shown.kind === "turns" && <TakingTurns connection={connection} />}
      {shown.kind === "editor" && <AlertEditor key={shown.seq} id={shown.id} alerts={alerts} memory={memory} />}
      {shown.kind === "variations" && <AlertVariations key={shown.seq} id={shown.id} alerts={alerts} memory={memory} />}
    </div>
  );
}
