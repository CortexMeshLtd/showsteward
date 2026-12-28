/**
 * The library's moving pictures (S-A01): each card's thumbnail and the preview drawer's stage, both
 * drawn by the real animation player (library-player.ts, loaded on demand). A thumbnail shows one
 * still moment and plays while the pointer is over its card; the drawer plays, pauses and shows how
 * far it has got.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type RefObject } from "react";
import type { AnimationDocument, AnimationEntry } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { lessMotion } from "../less-motion.js";
import { progressText } from "./animations-format.js";
import type * as LibraryPlayer from "./library-player.js";
import type { LibraryRun } from "./library-player.js";

type PlayerModule = typeof LibraryPlayer;
let loading: Promise<PlayerModule> | null = null;
export const loadLibraryPlayer = (): Promise<PlayerModule> => (loading ??= import("./library-player.js"));

/** What a preview says when an animation's document cannot be had (alerts, commands and the library). */
export const CANNOT_LOAD_NOTE = "This animation could not be loaded. It may have been deleted, or its file is damaged.";

/** The streamer's own documents, by id, each as it was at one change time, so a card and its preview fetch one once. */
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
 * the id): a built-in's, else one of the streamer's own (Mine, or one of their alert sets), fetched
 * afresh so a change made in the Studio shows. Null when it cannot be had: deleted, or its file is damaged.
 */
export async function fetchDocumentById(bridge: ShowStewardBridge, id: string): Promise<AnimationDocument | null> {
  return (await fetchDocument(bridge, { id, builtIn: true, updatedAt: null })) ?? fetchDocument(bridge, { id, builtIn: false, updatedAt: null });
}

/** undefined while it loads; null when it cannot be had. */
export function useDocument(entry: AnimationEntry | null): AnimationDocument | null | undefined {
  const bridge = useBridge();
  const [doc, setDoc] = useState<{ for: AnimationEntry | null; doc: AnimationDocument | null } | null>(null);
  useEffect(() => {
    if (!entry) return;
    let current = true;
    void fetchDocument(bridge, entry).then((d) => {
      if (current) setDoc({ for: entry, doc: d });
    });
    return () => {
      current = false;
    };
  }, [bridge, entry]);
  return doc && doc.for === entry ? doc.doc : undefined;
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

/** Runs the player in `box` for `doc` while both are there; returns the run once it has started. */
function useRun(
  box: RefObject<HTMLDivElement | null>,
  doc: AnimationDocument | null | undefined,
  variables: Readonly<Record<string, string>>,
  onEnd?: () => void,
): LibraryRun | null {
  const [run, setRun] = useState<LibraryRun | null>(null);
  const ended = useRef(onEnd);
  ended.current = onEnd;
  useEffect(() => {
    const container = box.current;
    if (!container || !doc) return;
    let current = true;
    let started: LibraryRun | null = null;
    void loadLibraryPlayer().then((m) => {
      if (!current) return;
      started = m.startLibraryRun(container, doc, variables, () => ended.current?.());
      setRun(started);
    });
    return () => {
      current = false;
      started?.stop();
      setRun(null);
    };
  }, [box, doc, variables]);
  return run;
}

const NO_VARIABLES: Readonly<Record<string, string>> = {};

export interface LibraryThumbProps {
  doc: AnimationDocument | null | undefined;
  /** The card is pointed at: play, unless motion is reduced (Preview plays it when asked); otherwise rest on the still moment. */
  active: boolean;
  /** The thumbnail's colouring (S-A01 `.th-mq` for the Marquee set). */
  look?: string;
  /** Text over the thumbnail, bottom right (S-A01 `.len`). */
  length?: string;
  label: string;
}

export function LibraryThumb({ doc, active, look, length, label }: LibraryThumbProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const run = useRun(box, doc, NO_VARIABLES);
  useEffect(() => {
    if (!run) return;
    if (active && !lessMotion()) run.play();
    else run.rest();
  }, [run, active]);
  return (
    <div className={["thumb", "lib-thumb", look].filter(Boolean).join(" ")} role="img" aria-label={label}>
      <div ref={box} className="lib-thumb-box" />
      {doc === null && <span className="lib-thumb-note">No preview</span>}
      {length && <span className="len">{length}</span>}
    </div>
  );
}

export interface PreviewPlayerProps {
  doc: AnimationDocument | null | undefined;
  variables: Readonly<Record<string, string>>;
  durationMs: number;
  label: string;
  /** The theme the stage's game picture is shown with (S-A01 `.t-marquee`). */
  stageClass?: string;
}

/** S-A01's preview: the animation over a sample game, playing from the start, with pause and progress. */
export function PreviewPlayer({ doc, variables, durationMs, label, stageClass }: PreviewPlayerProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const run = useRun(box, doc, variables, () => setPlaying(false));

  useEffect(() => {
    if (!run) return;
    run.play();
    setPlaying(true);
  }, [run]);

  useEffect(() => {
    if (!run) return;
    let id = requestAnimationFrame(function tick() {
      setTime(run.time());
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [run]);

  const toggle = (): void => {
    if (!run) return;
    run.toggle();
    setPlaying(run.playing());
  };
  const shown = Math.min(time, durationMs);
  return (
    <>
      <div className={["stage", "game", "lib-stage", stageClass].filter(Boolean).join(" ")} role="img" aria-label={label}>
        <div ref={box} className="lib-thumb-box" />
        {doc === null && <p className="alerts-stage-note">{CANNOT_LOAD_NOTE}</p>}
      </div>
      <div className="row">
        <button type="button" className="btn icon" aria-label={playing ? "Pause" : "Play"} onClick={toggle} disabled={!run}>
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <div
          className="progress grow"
          role="progressbar"
          aria-label="How far it has played"
          aria-valuemin={0}
          aria-valuemax={durationMs}
          aria-valuenow={Math.round(shown)}
        >
          <i style={{ "--v": `${durationMs > 0 ? (shown / durationMs) * 100 : 0}%` } as CSSProperties} />
        </div>
        <span className="num small muted">{progressText(shown, durationMs)}</span>
      </div>
    </>
  );
}
