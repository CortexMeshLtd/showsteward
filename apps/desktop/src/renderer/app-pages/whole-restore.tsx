/**
 * A whole restore (decision 67): one flow shared by X-21 (Studio, General, from X-14's "Restore a whole backup",
 * #general/restore-whole) and W-28 (setup, from W-01's main choice and W-19's card, #setup/restore). Choose the
 * backup (the scheduled folder's list, the one found in the usual places on a new PC, or Choose a file…), its password
 * when it is locked (always typed), the whole file checked, a preview with the one warning, then Replace everything:
 * the Core saves a whole backup of what is here first, stages the backup, and the window process starts the Core again
 * (main.ts, `backups.restartAsked`) and loads every window again on Home, where X-22 takes over.
 *
 * A page never names a path: a file chosen in the dialog, or the one found, goes from the window process to the Core
 * (bridge.appPages.pickBackup). Nothing changes until Replace everything; a refusal says why and changes nothing.
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import type { BackupChosen, BackupList, BackupPreview } from "@showsteward/protocol";
import { Banner, Button, Icon, PageHeader, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { errorText } from "./app-pages-data.js";
import {
  backupListWhen,
  extrasWords,
  fileLine,
  foundWhere,
  madeByWords,
  NOTHING_HERE,
  otherChannelWords,
  backupDateWords,
  warningWords,
  WHOLE_RESTORE_HASH,
} from "./restore-format.js";

export { WHOLE_RESTORE_HASH };

/** What is picked in step 1: a file in the scheduled folder by name, or the one found in the usual places. */
export type RestorePick = { kind: "name"; name: string } | { kind: "found" };

export type RestoreStage =
  | { at: "choose" }
  /** The file is being opened and checked whole (an unlocked one is checked as it is opened). */
  | { at: "opening" }
  | { at: "password"; chosen: BackupChosen; message: string | null; busy: boolean }
  | { at: "checking"; chosen: BackupChosen }
  | { at: "preview"; chosen: BackupChosen; preview: BackupPreview; busy: boolean }
  /** Live: the restore happens when the stream ends. */
  | { at: "waiting"; preview: BackupPreview }
  /** The backup is in place: ShowSteward is starting again, and this window loads again by itself. */
  | { at: "starting" };

export interface RestoreFlow {
  stage: RestoreStage;
  /** The scheduled folder's backups and the one found; null while reading; a string when it couldn't be read. */
  list: BackupList | null | string;
  pick: RestorePick | null;
  setPick: (pick: RestorePick | null) => void;
  /** Why the last backup chosen can't be used, in the Core's words; nothing was changed. */
  refusal: string | null;
  /** Opens what is picked. */
  open: () => Promise<void>;
  /** Choose a file…: the system's file dialog. */
  chooseFile: () => Promise<void>;
  unlock: (password: string) => Promise<void>;
  /** Asks with the warning (when something is here), then replaces everything. */
  restore: () => Promise<void>;
  /** Back to step 1; nothing has changed. */
  back: () => void;
  /** The questions (the warning, another channel), drawn by the host. */
  dialogs: ReactNode;
}

