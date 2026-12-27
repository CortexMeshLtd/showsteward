/**
 * Export and sharing (mock-up S-A13): one of the streamer's own animations, with the pictures,
 * videos, sounds and fonts it uses, saved as one `.showsteward-anim` file. What goes in comes from
 * `animationPackages.plan`; "Export file" asks the window process for its save dialog, which hands
 * the chosen path straight to the Core (the page never sends a path).
 * The animation's name in the crumbs opens it in the editor (S-A05). A built-in font or a font file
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
  type PackageLicence,
  type PackagePlan,
} from "@showsteward/protocol";
import { Banner, Chip, Icon, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { includedBytes, includedRows, leftOut, rowIncluded, sizeText, type IncludedRow } from "./package-format.js";

type PlanLoad = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; plan: PackagePlan };

export function PackageExport({ id, connection }: { id: string; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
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

  const name = load.kind === "ready" ? load.plan.animation.name : null;
  return (
    <div className="as">
      <header className="as-bar">
        <div className="crumbs">
          Studio / Look / <a href="#animations">Animations</a> /{" "}
          {name !== null && (
            <>
              <a className="pkg-crumb" href={`#animations/${encodeURIComponent(id)}`}>
                {name}
              </a>{" "}
              /{" "}
            </>
          )}
          <b>Export</b>
        </div>
      </header>
      {load.kind === "ready" ? (
        <ExportForm key={load.plan.animation.id} plan={load.plan} />
      ) : (
        <main className="content pkg-content" id="content" tabIndex={-1}>
          {load.kind === "error" ? (
            <Banner tone="bad" title="This animation cannot be exported" text={load.message} asWritten icon="alert" />
          ) : (
            <p className="muted">{connection === "connected" ? "Loading…" : "Waiting for ShowSteward…"}</p>
          )}
        </main>
      )}
    </div>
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
      <main className="content pkg-content" id="content" tabIndex={-1}>
        <div className="col pkg-col pkg-export">
          <div>
            <h1>Export to share</h1>
            <p className="muted pkg-lede">Saves a single file you can send to a friend or keep as a backup. They add it with "Import" in their own library.</p>
          </div>
          <div className="grid pkg-names">
            <div className="field">
              <label htmlFor={`${ids}-name`}>Name shown in their library</label>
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
                In their library: <b>{shownName}</b>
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
      </main>
      <aside className="pkg-pane" aria-labelledby={`${ids}-file`}>
        <div className="pkg-pane-h">
          <h3 aria-level={2} id={`${ids}-file`}>
            Your file
          </h3>
        </div>
        <div className="pkg-pane-b grow">
          <div className="card pkg-file">
            <Icon name="package" size="xl" />
            <b className="mono">{fileName}</b>
            <span className="muted small num">{sizeText(total)}</span>
          </div>
          <div className="col small pkg-facts">
            <div className="row top">
              <Icon name="shield" size="sm" />
              <span>Holds pictures, video, sound, fonts and settings only. It cannot contain code, so it is safe to open.</span>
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
          <span className="spacer" />
          <div className="pane-foot" data-toasts-above="">
            <button type="button" className="btn primary lg" aria-busy={saving ? "true" : undefined} onClick={() => void save()}>
              Export file
            </button>
            <button type="button" className="btn ghost" onClick={() => void showFolder()}>
              Show the exports folder
            </button>
          </div>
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
