/**
 * Command pack files (docs/v2/02-architecture.md "Command packs"): S-12's "Share as a pack", and "Import a pack file"
 * from S-12's Add from a pack, S-25's Import a command pack and W-10. The window process shows its own open or save
 * dialog and hands the path to the Core (`packages.openPack`, `packages.savePack`); a page never names a file.
 *
 * Import shows what is inside before anything is added: each command and what it does, the ones skipped because a
 * word of yours already answers to them (nothing of yours is overwritten), and the steps that wait for you to check
 * them. "Add" adds the rest (`commandPacks.apply`); "Cancel" forgets the file (`commandPacks.cancel`). A file the
 * Core refuses says why, and nothing was changed.
 *
 * Each picture, video and sound inside is re-saved as it is added, which can take a while, so the dialog shows how far
 * it is as S-A14 does (the `animationPackages.importing` topic, under this import's id). Cancel, the cross and Esc then
 * stop it, and the dialog closes once anything already added is taken away again.
 */
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactElement } from "react";
import {
  COMMAND_PACK_LIMITS,
  commandPackFileName,
  type ChatCommandMessage,
  type CommandPackInspection,
  type PackageImportProgress,
} from "@showsteward/protocol";
import { Banner, Button, Dialog, Icon, spell, useToaster } from "@showsteward/ui";
import type { CommandPackOpened } from "../../bridge/packages-api.js";
import { useBridge } from "../bridge.js";
import { sizeText } from "../animations/package-format.js";
import { failureText } from "./commands-format.js";
import {
  cancelledText,
  incomingNotes,
  incomingWho,
  packAddedToast,
  packAddingLine,
  packAddLabel,
  packContentsLine,
  packSavedToast,
} from "./pack-file-format.js";

type Inspected = CommandPackInspection & { ok: true };

export interface PackFileImport {
  /** Shows the open dialog, then what is inside the file chosen. */
  choose: () => Promise<void>;
  choosing: boolean;
  /** The dialog showing the file, while one is open; render it anywhere. */
  dialog: ReactElement | null;
}

