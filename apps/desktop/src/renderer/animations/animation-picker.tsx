/**
 * Choose an animation (S-O89): the same tiles as in the folders, in a dialog, for an alert in a theme, a command, a reward and a
 * step of a rule. It opens on Base, and every theme's folder is one choice away. Pressing one picks it.
 */
import { useId, useRef, useState, type ReactElement } from "react";
import { BASE_FOLDER } from "@showsteward/protocol";
import { Dialog, Icon } from "@showsteward/ui";
import { Filters, Tiles } from "./animation-tiles.js";
import { folderTheme, useAnimations } from "./animations-data.js";
import { filtered, foldersOf, NO_FILTER, type FolderFilter } from "./animations-format.js";

export interface AnimationPickerProps {
  /** What it is for: "Raid in Marquee". */
  title: string;
  /** A line under it, such as where the pick is kept. */
  note?: string | undefined;
  /** The one it has now. */
  current?: string | null | undefined;
  onPick: (id: string) => void;
  /** It has closed, picked or not. */
  onClose: () => void;
}

export function AnimationPicker({ title, note, current = null, onPick, onClose }: AnimationPickerProps): ReactElement {
  const data = useAnimations();
  const { entries, settings, own, problem } = data;
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [filter, setFilter] = useState<FolderFilter>(NO_FILTER);
  const [chosen, setFolder] = useState<string | null>(null);
  const folders = entries ? foldersOf(entries, own, settings?.theme ?? "") : [];
  // It opens on the folder the one it has now is in.
  const folder = chosen ?? entries?.find((e) => e.id === current)?.folder ?? BASE_FOLDER;
  const here = folders.find((f) => f.id === folder) ?? folders[0];
  const theme = here ? folderTheme(here.id, data) : null;
  const picked = useRef<string | null>(null);
  return (
    <Dialog
      ref={dialog}
      size="xwide"
      labelledBy={`${id}-title`}
      describedBy={note ? `${id}-note` : undefined}
      onClose={() => {
        if (picked.current !== null) onPick(picked.current);
        onClose();
      }}
    >
      <div className="af-choose">
        <div className="row">
          <h2 id={`${id}-title`} className="grow" translate="no">
            {title}
          </h2>
          <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={() => dialog.current?.close("cancel")}>
            <Icon name="x" size="sm" />
          </button>
        </div>
        {note && (
          <p id={`${id}-note`} className="muted">
            {note}
          </p>
        )}
        {!here ? (
          <p className="muted" role="status">
            {problem ?? "Getting your animations…"}
          </p>
        ) : (
          <>
            <Filters
              filter={filter}
              onChange={setFilter}
              groups={here.id === BASE_FOLDER}
              start={
                <select
                  className="select"
                  aria-label="Folder"
                  value={here.id}
                  onChange={(e) => {
                    setFolder(e.currentTarget.value);
                    setFilter({ ...filter, group: "all" });
                  }}
                >
                  {folders.map((f) => (
                    <option key={f.id} value={f.id} translate="no">
                      {f.name}
                    </option>
                  ))}
                </select>
              }
            />
            <div className="af-choose-tiles">
              <Tiles
                entries={filtered(here.animations, filter)}
                theme={() => theme}
                chosen={current}
                plays
                onPick={(entry) => {
                  picked.current = entry.id;
                  dialog.current?.close("picked");
                }}
              />
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
