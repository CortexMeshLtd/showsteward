/**
 * The Studio window's page (architecture section 1: the second window, for settings and editors).
 *
 * One frame for every page (decision 94): the menu (S-01, studio-sidebar.tsx), which never changes from page to page, the
 * Back bar on every page below a menu entry (its path is what the page gives PageHeader or Crumbs; where Back goes is
 * back.ts), and the page. Pages with a frame of their own under the bar: Music (music/music-app.tsx, its tabs and the
 * player), the importer (S-30), a theme's HTML (S-O75) and Overlay layouts, which bring their own main. The rest share one.
 *
 * A page that does not exist yet would be in the menu, dimmed, saying it comes in a later version.
 * All data comes through the bridge (window.showsteward); routes are in studio-routes.ts.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactElement } from "react";
import { useClockSetting } from "../clock.js";
import { useLanguageSetting } from "../language-setting.js";
import { useAppearance } from "../appearance.js";
import { ClashQuestions } from "../modview-dash/clash-question.js";
import { alertType, isBuiltInOverlayTheme } from "@showsteward/protocol";
import { Banner, PageFrameContext, SkipLink, ToastProvider } from "@showsteward/ui";
import { StudioSidebar } from "./studio-sidebar.js";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { BridgeContext, useTopic } from "../bridge.js";
import { AlertsView, useAlertsData, type AlertsMemory } from "../alerts/alerts-view.js";
import { AboutView, NoticesView } from "../app-pages/about-view.js";
import { DiagnosticsView } from "../app-pages/diagnostics-view.js";
import { GeneralView } from "../app-pages/general-view.js";
import { HotkeysView } from "../hotkeys/hotkeys-view.js";
import { RestoreView } from "../app-pages/restore-view.js";
import { RESTORE_HASH, WHOLE_RESTORE_HASH, WholeRestoreView } from "../app-pages/whole-restore.js";
import { GameLayoutsView } from "../overlays/game-layouts-view.js";
import { LayoutEditor } from "../overlays/layout-view.js";
import { StudioImport } from "../settings-import/import-view.js";
import { studioImportPage } from "../settings-import/import-format.js";
import { TransferView } from "../app-pages/transfer-view.js";
import { AnimationPages } from "../animations/animation-page.js";
import { animationPageOf } from "../animations/animation-routes.js";
import { useAnimations } from "../animations/animations-data.js";
import { AssistantsScreen } from "../assistants/assistants-view.js";
import type { ListMemory } from "../commands/commands-list.js";
import { AutomationScreen, CommandsView, useCommandsData } from "../commands/commands-view.js";
import { openRewardName, RewardsScreen, useOpenRewardVersion } from "../rewards/rewards-view.js";
import { themeRouteOf } from "../overlays/look-routes.js";
import { ThemeView } from "../overlays/theme-view.js";
import { ThemesView } from "../overlays/themes-view.js";
import { openRuleName, openRuleVersion, subscribeOpenRule } from "../rules/rule-routes.js";
import { ObsPage } from "../connections/obs-page.js";
import { TwitchPage } from "../connections/twitch-page.js";
import { CONNECTION_LOOK } from "../status/format.js";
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
import { addressNow, entryLabelOf, pageWidthOf, studioRouteOf, studioTitle } from "./studio-routes.js";
import { useBack } from "./use-back.js";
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
import { keptToast } from "../shell/why-not.js";

const onHashChange = (notify: () => void): (() => void) => {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
};
const readHash = (): string => addressNow(location.hash);
const menuName = (hash: string): string => entryLabelOf(studioRouteOf(hash));

/** S-M01 to S-M18: Music, loaded when it is first opened. */
const MusicApp = lazy(() => import("../music/music-app.js"));

