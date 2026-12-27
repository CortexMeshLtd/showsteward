/**
 * S-02's Scheduled backups (decision 67), drawn in full in S-60, with S-61's password dialogs.
 *
 * One whole file, made on a schedule, written only to a folder the streamer picks. Off in a new copy: nothing is written
 * outside ShowSteward's own folder until a folder is chosen and the switch is on. The folder comes only from the window
 * process's own folder dialog (bridge.appPages.chooseBackupFolder, backups.setFolder); the password goes to the Core's
 * secure store (backups.setPassword) and is never kept here once sent. Every line comes from `backups.state`
 * (scheduled-backups-format.ts says how).
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { BACKUP_KEEP, BACKUP_DAYS, type BackupDay, type BackupsState, type BackupWhen } from "@showsteward/protocol";
import { autofocus, Banner, Button, buttonClass, Chip, Dialog, Icon, Progress, Segmented, SettingRow, Switch, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { errorText } from "./app-pages-data.js";
import {
  DAY_WORDS,
  FORGET_WARNING,
  folderNoteLine,
  keepLine,
  lastLine,
  nextLine,
  parseKeep,
  parseTime,
  passwordProblem,
  passwordReady,
  problemLook,
  runLook,
  SCHEDULED_BACKUPS_HASH,
  WHEN_CHOICES,
  whenLine,
} from "./scheduled-backups-format.js";
import { WHOLE_RESTORE_HASH } from "./whole-restore.js";

const SAVES_EVERYTHING =
  "Everything except your sign-ins: settings, viewers and your notes, quotes, points, recaps, your own animations, pictures, sounds and fonts, and your playlists and labels. Enough to set ShowSteward up again on a new PC. The backup goes only where you put it, and we have no access to it.";
const SAVES_EVERYTHING_OFF =
  "Everything except your sign-ins, so you can set ShowSteward up again on a new PC. Choose a folder on another drive, a USB drive, or your OneDrive, Dropbox or Google Drive folder. The backup goes only where you put it, and we have no access to it.";
const PASSWORD_STORED = "It is stored locally on your computer so backups can be made while you're away, and we have no access to it.";

type PasswordDialog = "lock" | "change" | null;

export function ScheduledBackupsSection({ connection, headingId }: { connection: ConnectionState | null; headingId: string }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [confirm, confirmDialog] = useConfirm();
  const offline = connection !== "connected";
  const section = useRef<HTMLElement>(null);
  const keepInput = useRef<HTMLInputElement>(null);

  // The topic, and each answer to a change as it arrives: whichever is newest is drawn.
  const topic = useTopic("backups.state");
  const [state, setState] = useState<BackupsState | null>(null);
  useEffect(() => {
    if (topic) setState(topic);
  }, [topic]);

  const [busy, setBusy] = useState<"folder" | "on" | "now" | "stop" | "password" | null>(null);
  const [dialog, setDialog] = useState<PasswordDialog>(null);
  const [keepText, setKeepText] = useState<string | null>(null);
  const [timeText, setTimeText] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // "Today at …" stays right past midnight.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Home's Needs attention opens General here: once the section is drawn, and on each later visit.
  const drawn = state !== null;
  useEffect(() => {
    const look = (): void => {
      if (window.location.hash === SCHEDULED_BACKUPS_HASH) section.current?.scrollIntoView({ block: "start" });
    };
    look();
    window.addEventListener("hashchange", look);
    return () => window.removeEventListener("hashchange", look);
  }, [drawn]);

  const failed = (title: string, err: unknown): void => void toaster.show({ kind: "problem", title, text: errorText(err) });

  /** The folder dialog (the window process's own), then backups.setFolder. True when a folder was chosen. */
  const chooseFolder = async (): Promise<BackupsState | null> => {
    setBusy("folder");
    try {
      const next = await bridge.appPages.chooseBackupFolder();
      if (next) setState(next);
      return next;
    } catch (err) {
      failed("Could not use that folder", err);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const setSchedule = async (change: { on?: boolean; when?: BackupWhen; time?: string; day?: BackupDay; keep?: number }): Promise<boolean> => {
    try {
      setState(await bridge.request("backups.setSchedule", change));
      return true;
    } catch (err) {
      failed("Could not save that", err);
      return false;
    }
  };

  const switchOn = async (on: boolean): Promise<void> => {
    if (on && !state?.schedule.folder) {
      // Switching on with no folder opens the folder dialog first; it switches on only once a folder is chosen.
      const chosen = await chooseFolder();
      if (!chosen?.schedule.folder) return;
    }
    setBusy("on");
    const saved = await setSchedule({ on });
    setBusy(null);
    if (saved) toaster.show({ kind: "done", title: on ? "Scheduled backups are on" : "Scheduled backups are off" });
  };

  const backUpNow = async (): Promise<void> => {
    setBusy("now");
    try {
      const { started, message } = await bridge.request("backups.runNow", {});
      if (!started) toaster.show({ kind: "problem", title: "The backup didn't start", text: message ?? undefined });
    } catch (err) {
      failed("The backup didn't start", err);
    } finally {
      setBusy(null);
    }
  };

  const stop = async (): Promise<void> => {
    setBusy("stop");
    try {
      setState(await bridge.request("backups.stop", {}));
      toaster.show({ kind: "done", title: "Stopped", text: "The half-made file was removed; your earlier backups are as they were." });
    } catch (err) {
      failed("Could not stop the backup", err);
    } finally {
      setBusy(null);
    }
  };

  const openFolder = (): void => void bridge.appPages.open("scheduled-backups").catch((err: unknown) => failed("Could not open the folder", err));

  const commitKeep = async (): Promise<void> => {
    if (keepText === null || !state) return;
    const keep = parseKeep(keepText);
    if (keep === null) return;
    if (keep !== state.schedule.keep && !(await setSchedule({ keep }))) return;
    setKeepText(null);
  };

  const commitTime = async (): Promise<void> => {
    if (timeText === null || !state) return;
    const time = parseTime(timeText);
    if (time === null) return;
    if (time !== state.schedule.time && !(await setSchedule({ time }))) return;
    setTimeText(null);
  };

  const lockSwitch = async (on: boolean): Promise<void> => {
    if (on) return setDialog("lock");
    const ok = await confirm({
      title: "Stop locking backups?",
      body: "Backups made from now on aren't locked, so anyone who can open the folder can read your viewers' names and your notes on them. Locked ones already in the folder stay locked.",
      confirmLabel: "Stop locking",
      cancelLabel: "Keep the lock",
      tone: "primary",
    });
    if (!ok) return;
    setBusy("password");
    try {
      setState(await bridge.request("backups.clearPassword", {}));
      toaster.show({ kind: "done", title: "New backups aren't locked", text: "The password was removed from this computer." });
    } catch (err) {
      failed("Could not change that", err);
    } finally {
      setBusy(null);
    }
  };

  const savePassword = async (password: string): Promise<string | null> => {
    try {
      setState(await bridge.request("backups.setPassword", { password }));
      toaster.show({ kind: "done", title: dialog === "change" ? "Password changed" : "Backups are locked", text: "The next backup is the first to use it." });
      return null;
    } catch (err) {
      return errorText(err);
    }
  };

  const heading = (
    <h2 id={headingId} className="grow">
      Scheduled backups
    </h2>
  );

  if (!state)
    return (
      <section className="sec sb-section" aria-labelledby={headingId} ref={section} data-testid="scheduled-backups">
        <div className="sec-head">{heading}</div>
        <p className="card small muted">{offline ? "Waiting for ShowSteward's background service." : "Looking…"}</p>
      </section>
    );

  const s = state.schedule;
  const hasFolder = s.folder !== null;
  const problem = problemLook(state, now);
  const run = state.running ? runLook(state.running) : null;
  const next = nextLine(state, now);
  const note = hasFolder ? folderNoteLine(s.folder!, s.folderNote) : null;
  const keepError = keepText !== null && parseKeep(keepText) === null ? `A number from ${BACKUP_KEEP.min} to ${BACKUP_KEEP.max}.` : null;
  const timeError = timeText !== null && parseTime(timeText) === null ? "Type a time such as 04:00." : null;
  const whenIndex = Math.max(
    0,
    WHEN_CHOICES.findIndex((c) => c.key === s.when),
  );
  const noPassword = s.locked && !s.passwordStored;

  return (
    <section className="sec sb-section" aria-labelledby={headingId} ref={section} data-testid="scheduled-backups">
      <div className="sec-head">{heading}</div>
      <div className="card setting-list">
        <SettingRow
          toggles
          title="Save a whole backup to a folder"
          text={hasFolder ? SAVES_EVERYTHING : SAVES_EVERYTHING_OFF}
          data-testid="sb-switch-row"
          control={(names) => <Switch {...names} on={s.on} disabled={offline || busy !== null} onChange={(on) => void switchOn(on)} />}
        />

        {!hasFolder ? (
          <div className="sb-choose">
            <Button
              label="Choose a folder…"
              icon="folder"
              variant="primary"
              size="sm"
              busy={busy === "folder"}
              disabled={offline}
              onClick={() => void chooseFolder()}
            />
            <span className="small muted">
              It opens at Documents, offering a folder called ShowSteward backups. Nothing is written outside ShowSteward's own folder until you choose one.
            </span>
          </div>
        ) : (
          <>
            {problem && (
              <div className="sb-problem" role="status" data-testid="sb-problem">
                <Banner
                  tone={problem.tone}
                  title={problem.title}
                  text={problem.text}
                  asWritten
                  actions={
                    <>
                      <Button label="Try again" size="sm" busy={busy === "now"} disabled={offline || state.running !== null} onClick={() => void backUpNow()} />
                      {problem.other === "choose-folder" && (
                        <Button label="Choose another folder…" variant="ghost" size="sm" disabled={offline} onClick={() => void chooseFolder()} />
                      )}
                      {problem.other === "keep-fewer" && <Button label="Keep fewer" variant="ghost" size="sm" onClick={() => keepInput.current?.focus()} />}
                      {problem.other === "set-password" && (
                        <Button label="Set the password" variant="ghost" size="sm" disabled={offline} onClick={() => setDialog("lock")} />
                      )}
                    </>
                  }
                />
              </div>
            )}

            <div className="setting" data-testid="sb-folder">
              <div className="grow">
                <b id={`${ids}-folder`}>Folder</b>
                {/* A long path is cut at its start, so the folder's own name stays (lesson 59). */}
                <span className="sb-path" title={s.folder!}>
                  <bdi dir="ltr">{s.folder}</bdi>
                </span>
                {note && <span data-testid="sb-folder-note">{note}</span>}
              </div>
              <Button label="Open folder" icon="folder" variant="ghost" size="sm" disabled={offline} onClick={openFolder} />
              <Button label="Change…" size="sm" busy={busy === "folder"} disabled={offline} onClick={() => void chooseFolder()} />
            </div>

            <div className="setting sb-when" data-testid="sb-when">
              <div className="grow">
                <b>When</b>
                <span>{whenLine(s)}</span>
                {s.when !== "after-stream" && (
                  <div className="sb-when-more">
                    {s.when === "weekly" && (
                      <>
                        <label className="small muted" htmlFor={`${ids}-day`}>
                          on
                        </label>
                        <select
                          id={`${ids}-day`}
                          className="select sb-day"
                          aria-label="Day"
                          value={s.day}
                          disabled={offline}
                          onChange={(e) => void setSchedule({ day: e.target.value as BackupDay })}
                        >
                          {BACKUP_DAYS.map((day) => (
                            <option key={day} value={day}>
                              {DAY_WORDS[day]}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                    <label className="small muted" htmlFor={`${ids}-time`}>
                      at
                    </label>
                    <input
                      id={`${ids}-time`}
                      className="input num mono sb-time"
                      aria-label="Time"
                      aria-invalid={timeError ? "true" : undefined}
                      aria-describedby={timeError ? `${ids}-time-error` : undefined}
                      value={timeText ?? s.time}
                      disabled={offline}
                      onChange={(e) => setTimeText(e.target.value)}
                      onBlur={() => void commitTime()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void commitTime();
                        if (e.key === "Escape") setTimeText(null);
                      }}
                    />
                    {timeError && (
                      <span className="small sb-error" id={`${ids}-time-error`}>
                        {timeError}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <Segmented
                label="When"
                options={WHEN_CHOICES.map((c) => ({ label: c.label, disabled: offline }))}
                value={whenIndex}
                onChange={(i) => void setSchedule({ when: WHEN_CHOICES[i]?.key ?? "after-stream" })}
              />
            </div>

            <div className="setting" data-testid="sb-keep">
              <div className="grow">
                <b id={`${ids}-keep`}>How many to keep</b>
                <span id={`${ids}-keep-line`}>{keepError ?? keepLine(parseKeep(keepText ?? "") ?? s.keep, state.estimateBytes)}</span>
              </div>
              <input
                ref={keepInput}
                className="input num sb-keep"
                inputMode="numeric"
                aria-labelledby={`${ids}-keep`}
                aria-describedby={`${ids}-keep-line`}
                aria-invalid={keepError ? "true" : undefined}
                value={keepText ?? String(s.keep)}
                disabled={offline}
                onChange={(e) => setKeepText(e.target.value)}
                onBlur={() => void commitKeep()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void commitKeep();
                  if (e.key === "Escape") setKeepText(null);
                }}
              />
            </div>

            <SettingRow
              title="Lock with a password"
              data-testid="sb-lock"
              text={
                noPassword
                  ? "The password isn't stored on this computer any more, so locked backups can't be made. Set it again, or switch the lock off."
                  : `Only your password opens these backups. ${PASSWORD_STORED}`
              }
              control={(names) => (
                <>
                  {s.locked && (
                    <Button
                      label={noPassword ? "Set the password" : "Change password"}
                      variant="ghost"
                      size="sm"
                      disabled={offline}
                      onClick={() => setDialog(noPassword ? "lock" : "change")}
                    />
                  )}
                  <Switch {...names} on={s.locked} disabled={offline || busy === "password"} onChange={(on) => void lockSwitch(on)} />
                </>
              )}
            />

            <div className="setting" data-testid="sb-last">
              <div className="grow">
                <b>Last backup</b>
                <span>{lastLine(state, now)}</span>
              </div>
              {state.last?.ok && (
                <Chip tone="good" icon="check">
                  Saved
                </Chip>
              )}
            </div>

            {run ? (
              <div className="sb-run" role="status" data-testid="sb-running">
                <div className="sb-run-top">
                  <span className="sb-spin" aria-hidden="true" />
                  <b className="grow">{run.title}</b>
                  <Button label="Stop" variant="ghost" size="sm" busy={busy === "stop"} disabled={offline} onClick={() => void stop()} />
                </div>
                {run.value !== null && <Progress value={run.value} label="Saving a backup" />}
                <span className="small muted">{run.line}</span>
              </div>
            ) : (
              <div className="setting" data-testid="sb-next">
                <div className="grow">
                  <b>Next backup</b>
                  <span>{next.text}</span>
                </div>
                {next.waiting && (
                  <Chip tone="info" icon="clock">
                    Waiting
                  </Chip>
                )}
                <Button label="Back up now" icon="save" size="sm" busy={busy === "now"} disabled={offline} onClick={() => void backUpNow()} />
                <a className={buttonClass({ size: "sm" })} href={WHOLE_RESTORE_HASH}>
                  <Icon name="history" size="sm" /> Restore a whole backup
                </a>
              </div>
            )}

            <p className="small dim ap-note">
              Never in a backup: your sign-ins and keys, the web player's sign-ins, logs and your music files. After restoring you sign in again. Your own
              read-aloud voices stay on this PC.
            </p>
          </>
        )}
      </div>
      {dialog && (
        <PasswordDialog
          kind={dialog}
          madeCount={state.madeCount}
          onSave={savePassword}
          onDone={() => {
            setDialog(null);
          }}
        />
      )}
      {confirmDialog}
    </section>
  );
}

/** S-61: switching the lock on (with its one plain warning), setting it again, or changing it. Typed twice. */
function PasswordDialog({
  kind,
  madeCount,
  onSave,
  onDone,
}: {
  kind: "lock" | "change";
  madeCount: number;
  onSave: (password: string) => Promise<string | null>;
  onDone: () => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [shown, setShown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const problems = passwordProblem(password, again);
  const ready = passwordReady(password, again) && !saving;
  const lock = kind === "lock";

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    const problem = await onSave(password);
    setSaving(false);
    if (problem) return setRefused(problem);
    // Nothing of the password stays in this window once it is kept.
    setPassword("");
    setAgain("");
    dialog.current?.close("saved");
  };

  return (
    <Dialog ref={dialog} labelledBy={`${id}-title`} describedBy={`${id}-lead`} onClose={onDone}>
      <form className="col sb-dialog" onSubmit={(e) => void submit(e)} data-testid="sb-password-dialog">
        <h2 id={`${id}-title`}>{lock ? "Lock backups with a password" : "Change the backup password"}</h2>
        <p id={`${id}-lead`}>
          {lock
            ? `Only this password will open your backups. ${PASSWORD_STORED}`
            : `Backups made from now on use the new password.${madeCount > 0 ? ` The ${madeCount === 1 ? "one" : madeCount} already in the folder still open${madeCount === 1 ? "s" : ""} only with the password ${madeCount === 1 ? "it was" : "they were"} made with.` : ""} ${PASSWORD_STORED}`}
        </p>
        <div className="field">
          <label htmlFor={`${id}-pw`}>{lock ? "Password" : "New password"}</label>
          <div className="sb-pwrow">
            <input
              id={`${id}-pw`}
              ref={autofocus}
              className="input"
              type={shown ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              aria-invalid={problems.first ? "true" : undefined}
              aria-describedby={`${id}-pw-help`}
              onChange={(e) => {
                setPassword(e.target.value);
                setRefused(null);
              }}
            />
            <Button
              label={shown ? "Hide the password" : "Show the password"}
              icon={shown ? "eyeoff" : "eye"}
              iconOnly
              variant="ghost"
              size="sm"
              pressed={shown}
              onClick={() => setShown((v) => !v)}
            />
          </div>
          <span className={problems.first ? "help sb-error" : "help"} id={`${id}-pw-help`}>
            {problems.first ?? "At least 8 characters. A few words you'll remember is easier than one hard word."}
          </span>
        </div>
        <div className="field">
          <label htmlFor={`${id}-again`}>Type it again</label>
          <input
            id={`${id}-again`}
            className="input"
            type={shown ? "text" : "password"}
            autoComplete="new-password"
            value={again}
            aria-invalid={problems.second ? "true" : undefined}
            aria-describedby={problems.second ? `${id}-again-help` : undefined}
            onChange={(e) => {
              setAgain(e.target.value);
              setRefused(null);
            }}
          />
          {problems.second && (
            <span className="help sb-error" id={`${id}-again-help`}>
              {problems.second}
            </span>
          )}
        </div>
        {lock && (
          <div className="sb-warnline" data-testid="sb-forget-warning">
            <Icon name="lock" size="sm" />
            <span>
              <b>{FORGET_WARNING.bold}</b> {FORGET_WARNING.rest}
            </span>
          </div>
        )}
        {refused && (
          <p className="small sb-error" role="alert">
            {refused}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close("cancel")}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!ready}>
            {lock ? "Lock backups" : "Change password"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
