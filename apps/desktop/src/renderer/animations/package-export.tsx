/**
 * Export and sharing (mock-up S-A13): one of the streamer's own animations, with the pictures,
 * videos, sounds and fonts it uses, saved as one `.showsteward-anim` file. What goes in comes from
 * `animationPackages.plan`; "Export file" asks the window process for its save dialog, which hands
 * the chosen path straight to the Core (the page never sends a path).
 * A built-in font or a font file
 * of the streamer's goes in like their other files; a font from the computer is listed as left out.
 */
import { useEffect, useId, useMemo, useState, type ReactElement } from "react";
import {
  PACKAGE_LICENCE_WORDS,
  PACKAGE_LICENCES,
  PACKAGE_LIMITS,
  PACKAGE_NEEDS_APP,
  packageFileName,
  packageName,
  type AnimationEntry,
  type PackageLicence,
  type PackagePlan,
} from "@showsteward/protocol";
import { Banner, Chip, Icon, PageHeader, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { folderCrumbs } from "./animation-crumbs.js";
import { animationRoute } from "./animation-routes.js";
import { foldersOf } from "./animations-format.js";
import { useAnimations } from "./animations-data.js";
import { includedBytes, includedRows, leftOut, rowIncluded, sizeText, type IncludedRow } from "./package-format.js";

type PlanLoad = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; plan: PackagePlan };

