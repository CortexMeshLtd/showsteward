/**
 * S-23 Diagnostics (Studio, App): the Core's health checks (the `diagnostics.health` topic, and
 * diagnostics.getHealth when the page opens and for "Run checks again"), the recent log as the Core keeps it (redacted),
 * the log folder, and the support bundle (X-10's "Still stuck?"): a zip saved where the streamer
 * chooses, with secrets removed by the diagnostics module. Under the checks, the background service
 * itself (app.getStatus): its version, Node's, the protocol, and how long it has been running.
 *
 * While the background service is gone, it heads the list as a problem of its own, and what the
 * others last found is greyed with the time they ran: they are not known to hold now.
 *
 * A check gets a Fix button only where the Core has an action that fixes it (healthFix): connecting
 * to OBS again, signing in to Twitch again, or adding the overlay to the scene on air (the OBS
 * panel's "Add the overlay to this scene", with its messages). Nothing else is offered as a fix.
 *
 * Decision 62 (UX-096, UX-097): problems first, then warnings, then what is not set up (grey, apart from Pass), and the
 * passed checks folded into one line that opens them. The tiles jump to their rows. A row that offers Fix is a warning.
 * Create a support bundle sits at the top beside Run checks again.
 *
 * Decision 61: with a source for each layout, the overlay check also says how each layout's source is
 * (from `overlayLayouts.state`), under the Core's own reason, and its Fix opens X-20 for what is wrong
 * (the scene on air first) in place of adding the one shared source.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { AppStatus, HealthReport, LogView, RecentLog } from "@showsteward/protocol";
import { Button, Chip, Icon, PageColumns, PageHeader, Segmented, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import type { BundleSaved } from "../../bridge/app-pages-api.js";
import { useBridge, useTopic } from "../bridge.js";
import { copyText, errorText, useLoaded } from "./app-pages-data.js";
import {
  CHECK_LOOK,
  checkChip,
  checksToast,
  checkTitle,
  healthFix,
  healthTotals,
  logText,
  orderedChecks,
  OVERLAY_CHECK,
  passedNames,
  shownChecks,
  withFix,
} from "./app-pages-format.js";
import { useHealthFixRunner } from "./health-fix-runner.js";
import { useLayouts } from "../overlays/overlay-frame.js";
import { LayoutProblemDialog } from "../states/layout-overlay.js";
import { layoutProblems, layoutsCheckLine, putBackTarget, type LayoutProblem } from "../states/layout-overlay-format.js";
import { timeOfDay } from "../clock.js";
import { useNow } from "../connections/use-now.js";
import { useMusicTopic } from "../music/topics.js";
import { LOOKS_CHECK } from "../overlays/look-routes.js";
import { duration } from "../status/format.js";

const VIEWS: readonly { key: LogView; label: string }[] = [
  { key: "warnings", label: "Warnings" },
  { key: "everything", label: "Everything" },
];

export function DiagnosticsView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const offline = connection !== "connected";
  const topic = useTopic("diagnostics.health");
  const obs = useTopic("obs.state");
  const auth = useTopic("twitch.auth");
  // A donation service and Plex have Fix buttons of their own (healthFix).
  const donations = useTopic("donations.state");
  const looks = useTopic("widgetLooks.state");
  const alertLooks = useTopic("alertLooks.state");
  const plex = useMusicTopic("plex.state");
  const { fixing, run: fix, dialog: fixDialog } = useHealthFixRunner();
  const layouts = useLayouts(connection);
  const perLayout = layouts.state?.perLayout === true;
  const problems = layoutProblems(layouts.state);
  const onAir = putBackTarget(layouts.state);
  // X-20 for the overlay check's Fix: the scene on air's problem first, else the first there is.
  const layoutFix = offline || !perLayout ? null : onAir !== "obs" ? onAir : (problems[0] ?? null);
  const layoutLine = layoutsCheckLine(layouts.state);
  const [x20Problem, setX20] = useState<LayoutProblem | null>(null);
  const [asked, setAsked] = useState<HealthReport | null>(null);
  // The topic only carries changes, so the page asks once when it opens.
  const [opened] = useLoaded<HealthReport>(() => bridge.request("diagnostics.getHealth", {}), connection);
  const report =
    [topic, asked, opened.kind === "ready" ? opened.value : null].filter((r): r is HealthReport => r !== null).sort((a, b) => b.checkedAt - a.checkedAt)[0] ??
    null;
  const [view, setView] = useState<LogView>("warnings");
  const [log, reloadLog] = useLoaded<RecentLog>(() => bridge.request("diagnostics.recentLog", { view, limit: 200 }), connection);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [showPassed, setShowPassed] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void reloadLog();
  }, [view, reloadLog]);

  const runChecks = async (): Promise<void> => {
    setChecking(true);
    try {
      const fresh = await bridge.request("diagnostics.getHealth", {});
      setAsked(fresh);
      toaster.show({ kind: "done", title: checksToast(fresh) });
      void reloadLog();
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not run the checks", text: errorText(err) });
    } finally {
      setChecking(false);
    }
  };

  const copyLog = async (): Promise<void> => {
    if (log.kind !== "ready") return;
    const copied = await copyText(log.value.lines.map(logText).join("\n"));
    toaster.show(copied ? { kind: "done", title: "Log copied" } : { kind: "problem", title: "Could not copy", text: "Open the log folder instead." });
  };

  const openLogs = (): void =>
    void bridge.appPages.open("logs").catch((err: unknown) => toaster.show({ kind: "problem", title: "Could not open the log folder", text: errorText(err) }));

  const saveBundle = async (): Promise<void> => {
    setSaving(true);
    let saved: BundleSaved | null;
    try {
      saved = await bridge.appPages.saveBundle();
    } catch (err) {
      toaster.show({ kind: "problem", title: "Could not create the support bundle", text: errorText(err) });
      return;
    } finally {
      setSaving(false);
    }
    if (!saved) return;
    if (saved.result.saved)
      toaster.show({
        kind: "done",
        title: `Support bundle saved to ${saved.folder}`,
        text: saved.name,
        action: { label: "Show it", run: () => void bridge.appPages.showBundle().catch(() => undefined) },
      });
    else toaster.show({ kind: "problem", title: "Could not save the support bundle", text: saved.result.error ?? "" });
  };

  // Each row with what its Fix would do, and its state as shown: a row that offers Fix is a warning (UX-097).
  const rows = orderedChecks(
    shownChecks(report, connection).map(({ check, old }) => {
      const overlayCheck = check.name === OVERLAY_CHECK && !old;
      // One shared source is not what a layout needs: X-20 says what to do instead.
      const remedy = offline || (perLayout && check.fix === "add-overlay") ? null : healthFix(check, obs, auth, { donations, plex, looks, alertLooks });
      const x20 = overlayCheck && layoutFix ? layoutFix : null;
      return { check: withFix(check, !old && (remedy !== null || x20 !== null)), old, overlayCheck, remedy, x20 };
    }),
  );
  const passed = rows.filter((r) => r.check.state === "ok");
  const shown = showPassed ? rows : rows.filter((r) => r.check.state !== "ok");
  const gone = connection !== null && offline;
  const totals = report || gone ? healthTotals({ checks: rows.map((r) => r.check) }) : null;
  /** A tile's jump: to the first row in that state (opening the passed ones first). */
  const jumpTo = (state: "failed" | "degraded" | "off" | "ok"): void => {
    if (state === "ok") setShowPassed(true);
    requestAnimationFrame(() => {
      const row = listRef.current?.querySelector<HTMLElement>(`[data-state="${state}"]`);
      if (!row) return;
      row.scrollIntoView({ block: "nearest" });
      row.focus();
    });
  };
  const checkedAt = report ? timeOfDay(report.checkedAt) : "";
  // What the totals held when the background service went away.
  const asOf = gone && report ? `as of ${checkedAt}` : null;

  return (
    <div className="ap-page">
      <PageHeader
        title="Diagnostics"
        headingId="diagnostics-title"
        lead="A health check of everything ShowSteward depends on, and what to send if you need help."
        actions={
          <>
            <Button label="Create a support bundle" icon="download" busy={saving} disabled={offline} onClick={() => void saveBundle()} />
            <Button label="Run checks again" icon="refresh" busy={checking} disabled={offline} onClick={() => void runChecks()} />
          </>
        }
      />

      <PageColumns className="ap-cols">
        <div className="ap-checks">
          <div className="grid g3 ap-tiles" role="group" aria-label="Health check totals">
            <Tile
              label="Problems"
              count={totals?.problems}
              tone={totals && totals.problems > 0 ? "bad" : null}
              note={totals && totals.problems > 0 ? "something isn't working" : "nothing is broken"}
              onJump={totals && totals.problems > 0 ? () => jumpTo("failed") : null}
            />
            <Tile
              label="Warnings"
              count={report ? totals?.warnings : undefined}
              tone={totals && totals.warnings > 0 ? "warn" : null}
              note={asOf ?? (gone ? "not known" : totals && totals.warnings > 0 ? "worth a look" : "none")}
              onJump={totals && totals.warnings > 0 ? () => jumpTo("degraded") : null}
            />
            <Tile
              label="Not set up"
              count={report ? totals?.notSetUp : undefined}
              tone={null}
              note={asOf ?? (gone ? "not known" : "off until you connect them")}
              onJump={totals && totals.notSetUp > 0 ? () => jumpTo("off") : null}
            />
            <Tile
              label="Passed"
              count={report ? totals?.passed : undefined}
              tone={null}
              note={asOf ?? (gone ? "not known" : report ? `checked at ${checkedAt}` : "checking…")}
              onJump={totals && totals.passed > 0 ? () => jumpTo("ok") : null}
            />
          </div>

          <section className="panel" aria-label="Health checks">
            {rows.length === 0 ? (
              <p className="panel-body muted">Checking…</p>
            ) : (
              <div className="list" role="list" ref={listRef}>
                {shown.map(({ check, old, overlayCheck, remedy, x20 }) => {
                  const look = CHECK_LOOK[check.state];
                  return (
                    <div className={old ? "item ap-old" : "item"} role="listitem" key={check.name} data-state={check.state} tabIndex={-1}>
                      <span className={old ? "ap-check" : `ap-check ${look.tone}`}>
                        <Icon name={look.icon} />
                      </span>
                      <div className="grow">
                        <div className="t">{checkTitle(check)}</div>
                        <div className="s">{check.reason}</div>
                        {overlayCheck && layoutLine && (
                          <div className="s" data-testid="diag-layout-sources">
                            {layoutLine}
                          </div>
                        )}
                      </div>
                      {old && <span className="small muted num">as of {checkedAt}</span>}
                      <Chip tone={old ? undefined : look.tone}>{checkChip(check)}</Chip>
                      {remedy && (
                        <Button
                          label={check.name === LOOKS_CHECK ? remedy.says : "Fix"}
                          size="sm"
                          aria-label={check.name === LOOKS_CHECK ? "See why the built-in HTML is showing" : `Fix: ${remedy.says}`}
                          title={remedy.says}
                          busy={fixing === check.name}
                          onClick={() => void fix(check.name, remedy)}
                        />
                      )}
                      {x20 && (
                        <Button
                          label="Fix"
                          size="sm"
                          aria-label="Fix: put the overlay right in OBS"
                          title="Put the overlay right in OBS"
                          data-testid="diag-layout-fix"
                          onClick={() => setX20(x20)}
                        />
                      )}
                    </div>
                  );
                })}
                {passed.length > 0 && (
                  <div className="item ap-passed-fold" role="listitem">
                    <span className="ap-check good">
                      <Icon name="check" />
                    </span>
                    <div className="grow">
                      <b>
                        {passed.length} {passed.length === 1 ? "check" : "checks"} passed
                      </b>{" "}
                      {!showPassed && <span className="small muted">{passedNames(passed.map((r) => r.check))}</span>}
                    </div>
                    <Button
                      label={showPassed ? "Hide them" : "Show them"}
                      variant="ghost"
                      size="sm"
                      aria-expanded={showPassed}
                      onClick={() => setShowPassed((on) => !on)}
                    />
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <BackgroundService connection={connection} />

        <div className="ap-log-part">
          <div className="row ap-log-head">
            <h2 className="grow" id={`${ids}-log`}>
              Recent log
            </h2>
            <Segmented
              label="Show"
              options={VIEWS.map((v) => ({ label: v.label }))}
              value={VIEWS.findIndex((v) => v.key === view)}
              onChange={(i) => setView(VIEWS[i]?.key ?? "warnings")}
            />
            <Button
              label="Copy"
              icon="copy"
              variant="ghost"
              size="sm"
              disabled={log.kind !== "ready" || log.value.lines.length === 0}
              onClick={() => void copyLog()}
            />
            <Button label="Open log folder" icon="folder" variant="ghost" size="sm" onClick={openLogs} />
          </div>
          <section className="panel" aria-labelledby={`${ids}-log`}>
            {log.kind === "loading" ? (
              <p className="panel-body muted">Reading the log…</p>
            ) : log.kind === "failed" ? (
              <p className="panel-body muted">{log.reason}</p>
            ) : log.value.lines.length === 0 ? (
              <p className="panel-body muted">{view === "warnings" ? "No warnings or problems since ShowSteward started." : "Nothing logged yet."}</p>
            ) : (
              <div className="ap-log mono" role="log" tabIndex={0} aria-labelledby={`${ids}-log`}>
                {log.value.lines.map((line, i) => (
                  <div key={`${line.time}-${i}`} className={line.level === "warn" || line.level === "error" ? "w" : undefined}>
                    {logText(line)}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <section className="card row ap-bundle" aria-labelledby={`${ids}-bundle`}>
          <Icon name="package" size="xl" className="ap-bundle-icon" />
          <div className="grow">
            <h3 id={`${ids}-bundle`}>Create a support bundle</h3>
            <p className="small muted">
              One zip file with the recent logs, the errors ShowSteward's windows logged, these check results and your settings. Sign-in tokens, passwords,
              keys, email addresses and your Windows user name are removed before it is saved, and the lists about your viewers are left out. The file is saved
              locally on your computer and nothing is sent anywhere, so we have no access to it unless you choose to give it to us. You can open it first to see
              what is inside.
            </p>
          </div>
          <Button label="Create bundle" icon="download" variant="ghost" busy={saving} disabled={offline} onClick={() => void saveBundle()} />
        </section>
      </PageColumns>
      {x20Problem && layouts.state && <LayoutProblemDialog problem={x20Problem} state={layouts.state} settle={layouts.settle} onClose={() => setX20(null)} />}
      {fixDialog}
    </div>
  );
}

/** The background service's facts. "Running for" counts on from when they were read. */
function BackgroundService({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const [read, setRead] = useState<{ status: AppStatus; at: number } | null>(null);
  const [status] = useLoaded<AppStatus>(() => bridge.request("app.getStatus", {}), connection);
  useEffect(() => {
    if (status.kind === "ready") setRead({ status: status.value, at: Date.now() });
  }, [status]);
  const now = useNow(read && connection === "connected" ? 1_000 : null);
  const facts = connection === "connected" ? (read?.status ?? null) : null;
  return (
    <section className="card ap-service" aria-labelledby={`${ids}-service`}>
      <h2 id={`${ids}-service`}>Background service</h2>
      <dl className="facts">
        <dt>Version</dt>
        <dd className="num">{facts ? facts.versions.app : "–"}</dd>
        <dt>Node</dt>
        <dd className="num">{facts ? facts.versions.node : "–"}</dd>
        <dt>Protocol</dt>
        <dd className="num">{facts ? String(facts.protocolVersion) : "–"}</dd>
        <dt>Running for</dt>
        <dd className="num">{facts && read ? duration(facts.uptimeSeconds + Math.max(0, now - read.at) / 1000) : "–"}</dd>
      </dl>
    </section>
  );
}

/** One of S-23's totals; a button that jumps to its rows when there are any (UX-096). */
function Tile({
  label,
  count,
  tone,
  note,
  onJump,
}: {
  label: string;
  count: number | undefined;
  tone: "warn" | "bad" | null;
  note: string;
  onJump: (() => void) | null;
}): ReactElement {
  const body = (
    <>
      <span>{label}</span>
      <b>{count ?? "–"}</b>
      <small>{note}</small>
    </>
  );
  const className = tone ? `tile ${tone}` : "tile";
  return onJump ? (
    <button type="button" className={`${className} ap-tile-jump`} aria-label={`${label}: ${count ?? 0}. Show them`} onClick={onJump}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}
