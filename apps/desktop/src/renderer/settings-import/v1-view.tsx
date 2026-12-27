/**
 * Intermission V1's set-up coming across (decision record 59): the parts of the importer's screens
 * that only V1 has. import-view.tsx puts them in its frame.
 *
 *   W-21  V1's settings and program, found or chosen (V1ReadBody)
 *   W-22  the three cards, V1's commands with their videos, and the alerts in one row (V1Cards, V1CommandsTable)
 *   W-24  the alerts in an alert set of the streamer's own, with Try (V1AlertsBody)
 *   W-27, S-49  where V1's pages sat in OBS (usePlaces, PlacesBody)
 *   W-25, S-30  what came across, the theme to switch to and V1's sources in OBS (V1DoneBody)
 *   S-30  "Take it all out again", asked with the whole list first (TakeOutDialog)
 *
 * Nothing changes in ShowSteward or in OBS until "Bring it all across" (or S-25's "Place them",
 * "Switch to Intermission", "Hide these in OBS" and "Take it all out"). Try plays in this window only.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, type RefObject } from "react";
import {
  ALERT_SETS,
  alertType,
  setAnimationFor,
  type AlertPreview,
  type AnyAlertKey,
  type ImportAlert,
  type ImportRecordView,
  type ImportRow,
  type SettingsImportDetect,
  type SettingsImportPlaces,
  type SettingsImportPreview,
  type SettingsImportUndoPreview,
  type V1Page,
  type V1PlaceBox,
  type V1PlaceGroup,
  type V1Program,
} from "@showsteward/protocol";
import { Banner, Button, Dialog, Icon, useToaster, type IconName } from "@showsteward/ui";
import type { ConnectionState, PickedFile } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { errorText } from "../app-pages/app-pages-data.js";
import { PreviewStage } from "../alerts/alert-preview.js";
import { ObsFix } from "../setup/obs-step.js";
import {
  alertLabels,
  andList,
  foldedText,
  setNameProblem,
  STATUS_LOOK,
  statusText,
  v1AlertsRow,
  v1BoxWords,
  v1CommandRows,
  v1FoundText,
  v1GroupLine,
  v1InDefault,
  v1MovesLine,
  v1OverlayNote,
  v1PageName,
  v1PartWords,
  V1_SET_CHOICES,
  v1SetRow,
  type ImportHost,
} from "./import-format.js";

/** W-21's four parts. */
export interface V1Parts {
  commands: boolean;
  alerts: boolean;
  messages: boolean;
  places: boolean;
}

/** A folder the streamer chose (W-21 "Choose V1's folder") and what was found in it. */
export interface ChosenFolder {
  path: string;
  found: V1Program & { message: string | null };
}

// ---------------------------------------------------------------------------------------------
// W-21: V1's settings and its program.
// ---------------------------------------------------------------------------------------------

function Perm({ icon, title, text }: { icon: IconName; title: string; text: string }): ReactElement {
  return (
    <div className="perm">
      <Icon name={icon} className="dim" />
      <div className="grow">
        <b>{title}</b>
        <span>{text}</span>
      </div>
    </div>
  );
}

/** A long path cut at its start, so its end shows (lesson 59). */
function PathText({ path }: { path: string }): ReactElement {
  return (
    <div className="mono small si-path" title={path}>
      <span dir="ltr">{path}</span>
    </div>
  );
}

