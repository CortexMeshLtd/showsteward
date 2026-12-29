/**
 * The dashboard window's page (mock-ups D-01, D-02, D-24): the rail, the top bar, the connection
 * banners and stream warnings, and the dashboard's panels in the streamer's layout. Settings and
 * editors are in the Studio; this window only shows the stream and what is happening on it.
 * All data comes through the bridge (window.showsteward); nothing here talks to the Core directly.
 *
 * Routes (the location hash; in-page, so the window never navigates):
 *   #dashboard the dashboard (default; #status and #chat, its old pages, land here too)
 *   #gallery   the design-system gallery, for review in development. Ctrl+Shift+G opens it.
 *   #setup     the setup wizard (W-01 to W-18: setup/routes.ts), where a window opened with no hash starts while
 *              setup is new or under way (setup/opening.ts); #setup/firebot and #setup/v1 bring settings
 *              across (W-20 to W-25, decision record 39).
 * Alerts, Commands, Automation, Music and the animations (#alerts…, #commands…, #automation…, #music…, #animations…) are
 * Studio pages: asked for here, they open in the Studio.
 *
 * Under the top bar, the connection states (X-01, X-02, X-04, X-05, X-13: connections/connection-banners.tsx)
 * and stream warnings (mock-up D-18) show while there are any; while they do, the top bar's pill
 * counts them instead of showing the overall health.
 *
 * Topics the panels need are followed from the start, in one place (dashboard/panel-topics.ts); the panels get them as
 * props, so nothing is lost while a panel is folded, moved or taken off the dashboard. The streamer's extra windows
 * (D-61, extra-window/) have panels only: everything around the board here is shown here and nowhere else.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactElement } from "react";
import { useClockSetting } from "./clock.js";
import { useLanguageSetting } from "./language-setting.js";
import type { AppStatus, HealthReport, TwitchConnectionState } from "@showsteward/protocol";
import { Banner, Icon, navKeyDown, RailItem, RailPanels, ToastProvider, useToaster } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge, UpdateSnapshot } from "../bridge/api.js";
import { BridgeContext, useTopic } from "./bridge.js";
import { useChattersFeed } from "./chat/chatters-feed.js";
import { ConnectionBanners } from "./connections/connection-banners.js";
import { DashboardBoard, EditBar } from "./dashboard/dashboard-board.js";
import { MainIcons } from "./dashboard/icons/main-icons.js";
import { addPanel, panelOf, setCollapsed, shownLayout, withShown } from "./dashboard/layout-model.js";
import { usePanelTopics } from "./dashboard/panel-topics.js";
import type { PanelData } from "./dashboard/panels.js";
import { PanicBar, usePanic } from "./dashboard/panic-ui.js";
import { ShowQuestions } from "./shows/show-question.js";
import { TopBar } from "./dashboard/top-bar.js";
import { UpdateReady } from "./dashboard/update-ready.js";
import { useLayouts } from "./dashboard/use-layouts.js";
import { WindowsMenu } from "./dashboard/windows-menu.js";
import { useExtraWindows } from "./dashboard/use-extra-windows.js";
import { titleText } from "./dashboard/stream-stats-format.js";
import { CONNECTION_LOOK } from "./status/format.js";
import { obsNeverFound } from "./status/obs-format.js";
import { musicWarnings } from "./dashboard/music-format.js";
import { MusicPutBackDialog } from "./states/music-put-back.js";
import type { MusicPutBack } from "./states/music-source-format.js";
import { overlayWarning } from "./dashboard/overlay-scene-format.js";
import { useLayouts as useOverlayLayouts } from "./overlays/overlay-frame.js";
import { musicFailure } from "./music/failure.js";
import { useMusicLive } from "./music/live.js";
import { inOrder, keepDismissed, visibleWarnings, type WarningCode, type WarningLook } from "./status/stream-warnings.js";
import { WarningsStrip } from "./status/warnings-strip.js";
import { useWarnings } from "./warnings/use-warnings.js";
import { useWarningVoice } from "./warnings/voice.js";
import { unmuteInObs } from "./warnings/warning-actions.js";
import { ownWarningLooks } from "./warnings/warnings-format.js";
import { pillLook, type PillFacts } from "./shell/pill-format.js";
import { Tips, useGuidance, useWhatsNew, WhatsNewDialog } from "./shell/guidance.js";
import { LeaveGuardHost } from "./shell/leave-guard.js";
import { useNotices } from "./shell/notices.js";
import { StartupScreen, useStartupReport } from "./shell/startup-screen.js";
import { TestModeBanner, useTestMode } from "./shell/test-menu.js";
import { AssistantQuestions } from "./assistants/assistant-question.js";
import { RecordingQuestions } from "./status/obs-recording.js";
import { WizardImport } from "./settings-import/import-view.js";
import { SetupApp } from "./setup/setup-app.js";
import { setupPage } from "./setup/routes.js";
import { useOpening } from "./setup/opening.js";
import { SetupBanner } from "./setup/setup-banner.js";
import { BackOnAir } from "./dashboard/back-on-air.js";
import { SetupUnfinished } from "./setup/setup-links.js";
import { useMusicTopic } from "./music/topics.js";
import { useAppearance } from "./appearance.js";
import { wizardImportPage } from "./settings-import/import-format.js";
import { CompactView } from "./dashboard/compact-view.js";
import { RehearsalDialogs, RehearsalStripe, useLiveForRehearsal, useRehearsing } from "./rehearsal/rehearsal-ui.js";
import { rehearsalTitle } from "./rehearsal/rehearsal-format.js";
import { RecapReady } from "./recaps/recap-ready.js";
import { ClashQuestions } from "./modview-dash/clash-question.js";
import { ModChannelsRail, TakenAwayBanner } from "./modview-dash/mod-channels.js";
import { LookSuggestionNotices } from "./widget-looks/look-suggestion-notice.js";
import { suggestionRoute } from "./widget-looks/suggestion-format.js";
import { leaveCompact, useCompactMode } from "./dashboard/compact-hook.js";
import { askGiveawayPick, GIVEAWAY_PICK_ROUTE } from "./giveaways-panel/giveaway-panel.js";

type Route = "dashboard" | "gallery";

/** Pages that moved to the Studio: asked for in this window (an old link, a bookmark in a test), they open there. */
export function studioRouteOf(hash: string): string | null {
  return /^#(alerts|animations|commands|automation|music)(\/|$)/.test(hash) ? hash : null;
}

