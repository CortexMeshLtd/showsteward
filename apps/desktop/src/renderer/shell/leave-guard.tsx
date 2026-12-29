/**
 * The one question before unsaved work is left. An editor says what it has open with
 * `useLeaveGuard`; `LeaveGuardHost` (once per window) holds every way out until that work is saved,
 * given up, or kept: a link, the sidebar, code setting `location.hash`, a route from another window,
 * Back, closing the window, and ShowSteward restarting for an update or quitting (window/settle.ts in
 * the window process asks). The browser's own "navigate" event covers the ways within the window, so a
 * screen never guards its own links.
 *
 * An editor that saves by itself sets `quiet`: its work is saved without a question, and the
 * question only comes when it can't be, with the reason.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { autofocus, Dialog, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";

export interface OpenWork {
  /** What is open, in the question: "Creeper Cosy", "this rule". */
  name(): string;
  /** Anything not saved yet: changed, waiting for a timer, being sent, or refused last time. */
  dirty(): boolean;
  /** Saves it. `true` only once the Core has it; otherwise why not, in plain words. Never throws. */
  save(): Promise<true | string>;
  /** The answer was to throw it away. Only for work that is sent as its screen goes. */
  discard?(): void;
  /** Saves by itself: leaving saves without asking, and asks only when that fails. */
  quiet?: boolean;
  /** A route that is still this editor (its own second screen), so nothing is left. */
  within?(route: string): boolean;
  /** The sentence under the question, when leaving asks straight away. */
  about?(): string | undefined;
}

const open = new Set<OpenWork>();

/** The open work that going to `route` would leave; every open work when the window closes (null). */
export function workLeftBy(route: string | null): OpenWork[] {
  return [...open].filter((w) => w.dirty() && !(route !== null && w.within?.(route)));
}

/** The editor's work as it is when asked, not as it was when a question about it opened: it is drawn again meanwhile. */
export function newestWork(latest: { readonly current: OpenWork }): OpenWork {
  return {
    name: () => latest.current.name(),
    dirty: () => latest.current.dirty(),
    save: () => latest.current.save(),
    discard: () => latest.current.discard?.(),
    get quiet() {
      return latest.current.quiet ?? false;
    },
    within: (route) => latest.current.within?.(route) ?? false,
    about: () => latest.current.about?.(),
  };
}

/** While this component is shown, its work is never left without being saved or asked about. */
export function useLeaveGuard(work: OpenWork): void {
  const latest = useRef(work);
  latest.current = work;
  useEffect(() => {
    const registered = newestWork(latest);
    open.add(registered);
    return () => void open.delete(registered);
  }, []);
}

interface Question {
  /** A new dialog for each question, however quickly one follows another. */
  id: number;
  work: OpenWork;
  /** Why it could not be saved, or null when nothing was tried. */
  reason: string | null;
  answer: (choice: LeaveChoice) => void;
}
type LeaveChoice = "discard" | "keep" | "save";

/**
 * Settles each open work in turn. Resolves true when all of it is saved or given up, so leaving can
 * go ahead; false when the person keeps editing.
 */
export async function settleWork(works: readonly OpenWork[], ask: (work: OpenWork, reason: string | null) => Promise<LeaveChoice>): Promise<boolean> {
  for (const work of works) {
    let trySave = work.quiet === true;
    let reason: string | null = null;
    while (work.dirty()) {
      if (trySave) {
        const saved = await work.save();
        // Saved, and nothing changed meanwhile.
        if (saved === true) {
          if (!work.dirty()) break;
          reason = null;
        } else reason = saved;
      }
      const choice = await ask(work, reason);
      if (choice === "keep") return false;
      if (choice === "discard") {
        work.discard?.();
        break;
      }
      trySave = true;
    }
  }
  return true;
}

/**
 * The same for everything `left` finds, asked again after each round: saving one thing can be a change to another. A name box
 * saves into its page's own draft, and only then is there a new counter that isn't saved.
 */
export async function settleAll(left: () => readonly OpenWork[], ask: Parameters<typeof settleWork>[1]): Promise<boolean> {
  /** Thrown away, or left as it is: it may go on saying it isn't saved until its screen goes. */
  const seen = new Set<OpenWork>();
  for (;;) {
    const works = left().filter((w) => !seen.has(w));
    if (works.length === 0) return true;
    if (!(await settleWork(works, ask))) return false;
    for (const work of works) seen.add(work);
    // What a save changed is drawn first.
    await new Promise((drawn) => setTimeout(drawn, 0));
  }
}