/** "Import a pack file": the open dialog, then the file's contents in a dialog of their own. */
export function usePackFileImport(onAdded?: () => void): PackFileImport {
  const bridge = useBridge();
  const toaster = useToaster();
  const [opened, setOpened] = useState<CommandPackOpened | null>(null);
  const [choosing, setChoosing] = useState(false);

  const choose = async (): Promise<void> => {
    if (choosing) return;
    setChoosing(true);
    try {
      const next = await bridge.packages.openPack();
      if (next) setOpened(next);
    } catch (err) {
      toaster.show({ kind: "problem", title: "The file could not be opened", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setChoosing(false);
    }
  };

  const dialog = opened ? (
    <PackFileDialog
      key={opened.inspection.ok ? opened.inspection.importId : opened.inspection.fileName}
      opened={opened}
      onAdded={onAdded}
      onClose={() => setOpened(null)}
    />
  ) : null;
  return { choose, choosing, dialog };
}

function PackFileDialog({ opened, onAdded, onClose }: { opened: CommandPackOpened; onAdded?: () => void; onClose: () => void }): ReactElement {
  const ids = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<PackageImportProgress | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const adding = useRef(false);
  const cancelled = useRef(false);
  /** Added, or cancelled: the Core has no more to do with the file. */
  const finished = useRef(false);
  const { inspection } = opened;
  const importId = inspection.ok ? inspection.importId : null;

  // How far "Add" is, while it re-saves the files inside.
  useEffect(() => {
    if (importId === null) return;
    return bridge.subscribe("animationPackages.importing", (p) => setProgress(p.importId === importId ? p : null));
  }, [bridge, importId]);

  /** The Core forgets the file; while it is being added, it stops and takes away anything already added. */
  const cancelImport = (): void => {
    if (importId === null || finished.current) return;
    cancelled.current = true;
    void bridge.request("commandPacks.cancel", { importId }).catch(() => undefined);
  };

  /** Cancel and the cross. While it is being added, the answer to "Add" closes the dialog. */
  const leave = (): void => {
    if (!adding.current) dialog.current?.close();
    else if (!cancelled.current) {
      setCancelling(true);
      cancelImport();
    }
  };
  const leaveNow = useRef(leave);
  leaveNow.current = leave;

  // Esc does what Cancel does.
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const escape = (event: Event): void => {
      if (event.target !== el || !adding.current) return;
      event.preventDefault();
      leaveNow.current();
    };
    el.addEventListener("cancel", escape);
    return () => el.removeEventListener("cancel", escape);
  }, []);

  const close = (): void => {
    // Not added: the Core forgets the file. The browser may close it over a second Esc while it is being added.
    if (!cancelled.current) cancelImport();
    onClose();
  };

  const add = async (pack: Inspected): Promise<void> => {
    if (adding.current) return;
    adding.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const result = await bridge.request("commandPacks.apply", { importId: pack.importId });
      if (result.added) {
        finished.current = true;
        toaster.show({ kind: "done", ...packAddedToast(result) });
        onAdded?.();
        dialog.current?.close("added");
      } else if (cancelled.current) {
        // The Core took away what it had added and forgot the file. Its answer says so, and names anything that had to stay.
        finished.current = true;
        toaster.show({ kind: "info", title: spell("Cancelled"), text: cancelledText(result.reason) });
        dialog.current?.close("cancelled");
      } else setProblem(result.reason);
    } catch (err) {
      cancelled.current = false;
      setProblem(failureText(err, "save"));
    } finally {
      adding.current = false;
      setBusy(false);
      setCancelling(false);
    }
  };

  const percent = progress === null || progress.progress === null ? null : Math.round(progress.progress * 100);
  return (
    <Dialog ref={dialog} size="wide" className="dialog pack-file-dialog" labelledBy={`${ids}-title`} describedBy={`${ids}-text`} onClose={close}>
      <div className="row">
        <h2 className="grow" id={`${ids}-title`}>
          {inspection.ok ? `Import ${inspection.name}` : "Import a pack file"}
        </h2>
        <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={leave}>
          <Icon name="x" />
        </button>
      </div>
      <div className="row pack-file-from">
        <Icon name="package" size="lg" />
        <div className="grow">
          <b className="mono">{inspection.fileName}</b>
          <div className="small muted">
            <span className="num">{sizeText(inspection.bytes)}</span> · from {opened.from}
          </div>
        </div>
      </div>
      {inspection.ok ? (
        <>
          <p id={`${ids}-text`}>
            {inspection.madeBy ? `Made by ${inspection.madeBy}. ` : ""}Media and settings only, never code. Check what each command does before you add it.
          </p>
          {inspection.note && <p className="small pack-file-note">{inspection.note}</p>}
          <div role="alert">{problem && <Banner tone="warn" title="The pack was not added" text={problem} asWritten />}</div>
          <ul className="col pack-file-list" aria-label="Commands in the pack">
            {inspection.commands.map((c) => {
              const notes = incomingNotes(c);
              return (
                <li key={c.name} className={c.taken ? "pack-file-cmd is-taken" : "pack-file-cmd"}>
                  <div className="row wrap">
                    <span className="mono">{`!${c.name}`}</span>
                    {c.aliases.length > 0 && <span className="small dim">{`also ${c.aliases.map((a) => `!${a}`).join(", ")}`}</span>}
                  </div>
                  {/* Viewer-facing words from a stranger's file: shown as text, never as markup. */}
                  <div className="small muted">{c.does}</div>
                  <div className="small muted">{incomingWho(c)}</div>
                  {notes.map((note) => (
                    <div key={note} className={c.taken ? "small dim" : "small pack-file-warn"}>
                      {note}
                    </div>
                  ))}
                </li>
              );
            })}
          </ul>
          {packContentsLine(inspection.counts) && <p className="small">{packContentsLine(inspection.counts)}</p>}
          <p className="small">Commands you already have are skipped, so nothing of yours is overwritten.</p>
          {busy && (
            <div className="card pkg-progress" role="status">
              <div className="small">{cancelling ? spell("Cancelling. Taking away anything already added.") : packAddingLine(progress)}</div>
              {percent === null || cancelling ? (
                <div className="progress pkg-progress-busy" role="progressbar" aria-label="Adding the pack">
                  <i />
                </div>
              ) : (
                <div className="progress" role="progressbar" aria-label="Adding the pack" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                  <i style={{ "--v": `${percent}%` } as CSSProperties} />
                </div>
              )}
            </div>
          )}
          <div className="row end">
            <Button label="Cancel" variant="ghost" busy={cancelling} onClick={leave} />
            <Button
              label={packAddLabel(inspection.counts)}
              variant="primary"
              busy={busy}
              disabled={inspection.counts.adding === 0}
              onClick={() => void add(inspection)}
            />
          </div>
        </>
      ) : (
        <>
          <div role="alert" id={`${ids}-text`}>
            <Banner tone="warn" title="This pack can't be added" text={`${inspection.reason} Nothing was changed.`} asWritten />
          </div>
          <div className="row end">
            <Button label="OK" variant="primary" onClick={() => dialog.current?.close()} />
          </div>
        </>
      )}
    </Dialog>
  );
}

