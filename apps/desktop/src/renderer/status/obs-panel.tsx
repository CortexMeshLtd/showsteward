/**
 * The OBS panel (mock-up D-17; tasks 3.1, 3.5, 3.6). Its head: the state chip, the scene on air as
 * a menu to switch scenes, the stream and REC timers and Details. Details: bitrate, dropped
 * frames, FPS, CPU and memory, encoder and render lag, then the mic line, ShowSteward's source in
 * the scene on air, the free disk space and the OBS version. While OBS is not connected its body
 * says why, with the one next step (and the password field when OBS asks for one).
 *
 * Self-contained: one of the dashboard's panels (D-01). State comes from the Core on
 * `obs.state`; the topic leaves out figures that change on every poll, so while Details is open
 * the panel asks `obs.getState` every two seconds and hands the answer back through `onFresh`.
 * The password goes to the Core once and is cleared from the field straight away.
 *
 * Decision record 61: once each overlay layout has its own source, the sources line names the layout of
 * the scene on air ("Overlay (Gameplay) and Music connected"), read from `overlayLayouts.state`, and
 * the button under it is X-20's: Put it back, or Give it a layout. Before the swap it is as it was.
 *
 * UX-042: beside another panel in a row it has that panel's height, so with Details closed it shows a summary there:
 * the scene on air as its menu, with its whole name, recording, the streaming time, dropped frames, fps and CPU, and
 * the mic when it is muted. In a column, where it is only its head, the scene menu stays in the head (UX-009).
 */
import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { MusicRouting, ObsWindowState } from "@showsteward/protocol";
import { Button, Chip, Field, Icon, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { GetObs, OlderObsBanner, useObsVersion } from "../connections/obs-version.js";
import { obsDownLook } from "../connections/connections-format.js";
import { PanelFrameContext, PanelHead, useHeadOnly, type HeadAction } from "../dashboard/panel-frame.js";
import { useSetupLink } from "../setup/setup-links.js";
import { MenuButton, type MenuItem } from "@showsteward/ui";
import { onAirProblem, overlayLine } from "../dashboard/overlay-scene-format.js";
import { OnAirFix, useOnAirDialog } from "../dashboard/overlay-scene-ui.js";
import type { LayoutsData } from "../overlays/overlay-frame.js";
import {
  ADD_OVERLAY_FAILED,
  addOverlayOutcome,
  detailTiles,
  diskSize,
  micLine,
  obsCardLook,
  obsNeverFound,
  obsPanelChip,
  recordChip,
  sourcesLine,
  streamChip,
  summaryLine,
  type ObsSourcesPlan,
} from "./obs-format.js";

/** How often Details asks for fresh figures; the Core reads OBS this often. */
export const DETAILS_POLL_MS = 2_000;

export interface ObsPanelProps {
  connection: ConnectionState | null;
  obs: ObsWindowState | null;
  /** Details shown (kept by the window, so a warning's Details button can open it). */
  detailsOpen: boolean;
  onDetailsOpen: (open: boolean) => void;
  /** Something asked to show Details (a warning's Details): the panel scrolls to it, focuses it and calls onRevealed. */
  reveal: boolean;
  onRevealed: () => void;
  /** A fresh state from `obs.getState`. */
  onFresh: (state: ObsWindowState) => void;
  /** The password field's text, kept while another screen shows. */
  password: string;
  onPassword: (text: string) => void;
  /** The overlay layouts and their sources in OBS (decision record 61). */
  overlayLayouts?: LayoutsData | null;
  /** "ShowSteward Music" in OBS; null while not known. */
  musicSource?: MusicRouting["source"] | null;
}

const errorText = (err: unknown): string => {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : "The background service did not answer. Try again.";
};

/** Milliseconds since `value` last changed, ticking every second while `tick` is true. */
function useSince(value: unknown, tick: boolean): number {
  const at = useRef({ value, time: Date.now() });
  if (at.current.value !== value) at.current = { value, time: Date.now() };
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!tick) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [tick]);
  return Math.max(0, now - at.current.time);
}

