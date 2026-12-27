/**
 * Where saving has got to, in every editor screen's header (S-A05 "Saved" beside Undo), and the
 * question when the animation was changed somewhere else while there were changes here.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { autofocus, Dialog } from "@showsteward/ui";
import { saveStateText, type SaveState } from "./editor-format.js";
import { useEditorState, type EditorApi } from "./use-editor.js";

export function SaveStatus({ editor }: { editor: EditorApi }): ReactElement {
  const { save } = editor;
  const bad = save.kind === "failed" || save.kind === "invalid" || save.kind === "changed";
  /** The state the question was put aside for; a new change, or pressing the words, asks again. */
  const [aside, setAside] = useState<SaveState | null>(null);
  return (
    <>
      <span className={bad ? "small ed-save bad" : "small dim ed-save"} role="status" title={"problem" in save ? save.problem : undefined}>
        {save.kind === "changed" ? (
          <button type="button" className="btn ghost sm" onClick={() => setAside(null)}>
            {saveStateText(save)}
          </button>
        ) : (
          saveStateText(save)
        )}
      </span>
      {save.kind === "changed" && aside !== save && <WhichVersion editor={editor} deleted={save.deleted} onClose={() => setAside(save)} />}
    </>
  );
}

/** "Which version do you want to keep?", after another window or an AI assistant changed the animation. */
function WhichVersion({ editor, deleted, onClose }: { editor: EditorApi; deleted: boolean; onClose: () => void }): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const name = useEditorState(editor.store, (s) => s.doc.name);
  const editor_ = useRef(editor);
  editor_.current = editor;
  useEffect(() => editor_.current.store.setPlaying(false), []);
  const close = (value: string): void => {
    if (value === "mine") editor.keepMine();
    else if (value === "theirs") {
      // Deleted, and left so: nothing here to edit any more.
      if (!editor.useTheirs()) location.hash = "#animations";
    } else onClose();
  };
  return (
    <Dialog ref={dialog} labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={close}>
      <h2 id={`${ids}-title`}>
        {name} was {deleted ? "deleted" : "changed"} somewhere else
      </h2>
      <p id={`${ids}-body`}>
        {deleted
          ? "It was deleted in another window or by an AI assistant while you had it open."
          : "Another window or an AI assistant changed it while you were editing. Which version do you want to keep? If you use the other one, Undo brings yours back."}
      </p>
      <div className="row end">
        <button type="button" className="btn ghost" onClick={() => dialog.current?.close("theirs")}>
          {deleted ? "Leave it deleted" : "Use the other version"}
        </button>
        <button type="button" className="btn primary" ref={autofocus} onClick={() => dialog.current?.close("mine")}>
          {deleted ? "Put it back" : "Keep mine"}
        </button>
      </div>
    </Dialog>
  );
}
