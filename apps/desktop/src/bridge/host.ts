/**
 * The main-process end of the bridge: answers the preload's fixed channels, checks the sender and
 * every method and topic name, and forwards to the Core through the IPC client.
 */
import { stat } from "node:fs/promises";
import type { WebContents } from "electron";
import type { IpcClient } from "@showsteward/core/ipc-client";
import { isExtraWindowId, type AppContract, type TextPercent } from "@showsteward/protocol";
import type { UpdateController } from "../updates/controller.js";
import { bridgeRequestTimeoutMs, isBridgeMethod, isBridgeTopic, isCompactSwitch, isUpdateAction, isWindowRoute, isWindowTarget } from "./allow-list.js";
import { BRIDGE_CHANNELS, type ConnectionState, type PickedFile, type SettleAnswer, type UpdateSnapshot, type WindowTarget } from "./api.js";
import { cleanPaths, filePickDialog, filePickFilters, importRefusal, isFilePickKind, type FileGrants } from "./file-grants.js";
import { handle, handleState, listen, refuse, stopHandling } from "./trusted.js";

/** Runs when the window starts to load another page, or the same one again; moving within a page is not that. */
export function onNewPage(contents: WebContents, run: () => void): () => void {
  const started = (details: { isMainFrame?: boolean; isSameDocument?: boolean }): void => {
    if (details.isMainFrame && !details.isSameDocument) run();
  };
  contents.on("did-start-navigation", started);
  return () => void contents.off("did-start-navigation", started);
}

export function startBridgeHost(client: IpcClient<AppContract>, grants: FileGrants): () => void {
  /** Per page: topic -> unsubscribe from the Core. */
  const pages = new Map<WebContents, Map<string, () => void>>();

  const pageOf = (contents: WebContents): Map<string, () => void> => {
    let subs = pages.get(contents);
    if (!subs) {
      subs = new Map();
      pages.set(contents, subs);
      const drop = (): void => {
        for (const unsubscribe of subs!.values()) unsubscribe();
        subs!.clear();
      };
      // The page that goes can't say it has stopped listening. Kept, its topics would count as followed
      // already, and the new page would never be sent their state.
      onNewPage(contents, drop);
      contents.once("destroyed", () => {
        drop();
        pages.delete(contents);
      });
    }
    return subs;
  };

  handle(BRIDGE_CHANNELS.request, async (event, method, params) => {
    if (!isBridgeMethod(method)) return refuse("unknown_method", `"${String(method)}" is not offered to pages.`);
    // A page never names a file to add: only one this window was given (file-grants.ts).
    const refused = importRefusal(grants, event.sender, method, params);
    if (refused) return refused;
    pageOf(event.sender);
    // The client checks params against the contract before sending; the Core checks them again.
    // A request that converts files may take minutes: it gets longer than the usual 10 seconds.
    const timeoutMs = bridgeRequestTimeoutMs(method);
    const result: unknown = await client.request(method, params as never, timeoutMs === undefined ? undefined : { timeoutMs });
    return { ok: true, result };
  });

  handleState<ConnectionState | null>(BRIDGE_CHANNELS.connection, null, (event) => {
    pageOf(event.sender);
    return client.state;
  });

  listen(BRIDGE_CHANNELS.subscribe, (event, topic) => {
    if (!isBridgeTopic(topic)) return;
    const subs = pageOf(event.sender);
    // A page asks once for each topic, so one still followed is left from the page before: it can go on asking after its
    // reload has begun and `drop` has run. Followed afresh, as only a new follower is sent the state (lesson 297).
    subs.get(topic)?.();
    const contents = event.sender;
    subs.set(
      topic,
      client.subscribe(topic, (payload, isState) => {
        if (!contents.isDestroyed()) contents.send(BRIDGE_CHANNELS.event, topic, payload, isState);
      }),
    );
  });

  listen(BRIDGE_CHANNELS.unsubscribe, (event, topic) => {
    if (!isBridgeTopic(topic)) return;
    const subs = pages.get(event.sender);
    subs?.get(topic)?.();
    subs?.delete(topic);
  });

  const stopWatching = client.onStateChange((state) => {
    for (const contents of pages.keys()) if (!contents.isDestroyed()) contents.send(BRIDGE_CHANNELS.connectionChanged, state);
  });

  return () => {
    stopWatching();
    stopHandling([BRIDGE_CHANNELS.request, BRIDGE_CHANNELS.connection, BRIDGE_CHANNELS.subscribe, BRIDGE_CHANNELS.unsubscribe]);
  };
}

