/**
 * S-25 Backups and moving (Studio, App; decision 99): everything about copies of the set-up, on one page. Its address is
 * still #import-export, from when it was Import and export.
 *
 *   Profiles            the set-ups to switch between (profiles-section.tsx).
 *   Backups             the automatic ones, with Restore (X-14, #import-export/backups), and a whole copy to a folder on a
 *                       schedule (decision 67, scheduled-backups.tsx).
 *   Move to another PC  the set-up to a file and back.
 *   Bring things in     from Firebot or Intermission V1 (decision record 39, settings-import/), and packs somebody made.
 *
 * Export asks which profile (the one in use unless its own Export was pressed, or #import-export/profile/<id> names one)
 * and which parts (settings.exportPlan counts what each holds), and, when ticked, the sound, picture, video and font
 * files of the streamer's own that those parts use. A file is chosen in the window process's own dialogs
 * (window.showsteward.appPages); importing asks first, and the Core takes a backup first, then adds the file's set-up as
 * a new profile, leaving the one in use as it is. The settings every profile shares come in only when ticked.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { EXPORT_PARTS, type ExportPart, type ExportPlan, type ProfileImportResult, type SettingsBackups } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, Dialog, Icon, PageColumns, PageHeader, SettingRow, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import type { ProfilePicked } from "../../bridge/app-pages-api.js";
import { useBridge, useTopic } from "../bridge.js";
import { ANIMATIONS_ROUTE, IMPORT_ROUTE } from "../animations/animation-routes.js";
import { sizeText } from "../animations/package-format.js";
import { errorText, useLoaded } from "./app-pages-data.js";
import { importedText, importedTitle, reasonWords, waitingWords, whenWords } from "./app-pages-format.js";
import { BringSettingsRows } from "../settings-import/import-view.js";
import { PackDialog } from "../commands/pack-dialog.js";
import { usePackFileImport } from "../commands/pack-file.js";
import { dateLocale } from "../language.js";
import { ProfilesSection } from "./profiles-section.js";
import { RESTORE_HASH } from "./restore-format.js";
import { ScheduledBackupRows } from "./scheduled-backups.js";

/** A link from before the profiles were on this page: "#import-export/profile/<id>" asks what to save of that one. */
export function profileOfHash(hash: string): string | null {
  const [, kind, id] = hash.split("/");
  if (kind !== "profile" || !id) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return null;
  }
}

