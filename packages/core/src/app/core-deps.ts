/** What createCore is given (app/core.ts). */
import type { AssistantAddApp } from "@showsteward/protocol";
import type { BackupPlaces } from "../backups/index.js";
import type { EngineActivity } from "../engine/index.js";
import type { FairDraw, Random } from "../giveaways/index.js";
import type { Clock, HttpClient, SecretStore, WebSocketConnect } from "../ports/index.js";
import type { SpeechEngines } from "../read-aloud/index.js";
import type { MdnsBrowse } from "../lights/index.js";
import type { HelperCommand, SpawnHelper } from "../tray/index.js";
import type { MediaConverterDeps } from "../media-convert/index.js";
import type { MixerDeps } from "../mixer/index.js";
import type { ModDeskRunning } from "../modview/index.js";
import type { ObsSocketFactory } from "../obs/index.js";
import type { ReplayProbe } from "../obs-actions/index.js";
import type { ObsComputer } from "../obs-setup/index.js";
import type { HostAddress, ProgramStarter, WebMode } from "../web-and-programs/index.js";
import type { HealthReport as HealthCheckReport } from "../diagnostics/index.js";
import type { AskPicture, ServiceMode } from "../donations/index.js";
import type { WindowCommand } from "./shell.js";
import type { Limits } from "./test-limits.js";
import type { WindowsOpen } from "./handlers.js";