/** Watches every way out of the window's screens. Render it once, inside the toast provider. */
export function LeaveGuardHost(): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const [question, setQuestion] = useState<Question | null>(null);
  const asked = useRef(0);
  const ask = useCallback(
    (work: OpenWork, reason: string | null): Promise<LeaveChoice> =>
      new Promise((resolve) =>
        setQuestion({
          id: ++asked.current,
          work,
          reason,
          answer: (choice) => {
            setQuestion(null);
            if (choice === "discard") toaster.show({ kind: "info", title: "Changes thrown away" });
            resolve(choice);
          },
        }),
      ),
    [toaster],
  );

  useEffect(() => {
    /** Set while the way out that was held goes ahead. */
    let letThrough = false;
    /** The place Back was let through to: it goes there a moment later, not while `letThrough` is set. */
    let backTo: string | null = null;
    let settling: Promise<boolean> | null = null;
    /** The newest way out asked for while one is being settled. */
    let go: (() => void) | null = null;
    /** Told when a question opens: ShowSteward itself is waiting for the answer. */
    let asking: (() => void) | null = null;

    const hold = (left: () => readonly OpenWork[], next: () => void): Promise<boolean> => {
      go = next;
      settling ??= settleAll(left, (work, reason) => {
        asking?.();
        return ask(work, reason);
      })
        .then((leave) => {
          if (!leave) return false;
          letThrough = true;
          try {
            go?.();
          } finally {
            letThrough = false;
          }
          return true;
        })
        .finally(() => {
          settling = null;
          go = null;
        });
      return settling;
    };

    const navigating = (event: NavigateEvent): void => {
      if (letThrough || !event.hashChange || !event.cancelable) return;
      const to = event.destination;
      if (event.navigationType === "traverse" && to.key === backTo) return;
      const route = new URL(to.url).hash;
      if (workLeftBy(route).length === 0) return;
      event.preventDefault();
      const kind = event.navigationType;
      void hold(
        () => workLeftBy(route),
        () => {
          if (kind === "traverse") {
            backTo = to.key;
            const { committed, finished } = navigation.traverseTo(to.key);
            const arrived = (): void => {
              if (backTo === to.key) backTo = null;
            };
            committed?.then(arrived, arrived);
            finished?.catch(() => undefined);
          } else if (kind === "replace") location.replace(route);
          else location.hash = route;
        },
      );
    };
    const closing = (event: BeforeUnloadEvent): void => {
      if (letThrough) return;
      if (workLeftBy(null).length === 0) return;
      // The window stays open (Electron shows no question of its own); the window process lets it
      // close all the same when ShowSteward itself is quitting.
      event.preventDefault();
      void hold(
        () => workLeftBy(null),
        () => {
          // Closing happens after this returns, so the door is left open for it.
          removeEventListener("beforeunload", closing);
          window.close();
        },
      );
    };
    const settle = async (tell: () => void): Promise<boolean> => {
      asking = tell;
      try {
        if (settling) {
          tell();
          if (!(await settling)) return false;
        }
        return (
          workLeftBy(null).length === 0 ||
          (await hold(
            () => workLeftBy(null),
            () => undefined,
          ))
        );
      } finally {
        asking = null;
      }
    };
    navigation.addEventListener("navigate", navigating);
    addEventListener("beforeunload", closing);
    const stopSettling = bridge.windows.onSettle(settle);
    return () => {
      navigation.removeEventListener("navigate", navigating);
      removeEventListener("beforeunload", closing);
      stopSettling();
    };
  }, [ask, bridge]);

  return question && <LeaveDialog key={question.id} question={question} />;
}

/** S-O06's "Save your changes to Creeper Cosy?", for every editor. */
function LeaveDialog({ question: { work, reason, answer } }: { question: Question }): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const failed = reason !== null;
  return (
    <Dialog
      ref={dialog}
      question
      labelledBy={`${ids}-title`}
      describedBy={`${ids}-body`}
      onClose={(value) => answer(value === "discard" ? "discard" : value === "save" ? "save" : "keep")}
    >
      <h2 id={`${ids}-title`}>{failed ? `Your changes to ${work.name()} aren't saved` : `Save your changes to ${work.name()}?`}</h2>
      <p id={`${ids}-body`}>{failed ? `${reason} If you leave now, they are lost.` : (work.about?.() ?? "If you leave without saving, they are lost.")}</p>
      <div className="row end">
        <button type="button" className="btn ghost" onClick={() => dialog.current?.close("discard")}>
          {failed ? "Leave anyway" : "Don't save"}
        </button>
        <button type="button" className={failed ? "btn primary" : "btn ghost"} ref={autofocus} onClick={() => dialog.current?.close("keep")}>
          Keep editing
        </button>
        <button type="button" className={failed ? "btn ghost" : "btn primary"} onClick={() => dialog.current?.close("save")}>
          {failed ? "Try again" : "Save"}
        </button>
      </div>
    </Dialog>
  );
}
