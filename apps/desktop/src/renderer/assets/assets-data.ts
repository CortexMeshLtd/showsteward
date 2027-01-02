/**
 * The media library as the Studio window holds it: the list (`assets.list`), what uses each file
 * that is used (`assets.usage`, so S-A03 can say "Used in 2 animations"), and S-A04's files being
 * added.
 *
 * Files are added as the Core's import jobs (`assets.importStart`): the Core checks each one,
 * converts it when it needs to (one at a time, "Next in line"), and says how far it is and what
 * happened on the `assets.imports` topic. So the list survives leaving S-A04 and coming back, and a
 * long conversion never waits on a request that could run out of time. S-A04's "Wait to convert
 * videos while I am live" is the settings area "media-import".
 *
 * Only paths the window was given by the file dialog or a drop are sent: the main process refuses
 * any other (bridge/file-grants.ts).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AssetImportJob, AssetImportJobs, AssetImportResult, AssetsList, AssetUse } from "@showsteward/protocol";
import type { ConnectionState, PickedFile, ShowStewardBridge } from "../../bridge/api.js";
import { finished, type ImportRow } from "./assets-format.js";
import { keptUnsaved } from "../shell/why-not.js";

export type AssetsLoad = { kind: "loading" } | { kind: "error" } | { kind: "ready"; list: AssetsList; uses: ReadonlyMap<string, readonly AssetUse[]> };

/** Most files whose uses are asked for on each load; past that a card says "Used in 3 places". */
const MAX_USAGE_ASKED = 200;

/** S-A04's settings area. */
export const MEDIA_IMPORT_AREA = "media-import";

export interface AssetsData {
  state: AssetsLoad;
  load: () => Promise<void>;
  /** S-A04's files, in the order chosen. */
  rows: readonly ImportRow[];
  /** Whether files that need converting can be added, and if not, why; null until known. */
  converter: AssetImportJobs["converter"] | null;
  /** Adds files to the end of the line. */
  add: (files: readonly PickedFile[]) => void;
  /** S-A04's X: stops a file that is waiting, being checked or being converted. */
  cancel: (id: string) => void;
  /** S-A04 "Dismiss": takes a file off the list. */
  dismiss: (id: string) => void;
  /** Empties the list of finished files (S-A04 "Done"); files still working stay. */
  clearFinished: () => void;
  /** S-A04 "Wait to convert videos while I am live"; null until known. */
  waitWhileLive: boolean | null;
  setWaitWhileLive: (wait: boolean) => Promise<void>;
}

let nextLocal = 1;

/** A row for a file the Core never got, because asking for it failed. */
function localRefusal(file: PickedFile, reason: string): ImportRow {
  return {
    id: `local-${(nextLocal++).toString().padStart(8, "0")}`,
    fileName: file.name,
    bytes: file.bytes ?? null,
    kind: null,
    state: "not-added",
    heldWhileLive: false,
    progress: null,
    secondsLeft: null,
    message: reason,
    conversion: null,
    result: null,
    createdAt: Date.now(),
    finishedAt: Date.now(),
  };
}

const isLocal = (id: string): boolean => id.startsWith("local-");
const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function readWait(value: unknown): boolean | null {
  const wait = (value as { waitWhileLive?: unknown } | null)?.waitWhileLive;
  return typeof wait === "boolean" ? wait : null;
}