export function PackageExportScreen({ entry, connection }: { entry: AnimationEntry; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const { id } = entry;
  const { entries, own, settings } = useAnimations();
  const folder = foldersOf(entries ?? [], own, settings?.theme ?? "").find((f) => f.id === entry.folder);
  const [load, setLoad] = useState<PlanLoad>({ kind: "loading" });

  useEffect(() => {
    if (connection !== "connected") return;
    let current = true;
    bridge.request("animationPackages.plan", { id }).then(
      (plan) => current && setLoad({ kind: "ready", plan }),
      (err: unknown) => current && setLoad({ kind: "error", message: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      current = false;
    };
  }, [bridge, id, connection]);

  return (
    <>
      <PageHeader
        crumbs={folderCrumbs(entry.folder, folder?.name, { label: entry.name, href: animationRoute(entry), asWritten: true }, { label: "Export" })}
        title="Export to share"
        lead='Saves a single file you can send to a friend or keep as a backup. They add it with "Add animation", then "Bring one in from a file".'
      />
      {load.kind === "ready" ? (
        <ExportForm key={load.plan.animation.id} plan={load.plan} />
      ) : load.kind === "error" ? (
        <Banner tone="bad" title="This animation cannot be exported" text={load.message} asWritten icon="alert" />
      ) : (
        <p className="muted" role="status">
          {connection === "connected" ? "Loading…" : "Waiting for ShowSteward…"}
        </p>
      )}
    </>
  );
}

function ExportForm({ plan }: { plan: PackagePlan }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const [name, setName] = useState(plan.defaults.name);
  const [madeBy, setMadeBy] = useState(plan.defaults.madeBy);
  const [licence, setLicence] = useState<PackageLicence>(plan.defaults.licence);
  const [note, setNote] = useState(plan.defaults.note);
  const [leaveOut, setLeaveOut] = useState<ReadonlySet<string>>(() => new Set());
  const [saving, setSaving] = useState(false);

  const rows = useMemo(() => includedRows(plan), [plan]);
  const total = includedBytes(rows, leaveOut);
  // What arrives in their library: whole, or cut at a word (UX-084); the file name is cut at a word too.
  const shownName = packageName(name) || plan.animation.name;
  const fileName = packageFileName(shownName);

  const toggle = (row: IncludedRow): void => {
    setLeaveOut((was) => {
      const next = new Set(was);
      const out = rowIncluded(row, was);
      for (const ref of row.refs) {
        if (out) next.add(ref);
        else next.delete(ref);
      }
      return next;
    });
  };

  const save = async (): Promise<void> => {
    if (saving) return;
    setSaving(true);
    try {
      const saved = await bridge.packages.save({ id: plan.animation.id, name, madeBy, licence, note, ...leftOut(rows, leaveOut) }, fileName);
      if (!saved) return;
      if (saved.result.saved)
        toaster.show({ kind: "done", title: `Saved to ${saved.folder}`, text: `${saved.result.fileName}, ${sizeText(saved.result.bytes)}` });
      else toaster.show({ kind: "problem", title: "Not exported", text: saved.result.reason });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not exported", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  };

  const showFolder = async (): Promise<void> => {
    try {
      await bridge.packages.showFolder();
      toaster.show({ kind: "done", title: "Folder opened" });
    } catch (err) {
      toaster.show({ kind: "problem", title: "The folder could not be opened", text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="pkg-body">
      <div className="col pkg-export">
        <div className="grid pkg-names">
          <div className="field">
            <label htmlFor={`${ids}-name`}>Name they see</label>
            <input
              id={`${ids}-name`}
              className="input"
              value={name}
              // Longer than a library takes is let in, so it can be cut at a word with "…" (shown under the field), not mid-word here.
              maxLength={PACKAGE_LIMITS.maxNameLength * 2}
              aria-describedby={`${ids}-name-help`}
              onChange={(e) => setName(e.target.value)}
            />
            <span className="help pkg-final" id={`${ids}-name-help`}>
              They will see: <b>{shownName}</b>
            </span>
          </div>
          <div className="field">
            <label htmlFor={`${ids}-by`}>Made by</label>
            <input id={`${ids}-by`} className="input" value={madeBy} maxLength={PACKAGE_LIMITS.maxMadeByLength} onChange={(e) => setMadeBy(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor={`${ids}-licence`}>{spell("Credit and licence")}</label>
          <div className="row pkg-licence-row">
            <select
              id={`${ids}-licence`}
              className="select pkg-licence"
              value={licence}
              aria-describedby={`${ids}-licence-help`}
              onChange={(e) => setLicence(e.target.value as PackageLicence)}
            >
              {PACKAGE_LICENCES.map((l) => (
                <option key={l} value={l}>
                  {PACKAGE_LICENCE_WORDS[l]}
                </option>
              ))}
            </select>
            <input
              className="input grow"
              aria-label={spell("A note about credit and licence")}
              aria-describedby={`${ids}-licence-help`}
              value={note}
              maxLength={PACKAGE_LIMITS.maxNoteLength}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <span className="help" id={`${ids}-licence-help`}>
            Shown to anyone who imports it. This is a note between people; ShowSteward does not enforce it.
          </span>
        </div>
        <section className="panel" aria-labelledby={`${ids}-included`}>
          <div className="panel-head">
            <h3 aria-level={2} id={`${ids}-included`}>
              What is included
            </h3>
            <span className="spacer" />
            <span className="small dim num">{sizeText(total)} in total</span>
          </div>
          <div className="list">
            {rows.map((row) => (
              <IncludedItem key={row.key} row={row} included={rowIncluded(row, leaveOut)} onToggle={() => toggle(row)} />
            ))}
          </div>
        </section>
      </div>
      <aside className="card pkg-pane" aria-labelledby={`${ids}-file`}>
        <h2 id={`${ids}-file`}>Your file</h2>
        <div className="card pkg-file">
          <Icon name="package" size="xl" />
          <b className="mono">{fileName}</b>
          <span className="muted small num">{sizeText(total)}</span>
        </div>
        <div className="col small pkg-facts">
          <div className="row top">
            <Icon name="shield" size="sm" />
            <span>Holds its HTML and the pictures, video, sound and fonts it uses. No scripts can go in, so nothing in it can run as a program.</span>
          </div>
          <div className="row top">
            <Icon name="lock" size="sm" />
            <span>Nothing about your channel, sign-ins or which alerts use it is included.</span>
          </div>
          <div className="row top">
            <Icon name="info" size="sm" />
            <span>It needs ShowSteward {PACKAGE_NEEDS_APP} or newer to open.</span>
          </div>
        </div>
        <div className="col pkg-foot" data-toasts-above="">
          <button type="button" className="btn primary lg" aria-busy={saving ? "true" : undefined} onClick={() => void save()}>
            Export file
          </button>
          <button type="button" className="btn ghost" onClick={() => void showFolder()}>
            Show the exports folder
          </button>
        </div>
      </aside>
    </div>
  );
}

function IncludedItem({ row, included, onToggle }: { row: IncludedRow; included: boolean; onToggle: () => void }): ReactElement {
  if (row.tick === "out") {
    return (
      <div className="item pkg-item is-out">
        <Icon name="ban" size="sm" className="pkg-out" />
        <div className="grow">
          <div className="t">{row.title}</div>
          <div className="s">{row.text}</div>
        </div>
        <Chip>Left out</Chip>
      </div>
    );
  }
  const fixed = row.tick === "fixed";
  return (
    <div className="item pkg-item">
      <input
        type="checkbox"
        className="box"
        checked={included}
        aria-label={fixed ? `${row.title} (always included)` : `Include ${row.title}`}
        aria-disabled={fixed ? "true" : undefined}
        onChange={fixed ? () => undefined : onToggle}
      />
      <Icon name={row.icon} size="sm" />
      <div className="grow">
        <div className="t">{row.title}</div>
        <div className="s">{row.text}</div>
      </div>
      <span className={fixed ? "s num" : "s num pkg-size"}>{sizeText(row.bytes)}</span>
    </div>
  );
}
