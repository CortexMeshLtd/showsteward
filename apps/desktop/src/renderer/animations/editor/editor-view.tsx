/**
 * Animation Studio's editor (mock-ups S-A05 and S-A07), at #animations/<id>:
 *
 *   #animations/<id>            S-A05 Simple view: the preview and a handful of friendly controls
 *   #animations/<id>/timeline   S-A05 Timeline view: stage, inspector, timeline (whose names are the layer list)
 *   #animations/<id>/timeline-detail  the same view with the bigger timeline (S-A06, UX-023)
 *   #animations/<id>/layers     S-A07 Layer management
 *   #animations/<id>/<screen>   a screen registered by a later panel (editor-registry.ts), with
 *                               "Back to the editor"
 *
 * A side page, the detailed timeline and the Layers page go back to the view they were opened from
 * (UX-024): from the Timeline view the button says "Back to the timeline", and the chosen layer and
 * the playhead are where they were. Every page has the one header of editor-header.tsx (UX-077).
 *
 * One store holds the document, selection, playhead and history (editor-store.ts); every change is
 * a named command (editor-commands.ts, editor-simple.ts); it saves itself (use-editor.ts).
 *
 * Keys, anywhere in the editor: Ctrl Z undo, Ctrl Y or Ctrl Shift Z redo (Cmd on a Mac), Space
 * play or pause, Delete removes the selected layers, Escape lets go of the selection, Ctrl D
 * duplicates, Ctrl G groups, K adds a keyframe at the playhead (S-A06's list). On the stage the
 * arrow keys nudge; on the timeline they step a frame; in the layer list they move through it.
 *
 * Done goes back where the editor was opened from (package-state.ts leaveEditor): a set of the
 * streamer's own (S-A16), which the breadcrumb then names too, an alert or command editor, or the library.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { Banner, Icon, Segmented, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../../bridge/api.js";
import { useBridge } from "../../bridge.js";
import type { AnimationsData } from "../animations-view.js";
import { fetchDocument } from "../library-stage.js";
import { editorReturnRoute } from "../package-state.js";
import { BackCrumbs, EditorHeader, setExistsIn, type MainView } from "./editor-header.js";
import { addKeyframe, addLayer, duplicateLayers, groupLayers, newAssetLayer, removeLayers } from "./editor-commands.js";
import { LayersPanel } from "./editor-layers.js";
import { isVisual, findLayer } from "./editor-model.js";
import { assetPicker, editorScreen } from "./editor-registry.js";
import { openingTime } from "./editor-simple.js";
import { SimpleView } from "./editor-simple-view.js";
import { EditorStage, placeText, type StageTool } from "./editor-stage.js";
import { primaryId } from "./editor-store.js";
import { togglePlay } from "./editor-timeline.js";
import { useRegistry } from "./editor-ui.js";
import { EditorContext, useEditorApi, useEditorDocument, useEditorState, type EditorApi, type EditorLoad } from "./use-editor.js";
// S-A12 Preview and checks: registers the "preview" screen (Timeline view "Preview", Simple view "Full preview").
import "./preview/preview-screen.js";
// Editor screens that register themselves (editor-registry.ts).
import "./effects/effects-screen.js";
import { TimelineScreen } from "./timeline-detail/timeline-detail.js";
import "./sound/sound-register.js";
import "./triggers/index.js";
import "./text/text-screen.js";
import "./media/media-picker.js";

/** The screen a route names: "simple" for #animations/<id>. */
export function editorViewOf(hash: string): { id: string; view: string } | null {
  const parts = hash.replace(/^#/, "").split("/");
  if (parts[0] !== "animations" || !parts[1]) return null;
  let id = parts[1];
  try {
    id = decodeURIComponent(id);
  } catch {
    // Left as it is: it will not be found.
  }
  return { id, view: parts[2] || "simple" };
}

const routeOf = (id: string, view: string): string => `#animations/${encodeURIComponent(id)}${view === "simple" ? "" : `/${view}`}`;

export interface AnimationEditorProps {
  hash: string;
  library: AnimationsData;
  connection: ConnectionState | null;
}

/** The editor for the animation the route names; loads it, then shows its screen. */
export default function AnimationEditor({ hash, library, connection }: AnimationEditorProps): ReactElement {
  const bridge = useBridge();
  const route = editorViewOf(hash);
  const id = route?.id ?? "";
  const load = useEditorDocument(bridge, id, library, connection);
  if (load.kind !== "ready") {
    return (
      <div className="as">
        <header className="as-bar">
          <div className="crumbs">
            <BackCrumbs id={id} library={library} />
          </div>
          <span className="spacer" />
          <a className="btn primary" href={editorReturnRoute(id, setExistsIn(library))}>
            Done
          </a>
        </header>
        <div className="content">
          {load.kind === "missing" ? (
            <Banner tone="bad" icon="alert" title="This animation cannot be opened" text={load.reason} asWritten />
          ) : (
            <p className="muted">{connection === "connected" ? "Opening the animation…" : "Waiting for ShowSteward…"}</p>
          )}
        </div>
      </div>
    );
  }
  return <EditorScreens key={`${id}:${load.readOnly}`} id={id} view={route?.view ?? "simple"} load={load} connection={connection} library={library} />;
}

function EditorScreens({
  id,
  view,
  load,
  connection,
  library,
}: {
  id: string;
  view: string;
  load: Extract<EditorLoad, { kind: "ready" }>;
  connection: ConnectionState | null;
  library: AnimationsData;
}): ReactElement {
  useRegistry();
  const bridge = useBridge();
  const toaster = useToaster();
  const [addMenu, setAddMenu] = useState(false);
  const navigate = useCallback(
    (next: string, options?: { addMenu?: boolean }) => {
      setAddMenu(options?.addMenu ?? false);
      location.hash = routeOf(id, next);
    },
    [id],
  );
  const editor = useEditorApi({ id, doc: load.doc, updatedAt: load.updatedAt, readOnly: load.readOnly, connection, view, bridge, toaster, library, navigate });
  const { store } = editor;
  useEffect(() => store.setView(view), [store, view]);

  // The Timeline view, at either height: "timeline-detail" is its bigger timeline (UX-023).
  const timelineView = view === "timeline" || view === "timeline-detail";
  // The main view the other screens go back to: the one last open (UX-024).
  const [main, setMain] = useState<MainView>(timelineView ? "timeline" : "simple");
  if ((view === "simple" || timelineView) && (timelineView ? "timeline" : "simple") !== main) setMain(timelineView ? "timeline" : "simple");
  // The playhead as the Timeline view last had it; a side page's preview moves it, and Back puts it back.
  const kept = useRef<number | null>(null);
  useEffect(() => {
    if (!timelineView) return;
    const keep = (): void => {
      kept.current = store.getState().playhead;
    };
    keep();
    return store.subscribe(keep);
  }, [store, timelineView]);
  const back = useCallback(() => {
    if (main === "timeline" && kept.current !== null) {
      store.setPlaying(false);
      store.seek(kept.current);
    }
    navigate(main);
  }, [main, navigate, store]);
  // Something to show from the start: the moment everything has come in, and the main words in the inspector.
  useEffect(() => {
    store.seek(openingTime(store.getState().doc));
    const first = store.getState().doc.layers.find(isVisual);
    if (store.getState().selection.length === 0 && first) {
      const main = first.type === "group" ? (first.children.find((c) => c.type === "text" && c.text.includes("{user}")) ?? first) : first;
      store.select([main.id]);
    }
  }, [store]);

  const [copying, setCopying] = useState(false);
  const duplicate = async (): Promise<void> => {
    if (copying || !editor.entry) return;
    setCopying(true);
    try {
      const source = editor.entry.builtIn ? await fetchDocument(bridge, editor.entry) : undefined;
      const copy = await bridge.request("animations.duplicate", source ? { id, source } : { id });
      await library.load();
      toaster.show({ kind: "done", title: `Copied to Mine as "${copy.name}"` });
      location.hash = routeOf(copy.id, "simple");
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not copied", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setCopying(false);
    }
  };

  useEditorKeys(editor);

  const custom = view !== "simple" && !timelineView && view !== "layers" ? editorScreen(view) : undefined;
  let body: ReactElement;
  if (timelineView) body = <TimelineView editor={editor} big={view === "timeline-detail"} />;
  else if (view === "layers") body = <LayersView editor={editor} addMenu={addMenu} onAddMenu={setAddMenu} />;
  else if (custom) body = <custom.Component editor={editor} />;
  else body = <SimpleView editor={editor} onDuplicate={() => void duplicate()} />;

  return (
    <EditorContext.Provider value={editor}>
      <div className="as anim-ed" data-view={view}>
        <EditorHeader
          editor={editor}
          view={timelineView ? "timeline" : view}
          screen={custom}
          main={main}
          mainHref={routeOf(id, main)}
          onBack={back}
          onDuplicate={() => void duplicate()}
          tools={timelineView ? <ToolPicker editor={editor} /> : undefined}
        />
        {body}
      </div>
    </EditorContext.Provider>
  );
}

/** S-A05's tools: select and move, add text (click the stage), add image (needs the asset browser). */
const TOOLS: readonly { tool: StageTool; icon: "move" | "type" | "image"; label: string }[] = [
  { tool: "move", icon: "move", label: "Select and move" },
  { tool: "text", icon: "type", label: "Add text" },
  { tool: "image", icon: "image", label: "Add image" },
];

let currentTool: StageTool = "move";
const toolListeners = new Set<() => void>();
const setTool = (tool: StageTool): void => {
  currentTool = tool;
  for (const l of [...toolListeners]) l();
};
function useTool(): StageTool {
  const [tool, set] = useState(currentTool);
  useEffect(() => {
    const listener = (): void => set(currentTool);
    toolListeners.add(listener);
    return () => {
      toolListeners.delete(listener);
    };
  }, []);
  return tool;
}

function ToolPicker({ editor }: { editor: EditorApi }): ReactElement {
  const tool = useTool();
  const readOnly = useEditorState(editor.store, (s) => s.readOnly);
  const picker = assetPicker();
  return (
    <Segmented
      label="Tool"
      value={TOOLS.findIndex((t) => t.tool === tool)}
      onChange={(i) => setTool(TOOLS[i]!.tool)}
      options={TOOLS.map((t) => {
        const later = t.tool === "image" && !picker;
        return {
          label: (
            <>
              <Icon name={t.icon} size="sm" />
              <span className="sr-only">{t.label}</span>
            </>
          ),
          tooltip: later ? `${t.label}: choosing a picture from your assets comes in a later version.` : t.label,
          unavailable: later || (readOnly && t.tool !== "move"),
          className: later ? "is-later" : undefined,
        };
      })}
    />
  );
}

/** S-A05's Timeline view and its bigger timeline (timeline-detail/timeline-detail.tsx); the tools place text and pictures on its stage. */
function TimelineView({ editor, big }: { editor: EditorApi; big: boolean }): ReactElement {
  const tool = useTool();
  useEffect(() => () => setTool("move"), []);
  const place = (at: readonly [number, number]): void => {
    if (tool === "text") placeText(editor, at);
    else if (tool === "image") {
      const pick = assetPicker();
      if (pick) {
        void pick("image", editor).then((asset) => {
          if (!asset) return;
          const state = editor.store.getState();
          const made = newAssetLayer(state.doc, asset);
          if (editor.run(addLayer(made.type === "sound" ? made : { ...made, x: at[0], y: at[1] }, primaryId(state), state.playhead, editor.boxes.now())))
            editor.toaster.show({ kind: "done", title: "Image layer added" });
        });
      }
    }
    setTool("move");
  };
  return <TimelineScreen editor={editor} big={big} tool={tool} onPlace={place} />;
}

function LayersView({ editor, addMenu, onAddMenu }: { editor: EditorApi; addMenu: boolean; onAddMenu: (open: boolean) => void }): ReactElement {
  return (
    <div className="as-body">
      <LayersPanel editor={editor} addMenu={addMenu} onAddMenu={onAddMenu} />
      <div className="centre">
        <EditorStage editor={editor} variant="layers" maxWidth={760} />
        <div className="transport small muted">
          Moving a group moves everything inside it together. Up to 40 layers per animation keeps OBS smooth; most need fewer than ten.
        </div>
      </div>
    </div>
  );
}

const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
const isControl = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement &&
  (["BUTTON", "A", "SUMMARY"].includes(el.tagName) || ["radio", "tab", "menuitem", "checkbox", "switch"].includes(el.getAttribute("role") ?? ""));

/** The editor's keys (see the top of this file). Listens on the document so they work wherever focus is. */
function useEditorKeys(editor: EditorApi): void {
  const ref = useRef(editor);
  ref.current = editor;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest(".drawer, .dialog, [role=dialog], .toasts")) return;
      const editor = ref.current;
      const { store } = editor;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && !event.altKey && key === "z" && !event.shiftKey) {
        event.preventDefault();
        store.undo();
        return;
      }
      if (mod && !event.altKey && (key === "y" || (key === "z" && event.shiftKey))) {
        event.preventDefault();
        store.redo();
        return;
      }
      if (isTyping(target)) return;
      const state = store.getState();
      const selection = state.selection;
      if (mod && key === "d") {
        event.preventDefault();
        if (selection.length > 0 && editor.run(duplicateLayers(selection))) editor.toaster.show({ kind: "done", title: "Layer copied" });
        return;
      }
      if (mod && key === "g") {
        event.preventDefault();
        if (selection.length > 0 && editor.run(groupLayers(selection, state.playhead, editor.boxes.now())))
          editor.toaster.show({ kind: "done", title: `${selection.length} layers grouped` });
        return;
      }
      if (mod || event.altKey) return;
      if (event.key === " " && !isControl(target)) {
        event.preventDefault();
        togglePlay(editor);
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selection.length > 0 && state.view !== "simple") {
        event.preventDefault();
        // Held down after deleting keyframes: the layer is not meant.
        if (event.repeat) return;
        if (editor.run(removeLayers(selection)))
          editor.toaster.show({ kind: "done", title: selection.length === 1 ? "Layer removed. Undo with Ctrl Z" : "Layers removed. Undo with Ctrl Z" });
        return;
      }
      if (event.key === "Escape" && selection.length > 0 && state.view !== "simple") {
        store.select([]);
        return;
      }
      if (key === "k" && state.view !== "simple") {
        const id = primaryId(state);
        const layer = id ? findLayer(state.doc, id) : null;
        if (layer && isVisual(layer)) {
          event.preventDefault();
          editor.run(addKeyframe(layer.id, state.playhead));
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