const onHashChange = (notify: () => void): (() => void) => {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
};
const readHash = (): string => location.hash;

export function App({ bridge }: { bridge: ShowStewardBridge }): ReactElement {
  return (
    <BridgeContext.Provider value={bridge}>
      {/* AUD-2: on the dashboard a problem goes by itself after 30 s, so it never sits over a panel for the rest of a stream. */}
      <ToastProvider problemLifetimeMs={30_000}>
        <Shell bridge={bridge} />
        <LeaveGuardHost />
        {/* S-26 "Ask me first": a question an AI assistant is waiting on, in every open window. */}
        <AssistantQuestions />
        {/* D-31: a rule asks to start or stop recording in OBS (decision record 38). */}
        <RecordingQuestions />
        {/* D-43: going live, ending early and what the check found, over the setup wizard too. */}
        <ShowQuestions target="dashboard" />
        {/* D-47: "Rehearse …?" and "That was the rehearsal". */}
        <RehearsalDialogs />
      </ToastProvider>
    </BridgeContext.Provider>
  );
}

function Shell({ bridge }: { bridge: ShowStewardBridge }): ReactElement {
  // ---------- connection, health and the topics the panels need ----------
  const [connection, setConnection] = useState<ConnectionState | null>(null);
  // S-02's Clock: times of day on every panel follow the setting (the shell renders again when it changes).
  useClockSetting(bridge, connection);
  // S-02's Language: dates, times and the shared parts' spelling follow it (the shell renders again when it changes).
  useLanguageSetting(bridge, connection);
  // S-19: this window looks as Appearance says (compact strip and setup wizard included).
  useAppearance(bridge, connection);
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [live, setLive] = useState<TwitchConnectionState | null>(null);
  const topics = usePanelTopics(bridge);
  const { auth, obs, obsSources, chat, onObsDetails } = topics;
  const [updates, setUpdates] = useState<UpdateSnapshot | null>(null);
  // D-03: while the window is the compact strip, the strip shows in place of the frame below.
  const compact = useCompactMode(bridge);
  const [dismissed, setDismissed] = useState<ReadonlySet<WarningCode>>(new Set());
  const [editing, setEditing] = useState(false);
  const toaster = useToaster();
  // The shared states (D-04, D-21, X-06, X-08, X-09, X-11): see ./shell/.
  const testMode = useTestMode(connection);
  const [startupReport, setStartupReport, startupKnown] = useStartupReport(connection);
  const startupAsks = startupReport !== null;
  const hash = useSyncExternalStore(onHashChange, readHash);
  // The setup wizard: where the window opens, and D-25's banner until setup is finished.
  const setup = useTopic("setup.state");
  // X-01 and X-04 for the donation services and Plex: the pill counts their cards too.
  const donations = useTopic("donations.state");
  // Decision record 64: the mod view (D-51, D-53).
  const modView = useTopic("modView.state");
  const plex = useMusicTopic("plex.state");
  const opening = useOpening(bridge, hash, setup, connection, { known: startupKnown, asks: startupAsks });
  const unfinished = connection === "connected" && setup !== null && setup.status !== "finished";
  const inSetup = wizardImportPage(hash) !== null || setupPage(hash) !== null;
  const [guidance, saveGuidance] = useGuidance(connection);
  // "What's new" waits for the dashboard: shown over nothing else, and not used up behind the wizard.
  const [whatsNew, closeWhatsNew] = useWhatsNew(compact || opening || inSetup || startupAsks ? null : guidance, updates?.current ?? null, saveGuidance);
  useNotices(connection, updates, inSetup);
  const chatters = useChattersFeed(bridge, connection, auth);
  const { layouts, change: changeLayouts, settled: layoutsSettled } = useLayouts(bridge, connection);
  // D-60: the streamer's extra windows.
  const extraWindows = useExtraWindows({ windows: layouts.windows, change: changeLayouts, settled: layoutsSettled });
  // D-01's title ("comedymonkey · Minecraft") and D-18's ad warning: the Core's top bar figures.
  const streamLive = useTopic("stream.live");
  const stats = useTopic("streamStats.state");
  const panic = usePanic(connection === "connected");
  const onAir = connection === "connected" && streamLive?.live === true;
  // D-45: the Core's own warnings, and their voice in this window (in compact mode too).
  const warningsState = useWarnings(connection);
  useWarningVoice("dashboard");
  const rehearsing = useRehearsing();
  // Live as soon as OBS streams, before Twitch has said so: the running order and the giveaway wake up then (D-69, D-70).
  const streaming = useLiveForRehearsal();
  // Decision record 61: each overlay layout and its source in OBS, for D-17, D-18 and D-30.
  const overlayLayouts = useOverlayLayouts(connection);

  useEffect(() => {
    let connected = false;
    const refreshStatus = async (): Promise<void> => {
      try {
        setStatus(await bridge.request("app.getStatus", {}));
      } catch {
        // Disconnected; the banner already says so, and a reconnect refreshes.
      }
    };
    const showConnection = (state: ConnectionState): void => {
      connected = state === "connected";
      setConnection(state);
      if (connected) void refreshStatus();
    };
    const stops = [
      bridge.onConnectionChange(showConnection),
      bridge.subscribe("diagnostics.health", setHealth),
      bridge.subscribe("twitch.connection", setLive),
    ];
    void bridge.connectionState().then(showConnection);
    const timer = setInterval(() => {
      if (connected) void refreshStatus();
    }, 5_000);
    // Updates come from this window's own process, not the background service.
    stops.push(bridge.updates.onChange(setUpdates));
    void bridge.updates.snapshot().then(setUpdates);
    return () => {
      clearInterval(timer);
      for (const stop of stops) stop();
    };
  }, [bridge]);

  // ---------- routes ----------
  // The Studio's pages open in the Studio: from this window's hash, and from a route sent to this window.
  useEffect(() => {
    const studio = studioRouteOf(hash);
    if (!studio) return;
    void bridge.windows.open("studio", studio);
    location.replace("#dashboard");
  }, [bridge, hash]);
  useEffect(
    () =>
      bridge.windows.onRoute((route) => {
        const studio = studioRouteOf(route);
        if (studio) void bridge.windows.open("studio", studio);
        else location.hash = route;
      }),
    [bridge],
  );
  const wanted: Route = hash === "#gallery" ? "gallery" : "dashboard";
  const [Gallery, setGallery] = useState<ComponentType | null>(null);
  const route: Route = wanted === "gallery" && Gallery ? "gallery" : "dashboard";

  useEffect(() => {
    if (wanted !== "gallery" || Gallery) return;
    let current = true;
    import("./gallery/gallery.js").then(
      (module) => {
        if (current) setGallery(() => module.Gallery);
      },
      () => {
        // Not in installed copies: the gallery is a development page and is left out of the package.
        location.hash = "#dashboard";
      },
    );
    return () => {
      current = false;
    };
  }, [wanted, Gallery]);

  useEffect(() => {
    const toggle = (event: KeyboardEvent): void => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "g") {
        event.preventDefault();
        location.hash = location.hash === "#gallery" ? "#dashboard" : "#gallery";
      }
    };
    document.addEventListener("keydown", toggle);
    return () => document.removeEventListener("keydown", toggle);
  }, []);

  // ---------- stream warnings (D-18) ----------
  // A dismissed warning is forgotten once the Core drops it, so it shows again if it comes back.
  useEffect(() => setDismissed((d) => keepDismissed(d, obs)), [obs]);
  const musicRouting = useMusicLive("music.routing", connection);
  const musicState = useMusicLive("music.state", connection);
  const warnings = useMemo(() => {
    if (connection !== "connected") return [];
    const music = musicWarnings(musicRouting.value, musicState.value);
    const overlay = overlayWarning(overlayLayouts.state);
    return inOrder([...visibleWarnings(obs, dismissed, warningsState?.off), ...ownWarningLooks(warningsState), ...(overlay ? [overlay] : []), ...music]);
  }, [connection, obs, dismissed, warningsState, musicRouting.value, musicState.value, overlayLayouts.state]);
  // X-05's music dialog, from D-18's Put it back.
  const [musicPutBack, setMusicPutBack] = useState<MusicPutBack | null>(null);
  const putMusicBack = (warning: WarningLook): void =>
    setMusicPutBack(warning.code === "music-taken-out" && warning.scenes ? { whole: false, scenes: warning.scenes } : { whole: true });
  /** Decision record 3: a new scene gets the music only when the streamer says so. */
  const musicScene = async (scene: string, add: boolean): Promise<void> => {
    const title = add ? `The music was not added to "${scene}"` : "ShowSteward could not note that";
    try {
      const { ok, message } = add ? await bridge.request("music.repairSource", { scenes: [scene] }) : await bridge.request("music.leaveOutScene", { scene });
      toaster.show(
        ok
          ? { kind: "done", title: add ? (message ?? `Added ShowSteward Music to "${scene}"`) : `Music left out of "${scene}"` }
          : { kind: "problem", title, text: message ?? "Check that OBS is open, then try again." },
      );
      await musicRouting.refresh();
    } catch (err) {
      toaster.show({ kind: "problem", title, text: musicFailure(err) });
    }
  };
  const unmute = async (warning: WarningLook): Promise<void> => {
    try {
      await unmuteInObs(bridge, warning.mics);
    } catch (err) {
      const message = (err as { message?: unknown } | null)?.message;
      toaster.show({ kind: "problem", title: "OBS did not unmute the microphone", text: typeof message === "string" && message ? message : "Try again." });
    }
  };
  // A warning's Details: the OBS panel's details, brought onto the dashboard (and unfolded) if need be.
  const layoutsNow = useRef(layouts);
  layoutsNow.current = layouts;
  const showObsDetails = (): void => {
    if (location.hash === "#gallery") location.hash = "#dashboard";
    const shown = shownLayout(layoutsNow.current);
    const at = panelOf(shown, "obs");
    if (!at) changeLayouts(withShown(layoutsNow.current, addPanel(shown, "obs")));
    else if (at.collapsed) changeLayouts(withShown(layoutsNow.current, setCollapsed(shown, "obs", false)));
    onObsDetails({ open: true, reveal: true });
  };
  // S-62's Pick someone in chat now (D-57): the Giveaway panel brought onto the dashboard (and unfolded), its pick form open.
  useEffect(() => {
    if (hash !== GIVEAWAY_PICK_ROUTE || connection !== "connected") return;
    const shown = shownLayout(layoutsNow.current);
    const at = panelOf(shown, "giveaway");
    if (!at) changeLayouts(withShown(layoutsNow.current, addPanel(shown, "giveaway")));
    else if (at.collapsed) changeLayouts(withShown(layoutsNow.current, setCollapsed(shown, "giveaway", false)));
    askGiveawayPick();
    location.replace("#dashboard");
  }, [hash, connection, changeLayouts]);

  const panelData: PanelData = {
    ...topics,
    connection,
    testMode,
    chatters,
    overlayLayouts,
    musicSource: connection === "connected" ? (musicRouting.value?.source ?? null) : null,
  };

  // X-06 needs the whole window: what happened at start-up is never hidden behind the strip.
  useEffect(() => {
    if (compact && (startupAsks || inSetup)) leaveCompact();
  }, [compact, startupAsks, inSetup]);

  if (compact)
    return (
      <>
        <CompactView chat={chat} />
        {/* D-51: the question about a mod's held change, in every window that can ask (lesson 117). */}
        <ClashQuestions />
      </>
    );

  if (startupReport) {
    return (
      <>
        <header className="titlebar">
          <span className="brand">ShowSteward</span>
          <span className="title">Starting up</span>
        </header>
        <StartupScreen report={startupReport} onDone={setStartupReport} />
      </>
    );
  }

  // The setup wizard fills the window.
  if (wizardImportPage(hash)) return <WizardImport hash={hash} connection={connection} />;
  if (setupPage(hash)) return <SetupApp hash={hash} connection={connection} setup={setup} />;
  if (opening)
    return (
      <header className="titlebar">
        <span className="brand">ShowSteward</span>
      </header>
    );

  const channel = auth?.broadcaster.status === "signed-in" ? (auth.broadcaster.account?.displayName ?? null) : null;
  const title =
    route === "gallery"
      ? "Design system gallery"
      : rehearsing
        ? rehearsalTitle(channel)
        : channel
          ? titleText(channel, connection === "connected" ? stats?.category : null)
          : "Dashboard";

  // While D-25's banner asks to finish setup and no OBS has been found yet, "can't find OBS" is the same news twice.
  const obsNotSetUp = unfinished && setup.steps.obs !== "done" && obsNeverFound(obs);

  return (
    <SetupUnfinished value={unfinished}>
      <header className="titlebar">
        <span className="brand">ShowSteward</span>
        <span className="title" id="view-title">
          {title}
        </span>
      </header>
      {/* D-47: the stripes, on every ShowSteward window while rehearsing; in the dashboard with the rehearsal's buttons (UX-043). */}
      <RehearsalStripe controls={route === "dashboard"} />
      <div className="window-body">
        {/* The main rail (D-01, D-62): the dashboard, then the icons the streamer chose, each opening a small panel beside it.
            Settings and editors are in the Studio, behind the last button. */}
        <nav className="rail" id="rail" aria-label="Main" onKeyDown={navKeyDown}>
          <RailPanels>
            <RailItem label="Dashboard" icon="home" href="#dashboard" current={route === "dashboard"} />
            <MainIcons
              data={panelData}
              music={{ state: musicState.value, routing: musicRouting.value }}
              awake={connection === "connected" && (streaming || rehearsing)}
              layouts={route === "dashboard" ? layouts : null}
            />
            {/* D-53: only while a channel has given you the mod view. */}
            <ModChannelsRail state={modView} />
            <span className="spacer" />
            {/* X-09: only while an update is downloaded and waiting. */}
            <UpdateReady updates={updates} />
            {/* An open Studio comes forward where it was left; a new one opens on Alerts. */}
            <RailItem label="Open Studio (settings and editors)" icon="settings" onSelect={() => void bridge.windows.open("studio", "#studio")} />
          </RailPanels>
        </nav>
        {/* S-45: "Your recap is ready", once a stream has ended. */}
        <RecapReady />
        <div className="main-col">
          {/* What a screen reader is told this window is; the gallery has its own. */}
          {route === "dashboard" && <h1 className="sr-only">Dashboard</h1>}
          <TopBar
            connection={connection}
            auth={auth}
            health={health}
            obs={obs}
            chatters={chatters}
            panic={panic}
            pill={
              <TopPill
                connection={connection}
                facts={{
                  health,
                  warnings: warnings.map((w) => w.tone),
                  obs,
                  sources: obsSources,
                  donations,
                  plex,
                  auth,
                  live,
                  status,
                  perLayout: overlayLayouts.state?.perLayout === true,
                  onAir: onAir || rehearsing,
                  obsNotSetUp,
                }}
              />
            }
            musicSource={panelData.musicSource}
            windows={<WindowsMenu windows={layouts.windows} model={extraWindows} connected={connection === "connected"} />}
            editing={editing}
            onEditLayout={() => {
              if (location.hash === "#gallery") location.hash = "#dashboard";
              setEditing((on) => !on);
            }}
          />
          {/* D-37: straight under the top bar, above everything else that can be there. */}
          <PanicBar panic={panic} />
          {editing && route === "dashboard" && (
            <EditBar layouts={layouts} onLayouts={changeLayouts} settled={layoutsSettled} onDone={() => setEditing(false)} />
          )}
          <div id="connection-region" role="status">
            {connection !== null && connection !== "connected" && (
              <Banner
                tone={CONNECTION_LOOK[connection].tone}
                title={CONNECTION_LOOK[connection].title}
                text={CONNECTION_LOOK[connection].text}
                icon={connection === "connecting" ? "wifi" : "alert"}
                className="strip"
              />
            )}
          </div>
          <ConnectionBanners
            connection={connection}
            auth={auth}
            live={live}
            obs={obs}
            sources={obsSources}
            status={status}
            obsNotSetUp={obsNotSetUp}
            donations={donations}
            plex={plex}
          />
          <TestModeBanner on={testMode} />
          <TakenAwayBanner state={modView} />
          {route === "dashboard" && (
            <LookSuggestionNotices
              className="strip"
              onLook={(s) => void bridge.windows.open("studio", suggestionRoute(s.id))}
              onAll={() => void bridge.windows.open("studio", "#assistants")}
            />
          )}
          <WarningsStrip
            warnings={warnings}
            onUnmute={unmute}
            onDetails={showObsDetails}
            onPutBack={putMusicBack}
            onMusicScene={musicScene}
            onDismiss={(code) => setDismissed((d) => new Set(d).add(code))}
            stats={connection === "connected" && channel ? stats : null}
            live={onAir}
            warningsState={warningsState}
            overlayLayouts={overlayLayouts}
          />
          {unfinished && route === "dashboard" && <SetupBanner setup={setup} />}
          {route === "dashboard" && <BackOnAir connection={connection} auth={auth} obs={obs} layouts={overlayLayouts.state} />}
          <main className={route === "dashboard" ? "content dash-content" : "content"} id="content" tabIndex={-1}>
            {route === "gallery" && Gallery ? (
              <Gallery />
            ) : (
              <DashboardBoard layouts={layouts} onLayouts={changeLayouts} editing={editing} onEditing={setEditing} data={panelData} />
            )}
          </main>
        </div>
      </div>
      {musicPutBack && (
        <MusicPutBackDialog
          what={musicPutBack}
          routing={musicRouting.value}
          layouts={overlayLayouts}
          onClose={() => {
            setMusicPutBack(null);
            void musicRouting.refresh();
          }}
        />
      )}
      {whatsNew && updates && <WhatsNewDialog version={updates.current} onClose={closeWhatsNew} />}
      {guidance && !guidance.tipsDone && !whatsNew && connection === "connected" && <Tips onDone={() => saveGuidance({ tipsDone: true })} />}
      {/* D-51: asked after the start-up checks (this part is drawn once they are done), never while going live. */}
      <ClashQuestions />
    </SetupUnfinished>
  );
}

