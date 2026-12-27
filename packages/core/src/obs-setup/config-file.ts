/**
 * The one change ShowSteward makes to a file of OBS's (decision record 53): `server_enabled` in
 * `plugin_config/obs-websocket/config.json`, with OBS closed. Everything else in the file stays as it is, the
 * password included, but for what keeps the server from being switched on open to anybody: OBS is told to ask for the
 * password, and a file without one gets one.
 *
 * OBS reads the file when it starts and rewrites it only when its WebSocket settings are changed (spike 0.1). The
 * names of the settings are obs-websocket's own: see docs/v2/archive/research/02-obs.md. Those a new file leaves out, OBS
 * fills in (spike 0.1, with OBS 33).
 */
import { randomInt } from "node:crypto";
import path from "node:path";
import { DEFAULT_OBS_PORT, discoverObsServer, obsConfigCandidates, obsFolderOf, type ObsProgramFile } from "../obs/index.js";
import type { ObsComputer, ObsFiles, ObsProgram } from "./computer.js";

/** Why the file was not changed. The message is for the streamer; nothing was changed. */
export class ObsFileError extends Error {}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const newObsPassword = (): string => Array.from({ length: 24 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

/** The settings file of the OBS that runs, or of the one installed: there or not yet made. Throws ObsFileError when it can't tell which. */
export async function settingsFileOf(
  computer: Pick<ObsComputer, "platform" | "locations" | "files">,
  program: Pick<ObsProgram, "exe" | "args"> | null,
  registerSecret: (value: string) => void,
): Promise<string> {
  const programs: ObsProgramFile[] = program?.exe ? [{ exe: program.exe, args: program.args }] : [];
  // It holds the program, so a folder that looks empty could not be read: whether OBS is portable is not known.
  if (computer.platform === "win32" && programs[0] && (await computer.files.listDir(obsFolderOf(programs[0].exe))).length === 0)
    throw new ObsFileError("ShowSteward could not tell which settings your OBS uses, so it changed nothing.");
  const candidates = await obsConfigCandidates(computer.locations, computer.files, programs);
  const portable = candidates.find((c) => c.install === "portable");
  if (portable) return portable.file;
  const found = await discoverObsServer(computer.locations, computer.files, registerSecret, programs);
  return found.file ?? candidates.find((c) => c.install === "standard")!.file;
}

/** The file's text with the server switched on and asking for its password; null when it is on already, as the streamer has it. Throws ObsFileError for a file that is not OBS's settings. */
export function switchedOn(text: string | null, password: () => string): { text: string | null; newPassword: string | null } {
  if (text === null) {
    const made = password();
    const fresh = { auth_required: true, server_enabled: true, server_password: made, server_port: DEFAULT_OBS_PORT };
    return { text: JSON.stringify(fresh, null, 4), newPassword: made };
  }
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    data = null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    throw new ObsFileError("OBS's WebSocket settings file is damaged, so ShowSteward left it alone.");
  const settings = data as Record<string, unknown>;
  const on = settings.server_enabled === true;
  const has = typeof settings.server_password === "string" && settings.server_password !== "";
  if (on && (has || settings.auth_required === false)) return { text: null, newPassword: null };
  const made = has ? null : password();
  const next = { ...settings, server_enabled: true, auth_required: true, ...(made === null ? {} : { server_password: made }) };
  return { text: JSON.stringify(next, null, 4), newPassword: made };
}

/** Another program (an antivirus, say) may hold the file for a moment. */
const TRIES = 5;

/**
 * Puts `after` in place of `before`: a copy of what was there, a temporary file beside it, and a rename, so OBS finds
 * the old file or the new one and never half of one. `closed` is asked directly before the rename. When anything goes
 * wrong, what was there is put back.
 */
export async function replaceSettings(
  files: ObsFiles,
  platform: NodeJS.Platform,
  file: string,
  before: string | null,
  after: string,
  closed: () => Promise<boolean>,
  pause: () => Promise<void>,
): Promise<void> {
  const real = await files.follow(file);
  const temp = `${real}.showsteward-new`;
  const copy = `${real}.showsteward-before`;
  let replaced = false;
  let keepCopy = false;
  try {
    await files.makeFolder((platform === "win32" ? path.win32 : path.posix).dirname(real));
    if (before !== null) await files.write(copy, before);
    await files.write(temp, after);
    if ((await files.read(temp)) !== after) throw new Error("the new settings file was not written whole");
    if ((await files.read(real)) !== before) throw new Error("the settings file was changed meanwhile");
    for (let attempt = 1; ; attempt++) {
      if (!(await closed())) throw new ObsFileError("OBS was opened again before ShowSteward could change the setting, so nothing was changed.");
      try {
        await files.rename(temp, real);
        break;
      } catch (err) {
        if (attempt === TRIES) throw err;
        await pause();
      }
    }
    replaced = true;
    if ((await files.read(real)) !== after) throw new Error("the settings file does not hold what was written");
  } catch (err) {
    if (replaced) {
      try {
        await (before === null ? files.remove(real) : files.rename(copy, real));
      } catch (why) {
        keepCopy = true;
        throw new ObsFileError(
          "OBS's WebSocket settings file was changed but not as it should be, and could not be put back. Look at it in OBS under Tools, WebSocket Server Settings.",
          { cause: why },
        );
      }
    }
    throw err;
  } finally {
    await files.remove(temp).catch(() => undefined);
    if (!keepCopy) await files.remove(copy).catch(() => undefined);
  }
}
