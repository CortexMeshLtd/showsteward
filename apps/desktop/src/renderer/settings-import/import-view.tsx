/**
 * Bringing settings across from Firebot or Intermission V1 (decision record 39).
 *
 *   W-19  "Coming from another app?" (the setup wizard, main window #setup/from)
 *   W-20  From Firebot: what to read         W-21  From Intermission V1
 *   W-22  the check                          W-23  names to choose (S-30 in the Studio)
 *   W-24  alerts                             W-27  where V1's pages were (S-49 in the Studio)
 *   W-25  done                               X-17  the problems, on the row they belong to
 *
 * What only V1 has (decision record 59: its videos, its set and theme, its places in OBS) is drawn
 * by v1-view.tsx; S-25's "Place them" opens S-49 on its own (#import-export/place).
 *
 * The same steps run in the setup wizard (WizardImport, in the main window) and in the Studio
 * (StudioImport, #import-export/firebot and #import-export/v1, with Cancel in place of Skip and a
 * backup taken first). Nothing changes in ShowSteward until "Bring it all across"; nothing in the
 * other app is ever changed. Files are chosen in the window process's own dialog (bridge.files),
 * and only those paths are read.
 */
import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import type {
  ClashChoice,
  ImportClash,
  ImportEarlier,
  ImportKind,
  ImportProblem,
  ImportRecordView,
  ImportRow,
  ImportSource,
  ImportStatus,
  SettingsImportDetect,
  SettingsImportPreview,
} from "@showsteward/protocol";
import { Banner, Button, buttonClass, Icon, Segmented, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState, FilePickKind, PickedFile } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { errorText } from "../app-pages/app-pages-data.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { FootButton, SetupConnection, SetupFrame } from "../setup/setup-frame.js";
import {
  alertLabels,
  checkTabs,
  choicesMade,
  dayText,
  madeText,
  kindHead,
  KIND_WORD,
  namesHeading,
  namesLead,
  newNameProblem,
  v1AlertsRow,
  v1PlacesLead,
  problemLook,
  sourceName,
  sourceOwn,
  STATUS_LOOK,
  CHECK_HEAD,
  CHECK_ORDER,
  checkFirst,
  checkGroups,
  foldNames,
  stepIndex,
  stepLabels,
  shortDayText,
  studioImportOnlyQuotes,
  studioImportPage,
  theirsLabel,
  widenedText,
  type ImportHost,
  type ImportStep,
} from "./import-format.js";
import {
  ConnectObsChoice,
  LiveBanner,
  PlacesBody,
  TakeOutDialog,
  tickedScenes,
  usePlaces,
  V1AlertsBody,
  V1AlertsSummary,
  V1Cards,
  V1CommandsTable,
  V1DoneBody,
  V1ReadBody,
  type ChosenFolder,
  type V1Parts,
} from "./v1-view.js";

/** How often "What to read" looks for Firebot again (X-17 "Looking for Firebot every few seconds"). */
const DETECT_EVERY_MS = 3000;

/** Firebot's open state and V1's file; looked at again every few seconds while `poll` is on. */
export function useImportDetect(connection: ConnectionState | null, poll: boolean): SettingsImportDetect | null {
  const bridge = useBridge();
  const [found, setFound] = useState<SettingsImportDetect | null>(null);
  useEffect(() => {
    if (connection !== "connected") return;
    let live = true;
    const look = (): void => {
      bridge.request("settingsImport.detect", {}).then(
        (d) => live && setFound(d),
        () => undefined,
      );
    };
    look();
    const timer = poll ? setInterval(look, DETECT_EVERY_MS) : null;
    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, [bridge, connection, poll]);
  return found;
}

// ---------------------------------------------------------------------------------------------
// The frame: the wizard's card and foot, or the Studio's content and foot.
// ---------------------------------------------------------------------------------------------

function StepRow({ source, at }: { source: ImportSource; at: number }): ReactElement {
  return (
    <ol className="steprow" aria-label="Steps">
      {stepLabels(source).map((label, i) => (
        <li key={label} className={i < at ? "done" : i === at ? "now" : undefined} aria-current={i === at ? "step" : undefined}>
          <span className="n" aria-hidden="true">
            {i < at ? <Icon name="check" size="sm" /> : i + 1}
          </span>{" "}
          {i === at ? <b>{label}</b> : label}
          {i < at && <span className="sr-only"> (done)</span>}
        </li>
      ))}
    </ol>
  );
}

interface FrameProps {
  host: ImportHost;
  source: ImportSource;
  step: ImportStep;
  heading: ReactNode;
  /** Beside the heading: W-20's "Firebot is open on this PC", W-22's "Save the list". */
  headExtra?: ReactNode;
  lead?: ReactNode;
  /** W-25's tick before the heading. */
  headIcon?: ReactNode;
  children: ReactNode;
  back?: ReactNode;
  /** Skip (wizard) or Cancel (Studio). */
  leave?: ReactNode;
  primary?: ReactNode;
  /** More buttons before the primary one: W-27's "Do this later". */
  more?: ReactNode;
  /** S-30's words at the start of the foot. */
  footNote?: ReactNode;
  /** A wide table (the check, names, alerts, places): 1,080 pixels in the wizard. */
  table?: boolean;
  /** Wizard: why the main button can't be pressed yet, beside it (UX-114). The Studio shows it in footNote. */
  why?: ReactNode;
  whyId?: string;
}

export function Frame({
  host,
  source,
  step,
  heading,
  headExtra,
  lead,
  headIcon,
  children,
  back,
  leave,
  more,
  primary,
  footNote,
  table,
  why,
  whyId,
}: FrameProps): ReactElement {
  const title = useRef<HTMLHeadingElement>(null);
  // A new step: its heading is read out (the done step puts focus on its own button). The wizard's frame does its own.
  useEffect(() => {
    if (host === "studio" && step !== "done") title.current?.focus();
  }, [host, step]);
  const h1 = (
    <h1 className="grow" id="si-title" tabIndex={-1} ref={title}>
      {heading}
    </h1>
  );
  if (host === "wizard") {
    // The same frame as every setup page (UX-055): one column, the foot under it, one step indicator.
    return (
      <SetupFrame
        view={step}
        title={`Setup · From ${sourceName(source)}`}
        step={null}
        from={{ app: sourceName(source), labels: stepLabels(source), at: stepIndex(source, step) }}
        heading={heading}
        headIcon={headIcon}
        headExtra={headExtra}
        lead={lead}
        table={table}
        left={back}
        more={
          <>
            {leave}
            {more}
          </>
        }
        primary={primary}
        why={why}
        whyId={whyId}
      >
        {children}
      </SetupFrame>
    );
  }
  return (
    <>
      <main className={`content si-content si-step-${step}`} id="content" tabIndex={-1}>
        <nav className="crumbs" aria-label="You are here">
          App › <a href="#import-export">Import and export</a> › <b>From {sourceName(source)}</b>
        </nav>
        <div className="content-head">
          {headIcon}
          <div className="grow">
            <div className="row">
              {h1}
              {headExtra}
            </div>
            {lead && <p>{lead}</p>}
          </div>
        </div>
        <StepRow source={source} at={stepIndex(source, step)} />
        {children}
      </main>
      <div className="foot si-foot">
        {back}
        {footNote}
        <span className="spacer" />
        {why && (
          <span className="small dim si-why" id={whyId}>
            {why}
          </span>
        )}
        {leave}
        {more}
        {primary}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// X-17: a problem, on the row it belongs to.
// ---------------------------------------------------------------------------------------------

function ProblemCard({
  problem,
  onPrimary,
  secondary,
  onDismiss,
}: {
  problem: ImportProblem;
  onPrimary: () => void;
  secondary?: ReactNode;
  onDismiss: () => void;
}): ReactElement {
  const look = problemLook(problem);
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => main.current?.focus(), []);
  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onDismiss();
    }
  };
  return (
    <div className="card col si-problem" role="group" aria-labelledby={`si-problem-${problem.part}`} onKeyDown={keys}>
      <Icon name={problem.code === "nothing" ? "folder" : "alert"} size="xl" className={problem.code === "nothing" ? "dim" : "si-warn"} />
      <h2 id={`si-problem-${problem.part}`}>{look.title}</h2>
      {look.lines.map((line) => {
        const file = problem.fileName;
        return (
          <p className="muted" key={line}>
            {file && line.startsWith(file) ? (
              <>
                <span className="mono small">{file}</span>
                {line.slice(file.length)}
              </>
            ) : (
              line
            )}
          </p>
        );
      })}
      <div className="row">
        {look.primary && <Button ref={main} label={look.primary} variant="primary" onClick={onPrimary} />}
        {secondary}
      </div>
    </div>
  );
}

