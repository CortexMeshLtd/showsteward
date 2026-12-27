/**
 * "Add a folder" (mock-up #add-folder): the folder, typed or chosen with Browse… in the system's own window, and its
 * label, then Add folder. The Core checks a typed folder exactly as it checks one chosen in its window (a whole drive,
 * the system's folders, ShowSteward's own, one already watched or inside one: refused in plain words), so typing it
 * gets past nothing. Used by Home, Folders, Sources and the empty library.
 *
 *   const [addFolder, dialog] = useAddFolder();   render {dialog}, call addFolder() from a button
 */
import { useCallback, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { MUSIC_LABEL_WORDS, MUSIC_LABELS, type MusicLabel } from "@showsteward/protocol";
import { Button, Dialog, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { useMusicActions } from "./actions.js";
import { typedFolder } from "./music-format.js";
import { LabelChip } from "./shared.js";

const SAYS: Readonly<Record<MusicLabel, string>> = {
  stream: "Viewers hear it, and so do I.",
  "listen-only": "For listening only. Skipped while I'm live.",
};

/**
 * The system's own window to choose a folder, then adding it. It says how it went; true once one was
 * added. The setup wizard (W-12) asks this alone: a folder keeps the label it had, and a new one starts as "Play on stream".
 */
export function useChooseFolder(): (options?: { label?: MusicLabel; onAdded?: () => void }) => Promise<boolean> {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt } = useMusicActions();
  return async ({ label, onAdded } = {}) => {
    let added = false;
    await attempt("The folder was not added", async () => {
      const outcome = await bridge.music.addFolder({ label });
      if (!outcome) return; // Cancelled.
      if (!outcome.ok) {
        toaster.show({ kind: "warning", title: "The folder was not added", text: outcome.message ?? "It can't be used for music." });
        return;
      }
      added = true;
      onAdded?.();
      toaster.show({ kind: "done", title: "Folder added. Scanning now.", text: outcome.message ?? undefined });
    });
    return added;
  };
}

export function useAddFolder(): [add: () => void, dialog: ReactNode] {
  const [open, setOpen] = useState(false);
  const add = useCallback(() => setOpen(true), []);
  return [add, open && <AddFolderDialog onClose={() => setOpen(false)} />];
}

function AddFolderDialog({ onClose }: { onClose: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const { attempt } = useMusicActions();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [folder, setFolder] = useState("");
  const [label, setLabel] = useState<MusicLabel>("stream");
  const [busy, setBusy] = useState<"browse" | "add" | null>(null);
  const path = typedFolder(folder);

  const browse = async (): Promise<void> => {
    setBusy("browse");
    await attempt("ShowSteward could not open the folder window", async () => {
      const chosen = await bridge.music.chooseFolder();
      if (!chosen) return; // Closed: the box stays as it was.
      setFolder(chosen);
      // A long path shows its end, the folder's own name (lesson 59).
      requestAnimationFrame(() => {
        if (box.current) box.current.scrollLeft = box.current.scrollWidth;
      });
    });
    setBusy(null);
  };

  // Refused: the dialog stays, with the folder and the label as they were.
  const add = async (): Promise<void> => {
    setBusy("add");
    await attempt("The folder was not added", async () => {
      const outcome = await bridge.music.addFolderAt(path, { label });
      if (!outcome.ok) {
        toaster.show({ kind: "warning", title: "The folder was not added", text: outcome.message ?? "It can't be used for music." });
        return;
      }
      dialog.current?.close();
      toaster.show({ kind: "done", title: "Folder added. Scanning now.", text: outcome.message ?? undefined });
    });
    setBusy(null);
  };

  return (
    <Dialog ref={dialog} className="dialog wide" labelledBy={`add-${id}`} onClose={onClose}>
      <h2 id={`add-${id}`}>Add a folder</h2>
      <form
        className="field"
        onSubmit={(e) => {
          e.preventDefault();
          if (path && busy === null) void add();
        }}
      >
        <label htmlFor={`folder-${id}`}>Folder</label>
        <div className="row mus-add-path">
          <input
            ref={box}
            id={`folder-${id}`}
            className="input grow"
            value={folder}
            spellCheck={false}
            autoComplete="off"
            aria-describedby={`folder-help-${id}`}
            onChange={(e) => setFolder(e.target.value)}
          />
          <Button label="Browse…" icon="folder" busy={busy === "browse"} disabled={busy === "add"} onClick={() => void browse()} />
        </div>
        <span className="help" id={`folder-help-${id}`}>
          Folders inside it are included. ShowSteward reads your files and never changes them.
        </span>
      </form>
      <fieldset className="mus-choices">
        <legend>Label for this folder</legend>
        <div className="grid g2">
          {MUSIC_LABELS.map((value) => (
            <label key={value} className="card pick">
              <input
                type="radio"
                name={`label-${id}`}
                className="sr-only"
                checked={label === value}
                aria-label={MUSIC_LABEL_WORDS[value]}
                onChange={() => setLabel(value)}
              />
              <LabelChip label={value} />
              <span className="small mus-choice-says">{SAYS[value]}</span>
            </label>
          ))}
        </div>
        <span className="small muted">You can change the label at any time.</span>
      </fieldset>
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close()} />
        <Button label="Add folder" variant="primary" busy={busy === "add"} disabled={!path || busy === "browse"} onClick={() => void add()} />
      </div>
    </Dialog>
  );
}
