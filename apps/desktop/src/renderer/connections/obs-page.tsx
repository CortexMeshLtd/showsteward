/**
 * S-04 OBS and S-05 ShowSteward's sources in OBS (Studio, Connections).
 *
 *   S-04  the connection: its state (with the countdown to the next try), Reconnect, where OBS is
 *         (this PC only: the overlay server answers on this computer alone), the address and port
 *         (found in OBS's own settings, or set here), the password (read from OBS's settings, or
 *         typed once), and "Connect when ShowSteward starts" (the `obs` area's enabled). When OBS
 *         can't be reached it shows how to switch OBS's remote control on (obs.getServerGuide).
 *         An OBS older than 33 gets X-16 (obs-version.tsx).
 *   S-05  ShowSteward's overlay sources. Decision 61: a source for each layout, one row each with its
 *         scenes ("added by you", hidden with Show it, taken out with Put it back), its address with
 *         Copy, X-20's problems (states/layout-overlay.tsx) and Repair; from `overlayLayouts.state`.
 *         Before the one-time swap (`perLayout` false), the one "ShowSteward Overlay" source as before:
 *         its state, the scenes that show it and those it went missing from, Repair, "Add to another
 *         scene" and "Remove from OBS"; from obs.planSources (scenes, canvas) and the `obs.sources`
 *         check (missing scenes, X-05). Check again either way, for the music too.
 *         Then "ShowSteward Music" (music-source-card.tsx): its scenes, Add, Repair, Add to another scene,
 *         Remove from OBS, and the music page's address with Copy, from `music.routing`.
 *
 * Under both, "Made by ShowSteward" (decision record 20, obs-built.tsx): what assistants built in OBS, with Remove;
 * shown once something was made.
 */
