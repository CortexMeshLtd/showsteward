/**
 * The animation editor's data (mock-up S-A05): loads the document, keeps it in one store
 * (editor-store.ts), and saves it as it changes (autosave.ts through `animations.save`, with S-A05's
 * "Saved" beside Undo). Leaving goes through the window's leave guard: it saves first, and asks when
 * that cannot be done. Built-in animations open read-only; S-A01's "Duplicate and edit" is the way
 * to change one.
 *
 * EditorApi is what every part of the editor, and every screen and panel registered later
 * (editor-registry.ts), works with.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AnimationDocument, AnimationEntry } from "@showsteward/protocol";
import type { Toaster } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge } from "../../../bridge/api.js";
import type { AnimationsData } from "../animations-view.js";
import { loadLibraryPlayer } from "../library-stage.js";
import { useLeaveGuard } from "../../shell/leave-guard.js";
import { createAutosave, documentProblem, type Autosave, type SaveOutcome } from "./autosave.js";
import { editorTryOptions, type EditorTry, type SaveState } from "./editor-format.js";
import { NO_BOXES, type LayerBoxes } from "./editor-place.js";
import { createEditorStore, type EditorCommand, type EditorState, type EditorStore, type EditorView } from "./editor-store.js";

const NOTE_AGAIN_MS = 5000;

export type EditorLoad =
  | { kind: "loading" }
  /** `again`: it could not be read, which is not the same as gone, so it is tried again after a reconnect. */
  | { kind: "missing"; reason: string; again?: boolean }
  /** `updatedAt`: the version opened; null for a built-in. */
  | { kind: "ready"; doc: AnimationDocument; updatedAt: number | null; readOnly: boolean };

/** Loads an animation: one of the streamer's own from the Core, a built-in from this copy's player (read-only). */
export function useEditorDocument(bridge: ShowStewardBridge, id: string, library: AnimationsData, connection: ConnectionState | null): EditorLoad {
  const [load, setLoad] = useState<{ id: string; load: EditorLoad }>({ id, load: { kind: "loading" } });
  const list = library.state.kind === "ready" ? library.state.list : null;
  const entry = list?.animations.find((e) => e.id === id);
  const known = list !== null;
  const builtIn = entry?.builtIn ?? false;
  const done = load.id === id && load.load.kind !== "loading" && !(load.load.kind === "missing" && load.load.again);
  useEffect(() => {
    if (done || connection !== "connected" || !known) return;
    let current = true;
    const finish = (next: EditorLoad): void => {
      if (current) setLoad({ id, load: next });
    };
    if (builtIn) {
      void loadLibraryPlayer().then(
        (m) => {
          const doc = m.builtInDocument(id);
          finish(
            doc
              ? { kind: "ready", doc, updatedAt: null, readOnly: true }
              : { kind: "missing", reason: "This animation cannot be opened in this copy of ShowSteward." },
          );
        },
        () => finish({ kind: "missing", reason: "The animation player could not be loaded." }),
      );
    } else {
      bridge.request("animations.open", { id }).then(
        (opened) =>
          finish(
            opened
              ? { kind: "ready", doc: opened.document, updatedAt: opened.updatedAt, readOnly: false }
              : { kind: "missing", reason: "That animation is not in your library any more." },
          ),
        (err: unknown) => finish({ kind: "missing", reason: err instanceof Error ? err.message : String(err), again: true }),
      );
    }
    return () => {
      current = false;
    };
  }, [bridge, id, builtIn, known, connection, done]);
  if (load.id !== id || (load.load.kind === "missing" && load.load.again && connection !== "connected")) return { kind: "loading" };
  return load.load;
}

export interface EditorApi {
  readonly id: string;
  readonly store: EditorStore;
  readonly bridge: ShowStewardBridge;
  readonly toaster: Toaster;
  /** The animation's library entry ("Used by", what it was copied from). */
  readonly entry: AnimationEntry | undefined;
  readonly library: AnimationsData;
  readonly save: SaveState;
  /** The schema's plain-English problem with the document as it is, or null. */
  readonly problem: string | null;
  /** S-A05 "Try it with": the choices and the one in use. */
  readonly tries: readonly EditorTry[];
  readonly tryIndex: number;
  setTry(index: number): void;
  /** The stage's background in the Simple view: S-A05 "Game" or "Plain". */
  readonly backdrop: "game" | "plain";
  setBackdrop(backdrop: "game" | "plain"): void;
  /** Runs a command; says why when the animation cannot be changed. */
  run(command: EditorCommand): boolean;
  /** Where the stage on show has laid out each layer (a group may place and size its own). */
  readonly boxes: { from: (() => LayerBoxes) | null; now(): LayerBoxes };
  /** Opens an editor screen: "simple", "timeline", "layers", or a registered one (editor-registry.ts). */
  openScreen(view: EditorView, options?: { addMenu?: boolean }): void;
  /** Saves now if there is anything waiting, and says what became of it. Leaving needs no call: the leave guard does it. */
  flush(): Promise<SaveOutcome>;
  /** The answer to the "changed" save state: this editor's version over the other one. */
  keepMine(): void;
  /** The other answer: the version saved elsewhere, shown here. False when that is "deleted". */
  useTheirs(): boolean;
}

export const EditorContext = createContext<EditorApi | null>(null);

