/**
 * The editor's one header (UX-077, docs/v2/audit/mockups/animation-editor-layout.html), on every page:
 *
 *   Simple and Timeline views, the Layers page and the detailed timeline, in this order:
 *     crumbs, "Used by: …" | Saved, Undo, [the stage tools, Timeline view only], Simple / Timeline,
 *     Preview, [Use for…, while nothing uses the animation (UX-081)], More, Done
 *   a side page (Text, Effects, Sound, Preview and checks):
 *     crumbs, "Used by: …" | Saved, Undo, its own actions, Back to the editor / Back to the timeline
 *
 * More holds Export…, Duplicate, Rename… and Assets. Every control is 36 px. Below 1,100 px wide the
 * crumbs are only the animation's name (and the page), so the header stays one row at 1,080 px.
 *
 * Simple / Timeline is a pair of toggle buttons rather than radios: each half opens a view, and arrow
 * keys must not open one. On the Layers page and the detailed timeline neither half is pressed; the
 * half of the view they were opened from goes back to it as Back does (UX-024: the same layer chosen,
 * the playhead where it was).
 */
import { useState, type ReactElement, type ReactNode } from "react";
import { Icon, MenuButton, Tooltip, type MenuItem } from "@showsteward/ui";
import type { AnimationsData } from "../animations-view.js";
import { NameDialog } from "../own-actions.js";
import { exportRoute } from "../package-format.js";
import { editorReturnRoute, leaveEditor } from "../package-state.js";
import { setRoute, setRouteOf } from "../sets-format.js";
import { patchDocument } from "./editor-commands.js";
import type { EditorScreen } from "./editor-registry.js";
import { SaveStatus } from "./editor-save.js";
import { ScreenLink } from "./editor-ui.js";
import { openUse, UsedByChip } from "./triggers/index.js";
import { useEditorState, type EditorApi } from "./use-editor.js";

export type MainView = "simple" | "timeline";

const VIEWS: readonly { view: MainView; label: string }[] = [
  { view: "simple", label: "Simple" },
  { view: "timeline", label: "Timeline" },
];

/** Whether one of the streamer's own sets is still there. */
export const setExistsIn = (library: AnimationsData) => (set: string) =>
  library.state.kind === "ready" && (library.state.list.ownSets ?? []).some((s) => s.id === set);

/** The breadcrumb's way back: "Animations", and the set when the editor was opened from one (S-A16). */
export function BackCrumbs({ id, library }: { id: string; library: AnimationsData }): ReactElement {
  const set = setRouteOf(editorReturnRoute(id, setExistsIn(library)));
  const name = set !== null && library.state.kind === "ready" ? library.state.list.ownSets?.find((s) => s.id === set)?.name : undefined;
  return (
    <>
      Studio / Look / <a href="#animations">Animations</a>
      {set !== null && name && (
        <>
          {" "}
          / <a href={setRoute(set)}>{name}</a>
        </>
      )}
    </>
  );
}

export interface EditorHeaderProps {
  editor: EditorApi;
  /** "simple", "timeline", "layers" or a registered screen's id. */
  view: string;
  /** The registered screen on show, if any (its crumb and its own header actions). */
  screen?: EditorScreen | undefined;
  /** The view the other pages go back to. */
  main: MainView;
  /** Where the animation's name in the crumbs goes: the main view. */
  mainHref: string;
  /** Back to the main view, as it was (UX-024). */
  onBack: () => void;
  /** More's Duplicate. */
  onDuplicate: () => void;
  /** The stage's tools (Timeline view). */
  tools?: ReactNode;
}