/**
 * The windows' end of the bridge: a page may ask for one of the app's windows, at a route. The
 * window process opens or focuses it; nothing else about windows is offered.
 */
export function startWindowsHost(open: (target: WindowTarget, route: string | undefined) => void): () => void {
  handle(BRIDGE_CHANNELS.windowsOpen, (event, target, route) => {
    if (!isWindowTarget(target)) return refuse("unknown_method", `"${String(target)}" is not one of the app's windows.`);
    if (!isWindowRoute(route)) return refuse("bad_request", "That is not a route in the app.");
    open(target, route);
    return { ok: true, result: null };
  });
  return () => stopHandling([BRIDGE_CHANNELS.windowsOpen]);
}

/**
 * D-60, the dashboard's Windows menu: the dashboard may ask for one of the streamer's extra windows and which are open.
 * `asks` says whether the asking page is the dashboard's; `open` resolves false for an id that is none of theirs.
 */
export function startExtraWindowsHost(extras: {
  asks: (contents: WebContents) => boolean;
  open: (id: string, editing: boolean) => Promise<boolean>;
  openNow: () => readonly string[];
}): () => void {
  handle(BRIDGE_CHANNELS.windowsOpenExtra, async (event, id, editing) => {
    if (!extras.asks(event.sender)) return refuse("forbidden", "Only the dashboard opens the extra windows.");
    if (!isExtraWindowId(id) || (editing !== undefined && typeof editing !== "boolean")) return refuse("bad_request", "That is not one of your windows.");
    if (!(await extras.open(id, editing === true))) return refuse("not_found", "That window is not in your list any more.");
    return { ok: true, result: null };
  });
  handleState<readonly string[]>(BRIDGE_CHANNELS.windowsExtras, [], (event) => (extras.asks(event.sender) ? extras.openNow() : []));
  return () => stopHandling([BRIDGE_CHANNELS.windowsOpenExtra, BRIDGE_CHANNELS.windowsExtras]);
}

const SETTLE_ANSWERS: readonly unknown[] = ["here", "asking", "settled", "kept"] satisfies SettleAnswer[];

/** What the pages answer when they are asked to settle their unsaved work (window/settle.ts). */
export function startSettleHost(answer: (id: number, answer: SettleAnswer) => void): () => void {
  listen(BRIDGE_CHANNELS.windowsSettled, (_event, id, said) => {
    if (typeof id === "number" && SETTLE_ANSWERS.includes(said)) answer(id, said as SettleAnswer);
  });
  return () => stopHandling([BRIDGE_CHANNELS.windowsSettled]);
}

/** S-19 Text size, for the window that asks (window/text-size.ts). */
export function startTextSizeHost(set: (contents: WebContents, percent: TextPercent) => void): () => void {
  listen(BRIDGE_CHANNELS.windowsTextSize, (event, percent) => {
    if (percent === "auto" || (typeof percent === "number" && percent >= 50 && percent <= 300)) set(event.sender, percent);
  });
  return () => stopHandling([BRIDGE_CHANNELS.windowsTextSize]);
}

/**
 * D-03, the dashboard's compact mode: a page may ask whether its window is the compact strip, and
 * the dashboard may ask to become it or to go back. The window process does it (`set` resolves
 * once the window has changed, false when the asking page is not the dashboard's).
 */
export function startCompactHost(compact: { get: (contents: WebContents) => boolean; set: (contents: WebContents, on: boolean) => boolean }): () => void {
  handleState<boolean>(BRIDGE_CHANNELS.windowsCompact, false, (event) => compact.get(event.sender));
  handle(BRIDGE_CHANNELS.windowsSetCompact, (event, on) => {
    if (!isCompactSwitch(on)) return refuse("bad_request", "Compact mode is either on or off.");
    if (!compact.set(event.sender, on)) return refuse("forbidden", "Only the dashboard can be made compact.");
    return { ok: true, result: null };
  });
  return () => stopHandling([BRIDGE_CHANNELS.windowsCompact, BRIDGE_CHANNELS.windowsSetCompact]);
}

