/**
 * What a scenario's own disk does when it is asked: the real one, with other computers on it ("\\NAS\Music"), drives that can be
 * pulled out, folders I may not open, and files that go on being copied. mocks.ts puts it in the place of Node's, for the app and
 * for the sentences alike. Whatever is written or moved through it is told to whoever watches a folder, at once and never later: in
 * the app the system does that, at a moment of its own.
 */
import { EventEmitter } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import type * as Files from "node:fs/promises";
import path from "node:path";

/** Why nothing in a place answers: its drive is out, the computer it is on is off, it isn't mine to open, or whoever asks waits for ever. */
export type Away = "unplugged" | "off" | "locked" | "silent";
interface Watcher {
  folder: string;
  told: EventEmitter;
  changed: () => void;
}
export interface FileSystem {
  /** The scenario's own folder: all of the streamer's disks and the computers of their house are in it. */
  readonly root: string;
  readonly away: Map<string, Away>;
  /** Folders that are really on another computer, as a drive's letter can be, and where. */
  readonly elsewhere: Map<string, string>;
  /** Files that aren't whole yet: each look at one finds it changed since the last. */
  readonly copying: Set<string>;
  /** Files on a drive that has gone to sleep: how long each takes to be found, in ms. */
  readonly asleep: Map<string, number>;
  /** Everything asked for on another computer. */
  readonly asked: string[];
  /** Every song's file that was read for what is inside it, in turn. */
  readonly read: string[];
  readonly watchers: Set<Watcher>;
  /** Nothing more goes on any of the disks. */
  full: boolean;
  /** Nor does a file whose place is called something like this. */
  refuses: RegExp | null;
  /** How much room is left on the disks, in bytes, where a story says so. */
  free: number | null;
  /** Files that are said to be this large, by the end of their names. */
  readonly sizes: Map<string, number>;
  /** What is written under a name like this comes back with a byte of it changed. */
  spoils: RegExp | null;
  /** What can't be moved, by where it is and where it would go. */
  stuck: ((from: string, to: string) => boolean) | null;
  /** Places on a disk of their own, which isn't the one ShowSteward keeps its files on. */
  readonly otherDisks: Set<string>;
  /** What goes into its place under a name like this isn't there yet, for as long as the story says. */
  waits: { name: RegExp; asked: () => void; goesOn: Promise<void> } | null;
  /** The PC goes off as this file is about to be written, and is then off: nothing is written any more. */
  offAt: RegExp | null;
  isOff: boolean;
}
let now: FileSystem | null = null;
export function useFileSystem(root: string): FileSystem {
  return (now = {
    root,
    away: new Map(),
    elsewhere: new Map(),
    copying: new Set(),
    asleep: new Map(),
    asked: [],
    read: [],
    watchers: new Set(),
    full: false,
    refuses: null,
    free: null,
    sizes: new Map(),
    spoils: null,
    stuck: null,
    otherDisks: new Set(),
    waits: null,
    offAt: null,
    isOff: false,
  });
}

const isInside = (folder: string, file: string): boolean => file === folder || file.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep);
const NETWORK = /^\\\\([^\\?.][^\\]*)(.*)$/s;
const DRIVE = /^[A-Z]:\\$/i;

/** The thread that reads songs is asked for this one. */
export function reads({ file, gainOnly }: { file: string; gainOnly?: boolean }): void {
  if (!gainOnly) now?.read.push(file);
}
/** Where the bytes of it are. */
export function under(file: unknown): unknown {
  if (!now || typeof file !== "string") return file;
  const [, server, rest = ""] = NETWORK.exec(file) ?? [];
  return server === undefined ? file : path.join(now.root, "network", server, ...rest.split("\\").filter(Boolean));
}
function refuse(code: string, file: string): never {
  throw Object.assign(new Error(`${code}: ${file}`), { code, path: file });
}
/** Asks for it as the app does: what is away doesn't answer. `opens`: more than whether it is there. */
function reach(file: unknown, opens: boolean): void {
  if (!now || typeof file !== "string") return;
  if (NETWORK.test(file)) now.asked.push(file);
  // With its drive out, the whole of it is gone.
  if (DRIVE.test(file) && [...now.away.values()].includes("unplugged")) refuse("ENOENT", file);
  for (const [place, why] of now.away)
    if (why !== "silent" && isInside(place, file) && (why !== "locked" || opens)) refuse(why === "locked" ? "EPERM" : "ENOENT", file);
}
const isSilent = (file: unknown): boolean =>
  typeof file === "string" && [...(now?.away ?? [])].some(([place, why]) => why === "silent" && isInside(place, file));
