/**
 * The animation editor's saving (S-A05 "Saved" beside Undo), apart from React so it can be tested:
 * one save at a time, always of the newest document that can be saved, and every answer says what
 * became of it. A document the schema refuses is never sent, but the last good one before it is.
 *
 * Each save names the version it was made from (`madeFrom`), so the Core refuses one that would
 * cover a change made elsewhere: another window, or an AI assistant. The editor then follows that
 * change when nothing here is unsaved, and otherwise asks (`keepMine`, `useTheirs`).
 */
import { parseAnimationDocument, type AnimationDocument, type AnimationOpened } from "@showsteward/protocol";
import type { SaveState } from "./editor-format.js";

/** How long after the last change the document is saved. */
export const SAVE_DELAY_MS = 700;

/** What became of the work: "saved" only once the Core has every change. `problem` is one plain sentence. */
export type SaveOutcome = { kind: "saved" } | { kind: "invalid" | "failed" | "changed"; problem: string };

export interface AutosaveDeps {
  /** The document as it was opened, and its version. */
  opened: AnimationOpened;
  /** The document as it is now. */
  doc(): AnimationDocument;
  /** Shows another version in the editor, as one step Undo takes back. */
  follow(doc: AnimationDocument): void;
  /** Saves; gives back the new version. `madeFrom` null saves whatever is there. */
  send(document: AnimationDocument, madeFrom: number | null): Promise<number>;
  /** The animation as the Core has it now, or null when it is not there. Fails when it cannot be asked. */
  open(): Promise<AnimationOpened | null>;
  onState(state: SaveState): void;
  /** A save by itself failed (not one that is waited for, which answers). */
  onFailed(problem: string): void;
}

export interface Autosave {
  /** Call after every change to the document. */
  readonly changed: () => void;
  /** Saves everything there is to save now, and says what became of it. Never throws. */
  flush(): Promise<SaveOutcome>;
  /** Anything the Core does not have yet. */
  dirty(): boolean;
  /** The Core is back: what could not be saved is tried again. */
  retry(): void;
  /** The library says this is the animation's newest version, or that it has gone (null). */
  seen(updatedAt: number | null): void;
  /** After "changed": saves this editor's version over the other one. */
  keepMine(): void;
  /** After "changed": shows the other version. False when it was deleted, and this editor has nothing left to save. */
  useTheirs(): boolean;
  /** The editor is closing: a change still waiting for its timer is sent. */
  close(): void;
}

const problems = new WeakMap<AnimationDocument, string | null>();
/** The schema's plain-English problem with a document, or null. */
export function documentProblem(doc: AnimationDocument): string | null {
  let problem = problems.get(doc);
  if (problem === undefined) {
    const checked = parseAnimationDocument(doc);
    problem = checked.ok ? null : checked.error;
    problems.set(doc, problem);
  }
  return problem;
}

/** Whether two documents are the same once saved (the Core keeps every one of the streamer's own in "mine"). */
function same(a: AnimationDocument, b: AnimationDocument): boolean {
  const text = (doc: AnimationDocument): string => {
    const checked = parseAnimationDocument(doc);
    return JSON.stringify(checked.ok ? { ...checked.value, group: "mine" } : doc);
  };
  return text(a) === text(b);
}

