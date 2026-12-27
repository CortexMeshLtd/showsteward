/**
 * The Studio window's page (architecture section 1: the second window, for settings and editors).
 * Two frames, from the mock-ups:
 *
 *   S-01   the Studio: a grouped sidebar (Stream, Your show, Look, Sound, Connections, App) beside the screen. It opens
 *          on Home (S-01, home-view.tsx); Look has Appearance (S-19, appearance-view.tsx).
 *          Stream has Alerts, Commands and Automation (the main window opens them here); Connections has
 *          S-03 Twitch, S-04 and S-05 OBS, S-06 Integrations (S-07 and S-08 a donation service), S-26 AI assistants, and Stream has S-27 Counters (and S-28 the counter editor), S-18 Queues, S-34 Chat filters, S-33 Panic button and S-14 Channel rewards (S-15 a reward). Look has S-O01 Overlay themes, S-O02 Overlay
 *          layouts, S-O80 Game layouts, S-O03 Widgets and S-O04 Overlay preview. App has S-02 General (and X-14 restore), S-20 Hotkeys, S-23
 *          Diagnostics, S-25 Import and export, S-24 About and support (and X-15 notices).
 *   S-A01  Animation Studio (#animations): a slim rail of its own pages (Library, New animation,
 *          Assets, Import) beside its screens, and a way back to the dashboard. It opens as its own
 *          window, so it does not show the whole Studio's groups (owner, 2026-12-18).
 *          Also S-A15 New alert set and S-A16 an alert set of the streamer's own.
 *   S-M01  the music library (#music): its own sidebar, as Animation Studio has its rail, and the
 *          player bar along the bottom (music/music-app.tsx).
 *   The Studio rail (studio-rail.tsx): S-01's sidebar folded to its groups, on every editor (S-10,
 *          S-11, S-13, S-15, S-17, S-28, S-29), Make your own voice (S-32), the importer (S-30) and the
 *          theme editor (S-O75, S-O07): one rail for all of them (owner, 2026-12-18). Pages the
 *          sidebar opens keep it (owner, 2026-12-19). "Show the sidebar" unfolds the rail for the
 *          rest of that visit to the page.
 *
 * A page that does not exist yet would be in the sidebar, dimmed, saying it comes in a later version.
 * All data comes through the bridge (window.showsteward); routes are in studio-routes.ts.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactElement } from "react";
import { useClockSetting } from "../clock.js";
import { useLanguageSetting } from "../language-setting.js";
import { useAppearance } from "../appearance.js";
import { ClashQuestions } from "../modview-dash/clash-question.js";
import { alertType } from "@showsteward/protocol";
import { Banner, navKeyDown, RailItem, SkipLink, ToastProvider } from "@showsteward/ui";
import { StudioRail } from "./studio-rail.js";
import { StudioSidebar } from "./studio-sidebar.js";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { BridgeContext, useTopic } from "../bridge.js";
import { AlertsView, useAlertsData, type AlertsMemory } from "../alerts/alerts-view.js";
import { AboutView, NoticesView } from "../app-pages/about-view.js";
import { DiagnosticsView } from "../app-pages/diagnostics-view.js";
import { GeneralView } from "../app-pages/general-view.js";
import { HotkeysView } from "../hotkeys/hotkeys-view.js";
import { RestoreView } from "../app-pages/restore-view.js";
import { WHOLE_RESTORE_HASH, WholeRestoreView } from "../app-pages/whole-restore.js";
import { GameLayoutsView } from "../overlays/game-layouts-view.js";
import { LayoutEditor } from "../overlays/layout-view.js";
import { StudioImport } from "../settings-import/import-view.js";
import { studioImportPage } from "../settings-import/import-format.js";
import { OverlayPreview } from "../overlays/preview-view.js";
import { TransferView } from "../app-pages/transfer-view.js";
import { AnimationsView, useAnimationsData } from "../animations/animations-view.js";
import { PackageExport } from "../animations/package-export.js";
import { packageRoute } from "../animations/package-format.js";
import { PackageImport } from "../animations/package-import.js";
import { NewSetView, SetView } from "../animations/set-screens.js";
import { setRouteOf } from "../animations/sets-format.js";
import { TemplatesView } from "../animations/templates-view.js";
import { registryVersion, subscribeRegistry } from "../animations/editor/editor-registry.js";
import { assignRouteOf, UseScreen, s11ReturnRoute } from "../animations/editor/triggers/index.js";
import { arriveFromOutside, noteRouteChange } from "../animations/package-state.js";
import { AssetImporter } from "../assets/asset-importer.js";
import { useAssetsData } from "../assets/assets-data.js";
import { AssetsView } from "../assets/assets-view.js";
import { AssistantsScreen } from "../assistants/assistants-view.js";
import type { ListMemory } from "../commands/commands-list.js";
import { AutomationScreen, CommandsView, useCommandsData } from "../commands/commands-view.js";
import { openRewardName, RewardsScreen, useOpenRewardVersion } from "../rewards/rewards-view.js";
import { themeEditorRouteOf } from "../overlays/look-routes.js";
import { ThemeEditor } from "../overlays/theme-editor-view.js";
import { ThemesView } from "../overlays/themes-view.js";

import { WidgetsView } from "../overlays/widgets-view.js";
import { noteRuleRoute, openRuleName, openRuleVersion, subscribeOpenRule } from "../rules/rule-routes.js";
import { ObsPage } from "../connections/obs-page.js";
import { TwitchPage } from "../connections/twitch-page.js";
import { CONNECTION_LOOK } from "../status/format.js";
import { QueuesScreen } from "./queues-view.js";
import { missingFromMenu } from "./features-format.js";
import { FeaturesView, NotInMenu } from "./features-view.js";
import { HomeView } from "./home-view.js";
import { AppearanceView } from "./appearance-view.js";
import { MakeVoiceScreen } from "../read-aloud/make-voice.js";
import { ChatFiltersScreen } from "../chat-filters/chat-filters-view.js";
import { PanicScreen } from "../panic/panic-view.js";
import { ScheduleScreen } from "../schedule/schedule-view.js";
import { WarningsScreen } from "../warnings/warnings-view.js";
import { useWarningVoice } from "../warnings/voice.js";
import { RaidWelcomeScreen } from "../raid-welcome/raid-welcome-view.js";
import { WheelsScreen } from "../wheels/wheels-view.js";
import { RecapsScreen } from "../recaps/recaps-view.js";
import { RegularsScreen } from "../regulars/regulars-view.js";
import { QuotesScreen } from "../quotes/quotes-view.js";
import { SoundsScreen } from "../sounds/sounds-view.js";
import { GamesScreen } from "../points/games-view.js";
import { GiveawaysScreen } from "../giveaways/giveaways-view.js";
import { PointsScreen } from "../points/points-view.js";
import { ShowsScreen } from "../shows/shows-view.js";
import { ReadAloudScreen } from "../read-aloud/read-aloud-view.js";
import { useCountersData } from "../counters/counters-data.js";
import { CountersView } from "../counters/counters-view.js";
import { animationsPageOf, editorRouteOf, foldsSidebar, pageWidthOf, studioRouteOf, studioTitle, type StudioRoute } from "./studio-routes.js";
import { AssistantQuestions } from "../assistants/assistant-question.js";
import { RecordingQuestions } from "../status/obs-recording.js";
import { ShowQuestions } from "../shows/show-question.js";
import { RehearsalStripe, useRehearsing } from "../rehearsal/rehearsal-ui.js";
import { DeckEditor } from "../decks/deck-editor.js";
import { DecksView } from "../decks/decks-view.js";
import { MixerScreen } from "../mixer/mixer-view.js";
import { ModViewScreen } from "../modview/modview-view.js";
import { IntegrationsScreen } from "../donations/integrations-view.js";
import { PairingPrompt } from "../decks/pairing-prompt.js";
import { LeaveGuardHost } from "../shell/leave-guard.js";
import { HelpButton } from "../help/help-panel.js";

const onHashChange = (notify: () => void): (() => void) => {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
};
const readHash = (): string => location.hash;
const NO_SETS: readonly { id: string; name: string }[] = [];

/** S-A05 and S-A07: the animation editor, loaded when it is first opened (it brings the player with it). */
const AnimationEditor = lazy(() => import("../animations/editor/editor-view.js"));
/** S-M01 to S-M17: the music library, loaded when it is first opened. */
const MusicApp = lazy(() => import("../music/music-app.js"));