function FirebotClosedCard({
  quotes,
  points,
  onCsv,
  onLeavePoints,
}: {
  quotes: boolean;
  points: boolean;
  onCsv: () => void;
  onLeavePoints: () => void;
}): ReactElement {
  const look = problemLook({ part: "points", code: "firebot-closed", fileName: null });
  return (
    <div className="card col si-problem" role="group" aria-labelledby="si-closed-title">
      <Icon name="power" size="xl" className="dim" />
      <h2 id="si-closed-title">{look.title}</h2>
      <p className="muted">{look.lines[0]}</p>
      <div className="row muted small" role="status">
        <span className="spin" aria-hidden="true" /> Looking for Firebot every few seconds
      </div>
      <div className="card col si-or">
        <b className="small">Or, without Firebot open</b>
        {quotes && (
          <div className="row">
            <span className="small grow">Quotes from Firebot&apos;s CSV file</span>
            <Button label="Choose the file" size="sm" onClick={onCsv} />
          </div>
        )}
        {points && (
          <div className="row">
            <span className="small grow">Leave viewer points out</span>
            <Button label="Leave them out" size="sm" onClick={onLeavePoints} />
          </div>
        )}
      </div>
      <p className="small dim">Commands, timed messages, counters and alerts come from the Setup file, so they don&apos;t need Firebot open.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// W-25 (and the Studio's "See what came across"): what came in, and what was left behind.
// ---------------------------------------------------------------------------------------------

const LEFT_SHOWN = 12;

export function DoneBody({ record, onSave, saving }: { record: ImportRecordView; onSave: () => void; saving: boolean }): ReactElement {
  const left = record.leftBehind;
  return (
    <div className="grid g2 si-done">
      <div className="card tick-list si-ticks">
        {record.lines.length === 0 && (
          <div>
            <Icon name="min" className="no" />
            <div className="grow">
              <b>Nothing came in</b>
            </div>
          </div>
        )}
        {record.lines.map((line) => (
          <div key={`${line.kind}-${line.title}`}>
            <Icon name="check" className="ok" />
            <div className="grow">
              <b>{line.title}</b>
              <div className="muted small">{line.detail}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="col">
        <h4 aria-level={2}>Left behind</h4>
        <div className="card si-perms">
          {left.length === 0 && <p className="small muted si-none">Nothing: everything came across.</p>}
          {left.slice(0, LEFT_SHOWN).map((item, i) => (
            <div className="perm" key={`${item.name}-${i}`}>
              <Icon name="min" className="dim" />
              <div className="grow">
                <b className={item.mono ? "mono" : undefined}>{item.name}</b>
                <span>{item.why}</span>
              </div>
            </div>
          ))}
          {left.length > LEFT_SHOWN && <p className="small dim si-none">and {left.length - LEFT_SHOWN} more, in the list</p>}
        </div>
        <div className="row">
          <Button label="Save the list" icon="download" size="sm" busy={saving} onClick={onSave} />
          <span className="small dim">A text file of all of it, with the reasons.</span>
        </div>
      </div>
    </div>
  );
}

function useSaveList(): [save: (session?: string) => Promise<void>, saving: boolean] {
  const bridge = useBridge();
  const toaster = useToaster();
  const [saving, setSaving] = useState(false);
  const save = useCallback(
    async (session?: string) => {
      setSaving(true);
      try {
        const saved = await bridge.appPages.saveImportList(session);
        if (saved) toaster.show({ kind: "done", title: `Saved ${saved.name}`, text: `In ${saved.folder}` });
      } catch (err) {
        toaster.show({ kind: "problem", title: "The list was not saved", text: errorText(err) });
      } finally {
        setSaving(false);
      }
    },
    [bridge, toaster],
  );
  return [save, saving];
}

/** The window's height, kept up to date: a tall window shows more of the check before it folds. */
function useWindowHeight(): number {
  const [height, setHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const resized = (): void => setHeight(window.innerHeight);
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, []);
  return height;
}

/** W-20's line beside Your viewer roles: "2 roles ready", or where they come from. `roles`: null while they are counted. */
function RolesReady({ setupOn, chosen, roles }: { setupOn: boolean; chosen: boolean; roles: number | null | undefined }): ReactElement | null {
  if (!setupOn) return <span className="small dim">They come from the Setup file: tick it above.</span>;
  if (!chosen) return <span className="small dim">They come from the Setup file above.</span>;
  if (roles === null || roles === undefined) return null;
  if (roles === 0) return <span className="small dim">No roles of your own in this Setup file.</span>;
  return (
    <span className="small si-ok">
      <Icon name="check" size="sm" /> {roles === 1 ? "1 role ready" : `${roles.toLocaleString("en-GB")} roles ready`}
    </span>
  );
}

/**
 * W-22's list (UX-014), in the page's own scroll: can't come across first, then with a change, each showing its
 * first rows; the names to choose and the rows as they are, one line each. "Show them" opens a group.
 */
function CheckList({
  rows,
  filter,
  opened,
  first,
  kindHead: nameHead,
  theirsHead,
  onOpen,
}: {
  rows: readonly ImportRow[];
  filter: ImportStatus | null;
  opened: ReadonlySet<ImportStatus>;
  first: { cant: number; changed: number };
  kindHead: string;
  theirsHead: string;
  onOpen: (status: ImportStatus) => void;
}): ReactElement {
  const groups = checkGroups(rows, { filter, opened, first });
  const showThem = (status: ImportStatus): ReactElement => (
    <Button label="Show them" size="sm" variant="ghost" aria-label={`Show them: ${CHECK_HEAD[status].toLowerCase()}`} onClick={() => onOpen(status)} />
  );
  return (
    <div className="panel si-list" role="region" aria-label="What comes across">
      <table className="table imp si-check">
        {/* The widths are set here: the first row is a group heading across all three, and the column heads are for screen readers only. */}
        <colgroup>
          <col className="si-c1" />
          <col className="si-c2" />
          <col />
        </colgroup>
        <thead className="sr-only">
          <tr>
            <th>{nameHead}</th>
            <th>{theirsHead}</th>
            <th>Why</th>
          </tr>
        </thead>
        {groups.map((g) => {
          const look = STATUS_LOOK[g.status];
          const mark = (words: string): ReactElement => (
            <span className={`st ${look.cls}`}>
              <Icon name={look.icon} size="sm" /> {words}
            </span>
          );
          const names = (list: readonly ImportRow[]): ReactElement => (
            <span className={list[0]?.kind === "command" ? "mono si-names" : "si-names"}>{foldNames(list)}</span>
          );
          if (g.shown.length === 0)
            return (
              <tbody key={g.status}>
                <tr className="si-fold">
                  <td colSpan={3}>
                    <div className="row">
                      {mark(look.count(g.rows.length))}
                      {g.status === "clash" && <span>on the next page:</span>}
                      {names(g.rows)}
                      <span className="spacer" />
                      {g.status !== "clash" && showThem(g.status)}
                    </div>
                  </td>
                </tr>
              </tbody>
            );
          return (
            <tbody key={g.status}>
              <tr className="si-head">
                <th colSpan={3} scope="colgroup">
                  {mark(CHECK_HEAD[g.status])}{" "}
                  <span className="muted">
                    {g.rows.length}
                    {g.status === "cant" ? " · in the saved list too, so you can make them again by hand" : ""}
                  </span>
                </th>
              </tr>
              {g.shown.map((r) => (
                <tr key={r.key}>
                  <td className={r.kind === "command" ? "mono" : undefined}>{r.name}</td>
                  <td className="small">
                    {r.theirs}
                    {r.detail && <div className="small muted">{r.detail}</div>}
                  </td>
                  <td className="why">{r.why}</td>
                </tr>
              ))}
              {g.folded.length > 0 && (
                <tr className="si-fold">
                  <td colSpan={3}>
                    <div className="row">
                      <span>and {g.folded.length} more:</span>
                      {names(g.folded)}
                      <span className="spacer" />
                      {showThem(g.status)}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
        {groups.length === 0 && (
          <tbody>
            <tr>
              <td className="dim small" colSpan={3}>
                Nothing here with that outcome.
              </td>
            </tr>
          </tbody>
        )}
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The flow: W-20/W-21 to W-25 (or S-30).
// ---------------------------------------------------------------------------------------------

type Leave = "back" | "skip" | "done";

interface Choice {
  choice: ClashChoice;
  newName: string;
}

export function ImportFlow({
  host,
  source,
  connection,
  onLeave,
  onlyQuotes = false,
}: {
  host: ImportHost;
  source: ImportSource;
  connection: ConnectionState | null;
  onLeave: (why: Leave) => void;
  /** S-52's "Bring them from Firebot": only Quotes starts ticked. */
  onlyQuotes?: boolean;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const offline = connection !== "connected";
  const [step, setStep] = useState<ImportStep>("read");
  const detect = useImportDetect(connection, step === "read" && source === "firebot");
  const [saveList, savingList] = useSaveList();

  // W-20's choices.
  const [setupOn, setSetupOn] = useState(!onlyQuotes);
  const [setupFile, setSetupFile] = useState<PickedFile | null>(null);
  const [quotesOn, setQuotesOn] = useState(true);
  const [quotesFrom, setQuotesFrom] = useState<"firebot" | "csv">("firebot");
  const [quotesFile, setQuotesFile] = useState<PickedFile | null>(null);
  const [pointsOn, setPointsOn] = useState(!onlyQuotes);
  // W-20 "Your viewer roles" (decision record 63): from the Setup file, so only with it.
  const [rolesOn, setRolesOn] = useState(!onlyQuotes);
  // W-21's.
  const [v1File, setV1File] = useState<PickedFile | null>(null);
  const [v1Folder, setV1Folder] = useState<ChosenFolder | null>(null);
  const [folderMessage, setFolderMessage] = useState<string | null>(null);
  const [parts, setParts] = useState<V1Parts>({ commands: true, alerts: true, messages: true, places: true });
  // What V1's file holds, read when it is found or chosen, for W-21's descriptions.
  const [v1Peek, setV1Peek] = useState<SettingsImportPreview | null>(null);
  const v1Found = detect?.v1.found ?? false;
  const v1Path = v1File?.path ?? null;
  const folderPath = v1Folder?.found.found ? v1Folder.path : null;
  useEffect(() => {
    if (source !== "v1" || step !== "read" || offline || (!v1Found && !v1Path)) return;
    let live = true;
    bridge
      .request("settingsImport.read", {
        source: "v1",
        file: v1Path,
        folder: folderPath,
        parts: { commands: true, alerts: false, messages: false, places: false },
      })
      .then(
        (p) => live && setV1Peek(p.problems.length === 0 ? p : null),
        () => live && setV1Peek(null),
      );
    return () => {
      live = false;
    };
  }, [bridge, source, step, offline, v1Found, v1Path, folderPath]);
  // W-20's "2 roles ready": the roles in the Setup file chosen, read on their own. Read them waits for it, so its read is the last.
  const setupPath = setupOn && rolesOn ? (setupFile?.path ?? null) : null;
  const [rolesPeek, setRolesPeek] = useState<{ path: string; roles: number } | null>(null);
  const peekingRoles = setupPath !== null && rolesPeek?.path !== setupPath;
  useEffect(() => {
    // Counted once a file: a read after Read them would take its place.
    if (source !== "firebot" || step !== "read" || offline || setupPath === null || !peekingRoles) return;
    let live = true;
    bridge.request("settingsImport.read", { source: "firebot", setupFile: setupPath, quotes: "none", quotesFile: null, points: false, roles: true }).then(
      (p) => live && setRolesPeek({ path: setupPath, roles: p.rows.filter((r) => r.kind === "roles").length }),
      // The Setup file's own problem shows when it is read.
      () => live && setRolesPeek({ path: setupPath, roles: 0 }),
    );
    return () => {
      live = false;
    };
  }, [bridge, source, step, offline, setupPath, peekingRoles]);
  // W-24 from V1: the set's name and the set it is copied from; W-27: the scenes left out, and "Do it later".
  const [setName, setSetName] = useState("Intermission");
  const [setFrom, setSetFrom] = useState("marquee");
  const [setNameBad, setSetNameBad] = useState(false);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [placeLater, setPlaceLater] = useState(false);
  const placesWanted = source === "v1" && step === "places";
  const placesState = usePlaces(placesWanted, connection);

  const [reading, setReading] = useState(false);
  const [problems, setProblems] = useState<ImportProblem[]>([]);
  const [preview, setPreview] = useState<SettingsImportPreview | null>(null);
  const [choices, setChoices] = useState<ReadonlyMap<string, Choice>>(new Map());
  const [alertsOn, setAlertsOn] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [applying, setApplying] = useState(false);
  const [applyProblem, setApplyProblem] = useState<string | null>(null);
  const [record, setRecord] = useState<ImportRecordView | null>(null);
  const [tab, setTab] = useState<ImportKind | "alerts" | null>(null);
  const [filter, setFilter] = useState<ImportStatus | null>(null);
  /** The check's groups opened with "Show them" (UX-014). */
  const [opened, setOpened] = useState<ReadonlySet<ImportStatus>>(new Set());
  const height = useWindowHeight();
  const doneButton = useRef<HTMLButtonElement>(null);
  const [takingOut, setTakingOut] = useState(false);
  /** S-30 from V1: "Take it all out" from the done step itself. */
  const takeOut = async (): Promise<void> => {
    try {
      const done = await bridge.request("settingsImport.undo", {});
      toaster.show({ kind: "done", title: "Taken out again", text: done.message });
      const { last } = await bridge.request("settingsImport.last", {});
      if (last) setRecord(last);
    } catch (err) {
      toaster.show({ kind: "problem", title: "It was not taken out", text: errorText(err) });
    }
  };

  const firebotOpen = detect?.firebotOpen ?? false;
  const own = sourceOwn(source);
  // Not while it is being brought across: leaving would not stop it, and the result would never be shown. In the wizard it
  // says what it does (UX-052): "Skip" was also each name's own choice on W-23.
  const leaveButton =
    host === "wizard" ? (
      <FootButton label="Don't bring settings" short="Don't bring" disabled={applying} onClick={() => onLeave("skip")} />
    ) : (
      <Button label="Cancel" variant="ghost" disabled={applying} onClick={() => onLeave("skip")} />
    );

  const pick = async (kind: FilePickKind): Promise<PickedFile | null> => {
    try {
      const [file] = await bridge.files.pick(kind);
      return file ?? null;
    } catch (err) {
      toaster.show({ kind: "problem", title: "The file dialog could not be opened", text: errorText(err) });
      return null;
    }
  };
  const dropOn = (accept: (file: PickedFile) => void) => ({
    onDragOver: (event: DragEvent) => event.preventDefault(),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      void bridge.files.dropped([...event.dataTransfer.files]).then(([file]) => file && accept(file));
    },
  });
  const clearProblem = (part: ImportProblem["part"]): void => setProblems((now) => now.filter((p) => p.part !== part));

  const chooseSetup = async (): Promise<void> => {
    const file = await pick("firebot-setup");
    if (file) {
      setSetupFile(file);
      setSetupOn(true);
      clearProblem("setup");
    }
  };
  const chooseQuotes = async (): Promise<void> => {
    const file = await pick("firebot-quotes");
    if (file) {
      setQuotesFile(file);
      setQuotesFrom("csv");
      setQuotesOn(true);
      clearProblem("quotes");
    }
  };
  const chooseV1 = async (): Promise<void> => {
    const file = await pick("v1-config");
    if (file) {
      setV1File(file);
      clearProblem("v1");
    }
  };
  /** W-21 "Choose V1's folder": a folder with V1's videos turns W-21 into the found screen; one without says so, and nothing else changes. */
  const chooseFolder = async (): Promise<void> => {
    const folder = await pick("v1-folder");
    if (!folder) return;
    setFolderMessage(null);
    try {
      const found = await bridge.request("settingsImport.findV1", { folder: folder.path });
      if (found.found) setV1Folder({ path: folder.path, found });
      else setFolderMessage(found.message ?? "No V1 videos in that folder. Choose the one with start.bat in it.");
    } catch (err) {
      setFolderMessage(errorText(err));
    }
  };

  // ---- Read them ----
  const firebotClosedInTheWay = source === "firebot" && detect !== null && !firebotOpen && ((quotesOn && quotesFrom === "firebot") || pointsOn);
  const v1Missing = source === "v1" && !v1File && detect !== null && !detect.v1.found;
  const canRead =
    !offline &&
    problems.every((p) => p.code === "firebot-closed") &&
    !firebotClosedInTheWay &&
    (source === "firebot"
      ? (setupOn && setupFile !== null) || (quotesOn && (quotesFrom === "firebot" || quotesFile !== null)) || pointsOn
      : !v1Missing && Object.values(parts).some(Boolean)) &&
    !(source === "firebot" && setupOn && !setupFile) &&
    !(source === "firebot" && quotesOn && quotesFrom === "csv" && !quotesFile);
  /** Beside a Read them that can't be pressed: what it is waiting for (UX-114). */
  const readWhy: string | null =
    canRead || reading
      ? null
      : offline
        ? "Waiting for ShowSteward's background service."
        : problems.some((p) => p.code !== "firebot-closed")
          ? "Sort out the problem above first."
          : firebotClosedInTheWay
            ? "Open Firebot, or choose what to do about quotes and viewer points."
            : source === "firebot" && setupOn && !setupFile
              ? "Choose your Setup file first, or untick it."
              : source === "firebot" && quotesOn && quotesFrom === "csv" && !quotesFile
                ? "Choose the quotes file first, or untick quotes."
                : v1Missing
                  ? "Choose V1's file first."
                  : "Tick something to read.";
  const readWhyId = `${ids}-read-why`;
  const readButton = (
    <Button
      label="Read them"
      variant="primary"
      busy={reading}
      disabled={!canRead || (source === "firebot" && peekingRoles)}
      aria-describedby={readWhy ? readWhyId : undefined}
      onClick={() => void read()}
    />
  );

  const read = async (): Promise<void> => {
    setReading(true);
    setProblems([]);
    try {
      const got = await bridge.request(
        "settingsImport.read",
        source === "firebot"
          ? {
              source,
              setupFile: setupOn ? (setupFile?.path ?? null) : null,
              quotes: quotesOn ? quotesFrom : "none",
              quotesFile: quotesOn && quotesFrom === "csv" ? (quotesFile?.path ?? null) : null,
              points: pointsOn,
              roles: setupOn && rolesOn,
            }
          : { source, file: v1File?.path ?? null, folder: folderPath, parts },
      );
      const found = [...got.problems];
      if (found.length === 0 && got.empty) found.push({ part: source === "v1" ? "v1" : "setup", code: "nothing", fileName: null });
      if (found.length > 0) {
        setProblems(found);
        return;
      }
      across.current = false;
      setPreview(got);
      setChoices(new Map(got.clashes.map((c) => [c.key, { choice: c.start, newName: c.newName }])));
      setAlertsOn(new Map(got.alerts.map((a) => [a.key, a.enabled])));
      setSetName(got.v1?.set?.name ?? "Intermission");
      setSetFrom(got.v1?.set?.from ?? "marquee");
      setUnticked(new Set());
      setPlaceLater(false);
      setTab(null);
      setFilter(null);
      setOpened(new Set());
      setStep("check");
    } catch (err) {
      toaster.show({ kind: "problem", title: "The settings could not be read", text: errorText(err) });
    } finally {
      setReading(false);
    }
  };

  // ---- Bring it all across ----
  /** Brought across: known at once, where `step` waits for the next drawing. */
  const across = useRef(false);
  /**
   * True once it is brought across, or why it was not. From V1, `places` are the scenes ticked at W-27;
   * null leaves them for later (S-25's "Place them"), as does leaving before W-27.
   */
  const apply = async (places: { read: string; scenes: string[] } | null = null): Promise<true | string> => {
    if (!preview) return true;
    setApplying(true);
    setApplyProblem(null);
    try {
      const done = await bridge.request("settingsImport.apply", {
        session: preview.session,
        choices: preview.clashes.map((c) => {
          const chosen = choices.get(c.key) ?? { choice: c.start, newName: c.newName };
          return { key: c.key, choice: chosen.choice, ...(chosen.choice === "keep-both" && c.newName ? { newName: chosen.newName } : {}) };
        }),
        alerts: preview.alerts.filter((a) => a.targets.length > 0).map((a) => ({ key: a.key, enabled: alertsOn.get(a.key) ?? a.enabled })),
        from: host,
        ...(source === "v1" ? { v1: { setName: setName.trim() || "Intermission", setFrom, places } } : {}),
      });
      across.current = true;
      setRecord(done);
      setStep("done");
      return true;
    } catch (err) {
      const why = errorText(err);
      setApplyProblem(why);
      return why;
    } finally {
      setApplying(false);
    }
  };
  // Choices made by hand are asked about before they are left; what was only read can be read again.
  useLeaveGuard({
    name: () => `the import from ${sourceName(source)}`,
    dirty: () =>
      step !== "read" &&
      !across.current &&
      preview !== null &&
      (choicesMade(preview, choices, alertsOn) ||
        (source === "v1" && (setName !== (preview.v1?.set?.name ?? "Intermission") || setFrom !== (preview.v1?.set?.from ?? "marquee")))),
    about: () => "Nothing has been brought across yet. Save brings it all across with the choices you made. Leave without saving, and they are lost.",
    save: () => apply(null),
  });

  useEffect(() => {
    if (step === "done") doneButton.current?.focus();
  }, [step]);

  // ---- Which steps there are ----
  const hasNames = (preview?.clashes.length ?? 0) > 0;
  const hasAlerts = (preview?.alerts.length ?? 0) > 0;
  const hasPlaces = source === "v1" && (preview?.v1?.places ?? false);
  const afterAlerts: ImportStep | "apply" = hasPlaces ? "places" : "apply";
  const afterNames: ImportStep | "apply" = hasAlerts ? "alerts" : afterAlerts;
  const afterCheck: ImportStep | "apply" = hasNames ? "names" : afterNames;
  const beforePlaces: ImportStep = hasAlerts ? "alerts" : hasNames ? "names" : "check";
  const go = (next: ImportStep | "apply"): void => {
    if (next === "apply") void apply(null);
    else setStep(next);
  };
  const bringLabel = "Bring it all across";
  const backButton = (onClick: () => void): ReactElement => <Button label="Back" icon="left" variant="ghost" disabled={applying} onClick={onClick} />;
  const applyBanner = applyProblem && <Banner tone="bad" title="It was not brought across" text={applyProblem} asWritten />;

  // ===================== W-20: what to read from Firebot =====================
  if (step === "read" && source === "firebot") {
    const setupProblem = problems.find((p) => p.part === "setup");
    const quotesProblem = problems.find((p) => p.part === "quotes" && p.code !== "firebot-closed");
    const closedAfterRead = problems.some((p) => p.code === "firebot-closed");
    return (
      <Frame
        host={host}
        source={source}
        step="read"
        heading="What should come across from Firebot?"
        headExtra={
          detect && (
            <span className={firebotOpen ? "chip good" : "chip"} role="status">
              <Icon name={firebotOpen ? "check" : "power"} size="sm" /> {firebotOpen ? "Firebot is open on this PC" : "Firebot isn't open"}
            </span>
          )
        }
        back={backButton(() => onLeave("back"))}
        leave={leaveButton}
        primary={readButton}
        why={readWhy}
        whyId={readWhyId}
      >
        <div className="card si-rows">
          {setupProblem ? (
            <ProblemCard
              problem={setupProblem}
              onPrimary={() => void chooseSetup()}
              onDismiss={() => clearProblem("setup")}
              secondary={
                setupProblem.code === "nothing" ? (
                  <Button label={host === "wizard" ? "Carry on with setup" : "Close"} variant="ghost" onClick={() => onLeave("skip")} />
                ) : (
                  <Button
                    label="Leave this part out"
                    variant="ghost"
                    onClick={() => {
                      setSetupOn(false);
                      clearProblem("setup");
                    }}
                  />
                )
              }
            />
          ) : (
            <div className="readrow">
              <input
                type="checkbox"
                className="box"
                id={`${ids}-setup`}
                checked={setupOn}
                onChange={(e) => setSetupOn(e.currentTarget.checked)}
                aria-describedby={`${ids}-setup-d`}
              />
              <div>
                <label htmlFor={`${ids}-setup`}>
                  <b>Commands, timed messages, counters, viewer point settings and alerts</b>
                </label>
                <span className="muted" id={`${ids}-setup-d`}>
                  From a Firebot Setup file. To make one in Firebot: File › Firebot Setups › Create Firebot Setup, tick everything you want, and save it.
                </span>
              </div>
              <div className="si-drop" {...dropOn((f) => (setSetupFile(f), setSetupOn(true), clearProblem("setup")))}>
                <Icon name="folder" className="dim" />
                <div className="grow">
                  {setupFile ? (
                    <>
                      <b className="small">{setupFile.name}</b>
                      {madeText(setupFile) && <span className="dim small">{madeText(setupFile)}</span>}
                    </>
                  ) : (
                    <span className="dim small">Choose or drop your .firebotsetup file</span>
                  )}
                </div>
                <Button label={setupFile ? "Change" : "Choose file…"} variant={setupFile ? "ghost" : "default"} size="sm" onClick={() => void chooseSetup()} />
              </div>
            </div>
          )}
          {firebotClosedInTheWay || closedAfterRead ? (
            <FirebotClosedCard
              quotes={quotesOn && quotesFrom === "firebot"}
              points={pointsOn}
              onCsv={() => void chooseQuotes()}
              onLeavePoints={() => {
                setPointsOn(false);
                clearProblem("points");
              }}
            />
          ) : (
            <>
              {quotesProblem ? (
                <ProblemCard
                  problem={quotesProblem}
                  onPrimary={() => void chooseQuotes()}
                  onDismiss={() => clearProblem("quotes")}
                  secondary={
                    <Button
                      label="Leave this part out"
                      variant="ghost"
                      onClick={() => {
                        setQuotesOn(false);
                        clearProblem("quotes");
                      }}
                    />
                  }
                />
              ) : (
                <div className="readrow">
                  <input type="checkbox" className="box" id={`${ids}-quotes`} checked={quotesOn} onChange={(e) => setQuotesOn(e.currentTarget.checked)} />
                  <div>
                    <label htmlFor={`${ids}-quotes`}>
                      <b>Quotes</b>
                    </label>
                    <span className="muted">Read straight from Firebot while it is open, or from the CSV file Firebot saves from its Quotes page.</span>
                  </div>
                  <div className="col si-quotes">
                    <Segmented
                      label="Where quotes come from"
                      options={[{ label: "From Firebot" }, { label: "From a CSV file" }]}
                      value={quotesFrom === "firebot" ? 0 : 1}
                      onChange={(i) => setQuotesFrom(i === 0 ? "firebot" : "csv")}
                    />
                    {quotesFrom === "csv" ? (
                      <div className="si-drop" {...dropOn((f) => (setQuotesFile(f), clearProblem("quotes")))}>
                        <Icon name="folder" className="dim" />
                        <div className="grow">
                          {quotesFile ? <b className="small">{quotesFile.name}</b> : <span className="dim small">Firebot&apos;s quotes .csv file</span>}
                        </div>
                        <Button
                          label={quotesFile ? "Change" : "Choose file…"}
                          variant={quotesFile ? "ghost" : "default"}
                          size="sm"
                          onClick={() => void chooseQuotes()}
                        />
                      </div>
                    ) : (
                      firebotOpen && (
                        <span className="small si-ok">
                          <Icon name="check" size="sm" /> Ready to read from Firebot
                        </span>
                      )
                    )}
                  </div>
                </div>
              )}
              <div className="readrow">
                <input type="checkbox" className="box" id={`${ids}-points`} checked={pointsOn} onChange={(e) => setPointsOn(e.currentTarget.checked)} />
                <div>
                  <label htmlFor={`${ids}-points`}>
                    <b>Viewer points</b>
                  </label>
                  <span className="muted">Each viewer&apos;s balance, read from Firebot while it is open. Firebot has no file for these.</span>
                </div>
                <div className="col si-quotes">
                  {firebotOpen && (
                    <span className="small si-ok">
                      <Icon name="check" size="sm" /> Ready to read from Firebot
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
          <div className="readrow">
            <input
              type="checkbox"
              className="box"
              id={`${ids}-roles`}
              checked={rolesOn}
              onChange={(e) => setRolesOn(e.currentTarget.checked)}
              aria-describedby={`${ids}-roles-d`}
            />
            <div>
              <label htmlFor={`${ids}-roles`}>
                <b>Your viewer roles</b>
              </label>
              <span className="muted" id={`${ids}-roles-d`}>
                The roles you made in Firebot, such as Regulars. They become your roles in Viewers.
              </span>
            </div>
            <div className="col si-quotes">
              {rolesOn && <RolesReady setupOn={setupOn} chosen={setupFile !== null} roles={peekingRoles ? null : rolesPeek?.roles} />}
            </div>
          </div>
        </div>
        <Banner
          tone="neutral"
          icon="lock"
          title="Only these are read"
          text="Firebot's own folders, your Twitch sign-in and any tokens or keys are never read. Firebot itself is not changed, and you can keep using it. What comes across is stored locally on this computer, and we have no access to it."
        />
      </Frame>
    );
  }

  // ===================== W-21: Intermission V1 =====================
  if (step === "read") {
    const problem = problems[0];
    return (
      <Frame
        host={host}
        source={source}
        step="read"
        heading="Your Intermission V1 set-up"
        back={backButton(() => onLeave("back"))}
        leave={leaveButton}
        primary={readButton}
        why={readWhy}
        whyId={readWhyId}
      >
        {problem ? (
          <ProblemCard
            problem={problem}
            onPrimary={() => void chooseV1()}
            onDismiss={() => setProblems([])}
            secondary={<Button label={host === "wizard" ? "Carry on with setup" : "Close"} variant="ghost" onClick={() => onLeave("skip")} />}
          />
        ) : (
          <V1ReadBody
            host={host}
            detect={detect}
            file={v1File}
            folder={v1Folder}
            folderMessage={folderMessage}
            parts={parts}
            onParts={setParts}
            peek={v1Peek}
            onChooseFile={() => void chooseV1()}
            onChooseFolder={() => void chooseFolder()}
          />
        )}
      </Frame>
    );
  }

  if (!preview) return <></>;

  // ===================== W-22: the check =====================
  if (step === "check") {
    const v1 = source === "v1" ? (preview.v1 ?? null) : null;
    // From V1 the alerts are a tab of their own here, in one row (W-22-v1); W-24 goes into each.
    const tabs: { kind: ImportKind | "alerts"; label: string }[] = [
      ...checkTabs(preview.rows),
      ...(v1 && preview.alerts.length > 0 ? [{ kind: "alerts" as const, label: `Alerts ${v1AlertsRow(preview.alerts).count}` }] : []),
    ];
    const shownKind = tab ?? tabs[0]?.kind ?? "command";
    const ofKind = shownKind === "alerts" ? [] : preview.rows.filter((r) => r.kind === shownKind);
    const rows = ofKind.filter((r) => filter === null || r.status === filter);
    // The counts are the shown tab's, and filter it (W-22).
    const counts = Object.fromEntries(CHECK_ORDER.map((st) => [st, ofKind.filter((r) => r.status === st).length])) as Record<ImportStatus, number>;
    const widened = widenedText(preview.widened, source);
    return (
      <Frame
        host={host}
        source={source}
        step="check"
        table
        heading="Here is what comes across"
        headExtra={<Button label="Save the list" icon="download" size="sm" busy={savingList} onClick={() => void saveList(preview.session)} />}
        back={backButton(() => setStep("read"))}
        leave={leaveButton}
        primary={
          <Button
            label={afterCheck === "apply" ? bringLabel : "Continue"}
            variant="primary"
            busy={applying}
            disabled={offline}
            onClick={() => go(afterCheck)}
          />
        }
      >
        {v1 && <V1Cards v1={v1} />}
        <div className="row wrap si-check-bar">
          {tabs.length > 0 && (
            <Segmented
              label="What to show"
              options={tabs.map((t) => ({ label: t.label }))}
              value={Math.max(
                0,
                tabs.findIndex((t) => t.kind === shownKind),
              )}
              onChange={(i) => {
                setTab(tabs[i]?.kind ?? null);
                setFilter(null);
                setOpened(new Set());
              }}
            />
          )}
          <span className="spacer" />
          {/* The counts filter the list, so they look like the buttons they are, in the list's order (UX-014). */}
          <div className="row wrap si-counts" role="group" aria-label="Show only">
            {CHECK_ORDER.filter((st) => counts[st] > 0).map((st) => (
              <button
                key={st}
                type="button"
                className={`${buttonClass({ size: "sm" })} si-count ${STATUS_LOOK[st].cls}${filter === st ? " on" : ""}`}
                aria-pressed={filter === st}
                onClick={() => setFilter(filter === st ? null : st)}
              >
                <Icon name={STATUS_LOOK[st].icon} size="sm" /> {STATUS_LOOK[st].count(counts[st])}
              </button>
            ))}
          </div>
        </div>
        {shownKind === "alerts" ? (
          <V1AlertsSummary alerts={preview.alerts} setName={v1?.set?.name ?? null} />
        ) : v1 && shownKind === "command" ? (
          <V1CommandsTable rows={rows} filtered={filter !== null} who={v1.who || null} />
        ) : (
          <CheckList
            rows={ofKind}
            filter={filter}
            opened={opened}
            first={checkFirst(height)}
            kindHead={kindHead(shownKind)}
            theirsHead={`In ${source === "v1" ? "V1" : sourceName(source)}`}
            onOpen={(st) => setOpened((now) => new Set(now).add(st))}
          />
        )}
        {widened && <p className="small muted">{widened}</p>}
        {applyBanner}
      </Frame>
    );
  }

  // ===================== W-23 / S-30: names to choose =====================
  if (step === "names") {
    const takenOf = (kind: ImportKind): ReadonlySet<string> =>
      new Set(
        kind === "command" ? preview.taken.command : kind === "counter" ? preview.taken.counter : kind === "timed" ? preview.taken.timed : preview.taken.points,
      );
    const problemOf = (clash: ImportClash): string | null => {
      const chosen = choices.get(clash.key);
      if (!chosen || chosen.choice !== "keep-both" || !clash.newName) return null;
      const norm = (n: string): string => (clash.kind === "command" ? n.trim().replace(/^!/, "").toLowerCase() : n.trim().toLowerCase());
      const others = preview.clashes
        .filter((c) => c.kind === clash.kind && c.key !== clash.key && choices.get(c.key)?.choice === "keep-both")
        .map((c) => norm(choices.get(c.key)?.newName ?? ""));
      return newNameProblem(clash, chosen.newName, takenOf(clash.kind), others);
    };
    const anyProblem = preview.clashes.some((c) => problemOf(c) !== null);
    const setChoice = (key: string, change: Partial<Choice>): void =>
      setChoices((now) => {
        const next = new Map(now);
        const was = next.get(key);
        if (was) next.set(key, { ...was, ...change });
        return next;
      });
    const setAll = (choice: ClashChoice): void =>
      setChoices((now) => {
        const next = new Map(now);
        for (const c of preview.clashes) {
          const was = next.get(c.key);
          if (!was) continue;
          if (choice === "keep-both" && !c.canKeepBoth) continue;
          // A built-in command is switched off only when chosen on its own row.
          if (choice === "theirs" && (!c.canTakeTheirs || c.builtIn)) continue;
          next.set(c.key, { ...was, choice });
        }
        return next;
      });
    const anyBuiltIn = preview.clashes.some((c) => c.builtIn);
    // The kind under each name, only where the names are of more than one kind.
    const mixed = new Set(preview.clashes.map((c) => c.kind)).size > 1;
    return (
      <Frame
        host={host}
        source={source}
        step="names"
        table
        heading={namesHeading(preview.clashes.length)}
        lead={namesLead(preview.clashes, source)}
        back={backButton(() => setStep("check"))}
        leave={leaveButton}
        primary={
          <Button
            label={afterNames === "apply" ? bringLabel : afterNames === "alerts" ? "Continue to alerts" : "Continue"}
            variant="primary"
            busy={applying}
            disabled={anyProblem || offline}
            onClick={() => go(afterNames)}
          />
        }
      >
        {/* In both the wizard and the Studio (UX-051). */}
        {preview.clashes.length > 1 && (
          <div className="row wrap si-all" role="group" aria-label="For all of them">
            <span className="small muted">For all of them:</span>
            <Button label="Keep both" size="sm" onClick={() => setAll("keep-both")} />
            <Button label="Replace mine" size="sm" onClick={() => setAll("theirs")} />
            <Button label={`Leave ${own} out`} asWritten size="sm" onClick={() => setAll("skip")} />
            {anyBuiltIn && (
              <>
                <span className="spacer" />
                <span className="small dim">&quot;Replace mine&quot; doesn&apos;t change ShowSteward&apos;s built-in commands.</span>
              </>
            )}
          </div>
        )}
        <div className="panel si-names-list">
          {preview.clashes.map((clash) => {
            const chosen = choices.get(clash.key) ?? { choice: clash.start, newName: clash.newName };
            const options: { choice: ClashChoice; label: string }[] = [
              ...(clash.canKeepBoth ? [{ choice: "keep-both" as const, label: "Keep both" }] : []),
              ...(clash.canTakeTheirs ? [{ choice: "theirs" as const, label: theirsLabel(clash, source) }] : []),
              { choice: "skip", label: "Leave it out" },
            ];
            const problem = problemOf(clash);
            const nameId = `${ids}-name-${clash.key}`;
            let under: ReactNode = null;
            if (chosen.choice === "keep-both" && clash.newName) {
              under = (
                <div className="col si-newname">
                  <div className="row">
                    <label className="small muted" htmlFor={nameId}>
                      {own} becomes
                    </label>
                    <input
                      id={nameId}
                      className={clash.kind === "command" ? "input mono" : "input"}
                      value={chosen.newName}
                      maxLength={clash.kind === "command" ? 51 : 60}
                      aria-invalid={problem ? "true" : undefined}
                      aria-describedby={problem ? `${nameId}-p` : undefined}
                      onChange={(e) => setChoice(clash.key, { newName: e.currentTarget.value })}
                    />
                  </div>
                  {problem && (
                    <span className="small si-bad" id={`${nameId}-p`} role="alert">
                      {problem}
                    </span>
                  )}
                </div>
              );
            } else if (chosen.choice === "keep-both" && clash.kind === "quotes") {
              under = <span className="small dim">{own} are numbered after yours.</span>;
            } else if (chosen.choice === "skip" && clash.builtIn && clash.start === "skip") {
              under = <span className="small dim">They do the same thing, so ShowSteward&apos;s is kept.</span>;
            } else if (chosen.choice === "theirs" && clash.replaceNote) {
              under = <span className="small dim">{clash.replaceNote}</span>;
            }
            return (
              // One compact row (UX-051): the name, the two sides, and the choice beside them.
              <div className="clash" key={clash.key}>
                <div className="si-clash-name">
                  <b className={clash.kind === "command" ? "mono" : undefined}>{clash.name}</b>
                  {mixed && <span className="small dim">{KIND_WORD[clash.kind]}</span>}
                </div>
                <div className="side">
                  <b>{clash.builtIn ? "ShowSteward's built-in" : "Yours"}</b>
                  {clash.mine}
                </div>
                <div className="side">
                  <b>{own}</b>
                  {clash.theirs}
                </div>
                <div className="col si-choose">
                  <Segmented
                    label={`${clash.name}: which to keep`}
                    options={options.map((o) => ({ label: o.label }))}
                    value={Math.max(
                      0,
                      options.findIndex((o) => o.choice === chosen.choice),
                    )}
                    onChange={(i) => setChoice(clash.key, { choice: options[i]?.choice ?? "skip" })}
                  />
                  {under}
                </div>
              </div>
            );
          })}
        </div>
        {anyBuiltIn && (
          <p className="small dim">&quot;Use {own}&quot; switches ShowSteward&apos;s built-in command off. You can switch it back on in Studio › Commands.</p>
        )}
        {host === "studio" && (
          <p className="small dim">A backup of your set-up is taken before anything comes in, so you can go back from General › Automatic backups.</p>
        )}
        {applyBanner}
      </Frame>
    );
  }

  // ===================== W-24: alerts =====================
  if (step === "alerts" && source === "v1") {
    return (
      <Frame
        host={host}
        source={source}
        step="alerts"
        table
        heading={`Your alerts, in a set called ${setName.trim() || "Intermission"}`}
        lead="V1 played the same show for every alert. Here each one gets the closest of ShowSteward's own animations and sounds, in an alert set of your own."
        back={backButton(() => setStep(hasNames ? "names" : "check"))}
        leave={leaveButton}
        primary={
          <Button
            label={afterAlerts === "apply" ? bringLabel : "Continue"}
            variant="primary"
            busy={applying}
            disabled={offline || setNameBad}
            onClick={() => go(afterAlerts)}
          />
        }
      >
        <V1AlertsBody
          connection={connection}
          alerts={preview.alerts}
          alertsOn={alertsOn}
          onAlert={(key, on) => setAlertsOn((now) => new Map(now).set(key, on))}
          setName={setName}
          onSetName={setSetName}
          setFrom={setFrom}
          onSetFrom={setSetFrom}
          onProblem={setSetNameBad}
        />
        {applyBanner}
      </Frame>
    );
  }
  if (step === "alerts") {
    return (
      <Frame
        host={host}
        source={source}
        step="alerts"
        table
        heading="Your alerts, in ShowSteward"
        lead={
          host === "wizard"
            ? `Each alert you had on in ${sourceName(source)} is switched on here, with your words. They play ShowSteward's animations and sounds, from the theme you choose later in setup.`
            : `Each alert you had on in ${sourceName(source)} is switched on here, with your words. They play ShowSteward's own animations and sounds.`
        }
        back={backButton(() => setStep(hasNames ? "names" : "check"))}
        leave={leaveButton}
        primary={<Button label={bringLabel} variant="primary" busy={applying} disabled={offline} onClick={() => void apply()} />}
      >
        <div className="panel">
          <table className="table imp">
            <thead>
              <tr>
                <th>In {sourceName(source)}</th>
                <th>
                  <span className="sr-only">becomes</span>
                </th>
                <th>In ShowSteward</th>
                <th>On</th>
                <th>Words</th>
              </tr>
            </thead>
            <tbody>
              {preview.alerts.map((a) => {
                const labels = alertLabels(a.targets);
                const on = alertsOn.get(a.key) ?? a.enabled;
                if (labels.length === 0)
                  return (
                    <tr key={a.key}>
                      <td className="dim">{a.theirs}</td>
                      <td>
                        <Icon name="right" size="sm" className="dim" />
                      </td>
                      <td>
                        <span className="st no">
                          <Icon name="min" size="sm" /> No matching alert
                        </span>
                      </td>
                      <td />
                      <td className="why">{a.note}</td>
                    </tr>
                  );
                return (
                  <tr key={a.key}>
                    <td>{a.theirs}</td>
                    <td>
                      <Icon name="right" size="sm" className="dim" />
                    </td>
                    <td>
                      {labels.map((l, i) => (
                        <span key={l}>
                          {i > 0 && (i === labels.length - 1 ? " and " : ", ")}
                          <b>{l}</b>
                        </span>
                      ))}
                    </td>
                    <td>
                      <input
                        className="switch"
                        type="checkbox"
                        role="switch"
                        aria-label={`${labels.join(" and ")} on`}
                        checked={on}
                        onChange={(e) => {
                          const value = e.currentTarget.checked;
                          setAlertsOn((now) => new Map(now).set(a.key, value));
                        }}
                      />
                    </td>
                    <td className="small">
                      {!on && !a.enabled ? (
                        <span className="dim">Off in {sourceName(source)}, so off here</span>
                      ) : a.words ? (
                        <>
                          <span className="mono">{a.words}</span>
                          {a.note && <span className="dim"> · {a.note}</span>}
                        </>
                      ) : (
                        <span className="dim">{a.note || "ShowSteward's own words"}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="small dim">The alerts you leave out here keep ShowSteward&apos;s own settings. All of them can be changed in Studio › Alerts.</p>
        {applyBanner}
      </Frame>
    );
  }

  // ===================== W-27 / S-49: where V1's pages were =====================
  if (step === "places") {
    const { places } = placesState;
    // Before the first answer, what OBS's connection says; after it, what the read found.
    const connected = places ? places.connected : placesState.obsConnected;
    const readOk = places !== null && places.connected && !places.problem && !placesState.failed;
    const back = backButton(() => setStep(beforePlaces));
    const chip = (
      <span className={connected ? "chip good" : "chip warn"} role="status">
        {connected ? <Icon name="check" size="sm" /> : <span className="dot warn" aria-hidden="true" />}{" "}
        {connected ? "OBS is connected" : "OBS isn't connected"}
      </span>
    );
    const bring = (withPlaces: boolean): void => {
      void apply(withPlaces && readOk && places ? { read: places.read, scenes: tickedScenes(places, unticked) } : null);
    };
    if (!connected)
      return (
        <Frame
          host={host}
          source={source}
          step="places"
          table
          heading="Where V1's pages were"
          headExtra={chip}
          lead="To put ShowSteward's widgets where V1's pages were, ShowSteward needs to look at your scenes in OBS. Everything else comes across either way."
          back={back}
          leave={host === "studio" ? leaveButton : undefined}
          primary={<Button label={bringLabel} variant="primary" busy={applying} disabled={offline} onClick={() => bring(false)} />}
        >
          <ConnectObsChoice host={host} connection={connection} later={placeLater} onLater={setPlaceLater} alone={false} />
          {applyBanner}
        </Frame>
      );
    return (
      <Frame
        host={host}
        source={source}
        step="places"
        table
        heading="Where V1's pages were"
        headExtra={chip}
        lead={places ? v1PlacesLead(places, placesState.inDefault) : undefined}
        back={back}
        leave={host === "studio" ? leaveButton : undefined}
        more={<Button label="Do this later" variant="ghost" disabled={applying || offline} onClick={() => bring(false)} />}
        primary={<Button label={bringLabel} variant="primary" busy={applying} disabled={offline || placesState.reading} onClick={() => bring(true)} />}
      >
        <PlacesBody
          host={host}
          state={placesState}
          unticked={unticked}
          onTick={(key, on) =>
            setUnticked((now) => {
              const next = new Set(now);
              if (on) next.delete(key);
              else next.add(key);
              return next;
            })
          }
        />
        {applyBanner}
      </Frame>
    );
  }

  // ===================== W-25: done =====================
  if (!record) return <></>;
  if (source === "v1" && record.v1)
    return (
      <Frame
        host={host}
        source={source}
        step="done"
        table
        headIcon={host === "wizard" ? <Icon name="check" size="xl" className="si-ok" /> : undefined}
        heading="Your Intermission V1 set-up is in"
        lead={host === "studio" && record.backup ? "A backup was taken first: General › Automatic backups." : undefined}
        footNote={host === "studio" ? <span className="small dim">Import and export › See what came across opens this page again.</span> : undefined}
        primary={
          host === "wizard" ? (
            <button ref={doneButton} type="button" className={buttonClass({ variant: "primary", size: "lg" })} onClick={() => onLeave("done")}>
              Carry on with setup <Icon name="right" size="sm" />
            </button>
          ) : (
            <Button ref={doneButton} label="Done" variant="primary" onClick={() => onLeave("done")} />
          )
        }
      >
        {host === "studio" && <LiveBanner connection={connection} />}
        <V1DoneBody
          host={host}
          record={record}
          onRecord={setRecord}
          saving={savingList}
          onSave={() => void saveList()}
          onTakeOut={host === "studio" ? () => setTakingOut(true) : undefined}
        />
        {host === "wizard" && (
          <p className="small dim">
            Changed your mind? Studio › Import and export › See what came across can take it all out again: the commands, timed messages, set, theme, layouts
            and copied videos. V1&apos;s sources are shown again if they were hidden here.
          </p>
        )}
        {takingOut && (
          <TakeOutDialog
            source={sourceName(source)}
            backup={record.backup}
            onDone={(yes) => {
              setTakingOut(false);
              if (yes) void takeOut();
            }}
          />
        )}
      </Frame>
    );
  return (
    <Frame
      host={host}
      source={source}
      step="done"
      headIcon={<Icon name="check" size="xl" className="si-ok" />}
      heading={`Your ${sourceName(source)} settings are in`}
      primary={
        host === "wizard" ? (
          <button ref={doneButton} type="button" className={buttonClass({ variant: "primary", size: "lg" })} onClick={() => onLeave("done")}>
            Carry on with setup <Icon name="right" size="sm" />
          </button>
        ) : (
          <Button ref={doneButton} label="Done" variant="primary" onClick={() => onLeave("done")} />
        )
      }
    >
      <DoneBody record={record} saving={savingList} onSave={() => void saveList()} />
      <p className="small dim">
        {record.backup
          ? "A backup was taken first: General › Automatic backups."
          : "Changed your mind? Studio › Import and export › See what came across can take it all out again."}
      </p>
    </Frame>
  );
}

// ---------------------------------------------------------------------------------------------
// W-19: "Coming from another app?"
// ---------------------------------------------------------------------------------------------

/** "backup": W-28, a ShowSteward backup (decision 67). */
type FromChoice = ImportSource | "fresh" | "backup";

export function FromAppStep({
  connection,
  found,
  onBack,
  onContinue,
}: {
  connection: ConnectionState | null;
  /** Where a ShowSteward backup was found in the usual places ("OneDrive"), for the backup card's chip; null when none was. */
  found: string | null;
  onBack: () => void;
  onContinue: (choice: FromChoice) => void;
}): ReactElement {
  const detect = useImportDetect(connection, true);
  const [choice, setChoice] = useState<FromChoice>("fresh");
  const card = (value: FromChoice, logo: ReactNode, name: string, text: string, chip: string | null): ReactElement => (
    <button type="button" className={choice === value ? "card pick on col" : "card pick col"} aria-pressed={choice === value} onClick={() => setChoice(value)}>
      <span className="row">
        {logo}
        <span className="grow" />
        {chip && (
          <span className="chip good">
            <Icon name="check" size="sm" /> {chip}
          </span>
        )}
      </span>
      <b className="si-from-name">{name}</b>
      <span className="small muted">{text}</span>
    </button>
  );
  return (
    <SetupFrame
      step={null}
      heading="Coming from another app or another PC?"
      lead="ShowSteward can bring your commands, timed messages, counters, quotes, viewer points and alerts across, so you don't have to type them in again. You see everything before it comes in, and nothing in the other app is changed."
      onBack={onBack}
      primary={<Button label="Continue" variant="primary" onClick={() => onContinue(choice)} />}
    >
      <div className="from rb-from-four" role="group" aria-label="Which app">
        {card(
          "firebot",
          <span className="logo si-logo-firebot" aria-hidden="true">
            F
          </span>,
          "Firebot",
          "Commands, timed messages, counters, quotes, viewer points and which alerts you had on.",
          detect?.firebotOpen ? "Open on this PC" : null,
        )}
        {card(
          "v1",
          <span className="logo si-logo-v1" aria-hidden="true">
            I
          </span>,
          "Intermission V1",
          "The first version of this app: commands with their videos, alerts, the reminder and Ko-fi messages, and where its pages sat in OBS.",
          detect?.v1.found ? "Found on this PC" : null,
        )}
        {card(
          "backup",
          <span className="logo rb-logo" aria-hidden="true">
            <Icon name="history" />
          </span>,
          "A ShowSteward backup",
          "Moving to a new PC? Everything from a ShowSteward backup: settings, viewers, your files and playlists. You sign in again afterwards.",
          found ? `Found in ${found}` : null,
        )}
        {card(
          "fresh",
          <span className="logo si-logo-fresh" aria-hidden="true">
            <Icon name="sparkle" />
          </span>,
          "No, start fresh",
          "Set things up from ShowSteward's own packs. You can still bring settings across later, from Studio.",
          null,
        )}
      </div>
      <p className="small dim">
        Sign-ins, tokens and keys in the other app are never read. Your alerts use ShowSteward&apos;s own animations and sounds. The only files copied are
        Intermission V1&apos;s command videos.
      </p>
    </SetupFrame>
  );
}

/** The setup wizard's W-20 to W-25 (main window): #setup/firebot and #setup/v1. Back to W-19, on to W-29. */
export function WizardImport({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const source: ImportSource = hash === "#setup/firebot" ? "firebot" : "v1";
  return (
    <SetupConnection value={connection}>
      <ImportFlow
        key={source}
        host="wizard"
        source={source}
        connection={connection}
        onLeave={(why) => {
          location.hash = why === "back" ? "#setup/from" : "#setup/features";
        }}
      />
    </SetupConnection>
  );
}

// ---------------------------------------------------------------------------------------------
// The Studio: S-30's frame, and "See what came across".
// ---------------------------------------------------------------------------------------------

const backToTransfer = (): void => {
  location.hash = "#import-export";
};

/** The Studio's #import-export/firebot (/firebot/quotes: only Quotes ticked), #import-export/v1 (S-30), #import-export/last and #import-export/place (S-49 on its own). */
export function StudioImport({ hash, connection }: { hash: string; connection: ConnectionState | null }): ReactElement {
  const page = studioImportPage(hash);
  if (page === "last") return <LastImportView connection={connection} />;
  if (page === "place") return <PlaceThemView connection={connection} />;
  const source: ImportSource = page === "v1" ? "v1" : "firebot";
  const onlyQuotes = studioImportOnlyQuotes(hash);
  return (
    <ImportFlow
      key={`${source}${onlyQuotes ? "-quotes" : ""}`}
      host="studio"
      source={source}
      connection={connection}
      onLeave={backToTransfer}
      onlyQuotes={onlyQuotes}
    />
  );
}

/** What an import changes: a change to any of them may be an import made elsewhere (the wizard, while this page is open). */
const IMPORT_AREAS: ReadonlySet<string> = new Set(["rules", "commands", "counters", "overlay-own-themes", "overlay-layout"]);
/** An import saves many things in a row; its record is read once they have stopped. */
const IMPORT_SETTLE_MS = 1000;

/**
 * The last import, read when the page opens, when the Core is back, when the window comes to the front, and
 * after an import made elsewhere has finished (UX-117). With it, the earlier imports still in, newest first.
 */
function useLastImport(
  connection: ConnectionState | null,
): [record: ImportRecordView | null | undefined, set: (r: ImportRecordView | null) => void, problem: string | null, earlier: readonly ImportEarlier[]] {
  const bridge = useBridge();
  const [record, setRecord] = useState<ImportRecordView | null | undefined>(undefined);
  const [earlier, setEarlier] = useState<readonly ImportEarlier[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (connection !== "connected") return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = (): void => {
      bridge.request("settingsImport.last", {}).then(
        (r) => {
          if (!live) return;
          setRecord(r.last);
          setEarlier(r.earlier ?? []);
          setProblem(null);
        },
        (err: unknown) => live && setProblem(errorText(err)),
      );
    };
    const soon = (): void => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(read, IMPORT_SETTLE_MS);
    };
    read();
    const stop = bridge.subscribe("settings.changed", ({ area }) => {
      if (IMPORT_AREAS.has(area)) soon();
    });
    window.addEventListener("focus", read);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      stop();
      window.removeEventListener("focus", read);
    };
  }, [bridge, connection]);
  return [record, setRecord, problem, earlier];
}

function LastImportView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [record, setRecord, problem] = useLastImport(connection);
  const [undoing, setUndoing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const [saveList, saving] = useSaveList();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const fromV1 = record?.source === "v1" && record.v1 !== null && record.v1 !== undefined;

  const undo = async (): Promise<void> => {
    if (!record) return;
    setUndoing(true);
    try {
      const done = await bridge.request("settingsImport.undo", {});
      toaster.show({ kind: "done", title: "Taken out again", text: done.message });
      const { last } = await bridge.request("settingsImport.last", {});
      setRecord(last ?? { ...record, canUndo: false });
    } catch (err) {
      toaster.show({ kind: "problem", title: "It was not taken out", text: errorText(err) });
    } finally {
      setUndoing(false);
    }
  };
  const takeOut = async (): Promise<void> => {
    if (!record) return;
    // From V1 the question names everything first (S-30-v1-out).
    if (fromV1) {
      setAsking(true);
      return;
    }
    const ok = await confirm({
      title: `Take out what came from ${sourceName(record.source)}?`,
      body: "Everything it added is removed, and anything it changed (a built-in command switched off, your alerts) goes back to how it was before.",
      confirmLabel: "Take it all out",
      tone: "danger",
      icon: "trash",
    });
    if (ok) await undo();
  };

  return (
    <>
      <main className="content si-content" id="content" tabIndex={-1}>
        <nav className="crumbs" aria-label="You are here">
          App › <a href="#import-export">Import and export</a> › <b>{record ? `From ${sourceName(record.source)}` : "What came across"}</b>
        </nav>
        <div className="content-head">
          <div className="grow">
            <h1 tabIndex={-1} ref={title}>
              What came across
            </h1>
            {record && (
              <p>
                From {sourceName(record.source)} on {dayText(record.at)}
                {record.from === "studio" ? ", from the Studio" : ", during setup"}.{!record.canUndo && " It has been taken out again."}
                {fromV1 && record.backup && record.canUndo && " A backup was taken first: General › Automatic backups."}
              </p>
            )}
          </div>
          {record?.canUndo && !fromV1 && <Button label="Take it all out again" icon="trash" variant="danger" busy={undoing} onClick={() => void takeOut()} />}
        </div>
        {problem && <Banner tone="bad" title="This could not be shown" text={problem} asWritten />}
        {record === null && <p className="muted">Nothing has been brought across from another app yet.</p>}
        {record && fromV1 && <LiveBanner connection={connection} />}
        {record &&
          (fromV1 ? (
            <V1DoneBody host="studio" record={record} onRecord={setRecord} saving={saving} onSave={() => void saveList()} onTakeOut={() => void takeOut()} />
          ) : (
            <DoneBody record={record} saving={saving} onSave={() => void saveList()} />
          ))}
        {record?.backup && !fromV1 && <p className="small dim si-note">A backup was taken first: General › Automatic backups.</p>}
      </main>
      <div className="foot si-foot">
        <Button label="Back" icon="left" variant="ghost" onClick={backToTransfer} />
        <span className="spacer" />
        <a className={buttonClass({ variant: "primary" })} href="#import-export">
          Done
        </a>
      </div>
      {confirmDialog}
      {asking && record && (
        <TakeOutDialog
          source={sourceName(record.source)}
          backup={record.backup}
          onDone={(yes) => {
            setAsking(false);
            if (yes) void undo();
          }}
        />
      )}
    </>
  );
}

/**
 * S-25 "Place them": S-49 on its own, after an import from V1 that left V1's pages for later. Its
 * button reads "Place them"; the summary after it shows only the layouts and V1's sources.
 */
function PlaceThemView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const [record] = useLastImport(connection);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [placing, setPlacing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ problem: string | null; last: ImportRecordView } | null>(null);
  const [saveList, saving] = useSaveList();
  const waiting = record?.source === "v1" && record.canUndo && record.v1?.places === "later";
  const state = usePlaces(waiting === true && placed === null, connection);
  const { places } = state;
  const connected = places ? places.connected : state.obsConnected;
  const doneButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (placed) doneButton.current?.focus();
  }, [placed]);

  const place = async (): Promise<void> => {
    if (!places) return;
    setPlacing(true);
    setProblem(null);
    try {
      setPlaced(await bridge.request("settingsImport.place", { read: places.read, scenes: tickedScenes(places, unticked) }));
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setPlacing(false);
    }
  };
  const cancel = (
    <a className={buttonClass({ variant: "ghost" })} href="#import-export">
      Cancel
    </a>
  );

  if (placed)
    return (
      <Frame
        host="studio"
        source="v1"
        step="done"
        table
        heading="V1's pages are placed"
        primary={<Button ref={doneButton} label="Done" variant="primary" onClick={backToTransfer} />}
      >
        {placed.problem && <Banner tone="warn" title="Not every scene was placed" text={placed.problem} asWritten />}
        <LiveBanner connection={connection} />
        <V1DoneBody
          host="studio"
          record={placed.last}
          onRecord={(last) => setPlaced({ ...placed, last })}
          saving={saving}
          onSave={() => void saveList()}
          only="places"
        />
      </Frame>
    );
  if (record !== undefined && !waiting)
    return (
      <Frame
        host="studio"
        source="v1"
        step="places"
        heading="Where V1's pages were"
        primary={<Button label="Done" variant="primary" onClick={backToTransfer} />}
      >
        <p className="muted">There is nothing waiting to be placed. V1&apos;s pages are placed only after an import from V1 that left them for later.</p>
      </Frame>
    );
  return (
    <Frame
      host="studio"
      source="v1"
      step="places"
      table
      heading="Where V1's pages were"
      headExtra={
        <span className={connected ? "chip good" : "chip warn"} role="status">
          {connected ? <Icon name="check" size="sm" /> : <span className="dot warn" aria-hidden="true" />}{" "}
          {connected ? "OBS is connected" : "OBS isn't connected"}
        </span>
      }
      lead={
        connected && places
          ? v1PlacesLead(places, state.inDefault)
          : "To put ShowSteward's widgets where V1's pages were, ShowSteward needs to look at your scenes in OBS."
      }
      leave={cancel}
      primary={
        <Button
          label="Place them"
          variant="primary"
          busy={placing}
          disabled={
            connection !== "connected" || !connected || !places || places.problem !== null || state.reading || tickedScenes(places, unticked).length === 0
          }
          onClick={() => void place()}
        />
      }
    >
      {connected ? (
        <PlacesBody
          host="studio"
          state={state}
          unticked={unticked}
          onTick={(key, on) =>
            setUnticked((now) => {
              const next = new Set(now);
              if (on) next.delete(key);
              else next.add(key);
              return next;
            })
          }
        />
      ) : (
        <ConnectObsChoice host="studio" connection={connection} later={false} onLater={() => undefined} alone />
      )}
      {problem && <Banner tone="bad" title="V1's pages were not placed" text={problem} asWritten />}
    </Frame>
  );
}

/**
 * W-06: after setup brought V1 across with its places left for later (W-27 "Do it later", or OBS not
 * connected then), the OBS step starts with them, before its own scene list. "Place them" makes the
 * layouts and adds the overlay, as S-25's does; left alone, S-25's reminder waits. Nothing shows
 * while OBS isn't connected (the step says so itself) or when nothing waits.
 */
export function SetupPlaces({ connection }: { connection: ConnectionState | null }): ReactElement | null {
  const bridge = useBridge();
  const [record] = useLastImport(connection);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [placing, setPlacing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ problem: string | null; last: ImportRecordView } | null>(null);
  const waiting = record?.source === "v1" && record.canUndo && record.v1?.places === "later";
  const state = usePlaces(waiting === true && placed === null, connection);
  const { places } = state;
  const ids = useId();
  const result = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (placed) result.current?.focus();
  }, [placed]);

  const place = async (): Promise<void> => {
    if (!places) return;
    setPlacing(true);
    setProblem(null);
    try {
      setPlaced(await bridge.request("settingsImport.place", { read: places.read, scenes: tickedScenes(places, unticked) }));
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setPlacing(false);
    }
  };

  if (placed)
    return (
      <section className="si-setup-places" aria-labelledby={`${ids}-h`}>
        <h4 aria-level={2} id={`${ids}-h`} tabIndex={-1} ref={result}>
          V1&apos;s pages are placed
        </h4>
        {placed.problem && <Banner tone="warn" title="Not every scene was placed" text={placed.problem} asWritten />}
        <V1DoneBody
          host="wizard"
          record={placed.last}
          onRecord={(last) => setPlaced({ ...placed, last })}
          saving={false}
          onSave={() => undefined}
          only="places"
        />
      </section>
    );
  if (!waiting || !state.obsConnected || (places !== null && !places.connected)) return null;
  const none = places !== null && places.groups.length === 0;
  return (
    <section className="si-setup-places" aria-labelledby={`${ids}-h`}>
      <h4 aria-level={2} id={`${ids}-h`}>
        Where V1&apos;s pages were
      </h4>
      {places && <p className="small muted">{v1PlacesLead(places, state.inDefault)}</p>}
      <PlacesBody
        host="wizard"
        state={state}
        unticked={unticked}
        onTick={(key, on) =>
          setUnticked((now) => {
            const next = new Set(now);
            if (on) next.delete(key);
            else next.add(key);
            return next;
          })
        }
      />
      {problem && <Banner tone="bad" title="V1's pages were not placed" text={problem} asWritten />}
      {!none && (
        <div className="row">
          <Button
            label="Place them"
            busy={placing}
            disabled={connection !== "connected" || !places || places.problem !== null || state.reading || tickedScenes(places, unticked).length === 0}
            onClick={() => void place()}
          />
          <span className="small dim">Not now? A reminder waits in Studio › Import and export, with Place them.</span>
        </div>
      )}
    </section>
  );
}

/** S-25's card: "Bring your settings from another app". */
export function BringSettingsCard({ connection, headingId }: { connection: ConnectionState | null; headingId: string }): ReactElement {
  const bridge = useBridge();
  const detect = useImportDetect(connection, false);
  const [last, setLast, , earlier] = useLastImport(connection);
  const [hiding, setHiding] = useState(false);
  const [hideProblem, setHideProblem] = useState<string | null>(null);
  // S-25: V1's pages left for later wait here, with Place them (W-27-obs "Do it later").
  const unplaced = last?.source === "v1" && last.canUndo && last.v1?.places === "later";
  // W-25's "Not now leaves them, with a reminder on Import and export": V1's sources still showing in OBS.
  const shown = last?.source === "v1" && last.canUndo && last.v1?.places === "placed" && last.v1.sourceCount > 0 && !last.v1.hidden ? last.v1 : null;
  const hide = async (): Promise<void> => {
    setHiding(true);
    setHideProblem(null);
    try {
      const done = await bridge.request("settingsImport.hideV1", {});
      setLast(done.last);
      setHideProblem(done.problem);
    } catch (err) {
      setHideProblem(errorText(err));
    } finally {
      setHiding(false);
    }
  };
  return (
    // The whole row under the other cards (UX-113): it has the most to say.
    <section className="card col si-bring" aria-labelledby={headingId}>
      <div className="row">
        <Icon name="history" size="lg" />
        <h2 className="grow" id={headingId}>
          Bring your settings from another app
        </h2>
      </div>
      <p className="muted small">
        Commands, timed messages, counters, quotes, viewer points and which alerts you had on, from Firebot or Intermission V1. From V1, its command videos and
        where its pages sat in OBS come too. You see everything before it comes in, and nothing in the other app is changed.
      </p>
      <div className="row wrap">
        <a className={buttonClass({})} href="#import-export/firebot">
          <Icon name="download" size="sm" /> From Firebot
        </a>
        <a className={buttonClass({})} href="#import-export/v1">
          <Icon name="download" size="sm" /> From Intermission V1
        </a>
        {detect?.v1.found && (
          <span className="chip good">
            <Icon name="check" size="sm" /> V1 found on this PC
          </span>
        )}
      </div>
      <p className="small dim">
        Sign-ins, tokens and keys are never read. Alerts use ShowSteward&apos;s own animations and sounds. The only files copied are V1&apos;s command videos.
      </p>
      {unplaced && (
        <div className="banner warn si-unplaced">
          <Icon name="obs" />
          <div className="grow">
            <b>V1&apos;s pages aren&apos;t placed yet</b>
            <span>They were left for later when V1 came across, so the overlay isn&apos;t in those scenes yet.</span>
            <div className="row">
              <a className={buttonClass({ size: "sm" })} href="#import-export/place">
                Place them
              </a>
            </div>
          </div>
        </div>
      )}
      {shown && (
        <div className="banner warn si-v1-shown">
          <Icon name="obs" />
          <div className="grow">
            <b>V1&apos;s sources still show in OBS</b>
            <span>
              {shown.sourceCount === 1 ? "One of V1's sources is" : `${shown.sourceCount} of V1's sources are`} still in your scenes. They show nothing while V1
              isn&apos;t running, and the overlay sits on top of them. Hidden, not deleted: click the eye beside one in OBS to show it again.
            </span>
            {hideProblem && <span className="si-warn">{hideProblem}</span>}
            <div className="row">
              <Button
                label={`Hide ${shown.sourceCount === 1 ? "it" : `these ${shown.sourceCount}`} in OBS`}
                size="sm"
                busy={hiding}
                onClick={() => void hide()}
              />
            </div>
          </div>
        </div>
      )}
      {last && (
        <>
          <div className="divider" />
          <div className="row">
            <div className="grow small">
              <b>Last time</b>
              <div className="muted">
                From {sourceName(last.source)} on {shortDayText(last.at)}
                {last.summary ? `: ${last.summary}.` : "."}
                {!last.canUndo && " Taken out again since."}
              </div>
              {/* Every app brought across that is still in, not just the last (UX-116). */}
              {earlier.map((e) => (
                <div className="muted" key={`${e.source}-${e.at}`}>
                  Before that, from {sourceName(e.source)} on {shortDayText(e.at)}
                  {e.summary ? `: ${e.summary}.` : "."}
                </div>
              ))}
            </div>
            <a className={buttonClass({ variant: "ghost", size: "sm" })} href="#import-export/last">
              See what came across
            </a>
          </div>
        </>
      )}
    </section>
  );
}
