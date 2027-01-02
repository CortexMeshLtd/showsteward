/**
 * The dashboard's layouts, kept by the Core in the `dashboard-layout` settings area so they survive
 * a restart (D-24). Loaded when the window connects and again when another window changes them;
 * each change is shown at once and saved straight away. The first time (nothing chosen yet) the
 * window's shape picks the layout: Portrait on a window taller than it is wide (D-02).
 *
 * While the background service is not there the dashboard shows the usual layouts and keeps
 * changes to itself until it can save them (layout-keeper.ts).
 *
 * The extra windows (D-61) are in the same area, so their page keeps it with this too; which of the dashboard's layouts
 * suits the window's shape is only the dashboard's to choose.
 */
import { useEffect, useRef, useState } from "react";
import { DEFAULT_DASHBOARD_LAYOUTS, firstLayoutFor, parseDashboardLayouts, type DashboardLayouts } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { createLayoutKeeper, type LayoutsSaved } from "./layout-keeper.js";
import { chooseLayout } from "./layout-model.js";
import { keptUnsaved } from "../shell/why-not.js";

const AREA = "dashboard-layout";

function read(value: unknown): DashboardLayouts | null {
  try {
    return parseDashboardLayouts(value);
  } catch {
    return null;
  }
}

/** New layouts, or a change to the layouts as they are when it is made (an Undo pressed later). */
export type ChangeLayouts = (next: DashboardLayouts | ((now: DashboardLayouts) => DashboardLayouts)) => void;

export function useLayouts(
  bridge: ShowStewardBridge,
  connection: ConnectionState | null,
  kind: "dashboard" | "extra" = "dashboard",
): { layouts: DashboardLayouts; change: ChangeLayouts; settled: () => Promise<LayoutsSaved> } {
  const toaster = useToaster();
  const toast = useRef(toaster);
  toast.current = toaster;
  const [layouts, setLayouts] = useState<DashboardLayouts>(DEFAULT_DASHBOARD_LAYOUTS);
  const [kept] = useState(() => {
    const keeper = createLayoutKeeper({
      read: () => bridge.request("settings.get", { area: AREA }).then(({ value }) => read(value)),
      save: (value) =>
        bridge.request("settings.set", { area: AREA, value }).catch((err: unknown) => {
          // In use, and saved once the disk has room: it needn't be sent again.
          if (!keptUnsaved(err)) throw err;
          toast.current.show({ kind: "problem", title: err.message });
        }),
      show: setLayouts,
      firstChoice: (stored) => (kind === "extra" ? stored : chooseLayout(stored, firstLayoutFor(window.innerWidth, window.innerHeight))),
      onRefused: () =>
        toast.current.show({ kind: "problem", title: "The layout was not saved", text: "It stays as it is in this window. Try again in a moment." }),
    });
    const change: ChangeLayouts = (next) => keeper.change(typeof next === "function" ? next(keeper.now()) : next);
    return { keeper, change };
  });
  const { keeper, change } = kept;
  const connected = connection === "connected";

  useEffect(() => {
    keeper.connected(connected);
  }, [keeper, connected]);
  useEffect(() => {
    const stop = bridge.subscribe("settings.changed", ({ area, value }) => {
      const parsed = area === AREA ? read(value) : null;
      if (parsed) keeper.heard(parsed);
    });
    return () => {
      stop();
      keeper.stop();
    };
  }, [bridge, keeper]);

  return { layouts, change, settled: keeper.settled };
}
