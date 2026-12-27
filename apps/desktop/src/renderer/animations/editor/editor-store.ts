/**
 * The animation editor's one state store (mock-ups S-A05 to S-A12 all edit through it): the
 * document, the selection, the playhead, which editor screen is open, and undo/redo.
 *
 * Every change to the document goes through a named command (editor-commands.ts), so the panels
 * that come later reuse the same ones and every change can be undone. Changes that come in a
 * stream (typing in a field, dragging a slider) share one undo step while they keep coming: a
 * command with a `coalesce` key joins the step before it when that step had the same key and came
 * less than COALESCE_MS earlier. `settle()` ends such a stream (on blur or pointer up).
 *
 * Pure and framework-free: React reads it with useSyncExternalStore (use-editor.ts).
 */
import type { AnimationDocument } from "@showsteward/protocol";
import { findLayer, presetChangeStart } from "./editor-model.js";

/** What a command returns: the new document, and the layers to select afterwards. */
export interface CommandResult {
  readonly doc: AnimationDocument;
  readonly select?: readonly string[];
}

/** Something to tell the streamer about what a change did, or why it did nothing. */
export interface CommandNote {
  readonly title: string;
  readonly text: string;
}

export interface EditorCommand {
  /** What the change is called, for "Undo Rename layer" and tests. */
  readonly name: string;
  /** Changes with the same key, close together, are one undo step (typing, slider drags). */
  readonly coalesce?: string;
  /** The change. Null, or the same document: nothing to do (refused, or already so). */
  run(doc: AnimationDocument): AnimationDocument | CommandResult | null;
  /**
   * A change to movement (an entrance, an exit): the next Play shows it, starting a little before the
   * earliest preset it changed, rather than carrying on from the playhead (which may be past it).
   */
  readonly replay?: boolean;
  /** What to say afterwards, or null. `after` null: nothing changed. */
  readonly note?: (before: AnimationDocument, after: AnimationDocument | null) => CommandNote | null;
}

/** Editor screens: "simple" and "timeline" (S-A05), "layers" (S-A07); later screens add their own ids. */
export type EditorView = string;

export interface EditorState {
  readonly doc: AnimationDocument;
  /** Built-in animations cannot be changed (S-A01: "Duplicate and edit" makes a copy that can). */
  readonly readOnly: boolean;
  /** Selected layer ids; the last is the one the inspector shows. */
  readonly selection: readonly string[];
  /** ms from the start. */
  readonly playhead: number;
  readonly playing: boolean;
  /** S-A05 "Play on repeat". */
  readonly loop: boolean;
  /** Goes up when the playhead is moved by hand, so the stage seeks; not while the player moves it. */
  readonly seekCount: number;
  /**
   * Where the next Play starts after a change to movement (a command with `replay`), so the change is
   * seen: REPLAY_LEAD_MS before the earliest preset it changed. Moving the playhead by hand clears it.
   */
  readonly replayFrom: number | null;
  readonly view: EditorView;
  /** Goes up with every change to the document (autosave watches it). */
  readonly revision: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** The name of the change Undo would take back. */
  readonly undoName: string | null;
  readonly redoName: string | null;
}

interface Step {
  readonly doc: AnimationDocument;
  readonly selection: readonly string[];
  readonly name: string;
}

export const COALESCE_MS = 1500;
export const HISTORY_LIMIT = 200;
/** How much of what comes before a changed entrance or exit Play shows first, ms. */
export const REPLAY_LEAD_MS = 400;

/** Functions, not methods: each can be handed on alone (onBlur={store.settle}). */
export interface EditorStore {
  readonly getState: () => EditorState;
  readonly subscribe: (listener: () => void) => () => void;
  /** Runs a command; false if it changed nothing (or the animation cannot be changed). */
  readonly run: (command: EditorCommand) => boolean;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  /** Ends a stream of coalescing changes: the next change is a new undo step. */
  readonly settle: () => void;
  readonly select: (ids: readonly string[]) => void;
  /** Moves the playhead by hand (the stage seeks there). */
  readonly seek: (ms: number) => void;
  /** The player reports where it has got to while playing (the stage does not seek). */
  readonly tick: (ms: number) => void;
  readonly setPlaying: (playing: boolean) => void;
  readonly setLoop: (loop: boolean) => void;
  readonly setView: (view: EditorView) => void;
  /** Swaps in a document from outside (a reload), keeping nothing to undo. */
  readonly reset: (doc: AnimationDocument, readOnly: boolean) => void;
}

export interface EditorStoreOptions {
  readOnly?: boolean;
  view?: EditorView;
  selection?: readonly string[];
  /** The clock coalescing uses (tests pass their own). */
  now?: () => number;
}