/** Everyone who watches a folder with this file in it is told that something changed. */
function tell(...files: unknown[]): void {
  if (!now) return;
  for (const watcher of [...now.watchers]) {
    const folder = String(under(watcher.folder));
    if (files.some((file) => typeof file === "string" && file !== watcher.folder && isInside(folder, String(under(file))))) watcher.changed();
  }
}
/** A watch ends with an error when what it watches is taken away from under it. */
export function lost(place: string): void {
  for (const { folder, told } of [...(now?.watchers ?? [])])
    if (isInside(place, folder)) told.emit("error", Object.assign(new Error("EPERM: operation not permitted, watch"), { code: "EPERM" }));
}

/** Node's `watch`, for a folder of the scenario's. Any other is really watched. */
export function watching<T extends (folder: string, options: object, changed: () => void) => unknown>(real: T): T {
  return ((folder: string, options: object, changed: () => void) => {
    if (!now || !isInside(now.root, String(under(folder)))) return real(folder, options, changed);
    const { watchers } = now;
    const told = new EventEmitter();
    const watcher = { folder, told, changed };
    watchers.add(watcher);
    return Object.assign(told, { close: () => void watchers.delete(watcher) });
  }) as T;
}

const noRoom = (): Promise<never> => Promise.reject(Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }));
/**
 * On a full disk a file still opens, and takes nothing: what was in one opened to be written afresh has gone by then. Nor is it
 * waited for that the disk has it for good: that is for a power cut, which no scenario has, and takes as long as whatever else
 * the computer writes.
 */
const takesNothing = (file: Files.FileHandle): Files.FileHandle =>
  new Proxy(file, {
    get: (handle, name) => {
      if (name === "sync" || name === "datasync") return () => Promise.resolve();
      if (now?.full && ["write", "writev", "writeFile", "appendFile"].includes(String(name))) return noRoom;
      const it = Reflect.get(handle, name, handle) as unknown;
      return typeof it === "function" ? (it as (...args: unknown[]) => unknown).bind(handle) : it;
    },
  });

/** A new file waits as one that is moved into its place does, and one that is spoiled is so before anybody reads it. */
async function whenOpened(file: string, at: unknown, how: unknown): Promise<void> {
  const writes = typeof how === "string" && /[wa+]/.test(how);
  const waits = now?.waits;
  if (writes && waits?.name.test(file)) {
    waits.asked();
    await waits.goesOn;
  }
  if (writes || !now?.spoils?.test(file)) return;
  now.spoils = null;
  const bytes = readFileSync(String(at));
  const middle = Math.floor(bytes.length / 2);
  bytes[middle] = bytes[middle]! ^ 0xff;
  writeFileSync(String(at), bytes);
}

