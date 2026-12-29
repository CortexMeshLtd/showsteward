/**
 * What can be done with an animation, for the details beside the tiles and the pages of one (S-O86 to S-O88): Rename, Delete,
 * Move to, Export, a copy, and "Use this animation for". Delete asks first and names everything that plays the animation and what
 * each will play instead (animations-format.ts says it; the Core's `animations.remove` does exactly that). One a profile that
 * isn't in use plays can't be deleted: it says why instead of asking, as the Core refuses. What comes with ShowSteward can only
 * be copied.
 */
import { useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import type { AnimationEntry } from "@showsteward/protocol";
import { autofocus, Dialog, Icon, useToaster, type MenuItem } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useAnimations } from "./animations-data.js";
import { deletedText, deleteLead, deleteLines, foldersOf, keptForProfiles, type Folder } from "./animations-format.js";
import { animationRoute, folderRoute } from "./animation-routes.js";
import { copyAnimation } from "./copy-animation.js";
import { UseForDialog } from "./use-for.js";

/** A name to type: Rename, and a profile's. Resolves with the new name, or null. */
export function NameDialog({
  title,
  label,
  value,
  maxLength,
  note,
  confirmLabel,
  fallbackFocus,
  onDone,
}: {
  title: string;
  label: string;
  value: string;
  maxLength: number;
  note?: string;
  confirmLabel: string;
  fallbackFocus?: () => HTMLElement | null;
  onDone: (name: string | null) => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(value);
  const result = useRef<string | null>(null);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!name.trim()) return;
    result.current = name.trim();
    dialog.current?.close("confirm");
  };
  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} fallbackFocus={fallbackFocus} onClose={() => onDone(result.current)}>
      <form className="col own-dialog" onSubmit={submit}>
        <h2 id={`${id}-title`}>{title}</h2>
        <div className="field">
          <label htmlFor={`${id}-name`}>{label}</label>
          <input id={`${id}-name`} ref={autofocus} className="input" value={name} maxLength={maxLength} onChange={(e) => setName(e.target.value)} />
        </div>
        {note && <p className="small">{note}</p>}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteDialog({
  entry,
  fallbackFocus,
  onDone,
}: {
  entry: AnimationEntry;
  fallbackFocus: () => HTMLElement | null;
  onDone: (ok: boolean) => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const kept = keptForProfiles(entry);
  const lines = deleteLines(entry);
  return (
    <Dialog ref={dialog} question labelledBy={`${id}-title`} describedBy={`${id}-lead`} fallbackFocus={fallbackFocus} onClose={(v) => onDone(v === "confirm")}>
      <div className="col own-dialog">
        <h2 id={`${id}-title`} translate="no">
          {kept ? `"${entry.name}" can't be deleted` : `Delete "${entry.name}"?`}
        </h2>
        <p id={`${id}-lead`}>{kept ?? deleteLead(entry)}</p>
        {!kept && lines.length > 0 && (
          <ul className="list small own-uses">
            {lines.map((l, i) => (
              <li key={i} className="item">
                <Icon name={l.icon} size="sm" />
                <div className="grow">
                  <div className="t">{l.title}</div>
                  <div className="s">{l.text}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {!kept && <p className="small muted">This cannot be undone.</p>}
        <div className="row end">
          <button type="button" className={kept ? "btn primary" : "btn ghost"} ref={autofocus} onClick={() => dialog.current?.close("cancel")}>
            {kept ? "Close" : "Cancel"}
          </button>
          {!kept && (
            <button type="button" className="btn danger" onClick={() => dialog.current?.close("confirm")}>
              Delete
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

export interface AnimationActions {
  /** Every folder there is, Base first. */
  readonly folders: readonly Folder[];
  /** The menu for one of the streamer's own. */
  menu(entry: AnimationEntry): MenuItem[];
  /** What plays it, to be ticked. */
  useFor(entry: AnimationEntry): void;
  /** A copy in this folder. Null when it couldn't be made, which has been said. */
  copy(entry: AnimationEntry, folder: string): Promise<AnimationEntry | null>;
  /** The same, opened to be changed. */
  copyToEdit(entry: AnimationEntry, folder: string): Promise<void>;
  readonly busy: boolean;
  readonly dialogs: ReactNode;
}

export interface AnimationActionsOptions {
  /** The animation of this page was deleted. */
  onGone?: (entry: AnimationEntry) => void;
  /** Where focus goes when a dialog closes and the button that opened it has gone. */
  fallbackFocus?: (entry: AnimationEntry) => HTMLElement | null;
}

export function useAnimationActions({ onGone, fallbackFocus }: AnimationActionsOptions = {}): AnimationActions {
  const bridge = useBridge();
  const toaster = useToaster();
  const { entries, own, settings, load } = useAnimations();
  const [asked, setAsked] = useState<{ what: "rename" | "delete" | "use"; entry: AnimationEntry } | null>(null);
  const [busy, setBusy] = useState(false);
  const folders = foldersOf(entries ?? [], own, settings?.theme ?? "");
  const nameOf = (folder: string): string => folders.find((f) => f.id === folder)?.name ?? "another folder";

  /** One at a time; what goes wrong is said. */
  const doing = async <T,>(failed: string, run: () => Promise<T>): Promise<T | null> => {
    if (busy) return null;
    setBusy(true);
    try {
      const done = await run();
      await load();
      return done;
    } catch (err) {
      toaster.show({ kind: "problem", title: failed, text: err instanceof Error && !("code" in err) ? err.message : failureText(err, "save") });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const copy: AnimationActions["copy"] = async (entry, folder) => {
    const made = await doing("Not copied", () => copyAnimation(bridge, entry, { folder }));
    if (made) toaster.show({ kind: "done", title: `Copied to ${nameOf(made.folder)}`, text: `It is called ${made.name}.` });
    return made;
  };
  const move = async (entry: AnimationEntry, folder: string): Promise<void> => {
    const moved = await doing("Not moved", () => bridge.request("animations.move", { id: entry.id, folder }));
    if (moved) toaster.show({ kind: "done", title: `${moved.name} is in ${nameOf(folder)} now`, text: "What plays it goes on playing it." });
  };
  const rename = async (entry: AnimationEntry, name: string | null): Promise<void> => {
    if (name === null || name === entry.name) return;
    const saved = await doing("Not renamed", () => bridge.request("animations.rename", { id: entry.id, name }));
    if (saved) toaster.show({ kind: "done", title: `Renamed to ${saved.name}` });
  };
  const remove = async (entry: AnimationEntry): Promise<void> => {
    const result = await doing("Not deleted", () => bridge.request("animations.remove", { id: entry.id }));
    if (!result) return;
    toaster.show({ kind: "done", title: `${entry.name} deleted`, text: deletedText(result) });
    onGone?.(entry);
  };

  const menu = (entry: AnimationEntry): MenuItem[] => [
    { label: "Use this animation for…", icon: "zap", onSelect: () => setAsked({ what: "use", entry }) },
    { label: "Export…", icon: "package", onSelect: () => void (location.hash = animationRoute(entry, "export")) },
    { label: "Rename…", icon: "edit", onSelect: () => setAsked({ what: "rename", entry }) },
    {
      label: "Move to…",
      icon: "folder",
      submenu: () => folders.filter((f) => f.id !== entry.folder).map((f) => ({ label: f.name, title: f.name, onSelect: () => void move(entry, f.id) })),
    },
    { label: "Delete…", icon: "trash", danger: true, divider: true, onSelect: () => setAsked({ what: "delete", entry }) },
  ];

  const close = (): void => setAsked(null);
  const focusAfter = (): HTMLElement | null => (asked && fallbackFocus?.(asked.entry)) ?? null;
  const dialogs = !asked ? null : asked.what === "use" ? (
    <UseForDialog entry={asked.entry} fallbackFocus={focusAfter} onClose={close} />
  ) : asked.what === "rename" ? (
    <NameDialog
      title={`Rename "${asked.entry.name}"`}
      label="Name"
      value={asked.entry.name}
      maxLength={80}
      note="It keeps playing wherever it is used now."
      confirmLabel="Rename"
      fallbackFocus={focusAfter}
      onDone={(name) => {
        close();
        void rename(asked.entry, name);
      }}
    />
  ) : (
    <DeleteDialog
      entry={asked.entry}
      fallbackFocus={focusAfter}
      onDone={(ok) => {
        close();
        if (ok) void remove(asked.entry);
      }}
    />
  );

  return {
    folders,
    menu,
    useFor: (entry) => setAsked({ what: "use", entry }),
    copy,
    copyToEdit: async (entry, folder) => {
      const made = await copy(entry, folder);
      if (made) location.hash = animationRoute(made);
    },
    busy,
    dialogs,
  };
}

/** Where an animation's page goes when it has been deleted: the folder it was in. */
export const goToFolder = ({ folder }: Pick<AnimationEntry, "folder">): void => location.replace(folderRoute(folder));
