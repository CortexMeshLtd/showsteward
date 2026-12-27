/**
 * S-25 Import and export (Studio, App): the set-up to a file and back, packs (a shared animation, or a command pack
 * through S-12's Add from a pack, as the mock-up's "Import a command pack" opens it), and bringing settings across from Firebot or Intermission V1 (decision record 39, settings-import/).
 *
 * Export takes a profile (S-02; the one in use unless another is chosen, or #import-export/profile/<id> names one) and
 * the ticked parts (settings.exportPlan counts what each holds), and, when ticked, the sound, picture, video and font
 * files of the streamer's own that those parts use. A file is chosen in the window process's own dialogs
 * (window.showsteward.appPages); importing asks first, and the Core takes a backup first, then adds the file's set-up as
 * a new profile, leaving the one in use as it is. The settings every profile shares come in only when ticked.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { EXPORT_PARTS, type ExportPart, type ExportPlan, type ProfileImportResult } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Dialog, Icon, PageHeader, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import type { ProfilePicked } from "../../bridge/app-pages-api.js";
import { useBridge, useTopic } from "../bridge.js";
import { sizeText } from "../animations/package-format.js";
import { errorText } from "./app-pages-data.js";
import { importedText, importedTitle, waitingWords } from "./app-pages-format.js";
import { BringSettingsCard } from "../settings-import/import-view.js";
import { PackDialog } from "../commands/pack-dialog.js";
import { usePackFileImport } from "../commands/pack-file.js";
import { dateLocale } from "../language.js";

/** S-02's Export opens this page with its profile chosen: "#import-export/profile/<id>". */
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
  // S-25's Profile: whose set-up is exported. Null: the one in use.
  const profiles = useTopic("profiles.state");
  const [chosenProfile, setChosenProfile] = useState<string | null>(() => profileOfHash(hash));
  useEffect(() => {
    const named = profileOfHash(hash);
    if (named !== null) setChosenProfile(named);
  }, [hash]);
  const profile = profiles?.profiles.find((p) => p.id === chosenProfile) ?? profiles?.profiles.find((p) => p.inUse) ?? null;
  const profileId = profile && !profile.inUse ? profile.id : null;
  const planFor = profile?.id ?? "";
  const [parts, setParts] = useState<ReadonlySet<ExportPart>>(() => new Set(EXPORT_PARTS));
  const [files, setFiles] = useState(false);
  const [kept, setKept] = useState<{ readonly of: string; readonly plan: ExportPlan } | null>(null);
  /** What the chosen profile's parts hold; null while it is asked for, never another profile's. */
  const plan = kept?.of === planFor ? kept.plan : null;
  const [exporting, setExporting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<ProfilePicked | null>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const [packsOpen, setPacksOpen] = useState(false);
  const packFile = usePackFileImport();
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
    setExporting(true);
    try {
      const saved = await bridge.appPages.exportProfile({
        parts: EXPORT_PARTS.filter((p) => parts.has(p)),
        // Not known yet is not none: the Core puts in whatever there is.
        files: files && plan?.files !== 0,
        ...(profileId ? { profile: profileId } : {}),
      });
      if (saved) toaster.show({ kind: "done", title: `Saved ${saved.name}`, text: `In ${saved.folder}` });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not export the profile", text: errorText(err) });
    } finally {
      setExporting(false);
    }
  };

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
    <div className="ap-page">
      <PageHeader title="Import and export" headingId="transfer-title" lead="Move your set-up to another PC, share a pack with a friend, or bring things in." />
      <div className="grid g2 ap-transfer">
        <section className="card col" aria-labelledby={`${ids}-export`}>
          <div className="row">
            <Icon name="upload" size="lg" />
            <h2 id={`${ids}-export`}>Export a profile</h2>
          </div>
          <p className="muted small">Saves one file with the parts of a profile you tick, ready for another PC or for safe keeping.</p>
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
            Never included: your Twitch sign-in, other sign-ins and keys, and your music, its folders and labels. You sign in and add your music again on the
            new PC. Shared animations go one by one from Animation Studio.
          </p>
          <div className="row">
            <Button label="Export" icon="save" variant="primary" busy={exporting} disabled={offline || parts.size === 0} onClick={() => void exportProfile()} />
          </div>
        </section>

        <section className="card col" aria-labelledby={`${ids}-import`}>
          <div className="row">
            <Icon name="download" size="lg" />
            <h2 id={`${ids}-import`}>Import a profile</h2>
          </div>
          <p className="muted small">
            Brings in a profile file as a new profile. Your current one is left as it is, and a backup is taken first. Your own animations and files in it are
            added.
          </p>
          <div className="empty ap-drop">
            <Icon name="download" size="lg" />
            <b>A .showsteward-profile file</b>
            <Button ref={chooseButton} label="Choose a file" size="sm" busy={picking} disabled={offline} onClick={() => void pick()} />
          </div>
        </section>

        <section className="card col" aria-labelledby={`${ids}-packs`}>
          <div className="row">
            <Icon name="package" size="lg" />
            <h2 id={`${ids}-packs`}>Packs</h2>
          </div>
          <p className="muted small">
            A pack is a bundle made by someone else: animations, or commands with their animations. Packs hold pictures, video, sound and settings only. They
            can't contain code, so they can't do anything to your PC.
          </p>
          <div className="row wrap">
            <a className={buttonClass({})} href="#animations/import">
              <Icon name="film" size="sm" /> Import an animation
            </a>
            <Button label="Import a command pack" icon="command" disabled={offline} onClick={() => setPacksOpen(true)} />
          </div>
          <p className="small dim">
            Animations are shared as a single .showsteward-anim file. Videos inside may be converted when they arrive so they play smoothly.
          </p>
          <div className="divider" />
          <div className="row">
            <div className="grow small">
              <b>Share one of yours</b>
              <div className="muted">Export any animation from Animation Studio.</div>
            </div>
            <a className={buttonClass({ variant: "ghost", size: "sm" })} href="#animations">
              Open Animation Studio
            </a>
          </div>
        </section>

        <BringSettingsCard connection={connection} headingId={`${ids}-bring`} />
      </div>

      {packsOpen && <PackDialog connection={connection} onImportFile={() => void packFile.choose()} onClose={() => setPacksOpen(false)} />}
      {packFile.dialog}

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
            ? "It holds no part of a profile's set-up, only settings every profile shares: they come in when ticked, replacing yours, each backed up first so you can restore it from General, Backups."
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