/**
 * The top bar's pill: the connection while it is not up, then the worst thing on screen (pill-format.ts: stream
 * warnings, connection cards, OBS closed, the health checks, what is not set up).
 */
function TopPill({ connection, facts }: { connection: ConnectionState | null; facts: PillFacts }): ReactElement {
  // With no report yet, the pill keeps the state it last showed.
  const lastState = useRef<string>("connecting");
  if (connection === null) {
    return (
      <span id="top-pill" className="health" data-state="connecting">
        Connecting…
      </span>
    );
  }
  if (connection === "connected") {
    const look = pillLook(facts);
    if (look) {
      lastState.current = look.state;
      return (
        <span id="top-pill" className={look.tone === "neutral" ? "health" : `health ${look.tone}`} data-state={look.state}>
          <Icon name={look.icon} size="sm" />
          <span className="pill-words">{look.label}</span>
          {/^\d+/.test(look.label) && <span className="pill-count num">{/^\d+/.exec(look.label)![0]}</span>}
        </span>
      );
    }
    return (
      <span id="top-pill" className="health" data-state={lastState.current}>
        Checking…
      </span>
    );
  }
  const look = CONNECTION_LOOK[connection];
  lastState.current = connection;
  return (
    <span id="top-pill" className={`health ${look.tone}`} data-state={connection}>
      {look.busy ? <span className="spinner sm" aria-hidden="true" /> : <Icon name="alert" size="sm" />}
      {look.pill}
    </span>
  );
}
