/**
 * An animation's document, and the pictures of one that isn't in the library: a package that is looked at before it is added
 * (S-A14). Both by the real animation player (library-player.ts, loaded on demand).
 */
import { useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import type { AnimationDocument, AnimationEntry } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { lessMotion } from "../less-motion.js";
import type * as LibraryPlayer from "./library-player.js";
import type { LibraryRun } from "./library-player.js";

type PlayerModule = typeof LibraryPlayer;
let loading: Promise<PlayerModule> | null = null;
export const loadLibraryPlayer = (): Promise<PlayerModule> => (loading ??= import("./library-player.js"));

/** What a preview says when an animation's document cannot be had (alerts, commands and the library). */
export const CANNOT_LOAD_NOTE = "This animation could not be loaded. It may have been deleted, or its file is damaged.";

/** The streamer's own documents, by id, each as it was at one change time, so a page and its preview fetch one once. */
const ownDocuments = new Map<string, { readonly updatedAt: AnimationEntry["updatedAt"]; readonly doc: Promise<AnimationDocument | null> }>();

/**
 * An animation's document: a built-in's from this copy's player, one of the streamer's own from the
 * Core. One of the streamer's own without a change time is fetched afresh each time.
 */
export function fetchDocument(bridge: ShowStewardBridge, entry: Pick<AnimationEntry, "id" | "builtIn" | "updatedAt">): Promise<AnimationDocument | null> {
  if (entry.builtIn)
    return loadLibraryPlayer().then(
      (m) => m.builtInDocument(entry.id) ?? null,
      () => null,
    );
  if (entry.updatedAt === null) return bridge.request("animations.get", { id: entry.id }).catch(() => null);
  const { id, updatedAt } = entry;
  const known = ownDocuments.get(id);
  if (known?.updatedAt === updatedAt) return known.doc;
  const doc = bridge.request("animations.get", { id }).catch(() => null);
  const kept = { updatedAt, doc };
  ownDocuments.set(id, kept);
  void doc.then((d) => d === null && ownDocuments.get(id) === kept && ownDocuments.delete(id));
  return doc;
}

/**
 * An animation's document when only its id is known (an alert, a variation or a command names just
 * the id): a built-in's, else one of the streamer's own, fetched
 * afresh so a change made in the Studio shows. Null when it cannot be had: deleted, or its file is damaged.
 */
export async function fetchDocumentById(bridge: ShowStewardBridge, id: string): Promise<AnimationDocument | null> {
  return (await fetchDocument(bridge, { id, builtIn: true, updatedAt: null })) ?? fetchDocument(bridge, { id, builtIn: false, updatedAt: null });
}

/** How far outside the view a card's picture is made ready, so it is there when it is scrolled to. */
const NEAR = "600px";

/**
 * Gives each that asks its turn, one for each spare moment `idle` finds: starting a screenful of players at once holds up
 * the page on a busy PC. What it returns gives the turn up.
 */
export function createTurns(idle: (run: () => void) => void): (start: () => void) => () => void {
  const waiting = new Set<() => void>();
  let asked = false;
  const next = (): void => {
    if (asked || waiting.size === 0) return;
    asked = true;
    idle(() => {
      asked = false;
      const [first] = waiting;
      if (first) {
        waiting.delete(first);
        first();
      }
      next();
    });
  };
  return (start) => {
    waiting.add(start);
    next();
    return () => void waiting.delete(start);
  };
}

/** A second at most, so a page that is never idle still gets its pictures. */
const inTurn = createTurns((run) => requestIdleCallback(run, { timeout: 1000 }));

/**
 * True once `box` has been in view, or nearly, and had its turn: a library of 200 starts players only for the cards that
 * can be seen (docs/v2/16-speed-and-access.md).
 */
export function useSeen(box: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = box.current;
    if (seen || !el) return;
    // The page scrolls inside the window: without its own scroller as the root, the margin round the view would count for nothing.
    // A dialog is over the page, and not in what it scrolls.
    const near = el.closest<HTMLElement>("dialog, .content");
    const root = near?.matches("dialog") ? null : near;
    let giveUp: (() => void) | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        // Scrolled past before its turn came: it asks again when it is back.
        giveUp?.();
        giveUp = entries.at(-1)?.isIntersecting ? inTurn(() => setSeen(true)) : null;
      },
      { root, rootMargin: `${NEAR} 0px` },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      giveUp?.();
    };
  }, [box, seen]);
  return seen;
}

/** One moment of it, and all of it while `active`, unless less movement is asked for. */
export function LibraryThumb({ doc, active, length, label }: { doc: AnimationDocument; active: boolean; length: string; label: string }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState<LibraryRun | null>(null);
  useEffect(() => {
    let current = true;
    let started: LibraryRun | null = null;
    void loadLibraryPlayer().then((m) => {
      if (!current) return;
      started = m.startLibraryRun(box.current!, doc);
      setRun(started);
    });
    return () => {
      current = false;
      started?.stop();
      setRun(null);
    };
  }, [doc]);
  useEffect(() => {
    if (active && !lessMotion()) run?.play();
    else run?.rest();
  }, [run, active]);
  return (
    <div className="thumb lib-thumb" role="img" aria-label={label}>
      <div ref={box} className="lib-thumb-box" />
      <span className="len">{length}</span>
    </div>
  );
}