export function V1ReadBody({
  host,
  detect,
  file,
  folder,
  folderMessage,
  parts,
  onParts,
  peek,
  onChooseFile,
  onChooseFolder,
}: {
  host: ImportHost;
  detect: SettingsImportDetect | null;
  file: PickedFile | null;
  folder: ChosenFolder | null;
  folderMessage: string | null;
  parts: V1Parts;
  onParts: (parts: V1Parts) => void;
  peek: Pick<SettingsImportPreview, "rows"> | null;
  onChooseFile: () => void;
  onChooseFolder: () => void;
}): ReactElement {
  const ids = useId();
  const obs = useTopic("obs.state");
  const settingsFound = file !== null || (detect?.v1.found ?? false);
  const program: V1Program | null = folder?.found.found ? folder.found : (detect?.v1.program ?? null);
  const videos = program?.found ?? false;
  const words = v1PartWords(peek, videos, obs?.status === "connected");
  const settingsPath = file?.path ?? detect?.v1.file ?? null;
  const changedAt = file ? (file.modifiedAt ?? null) : (detect?.v1.changedAt ?? null);
  // W-21 without V1's videos: focus starts on Choose V1's folder, once that is known.
  const chooseFolder = useRef<HTMLButtonElement>(null);
  const focused = useRef(false);
  const missing = detect !== null && settingsFound && !videos;
  useEffect(() => {
    if (missing && !focused.current) {
      focused.current = true;
      chooseFolder.current?.focus();
    }
  }, [missing]);

  const tick = (key: keyof V1Parts, title: string, text: ReactNode): ReactElement => (
    <div className="setting">
      <input
        type="checkbox"
        className="box"
        id={`${ids}-${key}`}
        checked={parts[key]}
        onChange={(e) => onParts({ ...parts, [key]: e.currentTarget.checked })}
        aria-describedby={`${ids}-${key}-d`}
      />
      <div className="grow">
        <label htmlFor={`${ids}-${key}`}>
          <b>{title}</b>
        </label>
        <span id={`${ids}-${key}-d`}>{text}</span>
      </div>
    </div>
  );
  const what = (
    <div className="col">
      <h4 aria-level={2}>What comes across</h4>
      <div className="card si-settings">
        {tick(
          "commands",
          words.commands.title,
          <>
            {words.commands.text}
            {words.commands.warn && (
              <>
                {" "}
                <b className="si-inline-warn">{words.commands.warn}</b>
              </>
            )}
            {words.commands.after && ` ${words.commands.after}`}
          </>,
        )}
        {tick("alerts", "Alerts, as a set and theme called Intermission", words.alerts)}
        {tick("messages", "Reminder and Ko-fi message", words.messages)}
        {tick("places", "Where V1's pages sat in OBS", words.places)}
      </div>
    </div>
  );
  const never = (
    <div className="col">
      <h4 aria-level={2}>Never read</h4>
      <div className="card si-perms">
        <Perm
          icon="lock"
          title="Your Twitch sign-in"
          text={
            host === "wizard"
              ? "You sign in to Twitch again in the next step. It takes one code."
              : "You sign in to Twitch again in ShowSteward. It takes one code."
          }
        />
        <Perm
          icon="lock"
          title="Your Twitch app ID and secret"
          text="ShowSteward doesn't need them. You can delete that app in the Twitch developer console whenever you like."
        />
        <Perm
          icon="lock"
          title="Ko-fi and Epidemic Sound keys"
          text={host === "wizard" ? "Ko-fi is connected again in the Donations step." : "Ko-fi is connected again in the Studio, on the Integrations page."}
        />
        <Perm
          icon="volumeoff"
          title="V1's whoosh and music"
          text={
            host === "wizard"
              ? "Alerts use ShowSteward's own sounds. Your music is set up in the Music step."
              : "Alerts use ShowSteward's own sounds. Your music is set up in Studio › Music."
          }
        />
        <Perm icon="obs" title="The rest of OBS" text="Only sources that show V1's pages are looked at." />
      </div>
    </div>
  );
  const folderNote = folderMessage && (
    <p className="small si-bad" role="alert">
      {folderMessage}
    </p>
  );

  if (!settingsFound)
    return (
      <>
        <div className="banner warn si-v1-where">
          <Icon name="folder" />
          <div className="grow">
            <b>V1&apos;s settings weren&apos;t found</b>
            <span>V1 keeps them in its own folder. Choose the file if you moved it.</span>
          </div>
          <Button label="Choose the file" size="sm" variant="primary" onClick={onChooseFile} />
        </div>
        <div className="grid g2 si-v1">
          {what}
          {never}
        </div>
      </>
    );

  if (!videos)
    return (
      <>
        <div className="banner warn si-v1-videos">
          <Icon name="film" />
          <div className="grow">
            <b>V1&apos;s videos weren&apos;t found</b>
            <span>
              Your settings were found, but not V1&apos;s program, which holds the 20 command videos. If you ran V1 from its own folder, choose that folder: the
              one with start.bat in it.
            </span>
            {folderNote}
          </div>
          <Button ref={chooseFolder} label="Choose V1's folder" icon="folder" size="sm" variant="primary" onClick={onChooseFolder} />
        </div>
        <div className="banner good si-v1-where">
          <Icon name="check" />
          <div className="grow">
            <b>{file ? "The file you chose" : "Settings found"}</b>
            {settingsPath && <PathText path={settingsPath} />}
          </div>
          <Button label="Use a different file" size="sm" onClick={onChooseFile} />
        </div>
        <div className="grid g2 si-v1">
          {what}
          {never}
        </div>
      </>
    );

  return (
    <>
      <div className="banner good si-v1-where">
        <Icon name="check" />
        <div className="grow col si-found">
          <b>{file || folder ? "Your V1 set-up" : "Found on this PC"}</b>
          <div className="pathline">
            <span>Settings</span>
            {settingsPath ? <PathText path={settingsPath} /> : <span />}
            <span>V1&apos;s program</span>
            {program?.folder ? <PathText path={program.folder} /> : <span />}
          </div>
          <span>{v1FoundText(changedAt, program ?? { found: false, videos: 0, bytes: 0 })}</span>
          {folderNote}
        </div>
        <div className="col si-v1-buttons">
          <Button label="Use a different file" size="sm" onClick={onChooseFile} />
          <Button ref={chooseFolder} label="Choose V1's folder" size="sm" onClick={onChooseFolder} />
        </div>
      </div>
      <div className="grid g2 si-v1">
        {what}
        {never}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// W-22 from V1: what will be made, the commands with their videos, and the alerts in one row.
// ---------------------------------------------------------------------------------------------

function MadeCard({ icon, title, chip, chipTone, text }: { icon: IconName; title: string; chip: string; chipTone: "info" | null; text: string }): ReactElement {
  return (
    <div className="card col">
      <div className="row">
        <Icon name={icon} />
        <b className="grow">{title}</b>
        <span className={chipTone ? `chip ${chipTone}` : "chip"}>{chip}</span>
      </div>
      <span className="small muted">{text}</span>
    </div>
  );
}

export function V1Cards({ v1 }: { v1: NonNullable<SettingsImportPreview["v1"]> }): ReactElement | null {
  if (!v1.set && !v1.theme && !v1.places) return null;
  const from = ALERT_SETS.find((s) => s.id === v1.set?.from)?.name ?? "Marquee";
  return (
    <div className="made">
      {v1.set && (
        <MadeCard
          icon="bell"
          title={`Alert set: ${v1.set.name}`}
          chip="New"
          chipTone="info"
          text={`A copy of ShowSteward's ${from} set${from === "Marquee" ? ", the closest to V1's pink and blue" : ""}. Your alerts, with ShowSteward's own animations and sounds.`}
        />
      )}
      {v1.theme && (
        <MadeCard
          icon="palette"
          title={`Theme: ${v1.theme.name}`}
          chip="New"
          chipTone="info"
          text={`A theme of your own that uses the ${v1.set?.name ?? v1.theme.name} set. Chat has ShowSteward's own look. You can switch to it at the end.`}
        />
      )}
      {v1.places && (
        <MadeCard
          icon="layers"
          title="Layouts for your scenes"
          chip="Places step"
          chipTone={null}
          text="One for each set of scenes that showed V1's pages, with widgets where V1's pages were. Read from OBS at the Places step."
        />
      )}
    </div>
  );
}

function StatusCell({ row }: { row: ImportRow }): ReactElement {
  return (
    <td>
      <span className={`st ${STATUS_LOOK[row.status].cls}`}>
        <Icon name={STATUS_LOOK[row.status].icon} size="sm" /> {statusText(row.status, row.kind)}
      </span>
      {row.detail && <div className="small muted">{row.detail}</div>}
    </td>
  );
}

/** W-22's commands from V1: a film beside each with a video, its length, and what it is here. */
export function V1CommandsTable({ rows, filtered, who }: { rows: readonly ImportRow[]; filtered: boolean; who: string | null }): ReactElement {
  const { shown, folded } = v1CommandRows(rows, filtered);
  return (
    <div className="col si-v1-commands">
      <div className="banner info">
        <Icon name="clock" />
        <div className="grow">
          <b>Commands wait for alerts</b>
          <span>In V1 a command video could play over an alert. In ShowSteward it waits until the alert has finished, then plays.</span>
        </div>
      </div>
      <div className="panel si-list" tabIndex={0} role="region" aria-label="What comes across">
        <table className="table imp">
          <thead>
            <tr>
              <th>Command</th>
              <th>In V1</th>
              <th>In ShowSteward</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key}>
                <td className="mono">{r.name}</td>
                <td>
                  <div className="cmdcell">
                    {r.video && (
                      <div className="thumb vid" aria-hidden="true">
                        <Icon name="film" size="sm" />
                      </div>
                    )}
                    <span className="small">{r.theirs}</span>
                  </div>
                </td>
                <StatusCell row={r} />
                <td className="why">{r.why}</td>
              </tr>
            ))}
            {folded.length > 0 && (
              <tr>
                <td className="dim small" colSpan={4}>
                  {foldedText(folded)}
                </td>
              </tr>
            )}
            {shown.length === 0 && (
              <tr>
                <td className="dim small" colSpan={4}>
                  Nothing here with that outcome.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {who && <p className="small dim">{who}</p>}
    </div>
  );
}

