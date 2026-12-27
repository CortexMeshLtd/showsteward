/**
 * The dashboard's end of the extra windows (D-60, decision 83): which are open, opening one, making one, and Undo for
 * one deleted. A window deletes itself (extra-window/extra-window-app.tsx) and is gone a moment later, so it is the
 * dashboard that says so.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ExtraWindow } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { hearWindows } from "../shell/between-windows.js";
import { newWindow, withoutWindow, withWindow } from "./extra-windows-model.js";
import type { LayoutsSaved } from "./layout-keeper.js";
import type { ChangeLayouts } from "./use-layouts.js";

export interface ExtraWindowsModel {
  /** The ids of the ones open now. */
  open: readonly string[];
  /** Opens it, or brings it to the front. */
  show: (id: string) => void;
  /** Makes an empty one and opens it, ready to be named and given panels. */
  make: () => void;
}

export function useExtraWindows({
  windows,
  change,
  settled,
}: {
  windows: readonly ExtraWindow[];
  change: ChangeLayouts;
  settled: () => Promise<LayoutsSaved>;
}): ExtraWindowsModel {
  const bridge = useBridge();
  const toaster = useToaster();
  const [open, setOpen] = useState<readonly string[]>([]);
  useEffect(() => {
    // A change heard before the first answer is newer than that answer.
    let heard = false;
    let current = true;
    const stop = bridge.windows.onExtrasChange((now) => {
      heard = true;
      setOpen(now);
    });
    void bridge.windows.extras().then(
      (now) => current && !heard && setOpen(now),
      () => undefined,
    );
    return () => {
      current = false;
      stop();
    };
  }, [bridge]);

  const show = useCallback(
    (id: string, editing = false): void =>
      void bridge.windows
        .openExtra(id, editing)
        .catch((err: unknown) =>
          toaster.show({ kind: "problem", title: "The window did not open", text: err instanceof Error && err.message ? err.message : "Try again." }),
        ),
    [bridge, toaster],
  );

  /** One press makes one window, however slow the answer. */
  const making = useRef(false);
  const make = async (): Promise<void> => {
    if (making.current) return;
    making.current = true;
    const made = newWindow(windows);
    try {
      change((now) => withWindow(now, made));
      const saved = await settled();
      if (saved === "saved") return show(made.id, true);
      change((now) => withoutWindow(now, made.id));
      // "refused" has been said by the layouts themselves.
      if (saved === "waiting")
        toaster.show({ kind: "problem", title: "The window was not made", text: "ShowSteward's background service isn't running. Try again in a moment." });
    } finally {
      making.current = false;
    }
  };

  // ---------- one that deleted itself ----------
  const deleted = useRef<{ window: ExtraWindow; at: number }[]>([]);
  const windowsNow = useRef(windows);
  windowsNow.current = windows;
  const say = useCallback((): void => {
    const gone = deleted.current.filter(({ window }) => !windowsNow.current.some((w) => w.id === window.id));
    if (gone.length === 0) return;
    deleted.current = deleted.current.filter((d) => !gone.includes(d));
    for (const { window, at } of gone)
      toaster.show({
        kind: "done",
        title: `Deleted “${window.name}”`,
        action: {
          label: "Undo",
          run: () => {
            change((now) => withWindow(now, window, at));
            void settled().then((saved) => saved === "saved" && show(window.id));
          },
        },
      });
  }, [toaster, change, settled, show]);
  // It says so before it goes; the list without it can come first or second.
  useEffect(() => {
    const stops = [
      hearWindows("window-deleted", ({ window, at }) => {
        deleted.current.push({ window, at });
        say();
      }),
      hearWindows("window-kept", ({ id }) => {
        deleted.current = deleted.current.filter((d) => d.window.id !== id);
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [say]);
  useEffect(say, [say, windows]);

  return { open, show: (id) => show(id), make: () => void make() };
}