export function TransferView({ connection, hash = "" }: { connection: ConnectionState | null; hash?: string }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const offline = connection !== "connected";
  /** Whose set-up is being exported: a profile's id, or null for the one in use. Undefined: nobody's. */
  const [exporting, setExporting] = useState<string | null | undefined>(() => profileOfHash(hash) ?? undefined);
  useEffect(() => {
    const named = profileOfHash(hash);
    if (named !== null) setExporting(named);
  }, [hash]);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<ProfilePicked | null>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const [packsOpen, setPacksOpen] = useState(false);
  const packFile = usePackFileImport();

  const pick = async (): Promise<void> => {
    setPicking(true);
    try {
      const found = await bridge.appPages.pickProfile();
      if (found) setPicked(found);
    } catch (err) {
      toaster.show({ kind: "problem", title: "That file can't be imported", text: errorText(err) });
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="ap-page">
      <PageHeader
        title="Backups and moving"
        headingId="transfer-title"
        lead="Copies of your set-up, and taking it somewhere else. Everything is stored locally, and we have no access to it."
      />
      <PageColumns>
        <ProfilesSection connection={connection} headingId={`${ids}-profiles`} onExport={setExporting} />

        <section className="sec" aria-labelledby={`${ids}-backups`}>
          <h2 id={`${ids}-backups`}>Backups</h2>
          <div className="card setting-list">
            <AutomaticBackupRows connection={connection} />
            <ScheduledBackupRows connection={connection} />
          </div>
        </section>

        <section className="sec" aria-labelledby={`${ids}-move`}>
          <h2 id={`${ids}-move`}>Move to another PC</h2>
          <div className="card setting-list">
            <SettingRow
              title="Save your set-up to a file"
              text="You tick what goes in. Never your sign-ins or your music."
              control={<Button label="Export…" icon="save" variant="primary" size="sm" disabled={offline} onClick={() => setExporting(null)} />}
            />
            <SettingRow
              title="Open one from another PC"
              text="A .showsteward-profile file comes in as a new profile. Yours is left as it is, and a backup is taken first. Your own animations and files in it are added."
              control={
                <Button ref={chooseButton} label="Choose a file…" icon="download" size="sm" busy={picking} disabled={offline} onClick={() => void pick()} />
              }
            />
          </div>
        </section>

        <section className="sec" aria-labelledby={`${ids}-bring`} data-testid="bring-things-in">
          <h2 id={`${ids}-bring`}>Bring things in</h2>
          <div className="card setting-list">
            <BringSettingsRows connection={connection} />
            <SettingRow
              title="A pack somebody made"
              text="Commands with their animations, or one animation (a .showsteward-anim file). Packs hold pictures, video, sound and settings only. They can't hold programs, so they can't do anything to your PC. Videos inside may be converted as they arrive, so they play smoothly."
              control={
                <span className="row wrap end">
                  <Button label="Commands…" icon="command" size="sm" disabled={offline} onClick={() => setPacksOpen(true)} />
                  <a className={buttonClass({ size: "sm" })} href={IMPORT_ROUTE}>
                    <Icon name="film" size="sm" /> An animation…
                  </a>
                </span>
              }
            />
            <SettingRow
              title="Share one of yours"
              text="Export any animation of yours, from Themes."
              control={
                <a className={buttonClass({ variant: "ghost", size: "sm" })} href={ANIMATIONS_ROUTE}>
                  Open Animations
                </a>
              }
            />
          </div>
        </section>
      </PageColumns>

      {packsOpen && <PackDialog connection={connection} onImportFile={() => void packFile.choose()} onClose={() => setPacksOpen(false)} />}
      {packFile.dialog}
      {exporting !== undefined && (
        <ExportDialog
          key={exporting ?? ""}
          connection={connection}
          profile={exporting}
          onClose={() => {
            setExporting(undefined);
            // The link that asked is answered, so it asks again when it is next pressed.
            if (profileOfHash(hash) !== null) location.replace("#import-export");
          }}
        />
      )}
      {picked && (
        <ImportDialog
          picked={picked}
          onClose={() => setPicked(null)}
          fallbackFocus={() => chooseButton.current}
          onImported={(done) =>
            toaster.show(
              done.restart
                ? { kind: "warning", title: importedTitle(done), text: `${importedText(done)} Quit ShowSteward from the tray and open it again to finish.` }
                : { kind: "done", title: importedTitle(done), text: importedText(done) },
            )
          }
        />
      )}
    </div>
  );
}

/** The copies kept of each part of the settings before it changes: always on, so there is nothing to switch. */
function AutomaticBackupRows({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [backups] = useLoaded<SettingsBackups>(() => bridge.request("settings.backups", {}), connection);
  const latest = backups.kind === "ready" ? backups.value.backups[0] : undefined;
  return (
    <>
      <SettingRow
        title="Before every change"
        text={
          <>
            Always on. A copy of each part of your settings is kept before it changes, at most once an hour, and before every import or restore. Backups are
            stored locally on this computer, and we have no access to them.
            {backups.kind === "ready" ? ` The newest ${backups.value.keepRecent} of each part are kept, and one a day for ${backups.value.keepDays} days.` : ""}
          </>
        }
        control={
          <Chip tone="good" icon="check">
            On
          </Chip>
        }
      />
      <SettingRow
        title="Latest backup"
        text={
          backups.kind === "loading"
            ? "Looking…"
            : backups.kind === "failed"
              ? backups.reason
              : latest
                ? `${whenWords(latest.time, Date.now())} · ${latest.label} · ${reasonWords(latest.reason).toLowerCase()} · stored locally on this PC`
                : "None yet. The first is made when your settings first change."
        }
        control={
          <>
            <Button
              label="Open folder"
              icon="folder"
              variant="ghost"
              size="sm"
              onClick={() =>
                void bridge.appPages
                  .open("backups")
                  .catch((err: unknown) => toaster.show({ kind: "problem", title: "Could not open the folder", text: errorText(err) }))
              }
            />
            <a className={buttonClass({ size: "sm" })} href={RESTORE_HASH}>
              <Icon name="history" size="sm" /> Restore
            </a>
          </>
        }
      />
      <p className="small dim ap-note" data-testid="automatic-backups-note">
        Automatic backups hold your settings, not your animations, pictures, sounds or music, and never your sign-in details. They undo a change. They are on
        the same disk as ShowSteward, so they can't help if this computer is lost or replaced: a whole copy to a folder can.
      </p>
    </>
  );
}

/** What to save of a profile, then where. It stays open until the file is saved or it is cancelled. */
function ExportDialog({
  connection,
  profile: asked,
  onClose,
}: {
  connection: ConnectionState | null;
  /** The profile's id; null for the one in use. */
  profile: string | null;
  onClose: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const offline = connection !== "connected";
  const profiles = useTopic("profiles.state");
  const [chosenProfile, setChosenProfile] = useState<string | null>(asked);
  const profile = profiles?.profiles.find((p) => p.id === chosenProfile) ?? profiles?.profiles.find((p) => p.inUse) ?? null;
  const profileId = profile && !profile.inUse ? profile.id : null;
  const planFor = profile?.id ?? "";
  const [parts, setParts] = useState<ReadonlySet<ExportPart>>(() => new Set(EXPORT_PARTS));
  const [files, setFiles] = useState(false);
  const [kept, setKept] = useState<{ readonly of: string; readonly plan: ExportPlan } | null>(null);
  /** What the chosen profile's parts hold; null while it is asked for, never another profile's. */
  const plan = kept?.of === planFor ? kept.plan : null;
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const partsKey = EXPORT_PARTS.filter((p) => parts.has(p)).join(",");

  // What the ticked parts hold, and the size of the files they use.
  useEffect(() => {
    if (offline) return;
    let live = true;
    bridge
      .request("settings.exportPlan", {
        parts: partsKey ? (partsKey.split(",") as ExportPart[]) : [],
        files: true,
        ...(profileId ? { profile: profileId } : {}),
      })
      .then(
        (p) => live && setKept({ of: planFor, plan: p }),
        () => live && setKept(null),
      );
    return () => {
      live = false;
    };
    // planFor: the profile in use has no id of its own here, so a switch to another asks again.
  }, [bridge, offline, partsKey, profileId, planFor]);

  const toggle = (part: ExportPart, on: boolean): void =>
    setParts((now) => {
      const next = new Set(now);
      if (on) next.add(part);
      else next.delete(part);
      return next;
    });

  const exportProfile = async (): Promise<void> => {
    setSaving(true);
    setProblem(null);
    try {
      const saved = await bridge.appPages.exportProfile({
        parts: EXPORT_PARTS.filter((p) => parts.has(p)),
        // Not known yet is not none: the Core puts in whatever there is.
        files: files && plan?.files !== 0,
        ...(profileId ? { profile: profileId } : {}),
      });
      if (!saved) return;
      toaster.show({ kind: "done", title: `Saved ${saved.name}`, text: `In ${saved.folder}` });
      dialog.current?.close("saved");
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const partLine = (part: ExportPart): ReactElement => {
    const info = plan?.parts.find((p) => p.part === part);
    const label = info?.label ?? kept?.plan.parts.find((p) => p.part === part)?.label ?? part;
    return (
      <label className="check" key={part}>
        <input type="checkbox" className="box" checked={parts.has(part)} onChange={(e) => toggle(part, e.currentTarget.checked)} />
        <span>
          {label} {info && info.summary.length > 0 && <span className="dim small">· {info.summary.join(" · ")}</span>}
        </span>
      </label>
    );
  };

  return (
    <Dialog ref={dialog} size="wide" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose}>
      <h2 id={`${ids}-title`}>Save your set-up to a file</h2>
      <p id={`${ids}-body`}>One file with the parts of a profile you tick, ready for another PC or for safe keeping.</p>
      <div className="field">
        <label htmlFor={`${ids}-profile`}>Profile</label>
        <select
          id={`${ids}-profile`}
          className="select"
          value={profile?.id ?? ""}
          disabled={!profiles || offline}
          onChange={(e) => setChosenProfile(e.currentTarget.value)}
        >
          {(profiles?.profiles ?? []).map((p) => (
            <option key={p.id} value={p.id} disabled={!p.readable}>
              {p.inUse ? `${p.name} (in use)` : p.name}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="col ap-parts">
        <legend className="sr-only">What to export</legend>
        {EXPORT_PARTS.map(partLine)}
        <label className="check">
          <input type="checkbox" className="box" checked={files} disabled={!plan || plan.files === 0} onChange={(e) => setFiles(e.currentTarget.checked)} />
          <span>
            Sound and picture files these use{" "}
            {plan && (
              <span className="dim small">
                · {plan.files === 0 ? "none of your own" : `${plan.files} ${plan.files === 1 ? "file" : "files"} · ${sizeText(plan.filesBytes)}`}
              </span>
            )}
          </span>
        </label>
      </fieldset>
      <p className="small dim">
        Never included: your Twitch sign-in, other sign-ins and keys, and your music, its folders and labels. You sign in and add your music again on the new
        PC. Shared animations go one by one, from Animations in Themes.
      </p>
      {problem && <Banner tone="bad" title="Could not export the profile" text={problem} asWritten />}
      <div className="row end">
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("cancel")} />
        <Button label="Export" icon="save" variant="primary" busy={saving} disabled={offline || parts.size === 0} onClick={() => void exportProfile()} />
      </div>
    </Dialog>
  );
}

/** "Import Main.showsteward-profile?": what the file holds, then Import. */
export function ImportDialog({
  picked,
  onClose,
  onImported,
  fallbackFocus,
}: {
  picked: ProfilePicked;
  onClose: () => void;
  onImported: (done: ProfileImportResult) => void;
  fallbackFocus: () => HTMLElement | null;
}): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { inspection } = picked;
  const [viewers, setViewers] = useState(inspection.viewers.length > 0);
  // The settings every profile shares replace yours, so they come in only when ticked (S-02).
  const [shared, setShared] = useState(false);
  const settings = inspection.areas.length > 0 || viewers || shared;
  const newProfile = inspection.profileName !== "" && inspection.areas.length > 0;
  const when = inspection.exportedAt ? new Date(inspection.exportedAt) : null;
  const made =
    when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString(dateLocale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : null;

  const importIt = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      onImported(await bridge.appPages.importProfile(viewers, shared));
      dialog.current?.close("done");
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} question size="wide" labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={onClose} fallbackFocus={fallbackFocus}>
      <h2 id={`${ids}-title`}>Import {picked.name}?</h2>
      <p id={`${ids}-body`}>
        From {picked.from}
        {made ? `, exported on ${made}` : ""}.{" "}
        {newProfile
          ? `It will be added as a new profile called "${inspection.profileName}", beside the one in use, which is left as it is. It contains:`
          : inspection.areas.length > 0 || inspection.viewers.length > 0 || inspection.shared.length > 0
            ? "It holds no part of a profile's set-up, only settings every profile shares: they come in when ticked, replacing yours, each backed up first so you can put it back from Backups and moving."
            : "It holds no settings."}
      </p>
      <ul className="ap-ticks small">
        {inspection.areas.map((area) => (
          <li key={area}>
            <Icon name="check" size="sm" /> {spell(area)}
          </li>
        ))}
        {inspection.animations > 0 && (
          <li>
            <Icon name="plus" size="sm" /> {inspection.animations} of your own {inspection.animations === 1 ? "animation" : "animations"}, added (any you
            already have stay as they are)
          </li>
        )}
        {newProfile && !shared && inspection.roles.length > 0 && (
          <li>
            <Icon name="plus" size="sm" /> {inspection.roles.length === 1 ? "A viewer role" : "Viewer roles"} its commands and rules use, added with nobody in{" "}
            {inspection.roles.length === 1 ? "it" : "them"} yet: {inspection.roles.join(", ")}
          </li>
        )}
        {inspection.files > 0 && (
          <li>
            <Icon name="plus" size="sm" /> {inspection.files} sound and picture {inspection.files === 1 ? "file" : "files"} ({sizeText(inspection.filesBytes)}),
            added to your files
          </li>
        )}
      </ul>
      {inspection.does.length > 0 && (
        <div className="col small">
          <b id={`${ids}-does`}>What its commands and rules can do besides chat, sounds and your overlay</b>
          {/* Words from a stranger's file: shown as text, never as markup. */}
          <ul className="ap-does muted" aria-labelledby={`${ids}-does`}>
            {inspection.does.map((line) => (
              <li key={line}>{line}</li>
            ))}
            {inspection.doesMore > 0 && <li>And {inspection.doesMore} more</li>}
          </ul>
          {inspection.waiting > 0 && <span>{waitingWords(inspection.waiting)}</span>}
        </div>
      )}
      {inspection.shared.length > 0 && (
        <>
          <label className="check small">
            <input type="checkbox" className="box" checked={shared} onChange={(e) => setShared(e.currentTarget.checked)} />
            <span>Also bring in the settings every profile shares, replacing yours. Each one is backed up first.</span>
          </label>
          <ul className="ap-ticks small" aria-label="Settings every profile shares">
            {inspection.shared.map((area) => (
              <li key={area}>
                <Icon name={shared ? "check" : "minus"} size="sm" /> {spell(area)}
              </li>
            ))}
          </ul>
        </>
      )}
      {inspection.viewers.length > 0 && (
        <label className="check small">
          <input type="checkbox" className="box" checked={viewers} onChange={(e) => setViewers(e.currentTarget.checked)} />
          <span>
            {inspection.viewers.map((label, i) => (i === 0 ? label : label.toLowerCase())).join(" and ")}, with viewers' names. Yours are kept as they are if
            you untick this.
          </span>
        </label>
      )}
      {inspection.unknown > 0 && (
        <p className="small muted">
          {inspection.unknown} {inspection.unknown === 1 ? "part" : "parts"} can't be brought to this PC and will be left out.
        </p>
      )}
      <p className="small dim">Profiles hold media and settings only, never a sign-in. A backup of your current set-up is taken first.</p>
      {problem && <Banner tone="bad" title="It was not imported" text={problem} asWritten />}
      <div className="row end">
        <Button label="Cancel" variant="ghost" ref={(el) => el?.setAttribute("autofocus", "")} onClick={() => dialog.current?.close("cancel")} />
        <Button
          label="Import"
          icon="download"
          variant="primary"
          busy={busy}
          disabled={!settings && inspection.animations === 0 && inspection.files === 0}
          onClick={() => void importIt()}
        />
      </div>
    </Dialog>
  );
}