/** What the Core is built with. Every part that would reach out of this computer is off unless it is given (lesson 78). */
export interface CoreDeps {
  /** Holds `settings/`, `logs/`, `media/` and `core.json`, and decides the IPC endpoint. */
  dataRoot: string;
  app: { version: string; channel?: string };
  clock?: Clock;
  /** Default: the OS keychain under the service name "ShowSteward". Tests pass createMemorySecretStore(). */
  secrets?: SecretStore;
  /** The name secrets go under in the OS keychain (default "ShowSteward"), so a development copy has its own. */
  secretService?: string;
  /**
   * The Twitch client ID. Default: the shipped value (empty until the app is registered with
   * Twitch). The process entry passes resolveTwitchClientId(process.env). null: no Twitch sign-in.
   */
  twitchClientId?: string | null;
  /**
   * Look for OBS on this computer and connect to it. Default false, so nothing that builds a Core
   * in a test can reach a real OBS. The process entry turns it on unless SHOWSTEWARD_OBS=off.
   */
  obs?: boolean;
  /** Tests only: the way to a pretend OBS (../obs/testing.ts), in place of a connection to the one on this computer. */
  obsSocketForTests?: ObsSocketFactory;
  /** Tests only: what a saved replay is, in place of asking FFprobe. */
  replayProbeForTests?: (file: string) => Promise<ReplayProbe | null>;
  /**
   * The OBS program on this computer and its files: seen, closed, started and, for W-05, one setting written. Default
   * none, so nothing that builds a Core in a test can reach the real one. The process entry passes obsComputerFrom(process.env).
   */
  obsComputer?: ObsComputer | null;
  /** The setup wizard (milestone M12) may open on a new install. Default true; the process entry turns it off for SHOWSTEWARD_SETUP=off. */
  setup?: boolean;
  /** HTTP to Twitch. Default: Node's fetch. Tests pass a fake Twitch. */
  http?: HttpClient;
  /**
   * D-35: fetches another channel's picture from Twitch's picture server as a data: URL. Default:
   * Node's fetch, but only when `http` is not given, so a Core built with a fake Twitch never
   * reaches the internet.
   */
  fetchPicture?: (url: string) => Promise<string | null>;
  /**
   * Decision 110: asks for the picture of a wishlist gift's item. Default: the internet, but only when `http` is not given, as above.
   */
  askPicture?: AskPicture;
  /** WebSockets to Twitch's event service. Default: Node's WebSocket. Tests pass a fake server. */
  connectWebSocket?: WebSocketConnect;
  /** Default: ipcEndpoint({ dataRoot }). */
  endpoint?: string;
  /** Print log entries to the console as well (development). */
  echoLogs?: boolean;
  /** Which windows are open, for app.getStatus. Default: what the window process last reported with app.reportWindows. */
  windowsOpen?: () => WindowsOpen;
  /** The tray helper program. Without it the Core runs with no tray icon (tests, a Core started by hand). */
  trayHelper?: HelperCommand;
  /** Tests only: replaces starting the tray helper as a real process. */
  spawnTrayHelper?: SpawnHelper;
  /** The mixer's engine (decision 81, apps/mixer-engine). Without it the mixer can't be switched on (tests, a Mac). */
  mixerEngine?: HelperCommand;
  /** Tests only: starts a fake engine, in less time. */
  mixerForTests?: Partial<Pick<MixerDeps, "platform" | "spawn" | "spawnRestore" | "times">>;
  /** How to start the window program when the tray asks for a window. Without it "Open" only logs. */
  windowCommand?: WindowCommand;
  /** Tests only: replaces starting the window program as a real process. */
  launchWindowForTests?: (command: WindowCommand) => void;
  /** How often health is checked; a changed report is published on `diagnostics.health`. Default 5 s. */
  healthIntervalMs?: number;
  /** Overrides the `overlay` setting's port. 0 picks any free port (tests). */
  overlayPort?: number;
  /** The built-in overlay pages, served at /pages/. Optional; without it only /check/ and /media/ exist. */
  overlayPagesDir?: string;
  /** The built overlay page (packages/player/dist/overlay-page), served at /overlay/. Without it there is no overlay page. */
  overlayPageDir?: string;
  /** The built page a theme is exported as (decision 73). Default: packages/player/dist/theme-page-file/theme-page.html. */
  themePageFile?: string;
  /** The media files that ship with ShowSteward (sounds and pictures with their licences). Default: packages/core/built-in-assets. */
  builtInAssetsDir?: string;
  /**
   * ShowSteward's starter music (S-M10): the folder of CC0 tracks that ships in built-in-assets/starter-music. Without
   * it this copy has none (tests). main.ts gives it unless SHOWSTEWARD_STARTER_MUSIC is "off".
   */
  starterMusicDir?: string;
  /** The bundled FFmpeg and FFprobe (media conversion on import). Default: beside the installed app, or apps/desktop/out/ffmpeg/<platform>-<arch> from source. */
  ffmpegDir?: string;
  /** Tests only: stand-ins for those two programs, for the files I add. With `paths` null they are missing. */
  converterForTests?: Pick<MediaConverterDeps, "paths" | "run">;
  /** Tests: the one address the web player may open that need not be a public https site (see webPlayerTestOrigin). */
  webPlayerTestSite?: string;
  /** Tests only: the kind of computer this is taken for. Only Windows has media controls that ShowSteward can use. */
  platformForTests?: NodeJS.Platform;
  /**
   * Called after app.quit has been answered. The process entry passes its shutdown (stop, then
   * exit 0). Default: stop the Core.
   */
  onQuitRequested?: () => void;
  /** AI assistants (S-26): overrides the endpoint's port setting (tests: 0), and where Claude Desktop's and the other
   *  assistant apps' settings files are (tests: temporary files). */
  assistants?: { port?: number; claudeDesktopConfig?: string | null; appConfigs?: Partial<Record<AssistantAddApp, string | null>>; approvalWaitMs?: number };
  /**
   * Bringing settings across from another app (decision record 39). firebotUrl: Firebot's local API
   * (read only); v1ConfigFile: where Intermission V1 keeps its settings; v1ProgramDir: where V1
   * installs itself, with its command videos (decision record 59). All default to null, so nothing
   * that builds a Core in a test can reach a real Firebot or read the owner's V1 files.
   */
  settingsImport?: { firebotUrl?: string | null; v1ConfigFile?: string | null; v1ProgramDir?: string | null };
  /**
   * The Remote API (roadmap 11.1): overrides the loopback and LAN port settings. Left out, a Core whose
   * overlay picks any free port (overlayPort 0, as tests do) picks any free ports here too, and keeps
   * the LAN listener on 127.0.0.1 so a test never opens a port to the network.
   * connectionDir: where the Stream Deck and Loupedeck plugins' connection file goes (decision 44).
   * Default null, no file, so nothing that builds a Core in a test takes over the streamer's decks.
   * The process entry passes resolveConnectionDir(process.env).
   */
  remote?: { port?: number; lanPort?: number; lanBind?: string; connectionDir?: string | null };
  /** The web deck's built page (apps/desktop/dist/deck-page), served on the LAN listener. Without it the web deck has no page. */
  deckPageDir?: string;
  /** The built music page (packages/player/dist/music-page), served at /music/. Without it nothing plays music. */
  musicPageDir?: string;
  /**
   * Read aloud's speech engines (decision record 40). "local": Pocket TTS and this PC's own voices;
   * the engines themselves: a test's (tones, no model, no PowerShell; ../read-aloud/testing.ts); "off" (default): no voices, so nothing that
   * builds a Core in a test starts PowerShell or loads the model. The process entry passes "local",
   * or the test's when SHOWSTEWARD_TTS=fake.
   */
  tts?: "local" | "off" | SpeechEngines;
  /**
   * Plex (S-M08, S-M09). "on": plex.tv and the streamer's server, once they sign in; a fake Plex's address; or "off"
   * (default), so nothing that builds a Core in a test can reach Plex. The process entry passes plexFrom(process.env).
   */
  plex?: "on" | "off" | { fake: string };
  /**
   * Tiltify, DonorDrive and ShowSteward's relay, which Ko-fi sends to (milestone M10), each "on", "off" (default, so
   * nothing that builds a Core in a test can reach them) or a fake's address. The process entry passes serviceFrom(process.env, …).
   */
  tiltify?: ServiceMode;
  donordrive?: ServiceMode;
  /** StreamElements' websocket gateway (decision 65): the same, "off" by default. */
  streamelements?: ServiceMode;
  /** Streamlabs (decision record 65): its API and socket, as Tiltify. Its sign-in goes through `relay`. */
  streamlabs?: ServiceMode;
  /** Patreon's and Fourthwall's APIs (decision record 65), the same way. Their sign-ins and webhooks go through `relay`. */
  patreon?: ServiceMode;
  fourthwall?: ServiceMode;
  /** Decision 65: services that count as ready although SERVICE_READY says "Coming soon" (tests; servicesReadyFrom). */
  servicesReady?: Readonly<Record<string, boolean>>;
  /** The country of the computer's region settings, two letters: donations start in its currency. */
  country?: string;
  relay?: ServiceMode;
  /** Whether ShowSteward's relay is online, for everything that uses it (default: what RELAY_ONLINE says of each). A relay of a test's own counts as online whatever this says. */
  relayOnline?: boolean;
  /** Tests only, and only with a relay of their own: the Twitch sign-in an install is made with, where nobody is signed in. */
  relayTwitchToken?: string;
  /**
   * The mod view's Twitch (decision record 64): the address of the relay's Twitch stand-in on this computer, used in place of
   * Twitch for the mod view only. Default null: the streamer's own sign-in. The process entry passes modViewTwitchFrom(process.env).
   */
  modViewTwitch?: string | null;
  /**
   * Decision 67: where W-28 looks for backups on a new PC and S-60 tells a cloud folder; null looks nowhere. Default: from
   * this process's environment (backupPlacesFrom), which is nowhere in a test run. The process entry passes backupPlacesFrom(process.env).
   */
  backupPlaces?: BackupPlaces | null;
  /** Read aloud's model folder: pocket/ (Pocket TTS) and voices/ (the clips that come with ShowSteward). Default: SHOWSTEWARD_TTS_MODELS, else none. */
  ttsModelsDir?: string | null;
  /** The clips that come with ShowSteward, when not in <models>/voices. Default: SHOWSTEWARD_TTS_VOICES, else <models>/voices. */
  ttsVoicesDir?: string | null;
  /**
   * Decision record 63: where Web request steps may go. Default "off", so nothing that builds a Core in a test sends one.
   * The process entry passes webAndProgramsFrom(process.env).web.
   */
  webRequests?: WebMode;
  /**
   * Decision record 63: starts the programs Run a program steps name. Default none, so nothing that builds a Core in a test
   * starts a program (lesson 78). The process entry passes webAndProgramsFrom(process.env).starter.
   */
  programs?: ProgramStarter | null;
  /** S-47: Discord's API, "off" (the default, so nothing that builds a Core in a test reaches Discord) or a fake's address; `discordHttp` replaces fetch (tests). */
  discord?: ServiceMode;
  discordHttp?: HttpClient;
  /**
   * S-53, S-54: Philips Hue lights and Home Assistant. "on" (the app): looks on the home network and asks Signify's finder.
   * Anything else is a copy made for testing, which never looks on the network: `hue` gives a pretend finder's address and
   * `homeAssistant` a pretend Home Assistant's; "off" (the default, so a Core built in a test reaches nothing) has neither.
   */
  hue?: ServiceMode;
  homeAssistant?: ServiceMode;
  /** Tests only: what is found on the home network, and the addresses a site's name has, in place of asking the real network. */
  networkForTests?: { browse: MdnsBrowse; addressesOf: (url: string) => Promise<HostAddress[]> };
  /** Shorter limits for a test of the whole app (test-limits.ts). Default: the usual ones. The process entry passes limitsFrom(process.env). */
  limits?: Limits;
  /** Tests only: the mod view's desk (decision record 64), to drive it as the link does. */
  modDeskForTests?: (desk: ModDeskRunning) => void;
  /** Tests only: says what wheels, games, giveaways and raffles pick, and what a rehearsal's audience does. Left out: Math.random, and node:crypto's fair draw. */
  chanceForTests?: { random: Random; draw: FairDraw };
  /** Tests only: the check code that a phone and this PC show while they pair. Left out: node:crypto's. */
  pairingCheckForTests?: () => string | undefined;
  /** Tests only: what each rule does, as it does it. Of a run that went well only its count is kept, and none of what it says it did. */
  rulesForTests?: (activity: EngineActivity) => void;
  /** Tests only: what the health checks found, before a window gets it. */
  healthForTests?: (found: HealthCheckReport[]) => HealthCheckReport[];
  /** Tests only: told each step of starting and stopping as it begins, and each topic a window gets the current state of. */
  wiringForTests?: (kind: "start" | "stop" | "topic", what: string) => void;
}