type Ask = (file: unknown, ...more: unknown[]) => Promise<unknown>;
/** `node:fs/promises` with all of the above in front of it. */
export function files(real: typeof Files): typeof Files {
  const fs = real as unknown as Record<string, Ask>;
  const asks = (name: string, opens: boolean): Ask => {
    return async (file, ...more) => {
      reach(file, opens);
      if (isSilent(file)) return new Promise(() => undefined);
      // A drive's own top is there, and nobody has to have that drive: the one the scenario is on stands in for it.
      const at = now && typeof file === "string" && DRIVE.test(file) ? path.parse(now.root).root : under(file);
      if (name === "open") await whenOpened(String(file), at, more[0]);
      const found = await fs[name]!(at, ...more);
      return name === "open" && typeof more[0] === "string" && /[wa+]/.test(more[0]) ? takesNothing(found as Files.FileHandle) : found;
    };
  };
  const writes = (name: string, paths: 1 | 2): Ask => {
    return async (...args) => {
      const waits = now?.waits;
      if (waits && paths === 2 && waits.name.test(String(args[1]))) {
        waits.asked();
        await waits.goesOn;
      }
      if (now?.offAt && args.slice(0, paths).some((file) => now!.offAt!.test(String(file)))) now.isOff = true;
      if (now?.isOff || (paths === 2 && now?.stuck?.(String(args[0]), String(args[1])))) refuse("EIO", String(args[0]));
      if (args.slice(0, paths).some((file) => now?.refuses?.test(String(file)))) return noRoom();
      if (now?.full && name === "writeFile") await fs[name]!(under(args[0]), "");
      if (now?.full && ["writeFile", "appendFile", "copyFile"].includes(name)) return noRoom();
      // Nothing goes on a drive that isn't there. To make sure that nothing is there is done with that.
      const gone = args
        .slice(0, paths)
        .some((file) => [...(now?.away ?? [])].some(([place, why]) => /unplugged|off/.test(why) && isInside(place, String(file))));
      if (gone && (args[1] as { force?: boolean } | undefined)?.force) return undefined;
      if (gone) refuse("ENOENT", String(args[0]));
      const done = await fs[name]!(...(args.map((arg, i) => (i < paths ? under(arg) : arg)) as [unknown]));
      // A folder that was there already is no news.
      if (name !== "mkdir" || done !== undefined) tell(...args.slice(0, paths));
      return done;
    };
  };
  const stat = asks("stat", false);
  const realpath = asks("realpath", false);
  return {
    ...real,
    ...Object.fromEntries(["lstat", "access"].map((name) => [name, asks(name, false)])),
    ...Object.fromEntries(["readdir", "readFile", "open"].map((name) => [name, asks(name, true)])),
    ...Object.fromEntries(["writeFile", "appendFile", "mkdir", "rm", "unlink", "utimes"].map((name) => [name, writes(name, 1)])),
    ...Object.fromEntries(["rename", "copyFile"].map((name) => [name, writes(name, 2)])),
    stat: async (file: unknown, ...more: unknown[]) => {
      const wakes = now?.asleep.get(String(file));
      // eslint-disable-next-line showsteward/no-real-waiting -- in the scenario's pretend time: how long this drive takes to wake
      if (wakes) await new Promise((done) => setTimeout(done, wakes));
      const found = (await stat(file, ...more)) as { mtimeMs: number | bigint; size: number; dev: number };
      if (typeof file === "string" && [...(now?.otherDisks ?? [])].some((place) => isInside(place, file))) found.dev += 1;
      for (const [name, bytes] of now?.sizes ?? []) if (String(file).endsWith(name)) found.size = bytes;
      if (now?.copying.has(String(file))) found.mtimeMs = typeof found.mtimeMs === "bigint" ? BigInt(Date.now()) : Date.now();
      return found;
    },
    statfs: async (file: unknown, ...more: unknown[]) => {
      reach(file, false);
      const found = (await fs.statfs!(under(file), ...more)) as { bavail: number; bsize: number };
      const free = now?.free ?? null;
      return free === null ? found : { ...found, bavail: free, bsize: 1 };
    },
    realpath: async (file: unknown, ...more: unknown[]) => {
      if (now && typeof file === "string") {
        for (const [place, there] of now.elsewhere)
          if (isInside(place, file)) {
            await realpath(file, ...more);
            return there + file.slice(place.length);
          }
        if (NETWORK.test(file) || DRIVE.test(file)) {
          await stat(file);
          return file;
        }
      }
      return realpath(file, ...more);
    },
  } as unknown as typeof Files;
}
