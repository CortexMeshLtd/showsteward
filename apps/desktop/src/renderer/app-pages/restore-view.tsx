/**
 * X-14 Restore from a backup (Studio, App, General, #general/backups). The list is the Core's
 * settings backups, grouped by the minute they were taken; choosing one shows what restoring it
 * would change (settings.previewRestore). Each line counts what the backup holds ("15 alerts · 23
 * commands"), and the newest that matches the settings now says "Current". Restore asks first, backs
 * up what is there now, and its toast offers Undo (restoring those backups).
 *
 * "Restore a whole backup" (decision 67) opens X-21 (whole-restore.tsx, #general/restore-whole): a scheduled
 * backup replaces everything. The automatic backups here are per part of the settings and stay in ShowSteward's
 * own folder; set-up files still come in from Import and export (S-25).
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import type { RestorePreview, SettingsBackups } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, EmptyState, Icon, PageHeader, useConfirm, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { errorText, useLoaded } from "./app-pages-data.js";
import {
  backupPoints,
  CHANGE_CHIPS,
  currentPoint,
  onlyWords,
  pointLine,
  reasonWords,
  restoreSentence,
  whenWords,
  type BackupPoint,
} from "./app-pages-format.js";
import { WHOLE_RESTORE_HASH } from "./whole-restore.js";

export function RestoreView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [confirm, confirmDialog] = useConfirm();
  const [loaded, reload] = useLoaded<SettingsBackups>(() => bridge.request("settings.backups", {}), connection);
  const [chosen, setChosen] = useState<string | null>(null);
  /** "all", or one area of the chosen point. */
  const [only, setOnly] = useState<string>("all");
  const [preview, setPreview] = useState<RestorePreview | { failed: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const now = Date.now();

  const points = loaded.kind === "ready" ? backupPoints(loaded.value.backups) : [];
  const current = currentPoint(points);
  const point = points.find((p) => p.key === chosen) ?? null;
  const names = point ? point.backups.filter((b) => only === "all" || b.area === only).map((b) => b.name) : [];
  const namesKey = names.join("|");

  useEffect(() => {
    if (!namesKey) {
      setPreview(null);
      return;
    }
    let live = true;
    setPreview(null);
    bridge.request("settings.previewRestore", { names: namesKey.split("|") }).then(
      (p) => live && setPreview(p),
      (err: unknown) => live && setPreview({ failed: errorText(err) }),
    );
    return () => {
      live = false;
    };
  }, [bridge, namesKey]);

  /** Leaves the chosen backup, with focus back on it in the list. */
  const leave = (): void => {
    listRef.current?.querySelector<HTMLElement>("[aria-selected=true]")?.focus();
    setChosen(null);
  };

  const choose = (p: BackupPoint): void => {
    setChosen(p.key);
    setOnly("all");
  };

  /** Up and Down move through the list, as in a list box. */
  const onListKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const options = [...(listRef.current?.querySelectorAll<HTMLElement>("[role=option]") ?? [])];
    const at = options.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? options.length - 1
          : Math.max(0, Math.min(options.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)));
    const target = points[next];
    if (!target) return;
    event.preventDefault();
    choose(target);
    options[next]?.focus();
  };

  const restore = async (): Promise<void> => {
    if (!point || !preview || "failed" in preview) return;
    const ok = await confirm({
      title: `Restore ${whenWords(point.time, now)
        .replace(/^Today/, "today")
        .replace(/^Yesterday/, "yesterday")}?`,
      body: restoreSentence(preview.changes, preview.restart),
      confirmLabel: "Restore",
      tone: "primary",
      icon: "history",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const done = await bridge.request("settings.restoreBackup", { names });
      const undo = async (): Promise<void> => {
        try {
          await bridge.request("settings.restoreBackup", { names: done.undo });
          toaster.show({ kind: "done", title: "Put back as it was before the restore" });
        } catch (err) {
          toaster.show({ kind: "problem", title: "Could not undo the restore", text: errorText(err) });
        }
        void reload();
      };
      toaster.show({
        kind: done.restart ? "warning" : "done",
        title: `Restored to ${whenWords(point.time, now)}`,
        text: done.restart ? "Quit ShowSteward from the tray and open it again to finish: some of it is read when it starts." : done.restored.join(", "),
        action: { label: "Undo", run: () => void undo() },
      });
      leave();
      await reload();
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not restore that backup", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const backUpNow = async (): Promise<void> => {
    try {
      const { made } = await bridge.request("settings.backupNow", {});
      toaster.show({ kind: "done", title: made > 0 ? "Backup saved now" : "Nothing to back up yet" });
      await reload();
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not back up", text: errorText(err) });
    }
  };

  return (
    <div className="ap-page">
      <PageHeader
        title="Restore from a backup"
        headingId="restore-title"
        crumbs={studioCrumbs("general", { label: "Restore from a backup" })}
        lead="Pick a time to go back to. Your current settings are backed up first, so a restore can always be undone."
        actions={
          <>
            <a className={buttonClass({})} href={WHOLE_RESTORE_HASH} data-testid="x14-whole-restore">
              <Icon name="history" size="sm" /> Restore a whole backup
            </a>
            <Button label="Back up now" icon="save" variant="ghost" disabled={connection !== "connected"} onClick={() => void backUpNow()} />
          </>
        }
      />
      <div className="ap-restore">
        <section className="panel" aria-labelledby={`${ids}-list`}>
          <div className="panel-head">
            <h2 className="panel-title" id={`${ids}-list`}>
              Automatic backups
            </h2>
            <span className="spacer" />
            {loaded.kind === "ready" && (
              <span className="small dim">
                The newest {loaded.value.keepRecent} of each part, and one a day for {loaded.value.keepDays} days · stored locally on this computer, and we have
                no access to them
              </span>
            )}
          </div>
          {loaded.kind === "loading" ? (
            <p className="panel-body muted">Looking for backups…</p>
          ) : loaded.kind === "failed" ? (
            <p className="panel-body muted">{loaded.reason}</p>
          ) : points.length === 0 ? (
            <EmptyState
              icon="history"
              title="No backups yet"
              text="A copy of each part of your settings is kept before it first changes, stored locally on this computer. We have no access to it."
            />
          ) : (
            <div className="list" role="listbox" aria-labelledby={`${ids}-list`} ref={listRef} onKeyDown={onListKey}>
              {points.map((p, i) => {
                const on = p.key === chosen;
                return (
                  <div
                    key={p.key}
                    role="option"
                    aria-selected={on}
                    tabIndex={on || (chosen === null && i === 0) ? 0 : -1}
                    className={on ? "item hover on" : "item hover"}
                    onClick={() => choose(p)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        choose(p);
                      }
                    }}
                  >
                    <Icon name={p.reason === "pre-migration" ? "sparkle" : "history"} />
                    <div className="grow">
                      <div className="t">
                        {whenWords(p.time, now)} {p.key === current && <Chip>Current</Chip>}{" "}
                        {p.reason !== "rolling" && <Chip tone="info">{reasonWords(p.reason)}</Chip>}
                      </div>
                      <div className="s">{pointLine(p)}</div>
                    </div>
                    {on && <Icon name="right" size="sm" />}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="col ap-restore-side">
          {point === null ? (
            <section className="panel">
              <p className="panel-body muted">Choose a backup to see what restoring it would change.</p>
            </section>
          ) : (
            <>
              <section className="panel" aria-labelledby={`${ids}-what`} aria-live="polite">
                <div className="panel-head">
                  <h2 className="panel-title" id={`${ids}-what`}>
                    What changes if you restore {whenWords(point.time, now)}
                  </h2>
                </div>
                {preview === null ? (
                  <p className="panel-body muted">Working it out…</p>
                ) : "failed" in preview ? (
                  <p className="panel-body muted">{preview.failed}</p>
                ) : (
                  <div className="list" role="list">
                    {preview.changes.map((c, i) => (
                      <div className="item" role="listitem" key={`${c.kind}-${c.title}-${i}`}>
                        <Chip tone={CHANGE_CHIPS[c.kind].tone}>{CHANGE_CHIPS[c.kind].text}</Chip>
                        <div className="grow">
                          <div className="t">{c.title}</div>
                          <div className="s">{c.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              {point.backups.length > 1 && (
                <fieldset className="row wrap ap-only">
                  <legend className="label">Restore</legend>
                  {[{ area: "all", label: "Everything" }, ...point.backups.map((b) => ({ area: b.area, label: spell(onlyWords(b.label)) }))].map((o) => (
                    <label className="check" key={o.area}>
                      <input className="radio" type="radio" name={`${ids}-only`} checked={only === o.area} onChange={() => setOnly(o.area)} />
                      {o.label}
                    </label>
                  ))}
                </fieldset>
              )}
              {preview && !("failed" in preview) && preview.restart && (
                <Banner
                  tone="warn"
                  title="Takes effect when ShowSteward next starts"
                  text="Quit from the tray icon and open ShowSteward again after restoring."
                />
              )}
              <Banner
                tone="info"
                icon="lock"
                title="Sign-ins are not stored in backups"
                text="Your Twitch sign-in, AI assistant keys and the list of your files stay as they are now."
              />
              <div className="row end">
                <Button label="Cancel" variant="ghost" onClick={leave} />
                <Button
                  label="Restore"
                  icon="history"
                  variant="primary"
                  busy={busy}
                  disabled={connection !== "connected" || !preview || "failed" in preview}
                  onClick={() => void restore()}
                />
              </div>
            </>
          )}
        </div>
      </div>
      {confirmDialog}
    </div>
  );
}
