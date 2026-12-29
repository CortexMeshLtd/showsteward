/**
 * Import a shared animation (mock-up S-A14), from "Bring one in from a file". The window process shows its open dialog; the Core
 * checks the chosen file before anything is added (`animationPackages.inspect`, called by the window process with the path) and
 * this page shows what it found. "Add it" adds it (`animationPackages.apply`) to the folder chosen, with the streamer's choice for
 * any name already taken. Double-clicking a file opens this page at /import/opened (`given`): it asks the window process for the
 * file the window was opened with (`packages.given`, checked the same way), then moves to /import.
 *
 * As it is added, each picture, video and sound inside is opened and re-saved by ShowSteward, and a video larger than 1080p is
 * scaled to 1080p (S-A14's two lines, said before adding as what will happen, and after adding as what did). That can take a
 * while, so the page shows how far it is (the `animationPackages.importing` topic) and "Stop" takes away anything already added.
 * Without ShowSteward's converter the files are added as they are, and the lines say so. Fonts in the file are added with it.
 */
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import {
  BASE_FOLDER,
  PACKAGE_LIMITS,
  type AnimationDocument,
  type PackageConflictAction,
  type PackageImportProgress,
  type PackageIncoming,
  type PackageInspection,
} from "@showsteward/protocol";
import { Banner, Icon, PageHeader, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import type { PackageOpened } from "../../bridge/packages-api.js";
import { useBridge } from "../bridge.js";
import { invalidProps } from "../commands/commands-ui.js";
import { animationsCrumbs } from "./animation-crumbs.js";
import { ANIMATIONS_ROUTE, folderRoute, IMPORT_ROUTE } from "./animation-routes.js";
import { foldersOf, seconds } from "./animations-format.js";
import { useAnimations } from "./animations-data.js";
import { showInFolder } from "./folder-view.js";
import { LibraryThumb } from "./library-stage.js";
import {
  addedLines,
  andList,
  countTiles,
  fontsLine,
  importingLine,
  largeVideosLine,
  licenceLine,
  refusedText,
  resaveLine,
  sizesLine,
  sizeText,
  usesLine,
} from "./package-format.js";
import { importFolder, openedPackage, setImportFolder, setOpenedPackage } from "./package-state.js";

type Inspected = PackageInspection & { ok: true };
type Choice = { action: PackageConflictAction; name: string };

interface ImportProps {
  connection: ConnectionState | null;
  /** At /import/opened: take the file ShowSteward was opened with. */
  given: boolean;
}

export function PackageImportScreen({ connection, given }: ImportProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [opened, setOpened] = useState<PackageOpened | null>(() => openedPackage());
  const [choosing, setChoosing] = useState(false);

  /** A newly opened file replaces the one shown; the Core forgets the old one. */
  const show = (next: PackageOpened): void => {
    const was = openedPackage()?.inspection;
    if (was?.ok && was.importId !== (next.inspection.ok ? next.inspection.importId : null))
      void bridge.request("animationPackages.cancel", { importId: was.importId }).catch(() => undefined);
    setOpenedPackage(next);
    setOpened(next);
  };

  // Opened by double-clicking a file: the window process hands it over once (a second ask gets null).
  useEffect(() => {
    if (!given) return;
    bridge.packages
      .given()
      .then(
        (next) => next && show(next),
        (err: unknown) => toaster.show({ kind: "problem", title: "The file could not be opened", text: err instanceof Error ? err.message : String(err) }),
      )
      .finally(() => {
        // So opening another file the same way changes the route again.
        if (location.hash === `${IMPORT_ROUTE}/opened`) location.replace(IMPORT_ROUTE);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each arrival at the route
  }, [bridge, given]);

  const choose = async (): Promise<void> => {
    if (choosing) return;
    setChoosing(true);
    try {
      const next = await bridge.packages.open();
      if (!next) return;
      show(next);
    } catch (err) {
      toaster.show({ kind: "problem", title: "The file could not be opened", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setChoosing(false);
    }
  };

  /** The file is done with: added, or stopped. */
  const forget = (): void => {
    setOpenedPackage(null);
    setImportFolder(BASE_FOLDER);
    setOpened(null);
  };

  const inspection = opened?.inspection ?? null;
  return (
    <>
      <PageHeader
        crumbs={animationsCrumbs({ label: "Bring one in" })}
        title="Bring one in from a file"
        lead="It's checked before anything is added, and nothing plays it until you choose it for something."
      />
      <div className="col pkg-import">
        <div className="card">
          <div className="row">
            <Icon name="package" size="lg" />
            <div className="grow">
              {opened && inspection ? (
                <>
                  <b className="mono">{inspection.fileName}</b>
                  <div className="small muted">
                    <span className="num">{sizeText(inspection.bytes)}</span> · from {opened.from}
                  </div>
                </>
              ) : given ? (
                <>
                  <b>Opening the file</b>
                  <div className="small muted">It is checked before anything is added.</div>
                </>
              ) : (
                <>
                  <b>No file chosen</b>
                  <div className="small muted">Choose a .showsteward-anim file someone shared with you.</div>
                </>
              )}
            </div>
            <button type="button" className="btn sm" aria-busy={choosing ? "true" : undefined} onClick={() => void choose()}>
              {opened ? "Choose a different file" : "Choose a file"}
            </button>
          </div>
        </div>
        {inspection?.ok === false && (
          <div role="alert">
            <Banner tone="bad" icon="ban" title={`"${inspection.fileName}" was not added`} text={refusedText(inspection.reason)} asWritten />
          </div>
        )}
        {inspection?.ok === true && <ImportDetails key={inspection.importId} inspection={inspection} connection={connection} onDone={forget} />}
      </div>
    </>
  );
}

interface DetailsProps {
  inspection: Inspected;
  connection: ConnectionState | null;
  onDone: () => void;
}

function ImportDetails({ inspection, connection, onDone }: DetailsProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const { entries, own, settings } = useAnimations();
  const folders = foldersOf(entries ?? [], own, settings?.theme ?? "");
  const [asked, setFolder] = useState(importFolder);
  const folder = folders.some((f) => f.id === asked) ? asked : BASE_FOLDER;
  const first = inspection.animations[0]!;
  const [doc, setDoc] = useState<AnimationDocument | null>(null);
  const [playing, setPlaying] = useState(false);
  const [choices, setChoices] = useState<ReadonlyMap<number, Choice>>(
    () => new Map(inspection.animations.filter((a) => a.conflict).map((a) => [a.index, { action: "keep-both", name: a.name }])),
  );
  const [errors, setErrors] = useState<ReadonlyMap<number, string>>(new Map());
  const cancelledRef = useRef(false);
  const [adding, setAdding] = useState(false);
  const [progress, setProgress] = useState<PackageImportProgress | null>(null);
  const [cancelling, setCancelling] = useState(false);

  // How far adding is, while it re-saves the files inside.
  useEffect(
    () =>
      bridge.subscribe("animationPackages.importing", (p) => {
        setProgress(p.importId === inspection.importId ? p : null);
      }),
    [bridge, inspection.importId],
  );

  useEffect(() => {
    if (connection !== "connected") return;
    let current = true;
    bridge.request("animationPackages.document", { importId: inspection.importId, index: first.index }).then(
      (d) => current && setDoc(d),
      () => current && setDoc(null),
    );
    return () => {
      current = false;
    };
  }, [bridge, inspection.importId, first.index, connection]);

  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => setPlaying(false), first.durationMs + 200);
    return () => clearTimeout(id);
  }, [playing, first.durationMs]);

  const preview = (): void => {
    setPlaying(false);
    // A new run from the start, even when it is already playing.
    setTimeout(() => setPlaying(true), 0);
    const arriving = inspection.counts.pictures + inspection.counts.videos > 0;
    toaster.show({ kind: "info", title: "Playing a preview", text: arriving ? "Pictures and videos it brings with it show once it is added." : undefined });
  };

  const taken = (name: string, index: number): boolean => {
    const lower = name.trim().toLowerCase();
    if (entries?.some((e) => e.name.trim().toLowerCase() === lower)) return true;
    return inspection.animations.some((a) => a.index !== index && a.name.trim().toLowerCase() === lower);
  };

  const setChoice = (index: number, change: Partial<Choice>): void => {
    setChoices((was) => new Map(was).set(index, { ...was.get(index)!, ...change }));
    setErrors((was) => {
      const next = new Map(was);
      next.delete(index);
      return next;
    });
  };

  const add = async (): Promise<void> => {
    if (adding) return;
    const problems = new Map<number, string>();
    for (const [index, choice] of choices) {
      if (choice.action !== "rename") continue;
      const name = choice.name.trim();
      if (!name) problems.set(index, "Type a name for it.");
      else if (taken(name, index)) problems.set(index, `You already have an animation called "${name}".`);
    }
    setErrors(problems);
    if (problems.size > 0) {
      document.getElementById(`${ids}-rename-${[...problems.keys()][0]!}`)?.focus();
      return;
    }
    setAdding(true);
    try {
      const result = await bridge.request("animationPackages.apply", {
        importId: inspection.importId,
        choices: [...choices].map(([index, c]) => (c.action === "rename" ? { index, action: c.action, name: c.name.trim() } : { index, action: c.action })),
      });
      if (!result.added) {
        if (cancelledRef.current) {
          // Stopped while adding: the Core took away what it had added and forgot the file.
          toaster.show({ kind: "info", title: "Stopped", text: result.reason });
          onDone();
          location.hash = ANIMATIONS_ROUTE;
          return;
        }
        toaster.show({ kind: "problem", title: "Not added", text: result.reason });
        return;
      }
      // They are added to Base. One that replaced one of the streamer's own stays where that one is.
      const added = result.animations.filter((a) => !a.replaced);
      let inBase = false;
      if (folder !== BASE_FOLDER)
        for (const { id } of added)
          await bridge.request("animations.move", { id, folder }).catch(() => {
            inBase = true;
          });
      const shown = added[0] ?? result.animations[0];
      toaster.show({
        kind: inBase ? "problem" : "done",
        title: `Added as ${andList(result.animations.map((a) => a.name))}`,
        text: inBase
          ? "They couldn't be put in that folder, so they are in Base animations. Move them from there with their menus."
          : addedLines(result, inspection.largeVideos),
      });
      onDone();
      const at = added.length > 0 ? (inBase ? BASE_FOLDER : folder) : (entries?.find((e) => e.id === shown?.id)?.folder ?? BASE_FOLDER);
      if (shown) showInFolder({ id: shown.id, folder: at });
      else location.hash = folderRoute(at);
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not added", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setAdding(false);
      setProgress(null);
      setCancelling(false);
      cancelledRef.current = false;
    }
  };

  /** The answer to adding it says when everything is taken away again. */
  const stop = (): void => {
    cancelledRef.current = true;
    setCancelling(true);
    void bridge.request("animationPackages.cancel", { importId: inspection.importId }).catch(() => undefined);
  };

  const large = largeVideosLine(inspection.largeVideos, inspection.resave);
  const mediaFiles = inspection.counts.pictures + inspection.counts.videos + inspection.counts.sounds;
  const resave = resaveLine(inspection.resave, mediaFiles);
  const percent = progress?.progress === null || progress?.progress === undefined ? null : Math.round(progress.progress * 100);
  const many = inspection.animations.length > 1;
  return (
    <>
      <Banner
        tone="good"
        icon="shield"
        title="Safe to add"
        text="There are no scripts in this file, and nothing in it can run as a program on your computer or in OBS."
      />

      <div className="grid g2">
        <section className="panel" aria-labelledby={`${ids}-checked`}>
          <div className="panel-head">
            <h3 aria-level={2} id={`${ids}-checked`}>
              What we checked
            </h3>
          </div>
          <div className="panel-body col small pkg-checks">
            <CheckLine>Its HTML only draws: no scripts, no forms and no pages from elsewhere.</CheckLine>
            <CheckLine icon={resave.ok ? "check" : "info"}>{resave.text}</CheckLine>
            <CheckLine>{sizesLine(inspection.files, inspection.unpackedBytes)}</CheckLine>
            <CheckLine>No links to the internet. Everything it needs is in the file.</CheckLine>
            <CheckLine>{fontsLine(inspection.fonts)}</CheckLine>
            {large && <CheckLine icon="info">{large}</CheckLine>}
          </div>
        </section>
        <section className="panel" aria-labelledby={`${ids}-added`}>
          <div className="panel-head">
            <h3 aria-level={2} id={`${ids}-added`}>
              What will be added
            </h3>
          </div>
          <div className="panel-body col pkg-added">
            <div className="row">
              <div className="pkg-thumb">
                {doc && <LibraryThumb doc={doc} active={playing} length={seconds(first.durationMs)} label={`${first.name}, ${seconds(first.durationMs)}`} />}
              </div>
              <div>
                <b>{first.name}</b>
                {many && <div className="small muted">and {inspection.animations.length - 1} more</div>}
                {inspection.madeBy && <div className="small muted">Made by {inspection.madeBy}</div>}
                {licenceLine(inspection) && <div className="small muted">{licenceLine(inspection)}</div>}
              </div>
            </div>
            <div className="grid pkg-tiles">
              {countTiles(inspection.counts).map((t) => (
                <div key={t.label} className="tile">
                  <span>{t.label}</span>
                  <b>{t.value}</b>
                </div>
              ))}
            </div>
            {usesLine(first) && <div className="small muted">{usesLine(first)}</div>}
            <button type="button" className="btn sm" onClick={preview} disabled={!doc}>
              <Icon name="play" size="sm" /> Preview before adding
            </button>
          </div>
        </section>
      </div>

      {inspection.animations
        .filter((a) => a.conflict)
        .map((a) => (
          <ConflictCard
            key={a.index}
            incoming={a}
            choice={choices.get(a.index)!}
            error={errors.get(a.index) ?? null}
            base={`${ids}-${a.index}`}
            renameId={`${ids}-rename-${a.index}`}
            onChange={(change) => setChoice(a.index, change)}
          />
        ))}

      {adding && (
        <div className="card pkg-progress" role="status">
          <div className="small">
            {cancelling
              ? "Stopping. Taking away anything already added."
              : importingLine(progress ?? { file: 0, files: 0, name: "", progress: null, secondsLeft: null }, inspection.resave?.available === true)}
          </div>
          {percent === null || cancelling ? (
            <div className="progress pkg-progress-busy" role="progressbar" aria-label="Adding it">
              <i />
            </div>
          ) : (
            <div className="progress" role="progressbar" aria-label="Adding it" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <i style={{ "--v": `${percent}%` } as CSSProperties} />
            </div>
          )}
        </div>
      )}

      <div className="row pkg-add" data-toasts-above="">
        <label htmlFor={`${ids}-folder`}>Goes in</label>
        <select id={`${ids}-folder`} className="select" value={folder} disabled={adding} onChange={(e) => setFolder(e.currentTarget.value)}>
          {folders.map((f) => (
            <option key={f.id} value={f.id} translate="no">
              {f.name}
            </option>
          ))}
        </select>
        <span className="spacer" />
        {adding && (
          <button type="button" className="btn ghost" onClick={stop} disabled={cancelling}>
            Stop
          </button>
        )}
        <button
          type="button"
          className="btn primary lg"
          aria-busy={adding ? "true" : undefined}
          aria-disabled={adding ? "true" : undefined}
          onClick={() => void add()}
        >
          {many ? "Add them" : "Add it"}
        </button>
      </div>
    </>
  );
}

/** One line of "What we checked". */
function CheckLine({ icon = "check", children }: { icon?: IconName; children: ReactNode }): ReactElement {
  return (
    <div className="row top">
      <Icon name={icon} size="sm" />
      <span>{children}</span>
    </div>
  );
}

interface ConflictProps {
  incoming: PackageIncoming;
  choice: Choice;
  error: string | null;
  base: string;
  renameId: string;
  onChange: (change: Partial<Choice>) => void;
}

function ConflictCard({ incoming, choice, error, base, renameId, onChange }: ConflictProps): ReactElement {
  const name = `${base}-choice`;
  const option = (action: PackageConflictAction, label: ReactNode): ReactElement => (
    <label className="check">
      <input type="radio" className="radio" name={name} checked={choice.action === action} onChange={() => onChange({ action })} /> {label}
    </label>
  );
  return (
    <div className="card pkg-conflict" role="radiogroup" aria-labelledby={`${base}-title`} aria-describedby={`${base}-text`}>
      <div className="row">
        <Icon name="alert" />
        <div className="grow">
          <b id={`${base}-title`}>You already have an animation called "{incoming.conflict?.name ?? incoming.name}"</b>
          <div className="small muted" id={`${base}-text`}>
            Choose what to do with the one that is arriving.
          </div>
        </div>
      </div>
      <div className="col pkg-choices">
        {option(
          "keep-both",
          <>
            Keep both. Add this one as "{incoming.keepBothName}" <span className="dim small">(recommended)</span>
          </>,
        )}
        {option("replace", "Replace mine. Anything that uses it will play the new one")}
        {option("rename", "Give it a different name")}
        {choice.action === "rename" && (
          <div className="field pkg-rename">
            <input
              id={renameId}
              className="input"
              aria-label="The name to give it"
              value={choice.name}
              maxLength={PACKAGE_LIMITS.maxNameLength}
              onChange={(e) => onChange({ name: e.target.value })}
              {...invalidProps(`${renameId}-error`, error)}
            />
            {error && (
              <span className="error" id={`${renameId}-error`}>
                {error}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
