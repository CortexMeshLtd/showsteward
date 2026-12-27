/**
 * Where the Core listens: a Windows named pipe, or a Unix domain socket elsewhere. One name per
 * OS user and per data root, so a dev or test instance never meets the installed one.
 *
 * What this guarantees and what it does not:
 *
 * Windows (named pipe `\\.\pipe\showsteward-<hash>`):
 * - Pipe names are machine-wide, not per user. The hash of user and data root only keeps
 *   instances apart; it is not a secret (pipe names can be listed by anyone on the machine).
 * - Node cannot set a pipe's security descriptor, so the default one applies. Measured on
 *   Windows 11 for a pipe made by Node 24: `D:(A;;FR;;;WD)(A;;FR;;;AN)(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;<user SID>)`,
 *   that is full control for the creating user, SYSTEM and Administrators, and read-only for
 *   Everyone and Anonymous. Node's client (and any normal client) opens a pipe for read and
 *   write, so another non-admin user is refused. A program that opens it read-only gets nothing
 *   but a random number: the server sends nothing else until the other side has written its
 *   proof, which it cannot do. Read-only access also cannot create extra pipe instances.
 * - Administrators and SYSTEM can always connect. That is the limit of what the OS allows.
 * - As far as we know libuv does not set PIPE_REJECT_REMOTE_CLIENTS (not tested), so the pipe
 *   may be reachable over SMB (`\\<machine>\pipe\...`) when file sharing is on. The same DACL
 *   applies there: only this user's own credentials or an administrator's get write access.
 * - The server creates the first pipe instance exclusively (libuv uses
 *   FILE_FLAG_FIRST_PIPE_INSTANCE), so nobody can join or take over a running Core's pipe.
 *   While no Core is running, another program or user could create a pipe with the same name
 *   first, and Node cannot check who owns a pipe. So each end proves that it has the key in the
 *   data folder before anything else is said (proof.ts): such a pipe gets one random number and
 *   one proof that is worth nothing anywhere else. A real Core then fails to start with "in-use"
 *   rather than share the name.
 *
 * macOS and Linux (socket `<dir>/<hash>.sock`):
 * - The socket lives in a folder only the user can open: `$XDG_RUNTIME_DIR/showsteward` when set
 *   (Linux), otherwise `<tmpdir>/showsteward-<uid>`. The server creates it with mode 0700 and
 *   refuses to listen if it exists with any other owner, wider permissions or as a symlink. The
 *   socket itself is set to 0600. root can still connect.
 * - Socket paths are limited to about 104 bytes on macOS, hence the short hashed file name.
 */
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

export interface IpcEndpointOptions {
  /** The data root the Core uses (settings, logs). Different roots get different endpoints. */
  dataRoot: string;
  /** Defaults to `process.platform`. */
  platform?: NodeJS.Platform;
  /** Identifies the OS user. Defaults to the domain and user name (Windows) or the uid. */
  user?: string;
  /** Unix only: the per-user folder for the socket. Default as described above. */
  runtimeDir?: string;
}

function defaultUser(platform: NodeJS.Platform): string {
  if (platform === "win32") return `${process.env.USERDOMAIN ?? ""}\\${os.userInfo().username}`;
  return String(os.userInfo().uid);
}

function defaultRuntimeDir(): string {
  const xdg = process.env.XDG_RUNTIME_DIR;
  if (process.platform === "linux" && xdg && path.isAbsolute(xdg)) return path.join(xdg, "showsteward");
  return path.join(os.tmpdir(), `showsteward-${os.userInfo().uid}`);
}

/** The pipe or socket path for this user and data root. Pure apart from reading the defaults. */
export function ipcEndpoint(options: IpcEndpointOptions): string {
  const platform = options.platform ?? process.platform;
  const user = options.user ?? defaultUser(platform);
  if (platform === "win32") {
    // Windows paths are case-insensitive: C:\Data and c:\data are the same root.
    const root = path.win32.resolve(options.dataRoot).toLowerCase();
    return `\\\\.\\pipe\\showsteward-${hash(user.toLowerCase(), root)}`;
  }
  const root = path.posix.resolve(options.dataRoot);
  const dir = options.runtimeDir ?? defaultRuntimeDir();
  return path.posix.join(dir, `${hash(user, root)}.sock`);
}

/** True for a Windows named pipe path (no folder to prepare, no file to remove). */
export function isNamedPipe(endpoint: string): boolean {
  return endpoint.startsWith("\\\\.\\pipe\\") || endpoint.startsWith("\\\\?\\pipe\\");
}

function hash(user: string, root: string): string {
  return createHash("sha256").update(`${user}\0${root}`).digest("hex").slice(0, 20);
}