export function useEditor(): EditorApi {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("useEditor is used outside the animation editor");
  return editor;
}

/** A part of the editor's state, re-rendering only when it changes (return stored values, not new objects). */
export function useEditorState<T>(store: EditorStore, pick: (state: EditorState) => T): T {
  return useSyncExternalStore(store.subscribe, () => pick(store.getState()));
}

export interface EditorSetup {
  id: string;
  doc: AnimationDocument;
  updatedAt: number | null;
  readOnly: boolean;
  connection: ConnectionState | null;
  view: EditorView;
  bridge: ShowStewardBridge;
  toaster: Toaster;
  library: AnimationsData;
  /** Changes the route: "#animations/<id>/<screen>". */
  navigate: (view: EditorView, options?: { addMenu?: boolean }) => void;
}

/** The store and autosave for one open animation. */
export function useEditorApi(setup: EditorSetup): EditorApi {
  const { id, doc, updatedAt, readOnly, connection, bridge, toaster, library, navigate } = setup;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the view is where it starts; the store keeps it after that
  const store = useMemo(() => createEditorStore(doc, { readOnly, view: setup.view }), [doc, readOnly]);
  const [save, setSave] = useState<SaveState>(readOnly ? { kind: "read-only" } : { kind: "saved" });
  const [tryIndex, setTry] = useState(0);
  const [backdrop, setBackdrop] = useState<"game" | "plain">("game");
  const current = useEditorState(store, (s) => s.doc);
  const problem = current === doc ? null : documentProblem(current);
  const samples = useEditorState(store, (s) => s.doc.samples);
  const tries = useMemo(() => editorTryOptions(samples), [samples]);

  // ---- autosave (autosave.ts), and the leave guard that waits for it ----
  const library_ = useRef(library);
  library_.current = library;
  const autosave = useMemo<Autosave | null>(
    () =>
      readOnly || updatedAt === null
        ? null
        : createAutosave({
            opened: { document: doc, updatedAt },
            doc: () => store.getState().doc,
            follow: (newer) => {
              store.run({ name: "Change made somewhere else", run: () => newer });
              toaster.show({
                kind: "info",
                title: "This animation was changed somewhere else",
                text: "You are now looking at the newest version. Undo goes back to yours.",
              });
            },
            send: async (document, madeFrom) => {
              const entry = await bridge.request("animations.save", madeFrom === null ? { document } : { document, madeFrom });
              void library_.current.load();
              return entry.updatedAt ?? 0;
            },
            open: () => bridge.request("animations.open", { id }),
            onState: setSave,
            onFailed: (text) => toaster.show({ kind: "problem", title: "Your change was not saved", text }),
          }),
    [bridge, store, toaster, id, doc, updatedAt, readOnly],
  );
  useEffect(() => {
    if (!autosave) return;
    const stop = store.subscribe(autosave.changed);
    return () => {
      stop();
      autosave.close();
    };
  }, [autosave, store]);
  useLeaveGuard({
    name: () => store.getState().doc.name,
    dirty: () => autosave?.dirty() ?? false,
    quiet: true,
    save: async () => {
      const outcome = (await autosave?.flush()) ?? { kind: "saved" };
      return outcome.kind === "saved" ? true : outcome.problem;
    },
    // The editor's own screens; "use" (S-A11) is a page of its own.
    within: (route) => {
      const parts = route.split("/");
      return parts[0] === "#animations" && parts[1] === encodeURIComponent(id) && parts[2] !== "use";
    },
  });
  useEffect(() => {
    if (connection === "connected") autosave?.retry();
  }, [autosave, connection]);

  const [boxes] = useState<EditorApi["boxes"]>(() => ({
    from: null,
    now() {
      return this.from?.() ?? NO_BOXES;
    },
  }));
  const noted = useRef({ title: "", at: 0 });
  const run = useCallback(
    (command: EditorCommand): boolean => {
      if (store.getState().readOnly) {
        toaster.show({ kind: "info", title: "Built-in animations cannot be changed", text: 'Use "Duplicate and edit" to make your own copy.' });
        return false;
      }
      const before = store.getState().doc;
      const done = store.run(command);
      const note = command.note?.(before, done ? store.getState().doc : null);
      // A drag or a held key runs its command many times: said once.
      if (note && (noted.current.title !== note.title || Date.now() - noted.current.at > NOTE_AGAIN_MS)) {
        noted.current = { title: note.title, at: Date.now() };
        toaster.show({ kind: "info", ...note });
      }
      return done;
    },
    [store, toaster],
  );

  const list = library.state.kind === "ready" ? library.state.list : null;
  const entry = list?.animations.find((e) => e.id === id);
  // Changed or deleted elsewhere: the library is loaded again at every change, whoever made it.
  useEffect(() => {
    if (list) autosave?.seen(entry ? entry.updatedAt : null);
  }, [autosave, list, entry]);
  return {
    id,
    store,
    bridge,
    toaster,
    entry,
    library,
    save,
    problem,
    tries,
    tryIndex: Math.min(tryIndex, tries.length - 1),
    setTry,
    backdrop,
    setBackdrop,
    run,
    boxes,
    openScreen: navigate,
    flush: () => autosave?.flush() ?? Promise.resolve({ kind: "saved" }),
    keepMine: () => autosave?.keepMine(),
    useTheirs: () => autosave?.useTheirs() ?? true,
  };
}