export function EditorHeader({ editor, view, screen, main, mainHref, onBack, onDuplicate, tools }: EditorHeaderProps): ReactElement {
  const { store } = editor;
  const name = useEditorState(store, (s) => s.doc.name);
  const canUndo = useEditorState(store, (s) => s.canUndo);
  const undoName = useEditorState(store, (s) => s.undoName);
  const side = !!screen && screen.id !== "timeline-detail";
  const sub = view === "layers" ? "Layers" : screen?.crumb;
  const used = !!editor.entry && editor.entry.usedBy.length > 0;
  const unused = !!editor.entry && editor.entry.usedBy.length === 0;
  const Actions = screen?.HeaderActions;

  /** Done: the leave guard saves on the way out, and stays here to ask when it cannot. */
  const done = async (): Promise<void> => {
    // Back to a set: asked afresh, as it may have been deleted meanwhile (then the library, loaded again).
    const known = setExistsIn(editor.library);
    if (setRouteOf(editorReturnRoute(editor.id, known)) === null) return leaveEditor(editor.id, known);
    const sets = await editor.bridge.request("animationSets.list", {}).then(
      (l) => new Set(l.sets.map((s) => s.id)),
      () => null,
    );
    const there = (set: string): boolean => (sets ? sets.has(set) : known(set));
    if (setRouteOf(editorReturnRoute(editor.id, there)) === null) void editor.library.load();
    leaveEditor(editor.id, there);
  };
  const pick = (next: MainView): void => {
    if (next === view) return;
    // From the Layers page or the detailed timeline, back to the view they came from, as it was.
    if (view !== "simple" && view !== "timeline" && next === main) onBack();
    else editor.openScreen(next);
  };

  return (
    <header className="as-bar ed-bar">
      {/* The header is the container its own width rules ask (app.css "the editor's one header"); this row is what they change. */}
      <div className="ed-bar-row">
        <div className="crumbs truncate ed-crumbs">
          <span className="ed-crumb-way">
            <BackCrumbs id={editor.id} library={editor.library} /> /{" "}
          </span>
          {sub ? (
            <>
              <a href={mainHref}>{name}</a> / <b>{sub}</b>
            </>
          ) : (
            <b role="heading" aria-level={1}>
              {name}
            </b>
          )}
        </div>
        {used && <UsedByChip editor={editor} />}
        <span className="spacer" />
        <SaveStatus editor={editor} />
        <Tooltip text={canUndo && undoName ? `Undo: ${undoName} (Ctrl Z)` : "Undo (Ctrl Z)"} asWritten>
          <button type="button" className="btn icon" aria-label="Undo" disabled={!canUndo} onClick={store.undo}>
            <Icon name="reply" size="sm" />
          </button>
        </Tooltip>
        {side ? (
          <>
            {Actions && <Actions editor={editor} />}
            <button type="button" className="btn" onClick={onBack}>
              <Icon name="left" size="sm" /> {main === "timeline" ? "Back to the timeline" : "Back to the editor"}
            </button>
          </>
        ) : (
          <>
            {tools}
            <div className="seg ed-views" role="group" aria-label="View">
              {VIEWS.map(({ view: v, label }) => (
                <button key={v} type="button" className={v === view ? "on" : undefined} aria-pressed={v === view} onClick={() => pick(v)}>
                  {label}
                </button>
              ))}
            </div>
            <ScreenLink editor={editor} screen="preview">
              <button type="button" className="btn">
                <Icon name="eye" size="sm" /> <span className="ed-bar-word">Preview</span>
              </button>
            </ScreenLink>
            {unused && (
              <button type="button" className="btn" onClick={() => openUse(editor.id)}>
                <Icon name="bell" size="sm" /> <span className="ed-bar-word">Use for…</span>
              </button>
            )}
            <EditorMore editor={editor} onDuplicate={onDuplicate} />
            <button type="button" className="btn primary" onClick={() => void done()}>
              Done
            </button>
          </>
        )}
      </div>
    </header>
  );
}

/** More: Export…, Duplicate, Rename… and Assets (UX-077). A built-in animation says why it cannot be exported or renamed. */
function EditorMore({ editor, onDuplicate }: { editor: EditorApi; onDuplicate: () => void }): ReactElement {
  const readOnly = useEditorState(editor.store, (s) => s.readOnly);
  const name = useEditorState(editor.store, (s) => s.doc.name);
  const [renaming, setRenaming] = useState(false);
  const builtIn = (why: string): Pick<MenuItem, "later" | "description"> => (readOnly ? { later: "built-in", description: why } : {});
  const rename = (to: string): void => {
    const clean = to.replace(/\s+/g, " ").trim();
    if (!clean || clean === name) return;
    if (editor.run(patchDocument("Rename animation", (doc) => ({ ...doc, name: clean })))) editor.toaster.show({ kind: "done", title: `Renamed to ${clean}` });
  };
  return (
    <>
      <MenuButton
        label="More"
        align="right"
        trigger={
          <button type="button" className="btn icon" aria-label="More" title="More: Export, Duplicate, Rename">
            <Icon name="more" size="sm" />
          </button>
        }
        items={() => [
          {
            label: "Export…",
            icon: "upload",
            // The leave guard saves first, so the file is never made from an older version without saying so.
            onSelect: () => {
              location.hash = exportRoute(editor.id);
            },
            ...builtIn('Built-in animations cannot be exported. Use "Duplicate" to make your own copy, then export that.'),
          },
          { label: "Duplicate", icon: "copy", onSelect: onDuplicate },
          {
            label: "Rename…",
            icon: "edit",
            onSelect: () => setRenaming(true),
            ...builtIn('Built-in animations keep their names. Use "Duplicate" to make your own copy.'),
          },
          {
            label: "Assets",
            icon: "folder",
            divider: true,
            onSelect: () => {
              location.hash = `#animations/assets/for/${encodeURIComponent(editor.id)}`;
            },
          },
        ]}
      />
      {renaming && (
        <NameDialog
          title={`Rename "${name}"`}
          label="Name"
          value={name}
          maxLength={80}
          note="It keeps playing wherever it is used now."
          confirmLabel="Rename"
          onDone={(to) => {
            setRenaming(false);
            if (to !== null) rename(to);
          }}
        />
      )}
    </>
  );
}
