/**
 * The settings areas the Core registers. Each later module adds its area here (twitch, obs,
 * rules, layouts, music, ...) and its handlers in handlers.ts; nothing else needs to change.
 */
import {
  APP_LANGUAGES,
  APPEARANCE_DEFAULTS,
  readAppearance,
  appearanceSchema,
  DEFAULT_APP_LANGUAGE,
  firstUpdateChannel,
  isAppLanguage,
  isExtraWindowId,
  type AppLanguage,
  type Appearance,
  TEXT_SIZE,
} from "@showsteward/protocol";
import { defineArea, type AreaDefinition } from "../settings/index.js";
import type { LogLevel } from "../diagnostics/index.js";
import { DEFAULT_OVERLAY_PORT } from "../overlay-server/index.js";
import { twitchArea } from "../twitch-auth/index.js";
import { musicArea, musicHistoryArea, musicSessionArea } from "../music/index.js";
import { otherAppsArea } from "../other-apps/index.js";
import { musicLibraryArea } from "../music-library/index.js";
import { obsArea } from "../obs/index.js";
import { obsSourcesArea } from "../obs-sources/index.js";
import { mixerArea, mixerHereArea } from "../mixer/index.js";
import { obsBuiltArea } from "../obs-build/index.js";
import { obsPutBackArea } from "../obs-actions/index.js";
import { rulesArea, ruleStatsArea, seenChattersArea } from "../engine/index.js";
import { countersArea } from "../counters/index.js";
import { commandsArea } from "../commands/index.js";
import { builtinCommandsArea, twitchGoalsArea } from "../stream-info/index.js";
import { rewardOrderArea } from "../rewards/index.js";
import { starterRulesArea } from "../starter-rules/index.js";
import { schedulerArea } from "../scheduler/index.js";
import {
  overlayEventsArea,
  overlayLatestArea,
  overlayLayoutArea,
  overlayThemeArea,
  overlayScenesArea,
  overlayViewsArea,
  ownThemesArea,
  streamTopsArea,
} from "../overlay/index.js";
import { assetsArea } from "../assets/index.js";
// Decision 72: widgets' own HTML and CSS.
import { looksNotShownArea, lookSuggestionsArea, widgetLooksArea } from "../widget-looks/index.js";
import { mediaImportArea } from "../media-convert/index.js";
import { assistantsArea } from "../assistants/index.js";
import { streamStatusArea } from "../stream-status/index.js";
import { dashboardLayoutArea, guidanceArea, mainIconsArea, notificationsArea } from "../notifications/index.js";
import { quotesArea, settingsImportArea, viewerPointsArea } from "../settings-import/index.js";
import { quoteSettingsArea } from "../quotes/index.js";
import { soundPlaysArea, soundsArea, soundsPageArea } from "../sounds/index.js";
import { modViewArea, modViewHeldArea } from "../modview/index.js";
import { pollsArea } from "../polls/index.js";
import { readAloudArea } from "../read-aloud/index.js";
import { hotkeysArea } from "../hotkeys/index.js";
import { remoteArea } from "../remote-api/index.js";
import { deckArea } from "../deck/index.js";
import { chatFiltersArea, familyFriendlyArea } from "../chat-filters/index.js";
import { panicArea, panicNowArea } from "../panic/index.js";
import { preshowArea, preshowTickedArea } from "../preshow/index.js";
import { showNowArea, showsArea } from "../shows/index.js";
import { scheduleArea } from "../schedule/index.js";
import { sharedChatArea } from "../shared-chat/index.js";
import { warningsArea, warningsNowArea } from "../warnings/index.js";
import { raidWelcomeArea, raidWelcomeNowArea } from "../raid-welcome/index.js";
import { raidsArea } from "../raids/index.js";
import { wheelPaidArea, wheelsArea } from "../wheels/index.js";
import { recapNowArea, recapsArea, recapSettingsArea } from "../recaps/index.js";
import { ownRolesArea, regularsArea, viewerRecordsArea } from "../regulars/index.js";
import { gamesArea, pointsBetsArea, pointsResetArea } from "../points/index.js";
// Decision 68: giveaways.
import { giveawayHistoryArea, giveawayNowArea, giveawaysArea } from "../giveaways/index.js";
import { discordArea } from "../discord/index.js";
import { homeAssistantArea } from "../home-assistant/index.js";
import { hueArea } from "../hue/index.js";
import { lightsPutBackArea } from "../lights/index.js";
import { rehearsalNowArea } from "../rehearsal/index.js";
import { webAndProgramsArea } from "../web-and-programs/index.js";
import { plexArea } from "../plex/index.js";
import { webPlayerArea } from "../web-player/index.js";
import { setupArea } from "../setup/index.js";
import { featuresArea } from "../features/index.js";
import { charitiesArea, donationLogArea, donationsArea, supportersArea } from "../donations/index.js";
import { backupScheduleArea } from "../backups/index.js";
// S-02 Profiles.
import { profilesArea } from "../profiles/index.js";