export function StudioApp({ bridge }: { bridge: ShowStewardBridge }): ReactElement {
  return (
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <StudioShell bridge={bridge} />
        {/* S-26 "Ask me first": a question an AI assistant is waiting on, in every open window. */}
        <AssistantQuestions />
        {/* D-31 and D-43: the dashboard may be closed. */}
        <RecordingQuestions />
        <ShowQuestions target="studio" />
        {/* D-51: a mod's held change that meets one of yours. */}
        <ClashQuestions />
        {/* Unsaved work is never left without asking, whatever the way out. */}
        <LeaveGuardHost />
        {/* S-21: a phone or tablet asking to pair, while the Studio is open. */}
        <PairingPrompt />
      </ToastProvider>
    </BridgeContext.Provider>
  );
}

function StudioShell({ bridge }: { bridge: ShowStewardBridge }): ReactElement {
  const [connection, setConnection] = useState<ConnectionState | null>(null);
  // S-02's Clock: times of day on every screen follow the setting (the shell renders again when it changes).
  useClockSetting(bridge, connection);
  // S-02's Language: dates, times and the shared parts' spelling follow it (the shell renders again when it changes).
  useLanguageSetting(bridge, connection);
  // S-19: this window looks as Appearance says (Animation Studio and the music library included).
  useAppearance(bridge, connection);
  // D-45: a warning's voice, when the dashboard isn't open to say it.
  useWarningVoice("studio");
  const [listMemory] = useState<ListMemory>(() => ({ filter: "all", sort: "used", search: "" }));
  const [alertsMemory] = useState<AlertsMemory>(() => ({ samples: new Map(), tryAmounts: new Map() }));
  const commands = useCommandsData(bridge, connection);
  const alerts = useAlertsData(bridge, connection);
  const animations = useAnimationsData(bridge, connection);
  // The media library (S-A03, S-A04): kept here, so files keep being added on any screen.
  const assets = useAssetsData(bridge, connection);
  const counters = useCountersData(bridge, connection);
  const reload = useRef({
    commands: commands.load,
    alerts: alerts.load,
    animations: animations.load,
    catalogues: () => Promise.all([alerts.refresh(), commands.refresh()]),
  });
  reload.current = {
    commands: commands.load,
    alerts: alerts.load,
    animations: animations.load,
    catalogues: () => Promise.all([alerts.refresh(), commands.refresh()]),
  };

  useEffect(() => {
    const stops = [
      bridge.onConnectionChange(setConnection),
      bridge.subscribe("settings.changed", ({ area }) => {
        // Commands, timers, alerts and your own rules are all rules; what plays an animation is in them too.
        if (area === "commands" || area === "rules") void reload.current.commands();
        if (area === "rules") {
          void reload.current.alerts();
          void reload.current.animations();
        }
      }),
      // Your own animations changed (the library and assets follow by themselves): the names the
      // alert and command editors show come from the catalogue.
      bridge.subscribe("animations.changed", () => void reload.current.catalogues()),
      // The dashboard asks for a screen ("Animation Studio" opens #animations).
      bridge.windows.onRoute((asked) => {
        // "Open Studio" names no page: whatever is open stays, so nothing being edited is left. Animation
        // Studio and the music library have their own way in, so from there it goes to Home (S-01).
        if (asked === "#studio" && !["animations", "music"].includes(studioRouteOf(location.hash))) return;
        const route = asked === "#studio" ? "#home" : asked;
        arriveFromOutside(route);
        location.hash = route;
      }),
    ];
    void bridge.connectionState().then(setConnection);
    return () => {
      for (const stop of stops) stop();
    };
  }, [bridge]);

  // Where the animation editor's Done goes: the page it was opened from (package-state.ts).
  useEffect(() => {
    const note = (event: HashChangeEvent): void => {
      noteRouteChange(new URL(event.oldURL).hash, new URL(event.newURL).hash, s11ReturnRoute());
      noteRuleRoute(new URL(event.oldURL).hash, new URL(event.newURL).hash);
    };
    window.addEventListener("hashchange", note);
    return () => window.removeEventListener("hashchange", note);
  }, []);

  const hash = useSyncExternalStore(onHashChange, readHash);
  // An editor screen registered later can name the window (editor-registry.ts).
  useSyncExternalStore(subscribeRegistry, registryVersion);
  // The rule editor names the window after the rule it has open (rule-routes.ts).
  useSyncExternalStore(subscribeOpenRule, openRuleVersion);
  // S-15 names the window after the reward it has open (rewards-view.tsx).
  useOpenRewardVersion();
  const route = studioRouteOf(hash);
  const ready = alerts.state.kind === "ready" ? alerts.data() : null;
  const ownSets = animations.state.kind === "ready" ? (animations.state.list.ownSets ?? NO_SETS) : NO_SETS;
  const shows = useTopic("shows.state");
  const sounds = useTopic("sounds.state");
  const missing = missingFromMenu(hash, useTopic("features.state")?.shown ?? null);
  const rehearsing = useRehearsing();
  const listed = commands.data();
  const title = studioTitle(hash, {
    alertLabel: (id) => {
      const row = ready?.list.alerts.find((a) => a.id === id);
      return row ? (alertType(row.type)?.label ?? row.name) : undefined;
    },
    commandName: (id) => listed?.commands.find((c) => c.id === id)?.name,
    animationName: (id) => (animations.state.kind === "ready" ? animations.state.list.animations.find((a) => a.id === id)?.name : undefined),
    setName: (id) => (animations.state.kind === "ready" ? animations.state.list.ownSets?.find((s) => s.id === id)?.name : undefined),

    partName: (show, part) => shows?.shows.find((e) => e.show.id === show)?.show.parts.find((p) => p.id === part)?.name,
    ruleName: openRuleName,
    rewardName: openRewardName,
    counterName: (id) => counters.list?.counters.find((c) => c.id === id)?.name,
    soundName: (id) => sounds?.sounds.find((v) => v.sound.id === id)?.sound.name,
  });

  useEffect(() => {
    document.title = `ShowSteward ${title}`;
  }, [title]);

  const content = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [route, hash]);

  // UX-037: a page chosen in the sidebar (or the rail) puts the keyboard on its heading, so the next Tab is in the page.
  const chosen = useRef(false);
  const onNavClick = (event: MouseEvent<HTMLElement>): void => {
    if ((event.target as Element).closest("a[href]")) chosen.current = true;
  };
  useEffect(() => {
    if (!chosen.current) return;
    chosen.current = false;
    const frame = requestAnimationFrame(() => pageHeading()?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [hash]);

  // The Studio rail's "Show the sidebar": unfolded until another part of the Studio is opened.
  const [unfolded, setUnfolded] = useState<StudioRoute | null>(null);
  const unfolding = useRef(false);
  useEffect(() => {
    setUnfolded((was) => (was === route ? was : null));
  }, [route]);
  useLayoutEffect(() => {
    if (!unfolding.current || unfolded === null) return;
    unfolding.current = false;
    (document.querySelector<HTMLElement>("#sidebar [aria-current=page]") ?? document.querySelector<HTMLElement>("#sidebar .nav-item"))?.focus();
  }, [unfolded]);
  const nav = (folds: boolean): ReactElement =>
    folds && unfolded !== route ? (
      <StudioRail
        route={route}
        onShowSidebar={() => {
          unfolding.current = true;
          setUnfolded(route);
        }}
        onClickCapture={onNavClick}
      />
    ) : (
      <StudioSidebar route={route} onClickCapture={onNavClick} />
    );

  const banner = connection !== null && connection !== "connected" && (
    <div id="connection-region" role="status">
      <Banner
        tone={CONNECTION_LOOK[connection].tone}
        title={CONNECTION_LOOK[connection].title}
        text={CONNECTION_LOOK[connection].text}
        icon={connection === "connecting" ? "wifi" : "alert"}
        className="strip"
      />
    </div>
  );

  const titlebar = (
    <>
      <header className="titlebar">
        <span className="brand">ShowSteward</span>
        <span className="title" id="view-title">
          {rehearsing ? `${title} · Rehearsal` : title}
        </span>
        {/* X-10: the troubleshooting guide, also on F1. */}
        <HelpButton connection={connection} place="studio" />
      </header>
      {/* D-47: the stripes, on every ShowSteward window while rehearsing. */}
      <RehearsalStripe />
    </>
  );

  // S-M01 to S-M17: the music library has its own sidebar and the player bar along the bottom.
  if (route === "music") {
    return (
      <>
        {titlebar}
        <Suspense fallback={<div className="window-body" />}>
          <MusicApp
            hash={hash}
            connection={connection}
            banner={
              <>
                {banner}
                {missing && <NotInMenu id={missing} />}
              </>
            }
          />
        </Suspense>
      </>
    );
  }

  let body: ReactElement;
  if (route === "animations") {
    const page = animationsPageOf(hash);
    const pkg = packageRoute(hash);
    const assigning = assignRouteOf(hash);
    const ownSet = page === "set" ? setRouteOf(hash) : null;
    // Export, import and Use bring their own main; for the rest the column is it.
    const ownMain = pkg !== null || assigning !== null;
    body = (
      <>
        <AnimationRail
          bridge={bridge}
          current={pkg?.kind === "import" ? "import" : page === "assets" || page === "assets-add" ? "assets" : page === "new" ? "new" : "library"}
        />
        <div className="main-col" role={ownMain ? undefined : "main"}>
          {banner}
          {pkg?.kind === "export" ? (
            <PackageExport key={pkg.id} id={pkg.id} connection={connection} />
          ) : pkg?.kind === "import" ? (
            <PackageImport library={animations} connection={connection} given={pkg.given === true} />
          ) : page === "new-set" ? (
            <NewSetView library={animations} />
          ) : ownSet !== null ? (
            <SetView key={ownSet} id={ownSet} library={animations} connection={connection} />
          ) : assigning !== null ? (
            <UseScreen key={assigning} id={assigning} library={animations} connection={connection} />
          ) : editorRouteOf(hash) ? (
            <Suspense fallback={<p className="muted ed-loading">Opening the editor…</p>}>
              <AnimationEditor hash={hash} library={animations} connection={connection} />
            </Suspense>
          ) : page === "new" ? (
            <TemplatesView library={animations} />
          ) : page === "assets" ? (
            <AssetsView assets={assets} connection={connection} />
          ) : page === "assets-add" ? (
            <AssetImporter assets={assets} />
          ) : (
            <AnimationsView library={animations} connection={connection} />
          )}
        </div>
      </>
    );
  } else if (route === "import-export" && studioImportPage(hash)) {
    // S-30: bringing settings across from another app. The sidebar folds to a rail, as its mock-up shows.
    body = (
      <>
        {nav(true)}
        <div className="main-col">
          {banner}
          <StudioImport hash={hash} connection={connection} />
        </div>
      </>
    );
  } else if (themeEditorRouteOf(hash)) {
    // S-O75 and S-O07: the sidebar folds to a rail, and the theme editor fills the rest.
    const editing = themeEditorRouteOf(hash)!;
    body = (
      <>
        {nav(true)}
        <div className="main-col">
          {banner}
          <main className="te-main" id="content" tabIndex={-1}>
            <ThemeEditor {...editing} connection={connection} />
          </main>
        </div>
      </>
    );
  } else if (route === "overlay-layout" || route === "overlay-preview") {
    // S-O02 and S-O04: pages of the sidebar, so the sidebar stays (owner, 2026-12-19).
    body = (
      <>
        {nav(false)}
        <div className="main-col">
          {banner}
          <main className="ol-main" id="content" tabIndex={-1}>
            {route === "overlay-layout" ? <LayoutEditor hash={hash} connection={connection} /> : <OverlayPreview hash={hash} connection={connection} />}
          </main>
        </div>
      </>
    );
  } else {
    let view: ReactElement;
    switch (route) {
      case "home":
        view = <HomeView connection={connection} alerts={alerts} commands={commands} ownSets={ownSets} />;
        break;
      // Decision 85.
      case "features":
        view = <FeaturesView connection={connection} />;
        break;
      case "appearance":
        view = <AppearanceView connection={connection} />;
        break;
      case "commands":
        view = <CommandsView hash={hash} commands={commands} connection={connection} memory={listMemory} />;
        break;
      case "sounds":
        view = <SoundsScreen hash={hash} connection={connection} />;
        break;
      case "automation":
        view = <AutomationScreen commands={commands} connection={connection} hash={hash} />;
        break;
      case "rewards":
        view = <RewardsScreen hash={hash} connection={connection} catalogue={ready?.catalogue ?? null} refreshCatalogue={alerts.refresh} />;
        break;
      case "counters":
        view = <CountersView hash={hash} data={counters} />;
        break;
      case "quotes":
        view = <QuotesScreen connection={connection} />;
        break;
      case "queues":
        view = <QueuesScreen connection={connection} />;
        break;
      case "read-aloud":
        view = hash === "#read-aloud/make" ? <MakeVoiceScreen key="make" /> : <ReadAloudScreen connection={connection} />;
        break;
      case "chat-filters":
        view = <ChatFiltersScreen hash={hash} connection={connection} />;
        break;
      case "running-order":
        view = <ShowsScreen hash={hash} connection={connection} commands={commands} />;
        break;
      case "schedule":
        view = <ScheduleScreen connection={connection} />;
        break;
      // Decision record 58.
      case "warnings":
        view = <WarningsScreen hash={hash} connection={connection} />;
        break;
      case "raid-welcome":
        view = <RaidWelcomeScreen hash={hash} connection={connection} />;
        break;
      case "wheels":
        view = <WheelsScreen hash={hash} connection={connection} />;
        break;
      case "recaps":
        view = <RecapsScreen hash={hash} connection={connection} />;
        break;
      case "regulars":
        view = <RegularsScreen hash={hash} connection={connection} />;
        break;
      case "viewer-points":
        view = <PointsScreen hash={hash} connection={connection} />;
        break;
      case "games":
        view = <GamesScreen hash={hash} connection={connection} />;
        break;
      // Decision 68.
      case "giveaways":
        view = <GiveawaysScreen hash={hash} connection={connection} />;
        break;
      case "panic-button":
        view = <PanicScreen hash={hash} connection={connection} />;
        break;
      case "assistants":
        view = <AssistantsScreen hash={hash} connection={connection} />;
        break;
      case "twitch":
        view = <TwitchPage hash={hash} connection={connection} />;
        break;
      case "obs":
        view = <ObsPage connection={connection} />;
        break;
      case "integrations":
        view = <IntegrationsScreen hash={hash} connection={connection} />;
        break;
      case "decks":
        view = hash === "#decks/layout" ? <DeckEditor connection={connection} /> : <DecksView connection={connection} />;
        break;
      // Decision record 64.
      case "mod-view":
        view = <ModViewScreen hash={hash} connection={connection} />;
        break;
      // Decision 81.
      case "mixer":
        view = <MixerScreen connection={connection} />;
        break;
      case "overlay-themes":
        view = <ThemesView connection={connection} />;
        break;
      // Decision 77.
      case "game-layouts":
        view = <GameLayoutsView connection={connection} />;
        break;
      case "widgets":
        view = <WidgetsView hash={hash} connection={connection} />;
        break;

      case "general":
        view =
          hash === "#general/backups" ? (
            <RestoreView connection={connection} />
          ) : hash === WHOLE_RESTORE_HASH ? (
            // X-21 (decision 67): a whole backup, replacing everything.
            <WholeRestoreView connection={connection} />
          ) : (
            <GeneralView connection={connection} />
          );
        break;
      case "hotkeys":
        view = <HotkeysView connection={connection} />;
        break;
      case "diagnostics":
        view = <DiagnosticsView connection={connection} />;
        break;
      case "import-export":
        view = <TransferView connection={connection} hash={hash} />;
        break;
      case "about":
        view = hash === "#about/notices" ? <NoticesView connection={connection} /> : <AboutView connection={connection} />;
        break;
      case "alerts":
        view = <AlertsView hash={hash} alerts={alerts} connection={connection} memory={alertsMemory} />;
        break;
      default:
        view = <HomeView connection={connection} alerts={alerts} commands={commands} ownSets={ownSets} />;
    }
    body = (
      <>
        {nav(foldsSidebar(hash))}
        <div className="main-col">
          {banner}
          <main className="content" id="content" tabIndex={-1} ref={content} data-page={pageWidthOf(hash)}>
            {missing && <NotInMenu id={missing} />}
            {view}
          </main>
        </div>
      </>
    );
  }

  return (
    <>
      {/* UX-037: the first Tab stop, past the sidebar's links. */}
      <SkipLink target={pageHeading} />
      {titlebar}
      <div className="window-body">{body}</div>
    </>
  );
}

/** The open page's heading, or the page itself while it has none. */
const pageHeading = (): HTMLElement | null => document.querySelector<HTMLElement>("#content h1, .main-col main h1") ?? document.getElementById("content");

/** S-A01's rail: Animation Studio's own pages. The editor, export and use pages sit under Library. */
function AnimationRail({ bridge, current }: { bridge: ShowStewardBridge; current: "library" | "new" | "assets" | "import" }): ReactElement {
  return (
    <nav className="rail" id="rail" aria-label="Animation Studio" onKeyDown={navKeyDown}>
      <RailItem label="Library" icon="film" href="#animations" current={current === "library"} />
      <RailItem label="New animation" icon="sparkle" href="#animations/new" current={current === "new"} />
      <RailItem label="Assets: pictures, videos, sounds and fonts" icon="folder" href="#animations/assets" current={current === "assets"} />
      <RailItem label="Import an animation" icon="download" href="#animations/import" current={current === "import"} />
      <span className="spacer" />
      <RailItem label="Back to the dashboard" icon="home" onSelect={() => void bridge.windows.open("dashboard")} />
    </nav>
  );
}