const clamp = (ms: number, doc: AnimationDocument): number => Math.min(doc.durationMs, Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0)));

export function createEditorStore(initial: AnimationDocument, options: EditorStoreOptions = {}): EditorStore {
  const now = options.now ?? (() => Date.now());
  let past: Step[] = [];
  let future: Step[] = [];
  /** The key and time of the last change, while it may still coalesce. */
  let open: { key: string; at: number } | null = null;
  const listeners = new Set<() => void>();

  const derive = (base: Omit<EditorState, "canUndo" | "canRedo" | "undoName" | "redoName">): EditorState => ({
    ...base,
    canUndo: !base.readOnly && past.length > 0,
    canRedo: !base.readOnly && future.length > 0,
    undoName: past.at(-1)?.name ?? null,
    redoName: future.at(-1)?.name ?? null,
  });

  let state: EditorState = derive({
    doc: initial,
    readOnly: options.readOnly ?? false,
    selection: (options.selection ?? []).filter((id) => findLayer(initial, id)),
    playhead: 0,
    playing: false,
    loop: false,
    seekCount: 0,
    replayFrom: null,
    view: options.view ?? "simple",
    revision: 0,
  });

  const set = (patch: Partial<EditorState>): void => {
    state = derive({ ...state, ...patch });
    for (const listener of [...listeners]) listener();
  };
  const existing = (doc: AnimationDocument, ids: readonly string[]): string[] => ids.filter((id, i) => ids.indexOf(id) === i && findLayer(doc, id) !== null);

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    run(command) {
      if (state.readOnly) return false;
      const result = command.run(state.doc);
      if (result === null) return false;
      const { doc, select }: CommandResult = "layers" in result ? { doc: result } : result;
      if (doc === state.doc) return false;
      const at = now();
      const joins = command.coalesce !== undefined && open !== null && open.key === command.coalesce && at - open.at < COALESCE_MS && past.length > 0;
      if (!joins) {
        past = [...past, { doc: state.doc, selection: state.selection, name: command.name }].slice(-HISTORY_LIMIT);
      }
      future = [];
      open = command.coalesce === undefined ? null : { key: command.coalesce, at };
      // Paused, the next Play goes back to show the change; while it plays, it shows as it plays on.
      const changed = command.replay && !state.playing ? presetChangeStart(state.doc, doc) : null;
      set({
        doc,
        selection: existing(doc, select ?? state.selection),
        revision: state.revision + 1,
        playhead: clamp(state.playhead, doc),
        replayFrom: changed === null ? state.replayFrom : clamp(changed - REPLAY_LEAD_MS, doc),
      });
      return true;
    },
    undo() {
      const step = past.at(-1);
      if (state.readOnly || !step) return false;
      past = past.slice(0, -1);
      future = [...future, { doc: state.doc, selection: state.selection, name: step.name }];
      open = null;
      set({ doc: step.doc, selection: existing(step.doc, step.selection), revision: state.revision + 1, playhead: clamp(state.playhead, step.doc) });
      return true;
    },
    redo() {
      const step = future.at(-1);
      if (state.readOnly || !step) return false;
      future = future.slice(0, -1);
      past = [...past, { doc: state.doc, selection: state.selection, name: step.name }];
      open = null;
      set({ doc: step.doc, selection: existing(step.doc, step.selection), revision: state.revision + 1, playhead: clamp(state.playhead, step.doc) });
      return true;
    },
    settle() {
      open = null;
    },
    select(ids) {
      const next = existing(state.doc, ids);
      if (next.length === state.selection.length && next.every((id, i) => state.selection[i] === id)) return;
      set({ selection: next });
    },
    seek(ms) {
      set({ playhead: clamp(ms, state.doc), seekCount: state.seekCount + 1, replayFrom: null });
    },
    tick(ms) {
      const t = clamp(ms, state.doc);
      if (t !== state.playhead) set({ playhead: t });
    },
    setPlaying(playing) {
      if (playing !== state.playing) set({ playing });
    },
    setLoop(loop) {
      if (loop !== state.loop) set({ loop });
    },
    setView(view) {
      if (view !== state.view) set({ view });
    },
    reset(doc, readOnly) {
      past = [];
      future = [];
      open = null;
      set({
        doc,
        readOnly,
        selection: existing(doc, state.selection),
        revision: state.revision + 1,
        playhead: clamp(state.playhead, doc),
        seekCount: state.seekCount + 1,
        replayFrom: null,
      });
    },
  };
}

/** The layer the inspector shows: the last one selected. */
export const primaryId = (state: Pick<EditorState, "selection">): string | null => state.selection.at(-1) ?? null;