const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];

export const CLOCK_STYLES = ["24h", "12h"] as const;
export type ClockStyle = (typeof CLOCK_STYLES)[number];

/**
 * App-wide settings: the log level, which the Core applies to diagnostics at once; S-02's clock
 * (how the windows show times of day); S-02's language (which English the windows are in: the
 * spelling of their own words and how dates and times are written; every window follows it, and
 * nothing else does); and S-02's "Open the dashboard when I go live" (the Core opens it when the
 * channel goes from offline to live, if it is not open already). A file saved before the language
 * was a choice has none, and is English (United Kingdom), as a new copy is. And the layout editor's "Demo in OBS"
 * (decision 90), which starts on.
 */
export interface AppSettings {
  logLevel: LogLevel;
  clock: ClockStyle;
  language: AppLanguage;
  openDashboardOnLive: boolean;
  layoutDemo: boolean;
}

export const appArea = defineArea<AppSettings>({
  name: "app",
  version: 1,
  defaults: { logLevel: "info", clock: "24h", language: DEFAULT_APP_LANGUAGE, openDashboardOnLive: true, layoutDemo: true },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("app settings must be an object");
    const {
      logLevel = "info",
      clock = "24h",
      language = DEFAULT_APP_LANGUAGE,
      openDashboardOnLive = true,
      layoutDemo = true,
    } = data as { logLevel?: unknown; clock?: unknown; language?: unknown; openDashboardOnLive?: unknown; layoutDemo?: unknown };
    if (!LOG_LEVELS.includes(logLevel as LogLevel)) throw new Error(`logLevel must be one of ${LOG_LEVELS.join(", ")}`);
    if (!CLOCK_STYLES.includes(clock as ClockStyle)) throw new Error(`clock must be one of ${CLOCK_STYLES.join(", ")}`);
    if (!isAppLanguage(language)) throw new Error(`language must be one of ${APP_LANGUAGES.join(", ")}`);
    if (typeof openDashboardOnLive !== "boolean") throw new Error("openDashboardOnLive must be true or false");
    if (typeof layoutDemo !== "boolean") throw new Error("layoutDemo must be true or false");
    // Unknown keys are dropped, as a reload from disk would.
    return { logLevel: logLevel as LogLevel, clock: clock as ClockStyle, language, openDashboardOnLive, layoutDemo };
  },
});

/**
 * S-19 Appearance: how ShowSteward's own windows look (theme, density, text sizes, accent, reduce motion,
 * colour names with dots). The Core only keeps it; every window follows it (settings.changed). Nothing in
 * it reaches the overlay. Nothing in it names a viewer, a path or an address, so it travels in set-up files.
 * A value that can't be used is refused; one left out is the default, and keys this version doesn't know
 * are dropped, as a reload from disk would.
 */
