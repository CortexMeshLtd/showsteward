/**
 * The line protocol between the Core and the tray helper (apps/tray-helper), over the helper's
 * standard input and output. The Core is the helper's parent; nothing else can reach these pipes,
 * so there is no token.
 *
 * Core -> helper (stdin), one UTF-8 line each:
 *   status <ok|degraded|failed> <text>     the menu's status line and the icon's tooltip
 *   live <on|off> <text>                   D-26: the menu's heading ("live 1:42") and the pink live dot
 *   alerts <paused|running>                D-26: "Pause alerts" or "Resume alerts"
 *   music <none|playing|paused> <title>    D-26: "Pause music" or "Play music" with the track beside it; greyed with none
 *   panic <on|off>                         D-26: "Panic" or "Undo the panic button", and the red dot while it is on
 *   notify <sound|silent> <title>\t<text>  X-08: a system notification (Windows or macOS)
 *   notify-gone <title>                    the problem that this notification told of is over: it goes from the system's list
 *   media off                              nobody wants the computer's media sessions: stop reading them
 *   media <only|all> <app>\t<app>...       read what these apps are playing; "all": also name other apps that have
 *                                          something open, without their titles. Answered by a `media` line each time
 *   media-do <play|pause|next|previous> <session>   to one session of an app being read
 *   alive                                  every few seconds. When it stops coming, the helper starts a window process
 *                                          with no window, which starts this program again if it has frozen
 *   stopping                               this program is about to go, and means to: silence is no freeze
 *   saved                                  the answer to `ending`: the helper lets Windows go on
 * Helper -> Core (stdout), one line each:
 *   ready                                  the icon is in the tray
 *   open                                   "Open dashboard" or a left click on the icon
 *   studio                                 "Open Studio"
 *   compact                                "Compact mode" (D-03's strip)
 *   pause-alerts                           "Pause alerts"
 *   resume-alerts                          "Resume alerts"
 *   pause-music                            "Pause music"
 *   play-music                             "Play music"
 *   panic                                  "Panic": at once, with nothing to hold in a menu
 *   undo-panic                             "Undo the panic button"
 *   quit                                   "Quit ShowSteward"
 *   ending                                 Windows is signing out, restarting or shutting down: save now, and answer `saved`
 *   media-none                             this computer doesn't offer media sessions
 *   media<sessions>                        every session being read, after each change. Each one is U+001E, then
 *                                          session, app, app's name, playing or paused, title, artist, program ("spotify.exe"
 *                                          or ""), with U+001F between
 * Unknown lines are ignored on both sides, so either side can learn new lines first.
 * When the Core closes the helper's stdin (it is stopping, or it died), the helper removes its
 * icon and exits.
 */
import { oneLine, type HealthReport, type HealthState, type OverlayAddress } from "@showsteward/protocol";

export type TrayCommand =
  "ready" | "open" | "studio" | "compact" | "pause-alerts" | "resume-alerts" | "pause-music" | "play-music" | "panic" | "undo-panic" | "quit" | "ending";

export interface TrayStatus {
  state: HealthState;
  /** One short line, shown in the menu and the tooltip. */
  text: string;
}

/** D-26: whether the channel is live, and the heading's words while it is ("live 1:42"). */
export interface TrayLive {
  live: boolean;
  text: string;
}

/** D-26: the player as "Pause music" needs it, with the track's title beside it; null with nothing to play. */
export type TrayMusic = { playing: boolean; title: string } | null;

/** Longer text is cut; Windows tooltips hold 127 characters and the helper adds the product name. */
export const MAX_STATUS_TEXT = 100;
/** A menu is no place for a long title. */
export const MAX_TRACK_TITLE = 40;
/** A notification's title and text are cut to these. */
export const MAX_NOTIFY_TITLE = 120;
export const MAX_NOTIFY_TEXT = 300;

const COMMANDS: readonly string[] = [
  "ready",
  "open",
  "studio",
  "compact",
  "pause-alerts",
  "resume-alerts",
  "pause-music",
  "play-music",
  "panic",
  "undo-panic",
  "quit",
  "ending",
] satisfies TrayCommand[];

/** A line from the helper, or null for anything else. */
export function parseTrayCommand(line: string): TrayCommand | null {
  const word = line.trim();
  return COMMANDS.includes(word) ? (word as TrayCommand) : null;
}

/** Control characters (tabs and newlines too) become spaces; longer text is cut with an ellipsis. */
function clean(text: string, max: number): string {
  let out = oneLine(text).trim();
  if (out.length > max) out = `${out.slice(0, max - 1).trimEnd()}…`;
  return out;
}

