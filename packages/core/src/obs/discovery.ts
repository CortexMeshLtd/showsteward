/**
 * Finds OBS's own WebSocket server settings (on or off, port, password) in OBS's configuration
 * folder, so a default install connects with nothing typed. Read-only: the file-system port here has
 * no way to write. Switching the server on in the same file, when the streamer asks, is in
 * ../obs-setup (decision record 53).
 *
 * Since obs-websocket 5.5 (OBS 30) the settings live in
 * `<OBS config>/plugin_config/obs-websocket/config.json`. OBS 33 ignores the older copy in
 * user.ini (spike 0.1 follow-up), so that is not read.
 */
import path from "node:path";
import type { ObsProgramFile } from "./process-probe.js";

/** Read-only access to OBS's configuration files. */
export interface ObsConfigFiles {
  /** The file's text, or null when it is missing or cannot be read. */
  readText(file: string): Promise<string | null>;
  /** Entry names in a folder, or [] when it is missing or cannot be read. */
  listDir(folder: string): Promise<string[]>;
}

export type ObsPlatform = "win32" | "darwin" | "linux";

export interface ObsLocations {
  platform: ObsPlatform;
  /** The user's home folder. */
  home: string;
  /** Windows: %APPDATA% (Roaming). Defaults to <home>\AppData\Roaming. */
  appData?: string;
  /** Windows: %LOCALAPPDATA%. Defaults to <home>\AppData\Local. */
  localAppData?: string;
  /** Linux: $XDG_CONFIG_HOME. Defaults to <home>/.config. */
  xdgConfigHome?: string;
}

/** Which kind of OBS install the settings were found for. */
export type ObsInstallKind = "standard" | "portable" | "store" | "flatpak";

export interface ObsServerSettings {
  /** True when OBS's settings file was found and read. */
  found: boolean;
  install: ObsInstallKind | null;
  /** The file read. A path, not a secret; shown in diagnostics. */
  file: string | null;
  /** What the file says; null when not found or not stated. */
  enabled: boolean | null;
  port: number | null;
  authRequired: boolean | null;
  /** A secret: never logged, never stored, never put in state. Null when none is set. */
  password: string | null;
}

interface Candidate {
  install: ObsInstallKind;
  file: string;
}

const NOT_FOUND: ObsServerSettings = { found: false, install: null, file: null, enabled: null, port: null, authRequired: null, password: null };

const WS_CONFIG = ["plugin_config", "obs-websocket", "config.json"] as const;

/**
 * Store installs. The OBS listing on the Microsoft Store has been an ordinary installer, which
 * uses %APPDATA% like a standard install; a packaged (MSIX) edition would keep its files under
 * %LOCALAPPDATA%\Packages\<package>\LocalCache\Roaming. Not checked against a real Store install.
 */
const STORE_PACKAGE = /^(obsproject\.|obs[ ._-]?studio)/i;

/** The files that make an OBS portable, beside its bin folder (OBS's own names for them). */
const PORTABLE_MARKS: ReadonlySet<string> = new Set(["portable_mode", "portable_mode.txt", "obs_portable_mode", "obs_portable_mode.txt"]);

/** Windows: <install>\bin\64bit\obs64.exe -> <install>. */
export const obsFolderOf = (exe: string): string => path.win32.dirname(path.win32.dirname(path.win32.dirname(exe)));

/** Started as a portable OBS, or marked as one. Settings beside the program are not enough: they may be left over from when it was. */
async function isPortable({ exe, args }: ObsProgramFile, files: ObsConfigFiles): Promise<boolean> {
  if (args.includes("--portable") || args.includes("-p")) return true;
  return (await files.listDir(obsFolderOf(exe))).some((name) => PORTABLE_MARKS.has(name.toLowerCase()));
}

/**
 * The places to look, most specific first. `programs` are the OBS programs that run (from the process
 * probe); a portable OBS keeps its settings in `<install>\config\obs-studio`.
 */
export async function obsConfigCandidates(locations: ObsLocations, files: ObsConfigFiles, programs: readonly ObsProgramFile[] = []): Promise<Candidate[]> {
  const out: Candidate[] = [];
  if (locations.platform === "win32") {
    const p = path.win32;
    for (const program of programs)
      if (await isPortable(program, files)) out.push({ install: "portable", file: p.join(obsFolderOf(program.exe), "config", "obs-studio", ...WS_CONFIG) });
    const appData = locations.appData ?? p.join(locations.home, "AppData", "Roaming");
    out.push({ install: "standard", file: p.join(appData, "obs-studio", ...WS_CONFIG) });
    const localAppData = locations.localAppData ?? p.join(locations.home, "AppData", "Local");
    const packages = p.join(localAppData, "Packages");
    for (const name of (await files.listDir(packages)).filter((n) => STORE_PACKAGE.test(n)).sort()) {
      out.push({ install: "store", file: p.join(packages, name, "LocalCache", "Roaming", "obs-studio", ...WS_CONFIG) });
    }
  } else if (locations.platform === "darwin") {
    const p = path.posix;
    out.push({ install: "standard", file: p.join(locations.home, "Library", "Application Support", "obs-studio", ...WS_CONFIG) });
  } else {
    const p = path.posix;
    const config = locations.xdgConfigHome ?? p.join(locations.home, ".config");
    out.push({ install: "standard", file: p.join(config, "obs-studio", ...WS_CONFIG) });
    out.push({ install: "flatpak", file: p.join(locations.home, ".var", "app", "com.obsproject.Studio", "config", "obs-studio", ...WS_CONFIG) });
  }
  return out;
}

/** Reads one config.json. Null when it is not OBS's WebSocket settings. */
export function parseObsWebSocketConfig(text: string): Omit<ObsServerSettings, "found" | "install" | "file"> | null {
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  const port = typeof d.server_port === "number" && Number.isInteger(d.server_port) && d.server_port > 0 && d.server_port < 65536 ? d.server_port : null;
  const password = typeof d.server_password === "string" && d.server_password.length > 0 ? d.server_password : null;
  return {
    enabled: typeof d.server_enabled === "boolean" ? d.server_enabled : null,
    port,
    authRequired: typeof d.auth_required === "boolean" ? d.auth_required : null,
    password,
  };
}

/**
 * Finds and reads OBS's WebSocket settings. The first readable file wins. `registerSecret`
 * receives the password before anything else sees it.
 */
export async function discoverObsServer(
  locations: ObsLocations,
  files: ObsConfigFiles,
  registerSecret: (value: string) => void,
  programs: readonly ObsProgramFile[] = [],
): Promise<ObsServerSettings> {
  for (const candidate of await obsConfigCandidates(locations, files, programs)) {
    const text = await files.readText(candidate.file);
    if (text === null) continue;
    const parsed = parseObsWebSocketConfig(text);
    if (!parsed) continue;
    if (parsed.password !== null) registerSecret(parsed.password);
    return { found: true, install: candidate.install, file: candidate.file, ...parsed };
  }
  return NOT_FOUND;
}

/** Where to look on this computer, from the process environment. */
export function obsLocationsFromEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): ObsLocations {
  const nonEmpty = (value: string | undefined): string | undefined => (value && value.trim() !== "" ? value : undefined);
  return {
    platform: platform === "win32" || platform === "darwin" ? platform : "linux",
    home,
    appData: nonEmpty(env.APPDATA),
    localAppData: nonEmpty(env.LOCALAPPDATA),
    xdgConfigHome: nonEmpty(env.XDG_CONFIG_HOME),
  };
}