export const appearanceArea = defineArea<Appearance>({
  name: "appearance",
  version: 2,
  defaults: APPEARANCE_DEFAULTS,
  migrations: [
    // Decision 98: until then 100% was what everybody had, chosen or not. Any other size was chosen, and stays.
    { from: 1, migrate: (data) => (isObject(data) && data.textPercent === TEXT_SIZE.usual ? { ...data, textPercent: "auto" } : data) },
  ],
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("appearance settings must be an object");
    const given = data as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(APPEARANCE_DEFAULTS) as (keyof Appearance)[]) {
      if (given[key] === undefined) {
        out[key] = APPEARANCE_DEFAULTS[key];
        continue;
      }
      const one = appearanceSchema.shape[key].safeParse(given[key]);
      if (!one.success) throw new Error(`appearance ${key}: ${one.error.issues[0]?.message ?? "not a value it can be"}`);
      out[key] = one.data;
    }
    return out as Appearance;
  },
  salvage: readAppearance,
});

/** Overlay server settings. The port is read when the Core starts; a change applies at the next start. */
export interface OverlaySettings {
  /** Preferred port; the server moves up to the next free one if it is taken. */
  port: number;
}

export const overlayArea = defineArea<OverlaySettings>({
  name: "overlay",
  version: 1,
  defaults: { port: DEFAULT_OVERLAY_PORT },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("overlay settings must be an object");
    const { port = DEFAULT_OVERLAY_PORT } = data as { port?: unknown };
    if (!Number.isInteger(port) || (port as number) < 1024 || (port as number) > 65535) throw new Error("port must be a whole number from 1024 to 65535");
    return { port: port as number };
  },
});

/** The monitor a window was on, with what tells it from the others after a restart (window/bounds.ts findMonitor). */
export interface PlaceMonitor {
  /** Electron's display id: Windows gives the monitor a new one now and then when the PC restarts. */
  id: number;
  /** The monitor's own name ("DELL U2720Q"); empty when it gives none. */
  label: string;
  /** Where it was among the screens, its size (device-independent pixels) and its scaling. */
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}

/** Where the streamer put a window: its size and place when it is neither maximised nor full screen, and which of those it was. */
export interface WindowPlace {
  /** Null in a place from before the monitor was kept: `x` and `y` are then screen coordinates. */
  monitor: PlaceMonitor | null;
  /** From the monitor's top left corner (device-independent pixels). */
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
  fullScreen: boolean;
  /** The streamer left it partly off the screens, so it is not pulled back while its monitor is as it was. */
  offEdge: boolean;
}

/**
 * Where the windows were on this PC's screens, remembered by the window process (task 1.8). Kept here rather than in
 * the window process's own files so the Core stays the one owner of saved state. The window process checks a place
 * against the screens it has before using it, and saves only what the streamer chose (window/memory.ts).
 */
export interface WindowsSettings {
  /**
   * By the window's id: "dashboard", "studio", "compact" (D-03: the dashboard's strip, so the full window's place is
   * kept while the strip shows), "mod-view:<channel>". The one changed last is last.
   */
  places: Readonly<Record<string, WindowPlace>>;
  /** D-03: the dashboard was a compact strip when it last closed, so it opens as one again. */
  compactMode: boolean;
  /**
   * The ids of the extra windows (D-61) that were open, the one opened last being last: they open with the dashboard.
   * Their places are above ("extra:<id>"); their names and panels are the `dashboard-layout` area's.
   */
  openExtras: readonly string[];
}

const COORD_LIMIT = 100_000;
/** More windows than this and the places changed longest ago go. */
const MAX_WINDOW_PLACES = 100;
const WINDOW_ID = /^[a-z][a-z0-9:_-]{0,79}$/;
/** Windows opened for one channel have its name in their id. */
const MOD_VIEW_ID = /^mod-view:/;

const isObject = (data: unknown): data is Record<string, unknown> => typeof data === "object" && data !== null && !Array.isArray(data);
const isCoord = (value: unknown): value is number => Number.isInteger(value) && Math.abs(value as number) <= COORD_LIMIT;
const isSize = (value: unknown): value is number => isCoord(value) && value >= 100;

