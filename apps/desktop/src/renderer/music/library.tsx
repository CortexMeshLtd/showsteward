/**
 * What the library's pages share in the Studio: the library's version (it goes up when the contents
 * change), the overview (S-M01, and the sidebar's count of missing files), and what is remembered as
 * the streamer goes from page to page, so a list is where it was left.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import type { AppContract, MethodResult } from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { MARKS_CHANGED } from "./actions.js";
import { musicFailure } from "./failure.js";
import { PageStore, type AskPage } from "./page-store.js";

export type MusicOverview = MethodResult<AppContract, "musicLibrary.overview">;

export interface LibraryContext {
  connection: ConnectionState | null;
  /** Goes up when the library's contents change, and when the Core comes back. */
  version: number;
  overview: MusicOverview | null;
  overviewError: string | null;
  reloadOverview: () => Promise<void>;
  /** What pages keep while another one shows: their filters, their rows, how far they were scrolled. */
  memory: Map<string, unknown>;
}

/** The window's own: Music may be left for Home or Settings, and come back to. */
const memory = new Map<string, unknown>();

const Context = createContext<LibraryContext | null>(null);

export function useLibrary(): LibraryContext {
  const value = useContext(Context);
  if (!value) throw new Error("useLibrary() needs a <LibraryProvider> above it");
  return value;
}

export function LibraryProvider({ connection, children }: { connection: ConnectionState | null; children: ReactNode }): ReactElement {
  const bridge = useBridge();
  const [version, setVersion] = useState(0);
  const [overview, setOverview] = useState<MusicOverview | null>(null);
  const [overviewError, setError] = useState<string | null>(null);
  const asked = useRef(0);

  const reloadOverview = useCallback(async (): Promise<void> => {
    const mine = ++asked.current;
    try {
      const next = await bridge.request("musicLibrary.overview", {});
      if (mine !== asked.current) return;
      setOverview(next);
      setError(null);
    } catch (err) {
      if (mine === asked.current) setError(musicFailure(err, "Your music could not be shown"));
    }
  }, [bridge]);

  useEffect(() => {
    const changed = (): void => setVersion((v) => v + 1);
    const stop = bridge.subscribe("music.libraryChanged", changed);
    window.addEventListener(MARKS_CHANGED, changed);
    return () => {
      stop();
      window.removeEventListener(MARKS_CHANGED, changed);
    };
  }, [bridge]);
  // Back after a gap, anything may have changed.
  useEffect(() => {
    if (connection === "connected") setVersion((v) => v + 1);
  }, [connection]);

  // The overview follows the library, and "Recently played" follows the player.
  useEffect(() => {
    if (connection === "connected") void reloadOverview();
  }, [connection, version, reloadOverview]);

  const value = useMemo<LibraryContext>(
    () => ({ connection, version, overview, overviewError, reloadOverview, memory }),
    [connection, version, overview, overviewError, reloadOverview],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** State that outlives the page: it is there again when the streamer comes back to it. */
export function useKept<T>(key: string, initial: T): [T, (value: T) => void] {
  const { memory } = useLibrary();
  const [value, setValue] = useState<T>(() => (memory.has(key) ? (memory.get(key) as T) : initial));
  const set = useCallback(
    (next: T): void => {
      memory.set(key, next);
      setValue(next);
    },
    [memory, key],
  );
  return [value, set];
}

/**
 * One answer for a page that is read whole (an album, a folder, a search). `what` names the question:
 * while another one is on its way the last answer stays (`ready` is false), a late answer never replaces a newer
 * one, and it is asked again when the library changes.
 */
export interface Answer<R> {
  value: R | null;
  /** There is an answer, to this question (null can be one). */
  ready: boolean;
  error: string | null;
  reload: () => void;
}

export function useAnswer<R>(what: string, ask: () => Promise<R>): Answer<R> {
  const { connection, version } = useLibrary();
  const [answer, setAnswer] = useState<{ what: string; value: R } | null>(null);
  const [error, setError] = useState<{ what: string; text: string } | null>(null);
  const [again, setAgain] = useState(0);
  const serial = useRef(0);
  const shown = useRef(0);
  const latest = useRef({ ask, what });
  latest.current = { ask, what };
  useEffect(() => {
    if (connection !== "connected") return;
    const mine = ++serial.current;
    latest.current.ask().then(
      (value) => {
        // A scan changes the library several times a second: an answer counts while nothing newer has come.
        if (latest.current.what !== what || mine < shown.current) return;
        shown.current = mine;
        setAnswer({ what, value });
        setError(null);
      },
      (err: unknown) => {
        if (mine === serial.current) setError({ what, text: musicFailure(err, "This could not be shown") });
      },
    );
  }, [what, connection, version, again]);
  const reload = useCallback(() => setAgain((n) => n + 1), []);
  return { value: answer?.value ?? null, ready: answer !== null && answer.what === what, error: error?.what === what ? error.text : null, reload };
}

/** For `.catch`: the Core refuses an id it does not know, so that thing has gone (null). Anything else is still a fault. */
export function goneAsNull(err: unknown): null {
  if (typeof err === "object" && err !== null && "code" in err && err.code === "bad_request") return null;
  throw err;
}

/** A list read a page at a time (page-store.ts), kept in memory under `key` and asked again when the library changes. */
export function usePages<T>(key: string, question: string, ask: AskPage<T>): PageStore<T> {
  const { connection, version, memory } = useLibrary();
  const store = useMemo(() => {
    const kept = memory.get(`pages:${key}`) as PageStore<T> | undefined;
    const made = kept ?? new PageStore<T>();
    memory.set(`pages:${key}`, made);
    return made;
  }, [memory, key]);
  const latest = useRef(ask);
  latest.current = ask;
  useEffect(() => {
    if (connection !== "connected") return;
    if (memory.get(`question:${key}`) === question) store.refresh();
    else {
      memory.set(`question:${key}`, question);
      store.reset(ask0);
    }
    function ask0(offset: number, limit: number): ReturnType<AskPage<T>> {
      return latest.current(offset, limit);
    }
  }, [store, memory, key, question, connection, version]);
  useSyncExternalStore(store.subscribe, store.snapshot);
  return store;
}