/** S-12 "Share as a pack": tick the commands, name the pack, then the save dialog. */
export function ExportPackDialog({ commands, onClose }: { commands: readonly ChatCommandMessage[]; onClose: () => void }): ReactElement {
  const ids = useId();
  const bridge = useBridge();
  const toaster = useToaster();
  const dialog = useRef<HTMLDialogElement>(null);
  // ShowSteward's own !commands is in every ShowSteward; one changed in the rule editor can't go in.
  const shareable = commands.filter((c) => c.builtIn !== true && c.editable !== false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const [name, setName] = useState("");
  const [madeBy, setMadeBy] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const tooMany = ticked.size > COMMAND_PACK_LIMITS.maxCommands;

  const tick = (id: string, on: boolean): void => setTicked((was) => new Set(on ? [...was, id] : [...was].filter((x) => x !== id)));

  const save = async (): Promise<void> => {
    if (busy || ticked.size === 0 || tooMany || !name.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      const ordered = shareable.filter((c) => ticked.has(c.id)).map((c) => c.id);
      const saved = await bridge.packages.savePack({ ids: ordered, name, madeBy, note }, commandPackFileName(name));
      if (!saved) return;
      if (saved.result.saved) {
        toaster.show({ kind: "done", ...packSavedToast(saved.result, saved.folder) });
        dialog.current?.close("saved");
      } else setProblem(saved.result.reason);
    } catch (err) {
      setProblem(failureText(err, "save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} size="wide" className="dialog pack-file-dialog" labelledBy={`${ids}-title`} describedBy={`${ids}-text`} onClose={onClose}>
      <div className="row">
        <h2 className="grow" id={`${ids}-title`}>
          Share as a pack
        </h2>
        <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={() => dialog.current?.close()}>
          <Icon name="x" />
        </button>
      </div>
      <p id={`${ids}-text`}>
        One file with the commands you tick, and the animations, pictures and sounds they use, to give to a friend. Never code, sign-ins, programs or
        kept-secret values.
      </p>
      <div role="alert">{problem && <Banner tone="warn" title="The pack was not saved" text={problem} asWritten />}</div>
      <div className="field">
        <label htmlFor={`${ids}-name`}>Name of the pack</label>
        <input
          id={`${ids}-name`}
          className="input"
          value={name}
          placeholder="Friday games"
          maxLength={COMMAND_PACK_LIMITS.maxNameLength}
          autoComplete="off"
          onChange={(event) => setName(event.currentTarget.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-by`}>Made by</label>
        <input
          id={`${ids}-by`}
          className="input"
          value={madeBy}
          maxLength={COMMAND_PACK_LIMITS.maxMadeByLength}
          autoComplete="off"
          onChange={(event) => setMadeBy(event.currentTarget.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-note`}>A note for whoever imports it</label>
        <textarea
          id={`${ids}-note`}
          className="input"
          rows={2}
          value={note}
          maxLength={COMMAND_PACK_LIMITS.maxNoteLength}
          onChange={(event) => setNote(event.currentTarget.value)}
        />
      </div>
      <fieldset className="field cmd-group-members">
        <legend>Commands in it</legend>
        {shareable.length === 0 ? (
          <span className="small muted">You have no commands of your own to share yet.</span>
        ) : (
          <div className="col cmd-group-ticks">
            {shareable.map((c) => (
              <label key={c.id} className="row cmd-group-tick">
                <input type="checkbox" className="box" checked={ticked.has(c.id)} onChange={(event) => tick(c.id, event.currentTarget.checked)} />
                <span className="mono">{`!${c.name}`}</span>
              </label>
            ))}
          </div>
        )}
        <span className="help">
          {tooMany
            ? `A pack holds at most ${COMMAND_PACK_LIMITS.maxCommands} commands. Untick some.`
            : "Who can use them, their cooldowns and their steps go in. Roles, groups, prices, hotkeys and deck buttons stay here."}
        </span>
      </fieldset>
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close()} />
        <Button
          label="Export…"
          icon="upload"
          variant="primary"
          busy={busy}
          disabled={ticked.size === 0 || tooMany || name.trim() === ""}
          onClick={() => void save()}
        />
      </div>
    </Dialog>
  );
}