function parseMonitor(data: unknown): PlaceMonitor | null {
  if (!isObject(data)) return null;
  const { id, label, x, y, width, height, scale } = data;
  if (!Number.isSafeInteger(id) || typeof label !== "string" || !isCoord(x) || !isCoord(y) || !isSize(width) || !isSize(height)) return null;
  if (typeof scale !== "number" || !(scale > 0 && scale <= 20)) return null;
  return { id: id as number, label: label.slice(0, 200), x, y, width, height, scale };
}

/** Null for one that can't be used: that window opens in its first place, and the others keep theirs (lesson 275). */
function parsePlace(data: unknown): WindowPlace | null {
  if (!isObject(data)) return null;
  const { x, y, width, height, maximized = false, fullScreen = false, offEdge = false } = data;
  if (!isCoord(x) || !isCoord(y) || !isSize(width) || !isSize(height)) return null;
  const monitor = parseMonitor(data.monitor);
  // Without its monitor, a place on that monitor says nothing.
  if (monitor === null && data.monitor !== null) return null;
  return { monitor, x, y, width, height, maximized: maximized === true, fullScreen: fullScreen === true, offEdge: offEdge === true };
}

export const windowsArea = defineArea<WindowsSettings>({
  name: "windows",
  version: 2,
  defaults: { places: {}, compactMode: false, openExtras: [] },
  migrations: [
    {
      // Version 1 kept `dashboard`, `studio` and `compact` in screen coordinates, without the monitor.
      from: 1,
      migrate(data) {
        const { compactMode, ...places } = isObject(data) ? data : {};
        const had = Object.entries(places).filter((entry): entry is [string, Record<string, unknown>] => isObject(entry[1]));
        return { places: Object.fromEntries(had.map(([id, place]) => [id, { ...place, monitor: null }])), compactMode: compactMode === true };
      },
    },
  ],
  parse(data) {
    // Refused, not read as "no places": an older window's shape must never clear them.
    if (!isObject(data) || !isObject(data.places)) throw new Error("windows settings must be an object with places");
    const { places, compactMode = false, openExtras } = data;
    if (typeof compactMode !== "boolean") throw new Error("compactMode must be true or false");
    const read = Object.entries(places).flatMap(([id, value]): [string, WindowPlace][] => {
      const place = WINDOW_ID.test(id) ? parsePlace(value) : null;
      return place ? [[id, place]] : [];
    });
    const open = Array.isArray(openExtras) ? [...new Set(openExtras.filter(isExtraWindowId))].slice(-MAX_WINDOW_PLACES) : [];
    return { places: Object.fromEntries(read.slice(-MAX_WINDOW_PLACES)), compactMode, openExtras: open };
  },
  // A support bundle: not which channels the streamer mods for (lesson 61).
  forExport: (value) => ({ ...value, places: Object.fromEntries(Object.entries(value.places).filter(([id]) => !MOD_VIEW_ID.test(id))) }),
});

/** stable: releases only. beta: releases and pre-releases (a stable release reaches beta too). */
export type UpdateChannel = "stable" | "beta";
export const UPDATE_CHANNELS: readonly UpdateChannel[] = ["stable", "beta"];

/**
 * How ShowSteward updates itself (task 1.11). The Core only keeps these; the window process
 * reads them and does the checking, because the updater needs Electron.
 */
export interface UpdatesSettings {
  channel: UpdateChannel;
  /** Check (and download in the background) when a window opens and once a day in between. A check by hand always works. */
  checkAutomatically: boolean;
}

const updatesAreaWith = (first: UpdateChannel): AreaDefinition<UpdatesSettings> =>
  defineArea<UpdatesSettings>({
    name: "updates",
    version: 1,
    defaults: { channel: first, checkAutomatically: true },
    parse(data) {
      if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("updates settings must be an object");
      const { channel = first, checkAutomatically = true } = data as { channel?: unknown; checkAutomatically?: unknown };
      if (!UPDATE_CHANNELS.includes(channel as UpdateChannel)) throw new Error(`channel must be one of ${UPDATE_CHANNELS.join(", ")}`);
      if (typeof checkAutomatically !== "boolean") throw new Error("checkAutomatically must be true or false");
      return { channel: channel as UpdateChannel, checkAutomatically };
    },
  });