/**
 * Choosing files (S-A04, S-10): the system's file dialog, opened here over the asking window, and
 * files dropped on a window, whose paths the preload reads from the dropped files themselves. Each
 * path given is remembered for that window only, and `assets.import` is refused for any other
 * (startBridgeHost). One dialog at a time per window.
 */
/** Each file's size, for S-A04's list; null for a folder or a file that cannot be read. */
const withSizes = (files: readonly PickedFile[]): Promise<PickedFile[]> =>
  Promise.all(
    files.map(async (f) => {
      const info = await stat(f.path).catch(() => null);
      const file = info?.isFile() ? info : null;
      return { ...f, bytes: file ? file.size : null, modifiedAt: file ? Math.round(file.mtimeMs) : null };
    }),
  );

export function startFilesHost(
  grants: FileGrants,
  showOpenDialog: (
    contents: WebContents,
    options: { filters: { name: string; extensions: string[] }[]; title: string; multiple: boolean; folder?: boolean },
  ) => Promise<string[]>,
): () => void {
  const open = new Set<WebContents>();
  const watched = new WeakSet<WebContents>();
  const watch = (contents: WebContents): void => {
    if (watched.has(contents)) return;
    watched.add(contents);
    // A new page in the same window (a reload) starts with nothing granted.
    onNewPage(contents, () => grants.forget(contents));
    contents.once("destroyed", () => grants.forget(contents));
  };

  handle(BRIDGE_CHANNELS.filesPick, async (event, kind) => {
    if (!isFilePickKind(kind)) return refuse("bad_request", "That is not a kind of file ShowSteward can add.");
    const contents = event.sender;
    if (open.has(contents)) return refuse("busy", "A file dialog is already open.");
    watch(contents);
    open.add(contents);
    try {
      const chosen = cleanPaths(await showOpenDialog(contents, { filters: filePickFilters(kind), ...filePickDialog(kind) }));
      return { ok: true, result: await withSizes(grants.grant(contents, chosen)) };
    } catch (err) {
      return refuse("internal", `The file dialog could not be opened: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      open.delete(contents);
    }
  });

  handle(BRIDGE_CHANNELS.filesDropped, async (event, paths) => {
    watch(event.sender);
    return { ok: true, result: await withSizes(grants.grant(event.sender, cleanPaths(paths))) };
  });

  return () => stopHandling([BRIDGE_CHANNELS.filesPick, BRIDGE_CHANNELS.filesDropped]);
}

/**
 * The updater's end of the bridge (task 1.11). The updater lives in this process, so these
 * channels are answered here instead of being forwarded to the Core. Pages may read the state,
 * hear changes, and ask for one of UPDATE_ACTIONS; nothing else.
 */
export function startUpdatesHost(controller: UpdateController): () => void {
  const pages = new Set<WebContents>();
  const watch = (contents: WebContents): void => {
    if (pages.has(contents)) return;
    pages.add(contents);
    contents.once("destroyed", () => pages.delete(contents));
  };

  handleState<UpdateSnapshot | null>(BRIDGE_CHANNELS.updates, null, (event) => {
    watch(event.sender);
    return controller.snapshot();
  });

  handle(BRIDGE_CHANNELS.updatesAction, (event, action) => {
    if (!isUpdateAction(action)) return refuse("unknown_method", `"${String(action)}" is not an update action.`);
    watch(event.sender);
    // Taken, not finished: the outcome arrives as state changes.
    if (action === "check") void controller.check();
    else if (action === "install") void controller.install();
    else if (action === "pause") controller.pause();
    else if (action === "resume") void controller.resume();
    else controller.later();
    return { ok: true, result: null };
  });

  const stopWatching = controller.onChange((snapshot) => {
    for (const contents of pages) if (!contents.isDestroyed()) contents.send(BRIDGE_CHANNELS.updatesChanged, snapshot);
  });

  return () => {
    stopWatching();
    stopHandling([BRIDGE_CHANNELS.updates, BRIDGE_CHANNELS.updatesAction]);
  };
}