export function useAssetsData(bridge: ShowStewardBridge, connection: ConnectionState | null): AssetsData {
  const [state, setState] = useState<AssetsLoad>({ kind: "loading" });
  const [jobs, setJobs] = useState<AssetImportJobs | null>(null);
  const [local, setLocal] = useState<readonly ImportRow[]>([]);
  const [waitWhileLive, setWait] = useState<boolean | null>(null);
  const store = useRef({ ready: null as Extract<AssetsLoad, { kind: "ready" }> | null, loading: null as Promise<void> | null, again: false });
  /** Jobs already seen finished, so the library is loaded again once per file added. */
  const seen = useRef(new Set<string>());

  const load = useCallback((): Promise<void> => {
    const s = store.current;
    if (s.loading) {
      s.again = true;
      return s.loading;
    }
    s.loading = (async () => {
      do {
        s.again = false;
        try {
          const list = await bridge.request("assets.list", {});
          const used = list.assets.filter((a) => a.useCount > 0).slice(0, MAX_USAGE_ASKED);
          const pairs = await Promise.all(
            used.map(async (a) => [a.id, (await bridge.request("assets.usage", { id: a.id }).catch(() => null))?.usedBy] as const),
          );
          const uses = new Map<string, readonly AssetUse[]>();
          for (const [id, list] of pairs) if (list) uses.set(id, list);
          s.ready = { kind: "ready", list, uses };
          setState(s.ready);
        } catch {
          setState(s.ready ?? { kind: "error" });
        }
      } while (s.again);
    })().finally(() => {
      s.loading = null;
    });
    return s.loading;
  }, [bridge]);

  const takeJobs = useCallback(
    (next: AssetImportJobs): void => {
      setJobs(next);
      let added = false;
      for (const job of next.jobs) {
        if (!finished(job) || seen.current.has(job.id)) continue;
        seen.current.add(job.id);
        if (job.state === "added") added = true;
      }
      if (added) void load();
    },
    [load],
  );

  useEffect(() => {
    if (connection !== "connected") return;
    void load();
    bridge.request("assets.importJobs", {}).then(takeJobs, () => undefined);
    bridge.request("settings.get", { area: MEDIA_IMPORT_AREA }).then(
      (doc) => setWait(readWait(doc.value)),
      () => undefined,
    );
  }, [connection, load, bridge, takeJobs]);

  useEffect(() => bridge.subscribe("assets.imports", takeJobs), [bridge, takeJobs]);

  // The list changes when a file is added, renamed or labelled (settings area "assets"), and what
  // uses a file when an alert or rule changes, or one of your own animations is saved, renamed or
  // removed (from any window or an AI assistant).
  useEffect(
    () =>
      bridge.subscribe("settings.changed", ({ area, value }) => {
        if (area === "assets" || area === "rules") void load();
        if (area === MEDIA_IMPORT_AREA) setWait(readWait(value));
      }),
    [bridge, load],
  );
  useEffect(() => bridge.subscribe("animations.changed", () => void load()), [bridge, load]);

  const add = useCallback(
    (files: readonly PickedFile[]): void => {
      void (async () => {
        // In the order chosen: the Core lines them up as they arrive.
        for (const file of files) {
          try {
            const { job } = await bridge.request("assets.importStart", { path: file.path });
            setJobs((was) =>
              was && !was.jobs.some((j) => j.id === job.id) ? { ...was, jobs: [...was.jobs, job], working: was.working + 1, total: was.total + 1 } : was,
            );
          } catch (err) {
            setLocal((was) => [...was, localRefusal(file, message(err))]);
          }
        }
      })();
    },
    [bridge],
  );

  const cancel = useCallback(
    (id: string): void => {
      if (isLocal(id)) return;
      void bridge.request("assets.importCancel", { id }).catch(() => undefined);
    },
    [bridge],
  );

  const dismiss = useCallback(
    (id: string): void => {
      if (isLocal(id)) {
        setLocal((was) => was.filter((r) => r.id !== id));
        return;
      }
      // Gone from the list at once; the Core's next message agrees.
      setJobs((was) => (was ? { ...was, jobs: was.jobs.filter((j) => j.id !== id) } : was));
      void bridge.request("assets.importDismiss", { id }).catch(() => undefined);
    },
    [bridge],
  );

  const clearFinished = useCallback((): void => {
    setLocal([]);
    for (const job of jobs?.jobs ?? []) if (finished(job)) dismiss(job.id);
  }, [jobs, dismiss]);

  const setWaitWhileLive = useCallback(
    async (wait: boolean): Promise<void> => {
      const was = waitWhileLive;
      setWait(wait);
      try {
        const saved = await bridge.request("settings.set", { area: MEDIA_IMPORT_AREA, value: { waitWhileLive: wait } });
        setWait(readWait(saved.value) ?? wait);
      } catch (err) {
        if (!keptUnsaved(err)) setWait(was);
        throw err;
      }
    },
    [bridge, waitWhileLive],
  );

  const rows: readonly ImportRow[] = [...(jobs?.jobs ?? []), ...local];
  return { state, load, rows, converter: jobs?.converter ?? null, add, cancel, dismiss, clearFinished, waitWhileLive, setWaitWhileLive };
}

/**
 * Adds one file as an import job and waits for its outcome, telling `onJob` how it goes (S-10's
 * "Choose a file…" and a new animation's picture). It waits on the `assets.imports` topic, not on a request,
 * so a long conversion cannot run out of time. The job also shows in S-A04's list.
 */
export function importAndWait(bridge: ShowStewardBridge, file: PickedFile, onJob?: (job: AssetImportJob) => void): Promise<AssetImportResult> {
  return new Promise<AssetImportResult>((resolve, reject) => {
    let id: string | null = null;
    let early: AssetImportJobs | null = null;
    let done = false;
    const check = (jobs: AssetImportJobs): void => {
      if (done) return;
      if (id === null) {
        early = jobs;
        return;
      }
      const job = jobs.jobs.find((j) => j.id === id);
      if (!job) return;
      onJob?.(job);
      if (job.result) {
        done = true;
        unsubscribe();
        resolve(job.result);
      } else if (job.state === "cancelled") {
        done = true;
        unsubscribe();
        resolve({ added: false, reason: job.message });
      }
    };
    const unsubscribe = bridge.subscribe("assets.imports", check);
    bridge.request("assets.importStart", { path: file.path }).then(
      async ({ job }) => {
        id = job.id;
        onJob?.(job);
        if (early) check(early);
        // The outcome may have gone out before this window was listening.
        if (!done)
          check(await bridge.request("assets.importJobs", {}).catch(() => ({ jobs: [], working: 0, total: 0, converter: { available: true, reason: null } })));
      },
      (err: unknown) => {
        done = true;
        unsubscribe();
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}