import { useCallback, useEffect, useId, useState, type ReactElement } from "react";
import type { AppContract, MethodResult, ObsWindowState } from "@showsteward/protocol";
import { Badge, Banner, Button, Chip, Icon, PageColumns, PageHeader, Segmented, SettingRow, Switch, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { ObsHelpBanner } from "./obs-helper.js";
import { ObsPasswordForm } from "./obs-parts.js";
import { ObsVersionNotice } from "./obs-version.js";
import { MusicSourceCard, useMusicRouting } from "./music-source-card.js";
import { musicSourceChip } from "../states/music-source-format.js";
import { timeOfDay } from "../clock.js";
import { MenuButton } from "../commands/commands-ui.js";
import { obsCardLook } from "../status/obs-format.js";
import { countdownWords, ensureWords, obsConnectedLine, obsVersionLook, overlayChip, secondsUntil } from "./connections-format.js";
import { errorWords } from "./twitch-shared.js";
import { useNow } from "./use-now.js";
import { MadeByShowSteward } from "./obs-built.js";
import { copyText } from "../app-pages/app-pages-data.js";
import { layoutRoute, possessive } from "../overlays/layouts-format.js";
import { useLayouts, type LayoutsData } from "../overlays/overlay-frame.js";
import { askOnReturn } from "../shell/on-return.js";
import { LayoutProblemDialog, LayoutProblemView, useLayoutFix } from "../states/layout-overlay.js";
import {
  fixDoneWords,
  layoutProblems,
  noOverlayLine,
  shortAddress,
  sourceRows,
  sourcesChip,
  type LayoutProblem,
  type SourceRow,
} from "../states/layout-overlay-format.js";

type Plan = MethodResult<AppContract, "obs.planSources">;

export function ObsPage({ connection }: { connection: ConnectionState | null }): ReactElement {
  const obs = useTopic("obs.state");
  const check = useTopic("obs.sources");
  const layouts = useLayouts(connection);
  const offline = connection !== null && connection !== "connected";
  const music = useMusicRouting(connection);
  const musicCard = (
    <MusicSourceCard
      connection={connection}
      obsConnected={obs?.status === "connected"}
      offline={offline}
      layouts={layouts}
      routing={music.routing}
      refresh={music.refresh}
    />
  );
  return (
    <section className="conn-page" aria-labelledby="obs-title" data-stale={offline ? "true" : undefined}>
      <ObsConnection obs={obs} offline={offline} connection={connection}>
        {layouts.state?.perLayout ? (
          <LayoutSources obs={obs} layouts={layouts} offline={offline} music={musicCard} />
        ) : (
          <ObsSources obs={obs} check={check} offline={offline} music={musicCard} />
        )}
      </ObsConnection>
    </section>
  );
}

// ------------------------------------------------------------ S-04

/**
 * Connected, the banner names the scene collection and since when, and Reconnect says what it came to. "If OBS can't
 * be reached" also runs the OBS helper (obs-helper.tsx).
 */
function ObsConnection({
  obs,
  offline,
  connection,
  children,
}: {
  obs: ObsWindowState | null;
  offline: boolean;
  connection: ConnectionState | null;
  /** S-05, beside the connection in a wide window (decision 98). */
  children: ReactElement;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const ids = useId();
  const now = useNow(obs?.nextAttemptAt ? 1000 : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [port, setPort] = useState("");
  const [password, setPassword] = useState("");
  const connected = obs?.status === "connected";

  const savedPort = obs?.connection?.port;
  useEffect(() => setPort(savedPort === undefined ? "" : String(savedPort)), [savedPort]);

  /** Resolves true when it worked. */
  const act = async (key: string, title: string, work: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(key);
    try {
      await work();
      if (done) toaster.show({ kind: "done", title: done });
      return true;
    } catch (err) {
      toaster.show({ kind: "problem", title, text: errorWords(err) });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const reconnect = (): Promise<boolean> =>
    act("reconnect", "ShowSteward could not reconnect to OBS", async () => {
      if (!connected) return obs?.status === "off" ? bridge.request("obs.configure", { enabled: true }) : bridge.request("obs.retry", {});
      // obs.configure answers once the new connection has been tried: say what it came to.
      const after = await bridge.request("obs.configure", {});
      if (after.status === "connected") toaster.show({ kind: "done", title: `Reconnected to OBS ${after.version?.obs ?? ""}`.trim() });
      else toaster.show({ kind: "problem", title: "ShowSteward could not reconnect to OBS", text: after.problem?.message ?? undefined });
    });

  const savePort = (): void => {
    const value = port.trim();
    const n = Number(value);
    if (!obs?.connection || value === String(obs.connection.port)) return;
    if (!Number.isInteger(n) || n < 1 || n > 65535) {
      toaster.show({ kind: "problem", title: "That is not a port", text: "A port is a whole number from 1 to 65535. OBS uses 4455 unless you changed it." });
      setPort(String(obs.connection.port));
      return;
    }
    void act("port", "ShowSteward could not change the port", () => bridge.request("obs.configure", { port: n }), `Connecting to OBS on port ${n}`);
  };

  const look = obs ? obsCardLook(obs) : null;
  const waitSeconds = secondsUntil(obs?.nextAttemptAt, now);
  const passwordAsked = obs?.problem?.code === "password-needed" || obs?.problem?.code === "wrong-password";
  const source = obs?.connection?.passwordSource;

  // X-16 says it, with its own Check again.
  const tooOld = obsVersionLook(obs, null)?.kind === "too-old";

  let state: ReactElement | null;
  if (tooOld) state = null;
  else if (!obs || !look) state = <p className="muted">{offline ? "Waiting for the background service…" : "Checking OBS…"}</p>;
  else if (!obs.available) state = <Banner tone="info" title={look.title} text={look.text} asWritten />;
  else if (connected)
    state = <Banner tone="good" title={`Connected to OBS ${obs.version?.obs ?? ""}`.trim()} text={obsConnectedLine(obs, (at) => timeOfDay(at))} asWritten />;
  else {
    state = (
      <div className={`banner ${look.tone === "warn" ? "warn" : "info"} conn-state`}>
        {look.busy ? <span className="spinner sm" aria-hidden="true" /> : <Icon name={look.tone === "warn" ? "alert" : "info"} />}
        <div className="grow">
          <b>{look.title}</b>
          {look.text && <span>{look.text}</span>}
          {waitSeconds !== null && obs.status === "waiting" && (
            <span className="muted small conn-countdown" aria-live="off">
              <span className="dot warn" /> Trying again by itself in <b className="num">{countdownWords(waitSeconds)}</b>
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="OBS"
        headingId="obs-title"
        lead="ShowSteward talks to OBS to put your overlay on stream and to watch the health of the stream."
        actions={
          obs?.available &&
          !tooOld && (
            <Button
              label={connected ? "Reconnect" : "Try now"}
              icon="refresh"
              busy={busy === "reconnect"}
              disabled={offline}
              onClick={() => void reconnect()}
            />
          )
        }
      />
      <PageColumns>
        <div id="S-04" className="conn-stack">
          <div aria-live="polite">{state}</div>
          <ObsVersionNotice obs={obs} connection={connection} />
          {obs?.available && (
            <div className="card setting-list conn-settings">
              <SettingRow
                title="Where OBS is"
                text="ShowSteward's overlay can only be reached from this PC, so OBS needs to run here too."
                control={
                  <Segmented
                    label="Where OBS is"
                    value={0}
                    options={[
                      { label: "This PC" },
                      {
                        label: "Another PC",
                        unavailable: true,
                        tooltip: "Not possible: the overlay is only served to this PC, so OBS on another PC could not show it.",
                      },
                    ]}
                  />
                }
              />
              <SettingRow
                id={`${ids}-port`}
                title="Address and port"
                text={
                  obs.connection?.settingsFound
                    ? "Found automatically in OBS's own settings. Change the port only if OBS uses another one."
                    : "OBS's settings were not found, so ShowSteward uses OBS's usual port. Change it if OBS uses another one."
                }
                control={
                  <span className="row">
                    <input className="input mono" value="127.0.0.1" readOnly aria-label="Address" style={{ width: 150 }} />
                    <input
                      className="input mono num"
                      value={port}
                      inputMode="numeric"
                      aria-label="Port"
                      style={{ width: 80 }}
                      disabled={offline || !obs.connection}
                      onChange={(e) => setPort(e.target.value)}
                      onBlur={savePort}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") savePort();
                      }}
                    />
                  </span>
                }
              />
              <SettingRow
                id={`${ids}-pw`}
                title="Password"
                text={
                  passwordAsked
                    ? "OBS asks for a password. In OBS, open Tools, WebSocket Server Settings, Show Connect Info, and paste it here once."
                    : source === "typed"
                      ? "You typed it into ShowSteward. It is stored locally, in your computer's secure store, and we have no access to it."
                      : "Handled for you. ShowSteward reads it from OBS's own settings on this PC, so you never type it."
                }
                control={
                  passwordAsked ? (
                    <ObsPasswordForm labelledBy={`${ids}-pw`} password={password} onChange={setPassword} />
                  ) : source === "typed" ? (
                    <>
                      <Chip icon="lock">Typed in ShowSteward</Chip>
                      <Button
                        label="Forget it"
                        size="sm"
                        variant="ghost"
                        busy={busy === "forget"}
                        onClick={() =>
                          void act(
                            "forget",
                            "ShowSteward could not forget the password",
                            () => bridge.request("obs.configure", { password: null }),
                            "Password forgotten",
                          )
                        }
                      />
                    </>
                  ) : (
                    <Chip tone="good" icon="lock">
                      {source === "none" ? "None needed" : "Automatic"}
                    </Chip>
                  )
                }
              />
              <SettingRow
                toggles
                title="Connect when ShowSteward starts"
                text="When off, ShowSteward leaves OBS alone until you switch this on again."
                control={(names) => (
                  <Switch
                    {...names}
                    on={obs.status !== "off"}
                    disabled={offline || busy === "enabled"}
                    onChange={(enabled) => void act("enabled", "ShowSteward could not change that", () => bridge.request("obs.configure", { enabled }))}
                  />
                )}
              />
            </div>
          )}
          {obs?.available && <ObsHelpBanner obs={obs} offline={offline} />}
        </div>
        {children}
      </PageColumns>
    </>
  );
}

// ------------------------------------------------------------ S-05

function ObsSources({
  obs,
  check,
  offline,
  music,
}: {
  obs: ObsWindowState | null;
  check: MethodResult<AppContract, "obs.getSourceCheck"> | null;
  offline: boolean;
  /** S-05's "ShowSteward Music" card. */
  music: ReactElement;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const connected = obs?.status === "connected";

  const loadPlan = useCallback(async () => {
    try {
      setPlan(await bridge.request("obs.planSources", {}));
    } catch {
      setPlan(null);
    }
  }, [bridge]);
  // Read again when the check changes (OBS connected, a scene or source changed, or after a change made here), and on coming
  // back from OBS, which doesn't say when its canvas changes.
  useEffect(() => {
    if (!connected || offline) return setPlan(null);
    return askOnReturn(() => bridge.request("obs.planSources", {}), setPlan);
  }, [bridge, connected, offline, check?.checkedAt]);

  const act = async (key: string, work: () => Promise<void>): Promise<void> => {
    setBusy(key);
    try {
      await work();
    } catch (err) {
      toaster.show({ kind: "problem", title: "OBS did not make the change", text: errorWords(err) });
    } finally {
      setBusy(null);
      void loadPlan();
    }
  };

  const ensure = (key: string, scenes: { sceneUuid: string }[], done: string): Promise<void> =>
    act(key, async () => {
      const words = ensureWords(await bridge.request("obs.ensureSources", { scenes }), done);
      toaster.show(
        words.ok ? { kind: "done", title: words.title } : { kind: "problem", title: "ShowSteward could not put its source right", text: words.problem },
      );
    });

  const checkAgain = (): Promise<void> =>
    act("check", async () => {
      const next = await bridge.request("obs.checkSources", {});
      const music = musicSourceChip(await bridge.request("music.checkSource", {}));
      const chip = overlayChip(next);
      toaster.show({
        kind: next.error ? "problem" : "done",
        title: next.error ? "ShowSteward could not check OBS" : `Both sources checked. The overlay: ${chip.label}. Music: ${music.label}.`,
        text: next.error ?? undefined,
      });
    });

  const remove = async (): Promise<void> => {
    const sure = await confirm({
      title: "Remove this source from OBS?",
      body: "It will be taken out of every scene. Viewers stop seeing alerts straight away. You can put it back at any time with Repair or Add to a scene.",
      confirmLabel: "Remove",
      cancelLabel: "Keep it",
    });
    if (!sure) return;
    await act("remove", async () => {
      const result = await bridge.request("obs.removeSources", {});
      toaster.show(
        result.ok
          ? { kind: "done", title: result.outcome === "removed" ? "Source removed from OBS" : (result.message ?? "Nothing to remove") }
          : { kind: "problem", title: "ShowSteward could not remove its source", text: result.message ?? undefined },
      );
    });
  };

  const chip = overlayChip(check);
  const source = plan?.source ?? null;
  const exists = source !== null && source.status !== "missing" && source.status !== "name-taken";
  const shown = new Set((check?.inScenes ?? []).map((s) => s.sceneUuid));
  const missing = check?.missing ?? [];
  const missingSet = new Set(missing.map((s) => s.sceneUuid));
  const others = (plan?.scenes ?? []).filter((s) => !shown.has(s.sceneUuid) && !missingSet.has(s.sceneUuid));
  const canvas = plan?.canvas ? `${plan.canvas.width} × ${plan.canvas.height}` : null;
  const firstMissing = missing[0];
  const canAct = connected && !offline && busy === null;

  return (
    <div id="S-05" className="sec conn-sources">
      <div className="sec-head conn-sources-head">
        <h2>ShowSteward's sources in OBS</h2>
        <Button label="Check again" icon="refresh" size="sm" busy={busy === "check"} disabled={!connected || offline} onClick={() => void checkAgain()} />
      </div>
      <p className="muted small conn-lead">
        ShowSteward adds a browser source and looks after it. If it is deleted or pointed at the wrong address, Repair puts it right.
      </p>
      <div className={`card conn-source${chip.tone === "warn" || chip.tone === "bad" ? " attention" : ""}`}>
        <div className="row">
          <Icon name="layers" size="lg" />
          <div className="grow">
            <b className="conn-source-name">{source?.name ?? "ShowSteward Overlay"}</b>
            <div className="small muted">{["Alerts, chat box and effects", canvas, "sits above your game"].filter(Boolean).join(" · ")}</div>
          </div>
          <Chip tone={chip.tone === "neutral" ? undefined : chip.tone} icon={chip.tone === "good" ? "check" : chip.tone === "neutral" ? undefined : "alert"}>
            {chip.label}
          </Chip>
        </div>
        <div className="divider" />
        {!connected ? (
          <p className="small muted">
            {obs?.available === false ? (obs.unavailableReason ?? "OBS control is off.") : "Connect OBS to see and look after this source."}
          </p>
        ) : (
          <>
            <div className="row wrap conn-scenes">
              <span className="label">In scenes</span>
              {check?.inScenes.map((s) => {
                const hidden = (check.hidden ?? []).some((h) => h.sceneUuid === s.sceneUuid);
                return (
                  <Chip key={s.sceneUuid} tone={hidden ? "warn" : "good"}>
                    <>{hidden ? `Hidden in ${s.sceneName}` : s.sceneName}</>
                  </Chip>
                );
              })}
              {missing.map((s) => (
                <Chip key={s.sceneUuid} tone="warn">
                  Not in {s.sceneName}
                </Chip>
              ))}
              {check && check.inScenes.length === 0 && missing.length === 0 && <span className="small muted">None yet</span>}
              <span className="spacer" />
              {firstMissing && (
                <Button
                  label={missing.length === 1 ? `Add to ${firstMissing.sceneName}` : `Put it back in ${missing.length} scenes`}
                  asWritten
                  size="sm"
                  variant="primary"
                  busy={busy === "putback"}
                  disabled={!canAct}
                  onClick={() =>
                    void ensure(
                      "putback",
                      missing.map((s) => ({ sceneUuid: s.sceneUuid })),
                      missing.length === 1
                        ? `Added ${source?.name ?? "ShowSteward Overlay"} to ${firstMissing.sceneName}`
                        : "Put back in every scene it was missing from",
                    )
                  }
                />
              )}
              <Button
                label="Repair"
                size="sm"
                variant="ghost"
                busy={busy === "repair"}
                disabled={!canAct || !exists}
                onClick={() =>
                  void ensure(
                    "repair",
                    [],
                    source?.status === "needs-repair"
                      ? `Checked and repaired ${source.name}`
                      : `Nothing to repair. ${source?.name ?? "The overlay"} is healthy.`,
                  )
                }
              />
              <MenuButton
                label="Add to another scene"
                heading="Your other scenes"
                trigger={
                  <button type="button" className="btn ghost sm" disabled={!canAct || (others.length === 0 && (plan?.scenes.length ?? 0) === 0)}>
                    <span>Add to another scene</span>
                    <Icon name="down" size="sm" />
                  </button>
                }
                items={() => [
                  ...others.map((s) => ({
                    label: s.sceneName,
                    onSelect: () => void ensure(`add:${s.sceneUuid}`, [{ sceneUuid: s.sceneUuid }], `Added to ${s.sceneName}`),
                  })),
                  {
                    label: "Every scene",
                    divider: others.length > 0,
                    onSelect: () =>
                      void ensure(
                        "add:all",
                        (plan?.scenes ?? []).map((s) => ({ sceneUuid: s.sceneUuid })),
                        "Added to every scene",
                      ),
                  },
                ]}
              />
              <Button label="Remove from OBS" size="sm" variant="ghost" busy={busy === "remove"} disabled={!canAct || !exists} onClick={() => void remove()} />
            </div>
            {source && source.changes.length > 0 && source.status === "needs-repair" && (
              <ul className="small muted conn-changes" aria-label="What Repair will change">
                {source.changes.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
            )}
            {(source?.message ?? check?.error) && <p className="small conn-warn-text">{source?.message ?? check?.error}</p>}
            {check?.repaired && (
              <p className="small muted">
                At {timeOfDay(check.repaired.at)} ShowSteward pointed it at the overlay's new address by itself, because another program had taken the old one.
              </p>
            )}
          </>
        )}
      </div>
      {music}
      <MadeByShowSteward obs={obs} offline={offline} />
      <p className="small dim conn-foot">
        ShowSteward can add and repair its source, but OBS doesn't let an app add docks or import a scene collection. Your own scenes and sources are never
        changed.
      </p>
      {confirmDialog}
    </div>
  );
}

// ------------------------------------------------------------ S-05, a source for each layout (decision 61)

function LayoutSources({
  obs,
  layouts,
  offline,
  music,
}: {
  obs: ObsWindowState | null;
  layouts: LayoutsData;
  offline: boolean;
  /** S-05's "ShowSteward Music" card. */
  music: ReactElement;
}): ReactElement | null {
  const bridge = useBridge();
  const toaster = useToaster();
  const fix = useLayoutFix(layouts.settle);
  const [busy, setBusy] = useState<string | null>(null);
  // X-20's "Put it back" dialog, by the problem's key: it closes by itself when the problem has gone.
  const [dialogFor, setOpened] = useState<LayoutProblem | null>(null);
  const state = layouts.state;
  if (!state) return null;
  const connected = obs?.status === "connected";
  const canAct = connected && !offline && busy === null && fix.busy === null;
  const problems = layoutProblems(state);
  const rows = sourceRows(state);
  const chip = sourcesChip(state);
  const size = state.layouts.find((l) => l.obs?.size)?.obs?.size ?? null;

  const act = async (key: string, work: () => Promise<void>): Promise<void> => {
    setBusy(key);
    try {
      await work();
    } catch (err) {
      toaster.show({ kind: "problem", title: "OBS did not make the change", text: errorWords(err) });
    } finally {
      setBusy(null);
    }
  };

  // Lesson 76: ask OBS again, then word the answer from what it says now.
  const checkAgain = (): Promise<void> =>
    act("check", async () => {
      const next = await bridge.request("obs.checkSources", {});
      const now = await layouts.settle(bridge.request("overlayLayouts.get", {}).then((s) => ({ state: s })));
      const music = musicSourceChip(await bridge.request("music.checkSource", {}));
      const after = sourcesChip(now.state);
      const n = now.state.layouts.length;
      toaster.show({
        kind: next.error ? "problem" : "done",
        title: next.error
          ? "ShowSteward could not check OBS"
          : `All ${n} overlay ${n === 1 ? "source" : "sources"} and the music checked. Overlay: ${after.label}. Music: ${music.label}.`,
        text: next.error ?? undefined,
      });
    });

  const repair = (): Promise<void> =>
    act("repair", async () => {
      const words = ensureWords(await bridge.request("obs.ensureSources", { scenes: [] }), `All ${state.layouts.length} overlay sources checked and repaired`);
      toaster.show(
        words.ok ? { kind: "done", title: words.title } : { kind: "problem", title: "ShowSteward could not put its sources right", text: words.problem },
      );
    });

  const copy = async (row: SourceRow): Promise<void> => {
    if (!row.address) return;
    const copied = await copyText(row.address);
    toaster.show(
      copied
        ? { kind: "done", title: `${possessive(row.layout.name)} address copied` }
        : { kind: "problem", title: "Could not copy", text: shortAddress(row.address) },
    );
  };

  const putBack = (row: SourceRow, uuid: string): void =>
    setOpened(problems.find((p) => p.kind === "taken-out" && p.layout.id === row.layout.id && p.scene.uuid === uuid) ?? null);

  const lineFix = (row: SourceRow, scene: { name: string; uuid: string } | null, what: "show" | "unmute"): void =>
    void fix.run(
      `${what}|${row.layout.id}|${scene?.uuid ?? ""}`,
      () => bridge.request("overlayLayouts.fix", { layout: row.layout.id, scene, fix: what }),
      () => (what === "show" && scene ? fixDoneWords.shown(scene.name) : fixDoneWords.unmuted(row.layout.name)),
    );

  const inline = problems.filter((p): p is Exclude<LayoutProblem, { kind: "taken-out" }> => p.kind !== "taken-out");

  return (
    <div id="S-05" className="sec conn-sources">
      <div className="sec-head conn-sources-head">
        <h2>ShowSteward's sources in OBS</h2>
        <Button label="Check again" icon="refresh" size="sm" busy={busy === "check"} disabled={!connected || offline} onClick={() => void checkAgain()} />
      </div>
      <p className="muted small conn-lead">
        ShowSteward adds a browser source for each overlay layout, and one for music, and looks after them. If one is deleted or pointed at the wrong address,
        Repair puts it right.
      </p>
      {connected && (
        <div className="x20-list" aria-live="polite" data-testid="s05-problems">
          {inline.map((p) => (
            <LayoutProblemView key={p.key} problem={p} state={state} settle={layouts.settle} disabled={offline} />
          ))}
        </div>
      )}
      <div className={`card conn-source conn-layout-sources${chip.tone === "warn" ? " attention" : ""}`} data-testid="s05-layout-sources">
        <div className="row">
          <Icon name="layers" size="lg" />
          <div className="grow">
            <b className="conn-source-name">ShowSteward Overlay: a source for each layout</b>
            <div className="small muted">
              {[
                "Alerts, chat box, now playing and effects",
                size ? `${size.width} × ${size.height}` : null,
                "sits above your game",
                "each has its own slider in the OBS mixer",
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
          <Chip tone={chip.tone === "neutral" ? undefined : chip.tone} icon={chip.tone === "good" ? "check" : chip.tone === "warn" ? "alert" : undefined}>
            {chip.label}
          </Chip>
        </div>
        <div className="divider" />
        {rows.map((row) => (
          <div className="lsrc" key={row.layout.id} data-testid="s05-layout-row" data-layout={row.layout.id}>
            <div>
              <div className="t">
                {row.name} {row.isDefault && <Badge>default</Badge>}
              </div>
              <div className="row">
                {row.chips.map((c) => (
                  <span className="row lsrc-item" key={c.key}>
                    <span className={`chip ${c.tone}`} title={c.title ?? undefined}>
                      {c.tone === "warn" && <Icon name="alert" size="sm" />}
                      {c.label}
                    </span>
                    {c.fix === "show" && (
                      <Button
                        label="Show it"
                        size="sm"
                        busy={fix.busy === `show|${row.layout.id}|${c.scene.uuid}`}
                        disabled={!canAct}
                        data-testid="s05-show-it"
                        onClick={() => lineFix(row, c.scene, "show")}
                      />
                    )}
                    {c.fix === "put-back" && (
                      <Button label="Put it back…" size="sm" disabled={!canAct} data-testid="s05-put-back" onClick={() => putBack(row, c.scene.uuid)} />
                    )}
                  </span>
                ))}
                {row.muted && (
                  <span className="row lsrc-item">
                    <Chip tone="warn" icon="volumeoff">
                      Muted in the OBS mixer
                    </Chip>
                    <Button
                      label="Unmute it"
                      size="sm"
                      busy={fix.busy === `unmute|${row.layout.id}|`}
                      disabled={!canAct}
                      data-testid="s05-unmute"
                      onClick={() => lineFix(row, null, "unmute")}
                    />
                  </span>
                )}
                {row.empty && <span className="small muted">{row.empty}</span>}
                {!connected && row.chips.length === 0 && <span className="small muted">Its scenes show here when OBS is connected</span>}
              </div>
            </div>
            {row.address ? (
              <span className="addr" title={`${possessive(row.layout.name)} own address`} data-testid="s05-address">
                {shortAddress(row.address)}
              </span>
            ) : (
              <span className="small muted">No address while the overlay is off</span>
            )}
            <Button label="Copy" icon="copy" size="sm" variant="ghost" disabled={!row.address} data-testid="s05-copy" onClick={() => void copy(row)} />
          </div>
        ))}
        <div className="row wrap conn-layout-foot">
          <span className="small muted grow" data-testid="s05-no-overlay-line">
            {connected
              ? noOverlayLine(state)
              : obs?.available === false
                ? (obs.unavailableReason ?? "OBS control is off.")
                : "Connect OBS to see and look after these sources."}
          </span>
          <a className="btn ghost sm" href={layoutRoute()}>
            Choose scenes in Overlay layouts
          </a>
          <Button label="Repair" size="sm" variant="ghost" busy={busy === "repair"} disabled={!canAct} onClick={() => void repair()} />
        </div>
      </div>
      {music}
      <MadeByShowSteward obs={obs} offline={offline} />
      <p className="small dim conn-foot">
        ShowSteward can add and repair sources, but OBS doesn't let an app add docks or import a scene collection. Your own scenes and sources are never
        changed.
      </p>
      {dialogFor && <LayoutProblemDialog problem={dialogFor} state={state} settle={layouts.settle} disabled={offline} onClose={() => setOpened(null)} />}
    </div>
  );
}