export function createAutosave(deps: AutosaveDeps): Autosave {
  /** The last document the Core is known to have, and its version. Null: it has another one. */
  let saved: AnimationDocument | null = deps.opened.document;
  let version: number | null = deps.opened.updatedAt;
  /** The newest document that can be saved. */
  let good: AnimationDocument = deps.opened.document;
  let last: AnimationDocument = deps.opened.document;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<SaveOutcome> | null = null;
  /** Set while the streamer is asked which version to keep; `theirs` null when it was deleted. */
  let conflict: { theirs: AnimationOpened | null } | null = null;
  /** A failure that has been said, until a save works again. */
  let told = false;
  /** Deleted elsewhere, and left so. */
  let gone = false;

  const dirty = (): boolean => !gone && (running !== null || deps.doc() !== saved);
  const stopTimer = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const changedProblem = (): string =>
    conflict?.theirs === null ? "It was deleted somewhere else while you were editing it." : "It was changed somewhere else while you were editing it.";
  const askWhich = (theirs: AnimationOpened | null): SaveOutcome => {
    conflict = { theirs };
    stopTimer();
    deps.onState({ kind: "changed", deleted: theirs === null, problem: changedProblem() });
    return { kind: "changed", problem: changedProblem() };
  };

  /** Saves one document. Null: the Core has it. */
  async function sendOne(doc: AnimationDocument): Promise<SaveOutcome | null> {
    try {
      version = await deps.send(doc, version);
      saved = doc;
      told = false;
      return null;
    } catch (err) {
      // Refused, or no answer: what the Core has now says which, and whether the save arrived after all.
      const now = await deps.open().catch(() => undefined);
      if (now === null && version !== null) return askWhich(null);
      if (now && now.updatedAt !== version) {
        if (!same(now.document, doc)) return askWhich(now);
        version = now.updatedAt;
        saved = doc;
        return null;
      }
      const text = err instanceof Error ? err.message : String(err);
      return { kind: "failed", problem: /[.!?]$/.test(text) ? text : `${text}.` };
    }
  }

  async function saveAll(): Promise<SaveOutcome> {
    stopTimer();
    while (!gone) {
      if (conflict) return { kind: "changed", problem: changedProblem() };
      const doc = good;
      if (doc === saved) break;
      deps.onState({ kind: "saving" });
      const problem = await sendOne(doc);
      stopTimer();
      if (problem) {
        if (problem.kind === "failed") deps.onState({ kind: "failed", problem: problem.problem });
        return problem;
      }
    }
    const problem = gone ? null : documentProblem(deps.doc());
    if (problem) {
      deps.onState({ kind: "invalid", problem });
      return { kind: "invalid", problem: problem.replace(/^This animation cannot be used\. /, "This animation cannot be saved as it is. ") };
    }
    deps.onState({ kind: "saved" });
    return { kind: "saved" };
  }

  const flush = (): Promise<SaveOutcome> =>
    (running ??= saveAll().finally(() => {
      running = null;
    }));
  /** Saving by itself: nobody waits for the answer, so a failure is said. */
  const byItself = (): void => {
    void flush().then((outcome) => {
      if (outcome.kind === "failed" && !told) {
        told = true;
        deps.onFailed(outcome.problem);
      }
    });
  };
  const follow = (now: AnimationOpened): void => {
    version = now.updatedAt;
    saved = good = last = now.document;
    stopTimer();
    deps.follow(now.document);
    deps.onState({ kind: "saved" });
  };

  return {
    changed() {
      const doc = deps.doc();
      if (doc === last) return;
      last = doc;
      const problem = documentProblem(doc);
      if (problem === null) good = doc;
      // Asked again: the question may have been put aside.
      if (conflict) return void askWhich(conflict.theirs);
      if (doc === saved && !running) {
        // Undone back to what is saved.
        stopTimer();
        deps.onState({ kind: "saved" });
        return;
      }
      deps.onState(problem === null ? { kind: "pending" } : { kind: "invalid", problem });
      if (good === saved && !running) return;
      stopTimer();
      timer = setTimeout(byItself, SAVE_DELAY_MS);
    },
    flush,
    dirty,
    retry() {
      if (good !== saved && !conflict && !gone) byItself();
    },
    seen(updatedAt) {
      // A save on its way finds out for itself.
      const news = (): boolean => !running && !conflict && !gone && version !== null && (updatedAt === null || updatedAt > version);
      if (!news()) return;
      void deps.open().then(
        (now) => {
          if (!news() || now?.updatedAt === version) return;
          if (now === null) askWhich(null);
          else if (same(now.document, deps.doc())) {
            version = now.updatedAt;
            saved = good = deps.doc();
            stopTimer();
            deps.onState({ kind: "saved" });
          } else if (dirty()) askWhich(now);
          else follow(now);
        },
        () => undefined, // Asked again after the reconnect, when the library loads again.
      );
    },
    keepMine() {
      if (!conflict) return;
      version = conflict.theirs?.updatedAt ?? null;
      saved = null;
      conflict = null;
      byItself();
    },
    useTheirs() {
      if (!conflict) return true;
      const { theirs } = conflict;
      conflict = null;
      if (theirs) follow(theirs);
      else gone = true;
      return theirs !== null;
    },
    close() {
      if (timer) void flush();
    },
  };
}