export function ObsPanel({
  connection,
  obs,
  detailsOpen,
  onDetailsOpen,
  reveal,
  onRevealed,
  onFresh,
  password,
  onPassword,
  overlayLayouts = null,
  musicSource = null,
}: ObsPanelProps): ReactElement {
  const bridge = useBridge();
  const setUp = useSetupLink();
  const toaster = useToaster();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [plan, setPlan] = useState<ObsSourcesPlan | null | "failed">(null);
  const [planAsked, setPlanAsked] = useState(0);
  const details = useRef<HTMLDivElement>(null);
  /** In an extra window (D-61), which has only panels: the dashboard's cards aren't there. */
  const elsewhere = useContext(PanelFrameContext)?.place === "window";
  // X-16: OBS 32's warning is here until Carry on; the OBS page keeps it.
  const obsVersion = useObsVersion(obs, connection);
  const older = obsVersion.look?.kind === "older" && obsVersion.look.asked ? obsVersion.look : null;
  // While the background service is gone, what it last said about OBS is not known to be so now.
  const gone = connection !== null && connection !== "connected";
  const connected = !gone && obs?.available === true && obs.status === "connected";
  const readings = connected ? obs.readings : null;
  const sceneUuid = connected ? (obs.currentScene?.uuid ?? null) : null;
  const since = useSince(readings, Boolean(readings && (readings.streaming || (readings.recording && !readings.recordPaused))));
  const layoutsState = overlayLayouts?.state ?? null;
  // Before the swap the one shared source is checked as it always was; after it, the layouts' state says.
  const perLayout = layoutsState?.perLayout === true;
  const onAirDialog = useOnAirDialog(overlayLayouts);
  // UX-042: whether it sits beside another panel in a row (and so has the room under its head for a summary).
  const section = useRef<HTMLElement>(null);
  const [inRow, setInRow] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every drawing: the board can move the panel without telling it; it only sets a changed value
  useLayoutEffect(() => {
    const row = section.current?.closest(".dash-cell")?.parentElement?.getAttribute("data-direction") === "row";
    if (row !== inRow) setInRow(row);
  });
  const summary = connected && !detailsOpen && inRow && readings !== null;
  const freshRef = useRef(onFresh);
  freshRef.current = onFresh;

  /** Resolves true when it worked. */
  async function busyWhile(key: string, title: string, send: () => Promise<unknown>): Promise<boolean> {
    setBusy((keys) => new Set(keys).add(key));
    try {
      await send();
      return true;
    } catch (err) {
      toaster.show({ kind: "problem", title, text: errorText(err) });
      return false;
    } finally {
      setBusy((keys) => {
        const next = new Set(keys);
        next.delete(key);
        return next;
      });
    }
  }

  // Fresh figures while Details is open.
  useEffect(() => {
    if (!detailsOpen || !connected) return;
    let current = true;
    const timer = setInterval(() => {
      bridge.request("obs.getState", {}).then(
        (state) => {
          if (current) freshRef.current(state);
        },
        () => {
          // Disconnected or OBS gone: the topic says so.
        },
      );
    }, DETAILS_POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [bridge, detailsOpen, connected]);

  // ShowSteward's own source: checked when Details opens, when the scene on air changes and after adding it.
  useEffect(() => {
    if (!connected || !detailsOpen || perLayout) return;
    let current = true;
    bridge.request("obs.planSources", {}).then(
      (result) => {
        if (current) setPlan(result);
      },
      () => {
        if (current) setPlan("failed");
      },
    );
    return () => {
      current = false;
    };
  }, [bridge, connected, detailsOpen, sceneUuid, planAsked, perLayout]);

  // A warning's Details button: show Details and take the keyboard there.
  const revealed = useRef(onRevealed);
  revealed.current = onRevealed;
  useEffect(() => {
    if (!reveal) return;
    const el = details.current;
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    el.focus({ preventScroll: true });
    revealed.current();
  }, [reveal, connected, detailsOpen]);

  function addOverlay(scene: NonNullable<ObsWindowState["currentScene"]>): Promise<boolean> {
    return busyWhile("add-overlay", ADD_OVERLAY_FAILED, async () => {
      const result = await bridge.request("obs.ensureSources", { scenes: [{ sceneUuid: scene.uuid }] });
      const outcome = addOverlayOutcome(result, scene.name);
      setPlanAsked((n) => n + 1);
      if (!outcome.ok) throw new Error(outcome.problem);
      toaster.show({ kind: "done", title: outcome.title });
    });
  }

  const passwordForm = (
    <form
      className="obs-password"
      onSubmit={(event) => {
        event.preventDefault();
        const input = event.currentTarget.querySelector("input");
        if (!password) {
          input?.focus();
          return;
        }
        void busyWhile("password", "ShowSteward could not save the OBS password", () => bridge.request("obs.configure", { password })).then((saved) => {
          if (saved) onPassword("");
        });
      }}
    >
      <Field label="OBS WebSocket password" help="In OBS, open the Tools menu, choose WebSocket Server Settings and click Show Connect Info to see it.">
        <input
          className="input"
          type="password"
          autoComplete="off"
          spellCheck="false"
          maxLength={200}
          value={password}
          onChange={(event) => onPassword(event.currentTarget.value)}
        />
      </Field>
      <Button label="Save and connect" icon="plug" size="sm" type="submit" busy={busy.has("password")} />
    </form>
  );

  // ---------- head ----------
  const chip = obs ? obsPanelChip(obs, !gone) : { label: "Checking…", tone: "neutral" as const };
  const rec = recordChip(readings, since);
  const stream = streamChip(readings, since);
  const scene = connected ? obs.currentScene : null;
  /** The scenes to switch to, the one on air ticked: the scene menu's, and its list in the More menu. */
  const sceneItems = (): MenuItem[] =>
    connected
      ? obs.scenes.map((s) => {
          const onAir = scene !== null && (s.uuid && scene.uuid ? s.uuid === scene.uuid : s.name === scene.name);
          return {
            label: s.name,
            checked: onAir,
            onSelect: () => {
              if (onAir) return;
              void busyWhile("scene", "OBS did not switch the scene", () =>
                bridge.request("obs.switchScene", s.uuid ? { sceneUuid: s.uuid } : { sceneName: s.name }),
              );
            },
          };
        })
      : [];
  const sceneMenu =
    connected && obs.scenes.length > 0 ? (
      <MenuButton
        label="Switch scene"
        heading="Switch scene"
        align="left"
        trigger={
          <button type="button" className="btn sm obs-scene-btn" title="Switch OBS scene" aria-label={`Scene on air: ${scene?.name ?? "none"}. Switch scene`}>
            {busy.has("scene") ? <span className="spinner sm" aria-hidden="true" /> : <Icon name="tv" size="sm" />}
            <span>{scene?.name ?? "No scene"}</span>
            <Icon name="down" size="sm" />
          </button>
        }
        items={sceneItems}
      />
    ) : null;

  const recChip = rec ? (
    <span className={rec.tone === "warn" ? "chip warn" : "chip"}>
      <span className={`dot ${rec.tone}`} />
      {rec.label}
      <span className="num">{rec.time}</span>
    </span>
  ) : null;
  const notRecording = connected && readings && !rec ? <span className="chip">Not recording</span> : null;
  // ---------- body ----------
  let body: ReactNode;
  if (gone) {
    body = <p className="muted small">OBS shows here again once ShowSteward's background service is back.</p>;
  } else if (!obs) {
    body = <p className="muted small">Checking the OBS connection…</p>;
  } else if (!connected) {
    const look = obsCardLook(obs);
    const action = look.action;
    body = obsNeverFound(obs) ? (
      <p className="muted small">
        Open OBS and ShowSteward will find it.{" "}
        <button type="button" className="linklike" onClick={() => setUp("obs", "#obs")}>
          Help me connect
        </button>
      </p>
    ) : (
      <>
        <p className={`obs-title ${look.tone}`}>
          {look.busy ? <span className="spinner sm" aria-hidden="true" /> : look.tone === "neutral" ? null : <Icon name="alert" size="sm" />}
          <b>{look.title}</b>
        </p>
        {/* The card at the top of the dashboard (X-01) says the rest; the panel doesn't say it again there (UX-034). */}
        <p className="muted small">{obsDownLook(obs) && !elsewhere ? "See the message at the top." : look.text}</p>
        {look.askPassword && passwordForm}
        {action && (
          <div className="obs-actions">
            {look.getObs && <GetObs size="sm" variant="primary" />}
            <Button
              label={action.label}
              asWritten
              icon={action.kind === "retry" ? "refresh" : "plug"}
              size="sm"
              busy={busy.has("obs-action")}
              onClick={() =>
                void busyWhile(
                  "obs-action",
                  action.kind === "retry" ? "ShowSteward could not try again" : "ShowSteward could not switch the OBS connection on",
                  () => (action.kind === "retry" ? bridge.request("obs.retry", {}) : bridge.request("obs.configure", { enabled: true })),
                )
              }
            />
          </div>
        )}
      </>
    );
  } else {
    const look = obsCardLook(obs);
    const mic = micLine(obs.mics);
    const shared = sourcesLine(plan, sceneUuid);
    const sources = overlayLine(layoutsState, musicSource) ?? shared;
    const problem = perLayout ? onAirProblem(layoutsState) : null;
    body = (
      <>
        {older && <OlderObsBanner major={older.major} onCarryOn={obsVersion.carryOn} />}
        {look.text && <p className="muted small">{look.text}</p>}
        {summary && readings && (
          <div className="obs-summary" id="obs-summary">
            <div className="row obs-summary-top">
              {sceneMenu}
              {recChip ?? notRecording}
            </div>
            <p className="small muted num obs-summary-line">{summaryLine(readings, since)}</p>
            {(mic.tone === "bad" || sources.tone === "warn") && (
              <p className="small obs-summary-line obs-summary-warn">
                <Icon name={mic.tone === "bad" ? "micoff" : "layers"} size="sm" />
                {mic.tone === "bad" ? `${mic.text} · ${sources.text}` : sources.text}
              </p>
            )}
          </div>
        )}
        {detailsOpen && (
          <div className="obs-detail" id="obs-detail" ref={details} tabIndex={-1} role="group" aria-label="OBS details">
            {readings ? (
              <div className="obs-tiles">
                {detailTiles(readings, obs.warnings).map((t) => (
                  <div key={t.label} className={t.tone === "neutral" ? "tile" : `tile ${t.tone}`}>
                    <span>{t.label}</span>
                    <b className="num">{t.value}</b>
                    <small>{t.note}</small>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">Waiting for the first figures from OBS…</p>
            )}
            <p className="obs-lines small muted">
              <span className={mic.tone === "bad" ? "bad" : undefined}>
                <Icon name={mic.tone === "bad" ? "micoff" : "mic"} size="sm" />
                {mic.text}
              </span>
              <span className={sources.tone === "warn" ? "warn" : undefined}>
                <Icon name="layers" size="sm" />
                {sources.text}
              </span>
              {stream && (
                <span className={stream.tone === "warn" ? "warn" : undefined}>
                  {stream.label}
                  {stream.time && <span className="num">{` ${stream.time}`}</span>}
                </span>
              )}
              {readings?.diskFreeMb != null && <span>{diskSize(readings.diskFreeMb)} free</span>}
              {obs.version && <span>OBS {obs.version.obs}</span>}
            </p>
            {perLayout ? (
              problem &&
              overlayLayouts && (
                <div className="obs-actions">
                  <OnAirFix problem={problem} layouts={overlayLayouts} testId="d17-overlay-put-back" onPutBack={onAirDialog.open} />
                </div>
              )
            ) : scene ? (
              <div className="obs-actions">
                <Button
                  label="Add the overlay to this scene"
                  icon="plug"
                  size="sm"
                  variant={shared.canAdd ? "primary" : "default"}
                  busy={busy.has("add-overlay")}
                  onClick={() => void addOverlay(scene)}
                />
              </div>
            ) : null}
          </div>
        )}
      </>
    );
  }
  const hasBody = summary || !connected || detailsOpen || older !== null || (connected && obs.scenes.length === 0);
  useHeadOnly(!hasBody);
  const toggleDetails = (): void => onDetailsOpen(!detailsOpen);
  const actions: HeadAction[] = [];
  if (sceneMenu && !summary)
    actions.push({
      key: "scene",
      priority: 30,
      render: () => sceneMenu,
      menu: () => [
        {
          label: "Switch scene",
          icon: "tv",
          hint: scene?.name,
          submenu: () => sceneItems(),
        },
      ],
    });
  // "Not recording" is only a note: with no room it goes, and nothing is lost. REC, while it runs, is a chip that stays.
  if (notRecording && !summary) actions.push({ key: "not-recording", priority: 5, render: () => notRecording, menu: () => [] });
  if (connected)
    actions.push({
      key: "details",
      priority: 20,
      // Short of room it is its arrow alone, named Details, before it would go into the More menu.
      shortens: true,
      render: (short) => (
        <button
          type="button"
          className={short ? "btn ghost icon sm" : "btn ghost sm"}
          aria-label={short ? "Details" : undefined}
          title={short ? (detailsOpen ? "Hide details" : "Details") : undefined}
          aria-expanded={detailsOpen}
          aria-controls={detailsOpen ? "obs-detail" : undefined}
          onClick={toggleDetails}
        >
          {!short && <span>Details</span>}
          <Icon name={detailsOpen ? "up" : "down"} size="sm" />
        </button>
      ),
      menu: () => [{ label: detailsOpen ? "Hide details" : "Details", icon: detailsOpen ? "up" : "down", onSelect: toggleDetails }],
    });

  return (
    <section className="panel obs-panel live-data" aria-labelledby="obs-title" ref={section}>
      {onAirDialog.dialog}
      <PanelHead
        titleId="obs-title"
        title="OBS"
        chips={
          <>
            <Chip tone={chip.tone} dot>
              {chip.label}
            </Chip>
            {!summary && recChip}
          </>
        }
        actions={actions}
        measure={`${scene?.name ?? ""}|${rec?.label ?? ""}|${chip.label}|${detailsOpen}`}
      />
      {hasBody && (
        <div className="panel-body obs-body" aria-live={connected ? undefined : "polite"}>
          {body}
        </div>
      )}
    </section>
  );
}