export function useRestoreFlow({ connection, fromSetup }: { connection: ConnectionState | null; fromSetup: boolean }): RestoreFlow {
  const bridge = useBridge();
  const [confirm, confirmDialog] = useConfirm();
  const [stage, setStage] = useState<RestoreStage>({ at: "choose" });
  const [list, setList] = useState<BackupList | null | string>(null);
  const [pick, setPick] = useState<RestorePick | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  // A new choice voids the answers to the last (lesson 18).
  const asked = useRef(0);
  const connected = connection === "connected";

  useEffect(() => {
    if (!connected) return;
    let live = true;
    bridge.request("backups.list", {}).then(
      (found) => {
        if (!live) return;
        setList(found);
        // The newest is chosen to begin with: the found one on a new PC, else the newest in the folder.
        setPick((p) => p ?? (found.found ? { kind: "found" } : found.files[0] ? { kind: "name", name: found.files[0].name } : null));
      },
      (err: unknown) => live && setList(errorText(err)),
    );
    return () => {
      live = false;
    };
  }, [bridge, connected]);

  /** After a file is chosen: refused, its password, or checked and previewed. */
  const take = useCallback(
    async (chosen: BackupChosen | null, mine: number): Promise<void> => {
      if (mine !== asked.current) return;
      if (chosen === null) {
        setStage({ at: "choose" });
        return;
      }
      if (chosen.problem) {
        setRefusal(chosen.problem);
        setStage({ at: "choose" });
        return;
      }
      if (chosen.needsPassword) {
        setStage({ at: "password", chosen, message: null, busy: false });
        return;
      }
      setStage({ at: "checking", chosen });
      try {
        const preview = await bridge.request("backups.preview", { token: chosen.token });
        if (mine !== asked.current) return;
        const other = otherChannelWords(preview);
        if (other && !(await confirm({ title: other.title, body: other.body, confirmLabel: "Restore it anyway", tone: "primary", icon: "history" }))) {
          if (mine === asked.current) setStage({ at: "choose" });
          return;
        }
        if (mine === asked.current) setStage({ at: "preview", chosen, preview, busy: false });
      } catch (err) {
        if (mine !== asked.current) return;
        setRefusal(errorText(err));
        setStage({ at: "choose" });
      }
    },
    [bridge, confirm],
  );

  const opening = async (get: () => Promise<BackupChosen | null>): Promise<void> => {
    const mine = ++asked.current;
    setRefusal(null);
    setStage({ at: "opening" });
    try {
      await take(await get(), mine);
    } catch (err) {
      if (mine !== asked.current) return;
      setRefusal(errorText(err));
      setStage({ at: "choose" });
    }
  };

  const open = async (): Promise<void> => {
    if (!pick) return;
    await opening(() => (pick.kind === "found" ? bridge.appPages.pickBackup(true) : bridge.request("backups.inspect", { name: pick.name })));
  };

  const chooseFile = async (): Promise<void> => {
    await opening(() => bridge.appPages.pickBackup());
  };

  const unlock = async (password: string): Promise<void> => {
    if (stage.at !== "password" || !password) return;
    const { chosen } = stage;
    const mine = asked.current;
    setStage({ at: "password", chosen, message: null, busy: true });
    try {
      const result = await bridge.request("backups.unlock", { token: chosen.token, password });
      if (mine !== asked.current) return;
      if (!result.ok) {
        setStage({ at: "password", chosen, message: result.message ?? "That password doesn't open this backup", busy: false });
        return;
      }
      await take({ ...chosen, needsPassword: false }, mine);
    } catch (err) {
      if (mine === asked.current) setStage({ at: "password", chosen, message: errorText(err), busy: false });
    }
  };

  const restore = async (): Promise<void> => {
    if (stage.at !== "preview" || stage.busy) return;
    const { chosen, preview } = stage;
    const warning = warningWords(preview);
    if (
      preview.replacesHere &&
      !(await confirm({
        title: "Replace everything with this backup?",
        body: `${warning.title} ${warning.text}`,
        confirmLabel: "Replace everything",
        tone: "primary",
        icon: "history",
      }))
    )
      return;
    const mine = asked.current;
    setStage({ at: "preview", chosen, preview, busy: true });
    try {
      const done = await bridge.request("backups.restore", { token: chosen.token, fromSetup });
      if (mine !== asked.current) return;
      setStage(done.state === "waiting" ? { at: "waiting", preview } : { at: "starting" });
    } catch (err) {
      if (mine !== asked.current) return;
      setRefusal(errorText(err));
      setStage({ at: "choose" });
    }
  };

  const back = (): void => {
    asked.current += 1;
    setStage({ at: "choose" });
  };

  return { stage, list, pick, setPick, refusal, open, chooseFile, unlock, restore, back, dialogs: confirmDialog };
}

// ---------------------------------------------------------------- the parts both hosts draw