/** W-22's Alerts tab from V1: all of them in one row; W-24 goes into each. */
export function V1AlertsSummary({ alerts, setName }: { alerts: readonly ImportAlert[]; setName: string | null }): ReactElement {
  const row = v1AlertsRow(alerts);
  return (
    <div className="panel si-list" tabIndex={0} role="region" aria-label="What comes across">
      <table className="table imp">
        <thead>
          <tr>
            <th>Alerts</th>
            <th>In V1</th>
            <th>In ShowSteward</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{row.name}</td>
            <td className="small">{row.theirs}</td>
            <td>
              <span className="st chg">
                <Icon name="edit" size="sm" /> With a change
              </span>
            </td>
            <td className="why">
              {setName
                ? `They play ShowSteward's own animations and sounds, in the ${setName} set. You see each one next.`
                : "They play ShowSteward's own animations and sounds. You see each one next."}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// W-24 from V1: the alerts in a set of the streamer's own, with Try.
// ---------------------------------------------------------------------------------------------

const ALERT_ICON: Partial<Record<string, { icon: IconName; tone: string }>> = {
  follow: { icon: "heart", tone: "" },
  subscription: { icon: "star", tone: " e" },
  resub: { icon: "repeat", tone: " e" },
  gift: { icon: "gift", tone: "" },
  cheer: { icon: "zap", tone: " c" },
  raid: { icon: "send", tone: " b" },
  donation: { icon: "dollar", tone: " d" },
};

/** The other alert sets' names, for "A name another of your sets has is pointed out under the box". */
function useOwnSetNames(connection: ConnectionState | null): readonly string[] {
  const bridge = useBridge();
  const [names, setNames] = useState<readonly string[]>([]);
  useEffect(() => {
    if (connection !== "connected") return;
    let live = true;
    bridge.request("animationSets.list", {}).then(
      (r) => live && setNames(r.sets.map((s) => s.name)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, connection]);
  return names;
}

export function V1AlertsBody({
  connection,
  alerts,
  alertsOn,
  onAlert,
  setName,
  onSetName,
  setFrom,
  onSetFrom,
  onProblem,
}: {
  connection: ConnectionState | null;
  alerts: readonly ImportAlert[];
  alertsOn: ReadonlyMap<string, boolean>;
  onAlert: (key: string, on: boolean) => void;
  setName: string;
  onSetName: (name: string) => void;
  setFrom: string;
  onSetFrom: (from: string) => void;
  /** Whether the name can't be used, so the step can't go on. */
  onProblem: (problem: boolean) => void;
}): ReactElement {
  const ids = useId();
  const taken = useOwnSetNames(connection);
  const problem = setNameProblem(setName, taken);
  const said = useRef(onProblem);
  said.current = onProblem;
  useEffect(() => said.current(problem !== null), [problem]);
  const [trying, setTrying] = useState<{ target: AnyAlertKey; label: string } | null>(null);
  return (
    <>
      <div className="row wrap si-set-fields">
        <div className="field">
          <label htmlFor={`${ids}-name`}>Name of the set</label>
          <input
            id={`${ids}-name`}
            className="input"
            value={setName}
            maxLength={40}
            aria-invalid={problem ? "true" : undefined}
            aria-describedby={problem ? `${ids}-name-p` : undefined}
            onChange={(e) => onSetName(e.currentTarget.value)}
          />
          {problem && (
            <span className="small si-bad" id={`${ids}-name-p`} role="alert">
              {problem}
            </span>
          )}
        </div>
        <div className="field">
          <label htmlFor={`${ids}-from`}>Copied from</label>
          <select id={`${ids}-from`} className="select" value={setFrom} onChange={(e) => onSetFrom(e.currentTarget.value)}>
            {V1_SET_CHOICES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="panel">
        <table className="table imp si-v1-alerts">
          <thead>
            <tr>
              <th className="si-col-in">In V1</th>
              <th className="si-col-arrow">
                <span className="sr-only">becomes</span>
              </th>
              <th>In ShowSteward</th>
              <th>Animation</th>
              <th>Sound</th>
              <th>On</th>
              <th>
                <span className="sr-only">Try</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((a) => {
              const labels = alertLabels(a.targets);
              const target = a.targets[0];
              const made = v1SetRow(setName, setFrom, target);
              const look = ALERT_ICON[target ?? ""] ?? { icon: "bell" as IconName, tone: "" };
              const on = alertsOn.get(a.key) ?? a.enabled;
              const silent = a.note !== "";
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
                    <div className="cmdcell">
                      <div className={`thumb an${look.tone}`} aria-hidden="true">
                        <Icon name={look.icon} size="sm" />
                      </div>
                      <span className="small si-nowrap">{made.animation ?? "ShowSteward's own"}</span>
                    </div>
                  </td>
                  <td className="small si-nowrap">
                    {silent ? <span className="dim">No sound, as in V1</span> : (made.sound ?? <span className="dim">None</span>)}
                  </td>
                  <td>
                    <input
                      className="switch"
                      type="checkbox"
                      role="switch"
                      aria-label={`${labels.join(" and ")} on`}
                      checked={on}
                      onChange={(e) => onAlert(a.key, e.currentTarget.checked)}
                    />
                  </td>
                  <td>
                    <Button
                      label="Try"
                      icon="play"
                      variant="ghost"
                      size="sm"
                      aria-label={`Try ${labels[0] ?? a.theirs}`}
                      disabled={!target}
                      onClick={() => target && setTrying({ target, label: labels[0] ?? a.theirs })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="small dim">
        V1&apos;s whoosh isn&apos;t used: ShowSteward&apos;s own sounds play. Alerts V1 didn&apos;t have, like Hype Train, keep ShowSteward&apos;s own settings.
        All of them can be changed later in Studio › Alerts.
      </p>
      {trying && <TryDialog target={trying.target} label={trying.label} setFrom={setFrom} setName={setName} onClose={() => setTrying(null)} />}
    </>
  );
}

/**
 * W-24's Try: the alert as the set copied from plays it, on a stage in this window only. Nothing is
 * sent to the overlay, OBS or Twitch: the alert's own preview (`alerts.preview`) only builds what it
 * would send, and the animation is the built-in one the copy will be made from.
 */
function TryDialog({
  target,
  label,
  setFrom,
  setName,
  onClose,
}: {
  target: AnyAlertKey;
  label: string;
  setFrom: string;
  setName: string;
  onClose: () => void;
}): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<AlertPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [plays, setPlays] = useState(0);
  const animation = v1SetRow(setName, setFrom, target);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const rows = (await bridge.request("alerts.list", {})).alerts.filter((r) => r.type === target);
        const row = rows.find((r) => r.builtIn) ?? rows[0];
        if (!row) throw new Error(`There is no ${alertType(target)?.label ?? target} alert to try.`);
        const shown = await bridge.request("alerts.preview", { id: row.id });
        const built = setAnimationFor(setFrom, target);
        if (live) setPreview(built ? { ...shown, animation: built.id } : shown);
      } catch (err) {
        if (live) setProblem(errorText(err));
      }
    })();
    return () => {
      live = false;
    };
  }, [bridge, target, setFrom]);
  return (
    <Dialog ref={dialog} className="dialog wide si-try" labelledBy={`${id}-t`} describedBy={`${id}-d`} onClose={onClose}>
      <h2 id={`${id}-t`}>{animation.animation ?? label}</h2>
      <p className="small muted" id={`${id}-d`}>
        Plays in this window only. Nothing goes to OBS or Twitch, and no sound plays here.
      </p>
      <PreviewStage
        preview={preview}
        backdrop="game"
        playCount={plays}
        note={problem}
        onStatus={(status) => {
          if (status === "ready") setPlays((n) => (n === 0 ? 1 : n));
        }}
      />
      <div className="row end">
        <Button label="Play again" icon="play" disabled={!preview} onClick={() => setPlays((n) => n + 1)} />
        <Button label="Close" variant="primary" onClick={() => dialog.current?.close("")} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------
// W-27 and S-49: where V1's pages sat in OBS.
// ---------------------------------------------------------------------------------------------

export interface PlacesState {
  places: SettingsImportPlaces | null;
  /** Reading OBS now. */
  reading: boolean;
  /** Why it could not be read at all (an error, not OBS's own problem). */
  failed: string | null;
  obsConnected: boolean;
  /** Each overlay layout has its own source in OBS (decision 61), so S-49 says what happens to them. */
  perLayout: boolean;
  /** There are groups of layouts besides Default (decision 77). */
  others: boolean;
  /** Where the layouts go, when that isn't on stream (v1InDefault). */
  inDefault: string | null;
  /** Reads again now ("Try again"). */
  again: () => void;
}

/**
 * Where V1's pages sat, read while `active`: once, and again each time OBS connects (lesson 76),
 * so W-27-obs becomes W-27 by itself. Late answers are dropped.
 */
export function usePlaces(active: boolean, connection: ConnectionState | null): PlacesState {
  const bridge = useBridge();
  const obs = useTopic("obs.state");
  const obsConnected = obs?.status === "connected";
  const all = useTopic("gameLayouts.state");
  const [places, setPlaces] = useState<SettingsImportPlaces | null>(null);
  const [reading, setReading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [asks, setAsks] = useState(0);
  const [perLayout, setPerLayout] = useState(false);
  useEffect(() => {
    if (!active || connection !== "connected") return;
    let mine = true;
    setReading(true);
    setFailed(null);
    // Only the words depend on it: a layouts state that can't be read leaves them as before the swap.
    bridge.request("overlayLayouts.get", {}).then(
      (layouts) => mine && setPerLayout(layouts.perLayout),
      () => undefined,
    );
    bridge.request("settingsImport.places", {}).then(
      (p) => {
        if (!mine) return;
        setPlaces(p);
        setReading(false);
      },
      (err: unknown) => {
        if (!mine) return;
        setFailed(errorText(err));
        setReading(false);
      },
    );
    return () => {
      mine = false;
    };
  }, [bridge, active, connection, obsConnected, asks]);
  const again = useCallback(() => setAsks((n) => n + 1), []);
  return { places, reading, failed, obsConnected, perLayout, others: (all?.groups.length ?? 1) > 1, inDefault: v1InDefault(all), again };
}

const PAGE_ORDER: readonly V1Page[] = ["events", "commands", "chat", "music"];
const PAGE_CLASS: Readonly<Record<V1Page, string>> = { events: "k-ev", commands: "k-cmd", chat: "k-chat", music: "k-np" };

/** One set of scenes on the canvas: V1's pages as ShowSteward's widgets will sit. */
function PlaceStage({ boxes, canvas }: { boxes: readonly V1PlaceBox[]; canvas: { width: number; height: number } }): ReactElement {
  const pct = (n: number, of: number): string => `${Math.max(0, Math.min(100, (n / of) * 100)).toFixed(2)}%`;
  return (
    <div className="stage game si-v1-stage" style={{ aspectRatio: `${canvas.width} / ${canvas.height}` }} aria-hidden="true">
      {boxes.map((b) => {
        // A whole-canvas Events and Commands draw as the mock-up has them: the alerts' stage, and videos along the bottom.
        const drawn = b.whole && (b.page === "events" || b.page === "commands");
        return (
          <div
            key={b.page}
            className={`ph ${PAGE_CLASS[b.page]}${drawn ? "" : " si-placed"}`}
            style={
              drawn
                ? undefined
                : { left: pct(b.x, canvas.width), top: pct(b.y, canvas.height), width: pct(b.width, canvas.width), height: pct(b.height, canvas.height) }
            }
          >
            {v1PageName(b.page)}
          </div>
        );
      })}
    </div>
  );
}

function GroupCard({
  host,
  group,
  canvas,
  ticked,
  onTick,
  perLayout,
  others,
}: {
  host: ImportHost;
  group: V1PlaceGroup;
  canvas: { width: number; height: number };
  ticked: boolean;
  onTick: (on: boolean) => void;
  perLayout: boolean;
  others: boolean;
}): ReactElement {
  const names = group.scenes.map((s) => s.name);
  const keyed = [...group.boxes].sort((a, b) => PAGE_ORDER.indexOf(a.page) - PAGE_ORDER.indexOf(b.page));
  const moves = host === "studio" ? v1MovesLine(group, perLayout, others) : null;
  return (
    <div className="card col v1scene">
      <div className="row top">
        <input type="checkbox" className="box" checked={ticked} aria-label={andList(names)} onChange={(e) => onTick(e.currentTarget.checked)} />
        <div className="grow">
          {names.map((n, i) => (
            <span key={`${n}-${i}`}>
              {i > 0 && (i === names.length - 1 ? " and " : ", ")}
              <b>{n}</b>
            </span>
          ))}
          <div className="small muted">{v1GroupLine(host, group)}</div>
        </div>
      </div>
      <PlaceStage boxes={group.boxes} canvas={canvas} />
      <div className="v1key">
        {keyed.map((b) => (
          <div key={b.page}>
            <span className={`sw ${PAGE_CLASS[b.page]}`} aria-hidden="true" />
            <b>{v1PageName(b.page)}</b>
            <span>{v1BoxWords(b)}</span>
          </div>
        ))}
      </div>
      {group.notes.map((note) =>
        note.startsWith("V1's ") ? (
          <div className="banner warn si-note-banner" key={note}>
            <Icon name="alert" size="sm" />
            <div className="grow">
              <span>{note}</span>
            </div>
          </div>
        ) : (
          <p className="small muted" key={note}>
            {note}
          </p>
        ),
      )}
      {moves && (
        <span className="small moves" data-testid="v1-moves">
          {moves}
        </span>
      )}
    </div>
  );
}

/** W-27-obs and S-49-obs: connect OBS now (and wait for it), or do it later. One stop; the arrow keys move between the two. */
export function ConnectObsChoice({
  host,
  connection,
  later,
  onLater,
  alone,
}: {
  host: ImportHost;
  connection: ConnectionState | null;
  later: boolean;
  onLater: (later: boolean) => void;
  /** S-25 "Place them": there is no later to choose. */
  alone: boolean;
}): ReactElement {
  const bridge = useBridge();
  const obs = useTopic("obs.state");
  const [launching, setLaunching] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const nowRef = useRef<HTMLDivElement>(null);
  const laterRef = useRef<HTMLDivElement>(null);
  const open = async (): Promise<void> => {
    setLaunching(true);
    setSaid(null);
    try {
      const result = await bridge.request("obs.launch", {});
      setSaid(result.ok ? null : result.message || "OBS could not be opened. Open it yourself, and this carries on.");
    } catch (err) {
      setSaid(errorText(err));
    } finally {
      setLaunching(false);
    }
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (alone) return;
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const next = !later;
    onLater(next);
    (next ? laterRef : nowRef).current?.focus();
  };
  const problem = obs?.problem ?? null;
  const pick = (value: boolean, ref: RefObject<HTMLDivElement | null>, icon: IconName, title: string): ReactElement => (
    <div
      ref={ref}
      role="radio"
      aria-checked={later === value}
      tabIndex={later === value ? 0 : -1}
      className="row si-pick-head"
      onClick={() => onLater(value)}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onLater(value);
        } else keys(e);
      }}
    >
      <Icon name={icon} />
      <b className="grow">{title}</b>
    </div>
  );
  return (
    <div className="grid g2 si-obs-choice" role={alone ? undefined : "radiogroup"} aria-label={alone ? undefined : "When to place V1's pages"}>
      <div className={!later ? "card pick on col" : "card pick col"} onClick={() => onLater(false)}>
        {alone ? (
          <div className="row si-pick-head">
            <Icon name="plug" />
            <b className="grow">Connect OBS now</b>
          </div>
        ) : (
          pick(false, nowRef, "plug", "Connect OBS now")
        )}
        {host === "wizard" ? (
          // W-27-obs: when OBS needs a hand (not installed, its remote control off), W-05's fix shows in this card.
          <ObsFix
            connection={connection}
            otherwise={
              <>
                <span className="small muted">Open OBS on this PC. ShowSteward finds it and connects, as in the OBS step, then shows your scenes here.</span>
                <div className="row">
                  <Button label="Open OBS for me" icon="play" variant="primary" size="sm" busy={launching} onClick={() => void open()} />
                </div>
                {said && <span className="small si-warn">{said}</span>}
                <div className="row small muted" role="status">
                  <span className="spin" aria-hidden="true" /> Looking for OBS. This carries on as soon as it opens.
                </div>
              </>
            }
          />
        ) : (
          <>
            <span className="small muted">Open OBS, and ShowSteward connects by itself. If it doesn&apos;t, Connections › OBS says why.</span>
            {problem && (
              <span className="small si-warn">
                {problem.message} {problem.fix}
              </span>
            )}
            <div className="row">
              <Button label="Open OBS for me" icon="play" variant="primary" size="sm" busy={launching} onClick={() => void open()} />
              <a className="btn ghost sm" href="#obs">
                Connections › OBS
              </a>
            </div>
            {said && <span className="small si-warn">{said}</span>}
            <div className="row small muted" role="status">
              <span className="spin" aria-hidden="true" /> Waiting for OBS. This carries on as soon as it connects.
            </div>
          </>
        )}
      </div>
      {!alone && (
        <div className={later ? "card pick on col" : "card pick col"} onClick={() => onLater(true)}>
          {pick(true, laterRef, "clock", "Do it later")}
          <span className="small muted">
            {host === "wizard"
              ? "Bring the rest across now. Place V1's pages later from Studio › Import and export, where a reminder waits. Setup's OBS step also offers it once OBS is connected."
              : "Bring the rest across now. A reminder waits on Import and export, with Place them."}
          </span>
          <span className="small muted">
            {host === "wizard"
              ? "Until then the overlay isn't added to your scenes."
              : "Until then the overlay isn't added to those scenes, and your layouts stay where they are."}
          </span>
        </div>
      )}
    </div>
  );
}

/** W-27 and S-49 with OBS connected: each set of scenes, ticked to be placed. */
export function PlacesBody({
  host,
  state,
  unticked,
  onTick,
}: {
  host: ImportHost;
  state: PlacesState;
  unticked: ReadonlySet<string>;
  onTick: (key: string, on: boolean) => void;
}): ReactElement {
  const { places, failed } = state;
  if (failed || places?.problem)
    return (
      <Banner
        tone="bad"
        title="OBS's scenes could not be read"
        text={failed ?? places?.problem ?? ""}
        asWritten
        actions={<Button label="Try again" size="sm" busy={state.reading} onClick={state.again} />}
      />
    );
  if (!places)
    return (
      <div className="row muted small" role="status">
        <span className="spin" aria-hidden="true" /> Looking at your scenes in OBS…
      </div>
    );
  const tickedGroups = places.groups.filter((g) => !unticked.has(g.key));
  const ticked = tickedGroups.reduce((n, g) => n + g.scenes.length, 0);
  const anyMoves = places.groups.some((g) => g.moves !== null);
  const note = v1OverlayNote(tickedGroups, places.without);
  return (
    <>
      {places.groups.length > 0 && (
        <div className="v1scenes">
          {places.groups.map((g) => (
            <GroupCard
              key={g.key}
              host={host}
              group={g}
              canvas={places.canvas}
              ticked={!unticked.has(g.key)}
              onTick={(on) => onTick(g.key, on)}
              perLayout={state.perLayout}
              others={state.others}
            />
          ))}
        </div>
      )}
      {host === "wizard" && places.groups.length > 0 && ticked > 0 && (
        <div className="banner info">
          <Icon name="obs" />
          <div className="grow">
            <b>{note.title}</b>
            <span>{note.text}</span>
          </div>
        </div>
      )}
      {host === "studio" && anyMoves && (
        <p className="small dim si-note">
          Your layouts are kept as they are; they just show on fewer scenes. Take it all out again puts the scenes back on them.
        </p>
      )}
    </>
  );
}

/** The OBS scenes ticked, by UUID, for apply's `v1.places` or `settingsImport.place`. */
export const tickedScenes = (places: SettingsImportPlaces, unticked: ReadonlySet<string>): string[] =>
  places.groups.filter((g) => !unticked.has(g.key)).flatMap((g) => g.scenes.map((s) => s.uuid));

// ---------------------------------------------------------------------------------------------
// W-25 and S-30 from V1: what came across, the theme, and V1's sources in OBS.
// ---------------------------------------------------------------------------------------------

const LEFT_SHOWN = 12;

export function V1DoneBody({
  host,
  record,
  onRecord,
  onSave,
  saving,
  onTakeOut,
  only,
}: {
  host: ImportHost;
  record: ImportRecordView;
  /** The record after a change made here (the theme switched to, V1's sources hidden). */
  onRecord: (record: ImportRecordView) => void;
  onSave: () => void;
  saving: boolean;
  /** The Studio's "Take it all out again"; none in the wizard. */
  onTakeOut?: () => void;
  /** S-25 "Place them": only the layouts and V1's sources. */
  only?: "places";
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const v1 = record.v1 ?? null;
  const [switching, setSwitching] = useState(false);
  const [hiding, setHiding] = useState(false);
  const [notNow, setNotNow] = useState(false);
  const [hideProblem, setHideProblem] = useState<string | null>(null);
  const live = record.canUndo;
  const inDefault = v1InDefault(useTopic("gameLayouts.state"));
  const lines =
    only === "places" ? record.lines.filter((l) => l.kind === "layouts" || (l.kind === "note" && l.title === "Not every scene was placed")) : record.lines;

  const reread = async (): Promise<void> => {
    const { last } = await bridge.request("settingsImport.last", {});
    if (last) onRecord(last);
  };
  const switchTo = async (): Promise<void> => {
    if (!v1?.theme) return;
    setSwitching(true);
    try {
      await bridge.request("overlayTheme.use", { theme: v1.theme.id });
      // Read back: "In use" only from what the Core says now (lesson 57).
      await reread();
    } catch (err) {
      toaster.show({ kind: "problem", title: `${v1.theme.name} is not in use`, text: errorText(err) });
    } finally {
      setSwitching(false);
    }
  };
  const hide = async (): Promise<void> => {
    setHiding(true);
    setHideProblem(null);
    try {
      const done = await bridge.request("settingsImport.hideV1", {});
      onRecord(done.last);
      setHideProblem(done.problem);
    } catch (err) {
      setHideProblem(errorText(err));
    } finally {
      setHiding(false);
    }
  };

  const ticks = (
    <div className="card tick-list si-ticks">
      {lines.length === 0 && (
        <div>
          <Icon name="min" className="no" />
          <div className="grow">
            <b>Nothing came in</b>
          </div>
        </div>
      )}
      {lines.map((line) => {
        const later = line.kind === "layouts" && line.detail === "Not placed yet";
        const note = line.kind === "note";
        return (
          <div key={`${line.kind}-${line.title}`}>
            <Icon name={later ? "clock" : note ? "alert" : "check"} className={later ? "no" : note ? "si-warn" : "ok"} />
            <div className="grow">
              <b>{line.title}</b>
              <div className="muted small">
                {line.detail}
                {/* Where to find them, when that isn't what is on stream (decision 77). */}
                {live && inDefault && line.kind === "layouts" && !later && ` · ${inDefault}`}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  const theme = live && only !== "places" && v1?.theme && (
    <div className="card col si-theme">
      <div className="row">
        <Icon name="palette" className="si-accent" />
        <b className="grow">Theme: {v1.theme.name}</b>
        <span className={v1.theme.inUse ? "chip good" : "chip"}>{v1.theme.inUse ? "In use" : "Not in use yet"}</span>
      </div>
      <span className="small muted">
        {v1.theme.inUse
          ? `${v1.theme.name} is your look now, and your alerts use the ${v1.set?.name ?? v1.theme.name} set.`
          : host === "wizard"
            ? `Uses the ${v1.set?.name ?? v1.theme.name} set.`
            : `You use ${v1.themeBefore} now. Switching makes ${v1.theme.name} your look, and your alerts use the ${v1.set?.name ?? v1.theme.name} set.`}
      </span>
      {host === "wizard" ? (
        // The look is chosen once, in the Theme step, where this theme is listed first and ticked (UX-053).
        <span className="small dim">{v1.theme.inUse ? "You can switch back in Studio › Look › Themes." : "You choose your look in the Theme step, next."}</span>
      ) : (
        <div className="row">
          {!v1.theme.inUse && (
            <Button label={`Switch to ${v1.theme.name}`} asWritten icon="sparkle" variant="primary" busy={switching} onClick={() => void switchTo()} />
          )}
          <span className="small dim">Switch back in Look › Themes.</span>
        </div>
      )}
    </div>
  );

  const sources = live && v1 && v1.places === "placed" && v1.sourceCount > 0 && !notNow && (
    <>
      <h4 aria-level={2}>V1&apos;s sources in OBS</h4>
      <div className="card col si-sources">
        <span className="small muted">
          {host === "wizard"
            ? "While V1 isn't running, these show nothing. Hide them so only ShowSteward shows. Hidden, not deleted: click the eye beside one in OBS to show it again."
            : "While V1 isn't running, these show nothing. Hidden, not deleted: click the eye beside one in OBS to show it again."}
        </span>
        <div className="srclist">
          {v1.sources.map((s) => (
            <div key={s.scene}>
              <b>{s.scene}</b>
              <span>{s.names.join(", ")}</span>
            </div>
          ))}
        </div>
        {hideProblem && <span className="small si-warn">{hideProblem}</span>}
        <div className="row">
          {v1.hidden ? (
            <Button label="Hidden in OBS" icon="check" size="sm" disabled />
          ) : (
            <>
              <Button label={`Hide these ${v1.sourceCount} in OBS`} icon="eyeoff" variant="primary" size="sm" busy={hiding} onClick={() => void hide()} />
              <Button label="Not now" variant="ghost" size="sm" onClick={() => setNotNow(true)} />
            </>
          )}
        </div>
      </div>
    </>
  );

  const withTakeOut = onTakeOut !== undefined && live && only !== "places";
  const takeOutCard = (
    <div className="card col si-takeout">
      <b>Take it all out again</b>
      <span className="small muted">Takes out everything listed here, and puts back what it changed. You see the whole list first.</span>
      <div className="row">
        <Button label="Take it all out again" icon="trash" variant="danger" size="sm" onClick={onTakeOut} />
        <Button label="Save the list" icon="download" size="sm" busy={saving} onClick={onSave} />
      </div>
    </div>
  );

  const left = record.leftBehind;
  const leftBehind = only !== "places" && (
    <>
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
    </>
  );

  return (
    <div className="grid g2 si-done">
      <div className="col">
        {ticks}
        {theme}
      </div>
      <div className="col">
        {sources}
        {/* S-30: Take it all out again under V1's sources, where it can be seen; Left behind after it. */}
        {withTakeOut && takeOutCard}
        {leftBehind}
        {!withTakeOut && only !== "places" && (
          <div className="row">
            <Button label="Save the list" icon="download" size="sm" busy={saving} onClick={onSave} />
            <span className="small dim">A text file of all of it, with the reasons.</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** The Studio's "You are live" (S-30): only while the stream is live. */
export function LiveBanner({ connection }: { connection: ConnectionState | null }): ReactElement | null {
  const stream = useTopic("stream.live");
  if (connection !== "connected" || stream?.live !== true) return null;
  return (
    <div className="banner warn" role="status">
      <span className="dot live" aria-hidden="true" />
      <div className="grow">
        <b>You are live</b>
        <span>Switching to Intermission and hiding V1&apos;s sources change what viewers see straight away.</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// S-30 "Take it all out again", from V1: the whole list first.
// ---------------------------------------------------------------------------------------------

/**
 * Asks before anything is taken out, naming everything the yes takes out or puts back
 * (`settingsImport.undoPreview`; lesson 99), and what is kept because it changed since. Focus
 * starts on Cancel. `onDone(true)` only for "Take it all out".
 */
export function TakeOutDialog({ source, backup, onDone }: { source: string; backup: boolean; onDone: (confirmed: boolean) => void }): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<SettingsImportUndoPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    bridge.request("settingsImport.undoPreview", {}).then(
      (p) => live && setPreview(p),
      (err: unknown) => live && setProblem(errorText(err)),
    );
    return () => {
      live = false;
    };
  }, [bridge]);
  return (
    <Dialog
      ref={dialog}
      question
      className="dialog wide si-out"
      labelledBy={`${id}-t`}
      describedBy={`${id}-d`}
      onClose={(value) => onDone(value === "confirm")}
    >
      <h2 id={`${id}-t`}>Take out what came from {source}?</h2>
      <p id={`${id}-d`}>Everything the import made goes, and what it changed is put back as it was before.</p>
      {problem && <Banner tone="bad" title="What it would take out could not be read" text={problem} asWritten />}
      {!preview && !problem && (
        <div className="row muted small" role="status">
          <span className="spin" aria-hidden="true" /> Checking each thing…
        </div>
      )}
      {preview && (
        <div className="panel">
          <div className="outlist">
            {preview.lines.map((l) => (
              <div key={l.title}>
                <b>{l.title}</b>
                <span>{l.detail}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {preview && preview.kept.length > 0 && (
        <div className="banner warn">
          <Icon name="alert" />
          <div className="grow">
            <b>Changed since, so kept</b>
            {/* Each with its own reason, from the Core: what was changed and when, or what still uses it. */}
            {preview.kept.map((k, i) => (
              <span key={`${k.name}-${i}`}>
                {k.name.charAt(0).toUpperCase() + k.name.slice(1)}: {k.why}
              </span>
            ))}
          </div>
        </div>
      )}
      {backup && <p className="small">A backup is taken first, as when it came in.</p>}
      <div className="row end">
        <Button label="Cancel" variant="ghost" autoFocus onClick={() => dialog.current?.close("")} />
        <Button label="Take it all out" variant="danger" disabled={!preview} onClick={() => dialog.current?.close("confirm")} />
      </div>
    </Dialog>
  );
}