/** The stdin line for a status, newline included. */
export function formatStatusLine(status: TrayStatus): string {
  return `status ${status.state} ${clean(status.text, MAX_STATUS_TEXT) || "Running"}\n`;
}

export function formatLiveLine(live: TrayLive): string {
  return `live ${live.live ? "on" : "off"} ${clean(live.text, MAX_STATUS_TEXT)}`.trimEnd() + "\n";
}

export function formatAlertsLine(paused: boolean): string {
  return `alerts ${paused ? "paused" : "running"}\n`;
}

export function formatMusicLine(music: TrayMusic): string {
  if (!music) return "music none\n";
  return `music ${music.playing ? "playing" : "paused"} ${clean(music.title, MAX_TRACK_TITLE)}`.trimEnd() + "\n";
}

export function formatPanicLine(on: boolean): string {
  return `panic ${on ? "on" : "off"}\n`;
}

/** Whether it plays the system's sound, then the title and text, each on one line, joined by a tab. */
export function formatNotifyLine(title: string, text: string, sound: boolean): string {
  return `notify ${sound ? "sound" : "silent"} ${clean(title, MAX_NOTIFY_TITLE) || "ShowSteward"}\t${clean(text, MAX_NOTIFY_TEXT)}\n`;
}

/** The notifications with this title are taken back. A helper that doesn't know the line leaves them, as it always did. */
export function formatNotifyGoneLine(title: string): string {
  return `notify-gone ${clean(title, MAX_NOTIFY_TITLE)}\n`;
}

// ---------------------------------------------------------------- media sessions (other-apps)

/** One app's media session, as the computer's own media controls see it. */
export interface TrayMediaSession {
  /** Good until the session closes: "2:Spotify.exe". */
  id: string;
  /** The system's own name for the app. */
  app: string;
  /** The app's name in words. */
  name: string;
  playing: boolean;
  /** "" for an app that is only named, not read. */
  title: string;
  artist: string;
  /** Its program's file name, small letters. Absent when Windows doesn't say. */
  exe?: string;
}

/** Whose sessions to read, and whether to name the others too. null: nobody is looking. */
export type TrayMediaRequest = { apps: readonly string[]; nameOthers: boolean } | null;
export type TrayMediaAction = "play" | "pause" | "next" | "previous";

const MAX_MEDIA_SESSIONS = 50;

/** A `media` or `media-none` line; undefined for any other line. null: not offered on this computer. */
export function parseMediaLine(line: string): TrayMediaSession[] | null | undefined {
  if (line.trim() === "media-none") return null;
  if (line !== "media" && !line.startsWith("media\u001e")) return undefined;
  const sessions: TrayMediaSession[] = [];
  for (const part of line.split("\u001e").slice(1, MAX_MEDIA_SESSIONS + 1)) {
    const [id, app, name, status, title, artist, exe] = part.split("\u001f");
    if (!id || !app || (status !== "playing" && status !== "paused")) continue;
    sessions.push({ id, app, name: name || app, playing: status === "playing", title: title ?? "", artist: artist ?? "", ...(exe ? { exe } : {}) });
  }
  return sessions;
}

export function formatMediaLine(request: TrayMediaRequest): string {
  if (!request) return "media off\n";
  const apps = request.apps.map((app) => clean(app, 300)).filter((app) => app !== "");
  return `media ${request.nameOthers ? "all" : "only"} ${apps.join("\t")}`.trimEnd() + "\n";
}

export function formatMediaDoLine(action: TrayMediaAction, session: string): string {
  return `media-do ${action} ${clean(session, 400)}\n`;
}

/** What the tray says: the overlay port when all is well, otherwise the worst check's reason. */
export function trayStatusFrom(health: HealthReport, overlay: OverlayAddress | null): TrayStatus {
  if (health.overall === "ok") return { state: "ok", text: overlay ? `Running · overlays on port ${overlay.port}` : "Running" };
  const worst = health.checks.find((check) => check.state === health.overall);
  return { state: health.overall, text: `Problem: ${worst?.reason ?? "see the ShowSteward window"}` };
}

/** D-26's heading while live: "live 1:42" (hours and minutes since the stream started). */
export function liveHeading(startedAt: number | null, now: number): TrayLive {
  if (startedAt === null) return { live: false, text: "" };
  const minutes = Math.max(0, Math.floor((now - startedAt) / 60_000));
  return { live: true, text: `live ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}` };
}