/** Step 1: the scheduled folder's list (X-21), or the backup found (W-28), and Choose a file…. */
export function RestoreChoose({ flow, setup, now }: { flow: RestoreFlow; setup: boolean; now: number }): ReactElement {
  const ids = useId();
  const { list, pick, setPick, refusal } = flow;
  const files = typeof list === "object" && list !== null ? list.files : [];
  const found = typeof list === "object" && list !== null ? list.found : null;
  const busy = flow.stage.at === "opening";
  return (
    <div className="col rb-choose" data-testid="restore-choose">
      {refusal && (
        <div role="alert" data-testid="restore-refusal">
          <Banner tone="bad" title="That backup can't be restored" text={refusal} asWritten />
        </div>
      )}
      {list === null && <p className="muted">Looking for backups…</p>}
      {typeof list === "string" && <p className="muted">{list}</p>}
      {found && (
        <button
          type="button"
          className={pick?.kind === "found" ? "card pick on row rb-found" : "card pick row rb-found"}
          aria-pressed={pick?.kind === "found"}
          data-testid="restore-found"
          onClick={() => setPick({ kind: "found" })}
        >
          <span className={pick?.kind === "found" ? "radio on" : "radio"} aria-hidden="true" />
          <Icon name="history" size="lg" />
          <span className="grow col rb-found-words">
            <b>We found a backup in {foundWhere(found.path)}</b>
            <span className="muted small">
              {backupListWhen(found.at, now)} · {fileLine({ bytes: found.bytes, channel: "", ours: true })}
            </span>
            <span className="small dim mono rb-path">{found.name}</span>
          </span>
        </button>
      )}
      {files.length > 0 && (
        <section className="panel" aria-labelledby={`${ids}-list`}>
          <div className="panel-head">
            <h2 className="panel-title" id={`${ids}-list`}>
              In your backup folder
            </h2>
            <span className="spacer" />
            {typeof list === "object" && list?.folder && <span className="small dim mono rb-path">{list.folder}</span>}
          </div>
          <div className="list" role="listbox" aria-labelledby={`${ids}-list`} data-testid="restore-list">
            {files.map((f) => {
              const on = pick?.kind === "name" && pick.name === f.name;
              return (
                <div
                  key={f.name}
                  role="option"
                  aria-selected={on}
                  tabIndex={on || (!pick && f === files[0]) ? 0 : -1}
                  className={on ? "item hover on" : "item hover"}
                  onClick={() => setPick({ kind: "name", name: f.name })}
                  onDoubleClick={() => void flow.open()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void flow.open();
                    else if (event.key === " ") setPick({ kind: "name", name: f.name });
                    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      const at = files.indexOf(f) + (event.key === "ArrowDown" ? 1 : -1);
                      const next = files[Math.max(0, Math.min(files.length - 1, at))]!;
                      setPick({ kind: "name", name: next.name });
                      (event.currentTarget.parentElement?.children[files.indexOf(next)] as HTMLElement | undefined)?.focus();
                    }
                  }}
                >
                  <Icon name="history" />
                  <div className="grow">
                    <div className="t">{backupListWhen(f.at, now)}</div>
                    <div className="s">{fileLine(f)}</div>
                  </div>
                  {on && <Icon name="right" size="sm" />}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {list !== null && typeof list === "object" && files.length === 0 && !found && (
        <p className="muted">
          {setup
            ? "Your backups are wherever you chose to save them: a USB drive, another drive, or a cloud folder such as OneDrive, Dropbox or Google Drive. If it is a cloud folder, let its app finish copying to this PC first."
            : "There are no scheduled backups in a folder ShowSteward knows. Choose the file instead."}
        </p>
      )}
      <div className="row wrap rb-choose-file">
        <Button label="Choose a file…" icon="folder" busy={busy} data-testid="restore-choose-file" onClick={() => void flow.chooseFile()} />
        <span className="small muted">A backup from another folder, a USB drive or another PC.</span>
      </div>
      <p className="small dim">A backup goes only where you put it, and we have no access to it. Sign-ins never go in one, so you sign in again afterwards.</p>
    </div>
  );
}

/** Step 2: a locked backup's password, always typed. */
export function RestorePassword({ flow, buttons }: { flow: RestoreFlow; buttons: boolean }): ReactElement | null {
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ids = useId();
  const stage = flow.stage;
  const message = stage.at === "password" ? stage.message : null;
  useEffect(() => input.current?.focus(), [message]);
  if (stage.at !== "password") return null;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void flow.unlock(password);
  };
  return (
    <form className="col rb-password" id="restore-password-form" onSubmit={submit} data-testid="restore-password">
      <div className="row top rb-password-head">
        <Icon name="lock" size="xl" />
        <div className="col">
          <h2>This backup is locked</h2>
          <p className="muted">Type the password it was made with.</p>
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${ids}-pw`}>Password</label>
        <div className="row rb-password-row">
          <input
            ref={input}
            id={`${ids}-pw`}
            className="input grow"
            type={shown ? "text" : "password"}
            autoComplete="off"
            value={password}
            aria-invalid={message ? "true" : undefined}
            aria-describedby={message ? `${ids}-bad` : undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button
            label={shown ? "Hide the password" : "Show the password"}
            icon={shown ? "eyeoff" : "eye"}
            iconOnly
            variant="ghost"
            size="sm"
            onClick={() => setShown((s) => !s)}
          />
        </div>
      </div>
      {message && (
        <p className="rb-bad" id={`${ids}-bad`} role="alert" data-testid="restore-password-wrong">
          <Icon name="alert" size="sm" /> {message}
        </p>
      )}
      <p className="small dim">
        Nobody can open a locked backup without its password, us included. If you changed the password, an older backup needs the one it was made with.
      </p>
      {buttons && (
        <div className="row end">
          <Button label="Back" variant="ghost" onClick={flow.back} />
          <Button label="Open" variant="primary" type="submit" busy={stage.busy} disabled={!password} data-testid="restore-open" />
        </div>
      )}
    </form>
  );
}

/** Opening, checking, starting again: one line with a spinner. */
export function RestoreBusy({ flow, setup }: { flow: RestoreFlow; setup: boolean }): ReactElement | null {
  const at = flow.stage.at;
  if (at !== "opening" && at !== "checking" && at !== "starting") return null;
  const starting = at === "starting";
  return (
    <div className="col rb-busy" role="status" data-testid={starting ? "restore-starting" : "restore-checking"}>
      <h2>{starting ? (setup ? "Starting ShowSteward" : "Starting ShowSteward again") : "Checking the whole backup"}</h2>
      <div className="row rb-busy-line">
        <span className="spinner" aria-hidden="true" />
        <span className="grow">
          {starting
            ? setup
              ? "Your backup is in place. Setup is done: ShowSteward opens on Home, where a short walk-through signs you in again, Twitch first, and checks OBS."
              : "The backup is in place. Every window comes back in a few seconds, and Home shows Back on air: sign in again, Twitch first, and check OBS."
            : "Nothing changes until you choose Replace everything. A backup that is damaged anywhere is refused whole."}
        </span>
      </div>
      {starting && <p className="small dim">If it takes longer, nothing is lost: the backup is already in place.</p>}
    </div>
  );
}

/** Step 3: what comes back, the one warning, and what doesn't come back. */
export function RestorePreview({ flow, setup }: { flow: RestoreFlow; setup: boolean }): ReactElement | null {
  const stage = flow.stage;
  if (stage.at !== "preview" && stage.at !== "waiting") return null;
  const { preview } = stage;
  const warning = warningWords(preview);
  const extras = extrasWords(preview);
  return (
    <div className="col rb-preview" data-testid="restore-preview">
      <p className="muted">{madeByWords(preview)} The whole file has been checked.</p>
      {stage.at === "waiting" ? (
        <div role="status" data-testid="restore-waiting">
          <Banner
            tone="info"
            icon="clock"
            title="Restore waits until your stream ends"
            text="It happens by itself when the stream ends, and ShowSteward starts again then. What you have now is saved first."
          />
        </div>
      ) : preview.waitsForStream ? (
        <Banner tone="info" icon="clock" title="Restore waits until your stream ends" text="You can look at what comes back now." />
      ) : null}
      <div className="rb-two">
        <div className="col rb-col">
          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">What comes back</h2>
            </div>
            <ul className="rb-back">
              {preview.comesBack.map((c) => (
                <li key={c.label}>
                  {c.count !== null && <span className="n">{c.count}</span>}
                  <span>{spell(c.label)}</span>
                </li>
              ))}
              {extras.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </section>
          {preview.replacesHere ? (
            <div data-testid="restore-warning">
              <Banner tone="warn" title={warning.title} text={warning.text} asWritten />
            </div>
          ) : (
            <p className="muted" data-testid="restore-nothing-here">
              {NOTHING_HERE}
            </p>
          )}
        </div>
        <section className="panel rb-col">
          <div className="panel-head">
            <h2 className="panel-title">What doesn&apos;t come back</h2>
          </div>
          <ul className="rb-gone">
            {preview.notBack.map((w) => (
              <li key={w}>{w}</li>
            ))}
            <li>
              Your scenes in OBS: OBS keeps its own. The walk-through on Home checks what ShowSteward made is there, and offers to put back anything missing.
            </li>
          </ul>
        </section>
      </div>
      {preview.replacesHere && (
        <p className="small muted">
          The whole backup of what is here now is kept in ShowSteward&apos;s own folder, stored locally on this computer, and we have no access to it. Undo on
          Home&apos;s Back on air, or in General&apos;s Restore a whole backup, puts it back.
        </p>
      )}
      {!setup && <p className="small muted">ShowSteward starts again to finish. Not while you&apos;re live: Restore waits until your stream ends.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- X-21, in the Studio

export function WholeRestoreView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const flow = useRestoreFlow({ connection, fromSetup: false });
  const now = Date.now();
  const stage = flow.stage;
  const lead =
    stage.at === "preview" || stage.at === "waiting"
      ? `From the backup made ${backupDateWords(stage.preview.madeAt)}.`
      : "Puts back everything a ShowSteward backup holds: settings, viewers and your notes, quotes, points, recaps, your own files, and your playlists and labels. It replaces everything here, and what you have now is saved first, so you can undo it.";
  return (
    <div className="ap-page rb-page" data-testid="whole-restore">
      <PageHeader
        title="Restore a whole backup"
        headingId="whole-restore-title"
        crumbs={studioCrumbs("general", { label: "Backups", href: "#general/backups" }, { label: "Restore a whole backup" })}
        lead={lead}
      />
      {(stage.at === "choose" || stage.at === "opening") && (
        <>
          <UndoLast />
          <RestoreChoose flow={flow} setup={false} now={now} />
          <div className="row end">
            <a className="btn ghost" href="#general/backups">
              Cancel
            </a>
            <Button
              label="Continue"
              variant="primary"
              disabled={!flow.pick || stage.at === "opening" || connection !== "connected"}
              busy={stage.at === "opening"}
              data-testid="restore-continue"
              onClick={() => void flow.open()}
            />
          </div>
        </>
      )}
      <RestorePassword flow={flow} buttons />
      <RestoreBusy flow={flow} setup={false} />
      <RestorePreview flow={flow} setup={false} />
      {stage.at === "preview" && (
        <div className="row end">
          <Button label="Cancel" variant="ghost" onClick={flow.back} />
          <Button
            label={stage.preview.replacesHere ? "Replace everything" : "Restore"}
            icon="history"
            variant="primary"
            busy={stage.busy}
            disabled={connection !== "connected"}
            data-testid="restore-replace"
            onClick={() => void flow.restore()}
          />
        </div>
      )}
      {stage.at === "waiting" && (
        <div className="row end">
          <a className="btn" href="#general/backups">
            Close
          </a>
        </div>
      )}
      {flow.dialogs}
    </div>
  );
}

/**
 * W-01 and W-19's "Found in OneDrive": where the newest backup in the usual places is, by its folder's name, or null when
 * none was found (or the Core has not said). Only a label: choosing it still goes through W-28.
 */
export function useFoundBackup(connection: ConnectionState | null): string | null {
  const bridge = useBridge();
  const [where, setWhere] = useState<string | null>(null);
  const connected = connection === "connected";
  useEffect(() => {
    if (!connected) return;
    // Asked again when the window comes back to the front: a cloud folder may have finished copying meanwhile. Only the
    // newest question's answer is kept (lesson 18).
    let asked = 0;
    const ask = (): void => {
      const mine = ++asked;
      bridge.request("backups.list", {}).then(
        (list) => mine === asked && setWhere(list.found ? foundWhere(list.found.path) : null),
        () => undefined,
      );
    };
    ask();
    window.addEventListener("focus", ask);
    return () => {
      asked = -1;
      window.removeEventListener("focus", ask);
    };
  }, [bridge, connected]);
  return where;
}

/**
 * Undo the restore (X-22's button, and X-21's while the last restore can still be undone): asks first, then the Core puts
 * back the whole backup it saved before the restore and starts again, as a restore does. Not while live: it waits.
 */
export function useUndoRestore(): { undo: () => Promise<void>; busy: boolean; dialog: ReactNode } {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, dialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const undo = useCallback(async (): Promise<void> => {
    const ok = await confirm({
      title: "Undo the restore?",
      body: "This puts back everything as it was before the restore, from the whole backup ShowSteward saved first. ShowSteward starts again to finish.",
      confirmLabel: "Undo the restore",
      tone: "primary",
      icon: "history",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const done = await bridge.request("backups.undoRestore", {});
      toaster.show(
        done.state === "waiting"
          ? { kind: "info", title: "The undo waits until your stream ends", text: "It happens by itself then, and ShowSteward starts again." }
          : { kind: "info", title: "ShowSteward starts again with what you had" },
      );
    } catch (err) {
      toaster.show({ kind: "problem", title: "The restore could not be undone", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }, [bridge, confirm, toaster]);
  return { undo, busy, dialog };
}

/** X-21: the last restore, while it can still be undone (after Back on air was closed too). */
function UndoLast(): ReactElement | null {
  const walk = useTopic("backups.afterRestore");
  const { undo, busy, dialog } = useUndoRestore();
  const last = walk?.canUndo ?? null;
  if (!last) return <>{dialog}</>;
  return (
    <section className="panel rb-undo" aria-labelledby="rb-undo-title" data-testid="restore-undo-last">
      <div className="list">
        <div className="item">
          <Icon name="history" />
          <div className="grow">
            <div className="t" id="rb-undo-title">
              Undo the last restore
            </div>
            <div className="s">
              The backup from {backupDateWords(last.madeAt)}
              {last.channel ? ` (${last.channel})` : ""} was restored on {backupDateWords(last.at)}. Undo puts back what was here before it.
            </div>
          </div>
          <Button label="Undo the restore" busy={busy} data-testid="restore-undo" onClick={() => void undo()} />
        </div>
      </div>
      {dialog}
    </section>
  );
}