export const updatesArea = updatesAreaWith("stable");
const betaUpdatesArea = updatesAreaWith("beta");

/** twitch: who each Twitch account slot is signed in as (no tokens); owned by the twitch-auth module. */
export const coreAreas: readonly AreaDefinition<unknown>[] = [
  appArea,
  // S-19: how the windows look.
  appearanceArea,
  // Decision 85: the pages in the Studio's menu.
  featuresArea,
  overlayArea,
  windowsArea,
  updatesArea,
  twitchArea,
  musicArea,
  musicSessionArea,
  musicHistoryArea,
  // S-M10: the apps whose titles may show on stream.
  otherAppsArea,
  // S-M02 and S-M10: music folders, Plex libraries and sites, with their labels and notes.
  musicLibraryArea,
  obsArea,
  obsSourcesArea,
  // Decision record 20: what ShowSteward built in OBS (S-05 "Made by ShowSteward"). Only on this PC.
  obsBuiltArea,
  // Decision 81: the mixer; and what is about this PC only (the engine's port, how its source was set in OBS).
  mixerArea,
  mixerHereArea,
  rulesArea,
  ruleStatsArea,
  seenChattersArea,
  // The last stream, so a restart knows whether the one running now is new.
  streamStatusArea,
  starterRulesArea,
  rewardOrderArea,
  commandsArea,
  // S-34 to S-36: the chat filters, and how everything was before family friendly.
  chatFiltersArea,
  familyFriendlyArea,
  builtinCommandsArea,
  countersArea,
  schedulerArea,
  overlayLayoutArea,
  // Decision record 47: the OBS scenes last seen, for S-O20 while OBS is closed.
  overlayScenesArea,
  overlayLatestArea,
  // O-10 and O-13: the event list's events and Top of the stream.
  overlayEventsArea,
  streamTopsArea,
  // S-O16: the last Twitch goal of each kind to end, for goal bars set to "Keep the last one".
  twitchGoalsArea,
  // S-O01 and S-O22: the overlay theme, and what the streamer called each view from before layouts.
  overlayThemeArea,
  overlayViewsArea,
  // Decision 37: the streamer's own overlay themes.
  ownThemesArea,
  // Decision 72: widgets' own HTML and CSS, by look.
  widgetLooksArea,
  // Which alerts it shows nothing for. Only on this PC, by what is in the HTML.
  looksNotShownArea,
  lookSuggestionsArea,
  assetsArea,
  mediaImportArea,
  assistantsArea,
  notificationsArea,
  guidanceArea,
  // D-01, D-02 and D-24: the dashboard's panel layouts.
  dashboardLayoutArea,
  // D-62: the icons in the main window's bar.
  mainIconsArea,
  // Decision record 39: what the importer brings across that has no screen of its own yet, and its last import.
  quotesArea,
  viewerPointsArea,
  settingsImportArea,
  // Decision record 63, S-52: the quote book's chat commands and what they say (no viewers' names).
  quoteSettingsArea,
  // Decision record 66, S-56 to S-59: the sounds and their settings; how often each was played (names viewers, so never
  // exported); the list page's switch.
  soundsArea,
  soundPlaysArea,
  soundsPageArea,
  // Decision record 64 (S-55, D-51): the mod view's mods and switches, and what held changes left behind. Never exported.
  modViewArea,
  modViewHeldArea,
  // D-32 and D-33: the poll and prediction running now, and recent questions.
  pollsArea,
  // S-31: Read aloud (decision record 40). Your voices are files on this PC, not settings, so a profile never carries them.
  readAloudArea,
  // Roadmap 11.1 and 11.2: global hotkeys (S-20), and the Remote API's listeners and clients (their keys are in the secret store).
  hotkeysArea,
  remoteArea,
  // Roadmap 11.5: the web deck's layouts (S-22).
  deckArea,
  panicArea,
  panicNowArea,
  preshowArea,
  preshowTickedArea,
  showsArea,
  showNowArea,
  // S-41: which running order goes with which stream. The schedule itself is on Twitch.
  scheduleArea,
  // S-42 and S-48: the warnings, the scene for ad breaks, and when "I'm being quiet" was pressed.
  warningsArea,
  warningsNowArea,
  // D-46, S-43: what Welcome them does; and, on this PC only, raids to welcome and the chat modes to put back.
  raidWelcomeArea,
  raidWelcomeNowArea,
  // D-11 to D-13: raid favourites, the raids sent and the raid whose countdown runs, for each channel. Only on this PC.
  raidsArea,
  // S-44: the wheels, their choices and who can spin them.
  wheelsArea,
  // Spins paid for with channel points that haven't landed, so a crash still gives the points back. Only on this PC.
  wheelPaidArea,
  // S-45: past recaps, the stream under way (also the end credits' people, O-26), and the settings. Only on this PC.
  recapsArea,
  recapNowArea,
  recapSettingsArea,
  // S-46: when a regular is back; and the people, with the streamer's notes, which never leave this PC.
  regularsArea,
  // [63 viewers] S-46 "Your roles": the roles themselves, which travel with the commands that use them.
  ownRolesArea,
  viewerRecordsArea,
  // S-50 Reset everyone's copy and the bets of a heist under way (never leave this PC); S-51's games.
  pointsResetArea,
  pointsBetsArea,
  gamesArea,
  // Decision 68 (S-62, S-63): the saved giveaways and their settings; History (who entered and won); the giveaway running
  // now with every entry and price paid, so a restart carries on. The last two are stored locally only.
  giveawaysArea,
  giveawayHistoryArea,
  giveawayNowArea,
  // S-47: Discord's switches, words and posts waiting to go (the address is in the secret store).
  discordArea,
  // S-53, S-54: the paired Hue Bridge and its certificate, and Home Assistant's address (the key and token are in the secret store).
  hueArea,
  homeAssistantArea,
  // LIGHT5-3: the lights a step is to put back later, so a restart still does it. Only on this PC.
  lightsPutBackArea,
  // What a rule showed or hid in OBS for a while and couldn't put back before ShowSteward closed. Only on this PC.
  obsPutBackArea,
  // D-47: the rehearsal running now, and what it will put back. Only on this PC.
  rehearsalNowArea,
  // S-17-run and S-17-web: the programs chosen on this PC, and which secret header values its password store keeps. Only on this PC.
  webAndProgramsArea,
  // S-M08, S-M09: the Plex account's name, server and libraries (the sign-in is in the secret store).
  plexArea,
  webPlayerArea,
  // S-06 to S-08 (decision record 51): the donation services' choices, and the last 30 days' donations.
  donationsArea,
  donationLogArea,
  // Decision record 65: Patreon's and Fourthwall's supporters, the viewers linked to them, and what each connection is. Only on this PC.
  supportersArea,
  // Milestone M10: the charity campaigns followed and their last totals (Tiltify's sign-in is in the secret store).
  charitiesArea,
  // Milestone M12: how far the setup wizard has got.
  setupArea,
  // [67 backups] decision 67: the scheduled backups' folder, schedule and the files made. Only on this PC, and never in a backup.
  backupScheduleArea,
  // S-02 Profiles: the profiles' names, and the set-up of each one not in use. Only on this PC, and in a whole backup.
  profilesArea,
  // D-35: "Show other channels" on the shared chat bar, kept for the next start. Only on this PC, and in a whole backup.
  sharedChatArea,
];

/**
 * The areas for the version that is running. A beta copy looks for betas until its streamer says otherwise: with "stable"
 * it would never hear of the next one. Nothing is saved for it, so a release that follows is back on "stable" by itself.
 */
export const coreAreasFor = (version: string): readonly AreaDefinition<unknown>[] =>
  firstUpdateChannel(version) === "beta" ? coreAreas.map((area) => (area === updatesArea ? betaUpdatesArea : area)) : coreAreas;