export function StudioApp({ bridge }: { bridge: ShowStewardBridge }): ReactElement {
  return (
    <BridgeContext.Provider value={bridge}>
      <ToastProvider reword={keptToast}>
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
  // S-19: this window looks as Appearance says.
  useAppearance(bridge, connection);
  // D-45: a warning's voice, when the dashboard isn't open to say it.
  useWarningVoice("studio");
  const [listMemory] = useState<ListMemory>(() => ({ filter: "all", sort: "used", search: "" }));
  const [alertsMemory] = useState<AlertsMemory>(() => ({ samples: new Map(), tryAmounts: new Map() }));
  const commands = useCommandsData(bridge, connection);
  const alerts = useAlertsData(bridge, connection);
  const animations = useAnimations().entries;
  const counters = useCountersData(bridge, connection);
  const reload = useRef({
    commands: commands.load,
    alerts: alerts.load,
    catalogues: () => Promise.all([alerts.refresh(), commands.refresh()]),
  });
  reload.current = {
    commands: commands.load,
    alerts: alerts.load,
    catalogues: () => Promise.all([alerts.refresh(), commands.refresh()]),
  };
  const { frame, slot, going } = useBack(menuName);

  useEffect(() => {
    const stops = [
      bridge.onConnectionChange(setConnection),
      bridge.subscribe("settings.changed", ({ area }) => {
        // Commands, timers, alerts and your own rules are all rules; what plays an animation is in them too.
        if (area === "commands" || area === "rules") void reload.current.commands();
        if (area === "rules") {
          void reload.current.alerts();
        }
      }),
      // Your own animations changed (their own pages follow by themselves): the names the
      // alert and command editors show come from the catalogue.
      bridge.subscribe("animations.changed", () => void reload.current.catalogues()),
      // The dashboard asks for a page (a panel's "Open library" opens #music).
      bridge.windows.onRoute((asked) => {
        // "Open Studio" names no page: whatever is open stays, so nothing being edited is left.
        if (asked === "#studio") return;
        const route = addressNow(asked);
        going("outside", route);
        location.hash = route;
      }),
    ];
    void bridge.connectionState().then(setConnection);
    return () => {
      for (const stop of stops) stop();
    };
  }, [bridge, going]);

  const hash = useSyncExternalStore(onHashChange, readHash);
  // A page that has moved keeps only its new address.
  useLayoutEffect(() => {
    if (location.hash !== hash) history.replaceState(null, "", hash);
  }, [hash]);
  // The rule editor names the window after the rule it has open (rule-routes.ts).
  useSyncExternalStore(subscribeOpenRule, openRuleVersion);
  // S-15 names the window after the reward it has open (rewards-view.tsx).
  useOpenRewardVersion();
  const route = studioRouteOf(hash);
  const ready = alerts.state.kind === "ready" ? alerts.data() : null;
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
    animationName: (id) => animations?.find((a) => a.id === id)?.name,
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

  // UX-037: a page chosen in the menu puts the keyboard on its heading, so the next Tab is in the page.
  const chosen = useRef(false);
  const onNavClick = (event: MouseEvent<HTMLElement>): void => {
    const link = (event.target as Element).closest("a[href]");
    if (!link) return;
    chosen.current = true;
    going("menu", link.getAttribute("href") ?? "");
  };
  useEffect(() => {
    if (!chosen.current) return;
    chosen.current = false;
    const drawn = requestAnimationFrame(() => pageHeading()?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(drawn);
  }, [hash]);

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

  const theme = themeRouteOf(hash);
  let body: ReactElement;
  if (route === "music") {
    body = (
      <Suspense fallback={<main className="content" id="content" tabIndex={-1} />}>
        <MusicApp hash={hash} connection={connection} notice={missing && <NotInMenu id={missing} />} />
      </Suspense>
    );
  } else if (route === "import-export" && studioImportPage(hash)) {
    // S-30: bringing settings across from another app.
    body = <StudioImport hash={hash} connection={connection} />;
  } else if (theme) {
    // Inside a theme (S-O06, S-O84, S-O91): a page like the others, but its HTML (S-O75) fills the window's height. A
    // built-in one's HTML can't be opened: its Look is on show in its place.
    const code = (theme.page === "html" || theme.page === "versions") && !isBuiltInOverlayTheme(theme.id);
    body = (
      <main className={code ? "te-main" : "content"} data-page={code ? undefined : "full"} id="content" tabIndex={-1} ref={content}>
        <ThemeView route={theme} connection={connection} />
      </main>
    );
  } else if (route === "overlay-layout") {
    // S-O02.
    body = (
      <main className="ol-main" id="content" tabIndex={-1}>
        <LayoutEditor hash={hash} connection={connection} />
      </main>
    );
  } else {
    let view: ReactElement;
    switch (route) {
      case "home":
        view = <HomeView connection={connection} alerts={alerts} commands={commands} />;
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
        view = <RaidWelcomeScreen connection={connection} />;
        break;
      case "wheels":
        view = <WheelsScreen hash={hash} connection={connection} />;
        break;
      case "recaps":
        view = <RecapsScreen hash={hash} connection={connection} />;
        break;
      case "regulars":
        view = <RegularsScreen connection={connection} />;
        break;
      case "viewer-points":
        view = <PointsScreen connection={connection} />;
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
        view = <TwitchPage connection={connection} />;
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
        view = <ModViewScreen connection={connection} />;
        break;
      // Decision 81.
      case "mixer":
        view = <MixerScreen connection={connection} />;
        break;
      case "overlay-themes":
        view = animationPageOf(hash) ? <AnimationPages hash={hash} connection={connection} /> : <ThemesView connection={connection} />;
        break;
      // Decision 77.
      case "game-layouts":
        view = <GameLayoutsView connection={connection} />;
        break;
      case "general":
        view = <GeneralView connection={connection} />;
        break;
      case "hotkeys":
        view = <HotkeysView connection={connection} />;
        break;
      case "diagnostics":
        view = <DiagnosticsView connection={connection} />;
        break;
      case "import-export":
        view =
          hash === RESTORE_HASH ? (
            <RestoreView connection={connection} />
          ) : hash === WHOLE_RESTORE_HASH ? (
            // X-21 (decision 67): a whole backup, replacing everything.
            <WholeRestoreView connection={connection} />
          ) : (
            <TransferView connection={connection} hash={hash} />
          );
        break;
      case "about":
        view = hash === "#about/notices" ? <NoticesView connection={connection} /> : <AboutView connection={connection} />;
        break;
      case "alerts":
        view = <AlertsView hash={hash} alerts={alerts} connection={connection} memory={alertsMemory} />;
        break;
      default:
        view = <HomeView connection={connection} alerts={alerts} commands={commands} />;
    }
    body = (
      <main className="content" id="content" tabIndex={-1} ref={content} data-page={pageWidthOf(hash)}>
        {missing && <NotInMenu id={missing} />}
        {view}
      </main>
    );
  }

  return (
    <>
      {/* UX-037: the first Tab stop, past the menu's links. */}
      <SkipLink target={pageHeading} />
      {titlebar}
      <div className="window-body">
        <StudioSidebar route={route} onClickCapture={onNavClick} />
        <div className="main-col">
          {/* The Back bar goes here (Crumbs in packages/ui): above the page, so it never scrolls away. */}
          <div className="back-slot" ref={slot} />
          {banner}
          <PageFrameContext.Provider value={frame}>{body}</PageFrameContext.Provider>
        </div>
      </div>
    </>
  );
}

/** The open page's heading, or the page itself while it has none. */
const pageHeading = (): HTMLElement | null => document.querySelector<HTMLElement>("#content h1, .main-col main h1") ?? document.getElementById("content");
