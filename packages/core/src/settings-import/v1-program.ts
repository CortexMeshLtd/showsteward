/**
 * Intermission V1's program and its 20 command videos (decision record 59, W-21). V1 installs itself
 * per user (`%LOCALAPPDATA%\Programs\Intermission`), with its pages and videos inside
 * `resources\app.asar`; run from its own folder (the one with start.bat in it), the videos are loose
 * files in `public\media\commands`. Each is `cmd_<name>.webm`: a 1920-wide transparent strip (VP9
 * with alpha, and its own sound) that V1 played along the bottom of the screen.
 *
 * Only those 20 files are looked for, and they are only read: V1 keeps its own. A video is copied out
 * to a file of its own (FFmpeg can't read inside an archive), then into the media library as it is.
 */
import { copyFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { copyAsarFile, isPlainFile, readAsarIndex, type AsarEntry, type AsarIndex } from "./asar.js";

export interface V1CommandVideo {
  /** The command, without "!". */
  name: string;
  /** "Party": the animation is called "Party (V1)". */
  label: string;
  /** W-22's "In V1": what the video shows. */
  about: string;
  /** The strip's height; every one is 1920 wide. */
  height: number;
  seconds: number;
}

/** V1's commands, in its order, with their videos (src/commands.js). */
export const V1_COMMAND_VIDEOS: readonly V1CommandVideo[] = [
  { name: "party", label: "Party", about: "Party popper and confetti", height: 480, seconds: 6.0 },
  { name: "rip", label: "RIP", about: "A creeper blows him up", height: 480, seconds: 7.2 },
  { name: "cry", label: "Cry", about: "Oil tears and a tissue", height: 360, seconds: 7.9 },
  { name: "hi", label: "Hi", about: "Waves hello", height: 540, seconds: 6.0 },
  { name: "lag", label: "Lag", about: "Stutters and teleports", height: 400, seconds: 6.5 },
  { name: "afk", label: "AFK", about: "Dozes off, then rockets away", height: 420, seconds: 8.0 },
  { name: "boo", label: "Boo", about: "An Enderman scares him off", height: 600, seconds: 6.0 },
  { name: "deal", label: "Deal", about: "Trades with a villager", height: 540, seconds: 8.0 },
  { name: "dance", label: "Dance", about: "Dances under a disco ball", height: 600, seconds: 7.3 },
  { name: "love", label: "Love", about: "Falls for a robot vacuum", height: 400, seconds: 6.0 },
  { name: "gg", label: "GG", about: "Holds up a gold trophy", height: 480, seconds: 7.3 },
  { name: "rage", label: "Rage", about: "Smashes a keyboard", height: 420, seconds: 6.6 },
  { name: "hype", label: "Hype", about: "Foam finger and a firework", height: 600, seconds: 5.5 },
  { name: "lurk", label: "Lurk", about: "Sneaks past in a box", height: 300, seconds: 6.5 },
  { name: "wow", label: "Wow", about: "Watches fireworks in amazement", height: 600, seconds: 7.0 },
  { name: "clip", label: "Clip", about: "Clapperboard and photo", height: 420, seconds: 6.5 },
  { name: "loot", label: "Loot", about: "Finds a diamond in a chest", height: 480, seconds: 7.3 },
  { name: "hydrate", label: "Hydrate", about: "Drinks water, then glitches off", height: 420, seconds: 6.0 },
  { name: "bye", label: "Bye", about: "Waves goodbye from a minecart", height: 540, seconds: 7.0 },
  { name: "sus", label: "Sus", about: "Tracks footprints to a chicken", height: 360, seconds: 8.0 },
];

/** Inside V1's archive, and under V1's own folder. */
const VIDEO_FOLDER = ["public", "media", "commands"];
const videoFile = (name: string): string => `cmd_${name}.webm`;
/** Larger than any of V1's videos by far; anything bigger isn't one. */
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

/** Where V1 installs itself: electron-builder's per-user folder for the app named "Intermission". */
export function defaultV1ProgramDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = os.homedir()): string | null {
  if (platform === "win32") return env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, "Programs", "Intermission") : null;
  if (platform === "darwin") return path.join("/Applications", "Intermission.app", "Contents");
  return path.join(home, ".local", "share", "Intermission");
}

export interface V1VideoFile {
  name: string;
  bytes: number;
  /** Inside the archive, or a loose file. */
  entry: AsarEntry | null;
  file: string | null;
}

export interface V1Videos {
  found: boolean;
  /** The folder looked in. */
  folder: string | null;
  archive: AsarIndex | null;
  videos: V1VideoFile[];
  bytes: number;
}

const none = (folder: string | null): V1Videos => ({ found: false, folder, archive: null, videos: [], bytes: 0 });

/** V1's videos in a folder: its program folder (resources\app.asar) or its own folder (public\media\commands). Never throws. */
export async function findV1Videos(folder: string | null): Promise<V1Videos> {
  if (!folder) return none(null);
  const archives = folder.toLowerCase().endsWith(".asar")
    ? [folder]
    : [path.join(folder, "resources", "app.asar"), path.join(folder, "Resources", "app.asar"), path.join(folder, "app.asar")];
  for (const file of [...new Set(archives)]) {
    if (!(await isPlainFile(file))) continue;
    try {
      const archive = await readAsarIndex(file);
      const videos = V1_COMMAND_VIDEOS.flatMap((c): V1VideoFile[] => {
        const entry = archive.entries.get([...VIDEO_FOLDER, videoFile(c.name)].join("/"));
        return entry && entry.size > 0 && entry.size <= MAX_VIDEO_BYTES ? [{ name: c.name, bytes: entry.size, entry, file: null }] : [];
      });
      if (videos.length > 0) return { found: true, folder, archive, videos, bytes: videos.reduce((n, v) => n + v.bytes, 0) };
    } catch {
      // Not an archive after all, or a damaged one: look on.
    }
  }
  const loose = [path.join(folder, ...VIDEO_FOLDER), path.join(folder, "resources", "app", ...VIDEO_FOLDER), path.join(folder, "media", "commands"), folder];
  for (const dir of loose) {
    const videos: V1VideoFile[] = [];
    for (const c of V1_COMMAND_VIDEOS) {
      const file = path.join(dir, videoFile(c.name));
      const info = await isPlainFile(file);
      if (info && info.size > 0 && info.size <= MAX_VIDEO_BYTES) videos.push({ name: c.name, bytes: info.size, entry: null, file });
    }
    if (videos.length > 0) return { found: true, folder, archive: null, videos, bytes: videos.reduce((n, v) => n + v.bytes, 0) };
  }
  return none(folder);
}

/** Copies each video out to `dir`, as a file of its own named after its command. Returns where each went, by command. */
export async function copyV1Videos(found: V1Videos, dir: string): Promise<Map<string, string>> {
  await mkdir(dir, { recursive: true });
  const out = new Map<string, string>();
  for (const video of found.videos) {
    const dest = path.join(dir, videoFile(video.name));
    if (video.entry && found.archive) await copyAsarFile(found.archive, video.entry, dest);
    else if (video.file) await copyFile(video.file, dest);
    else continue;
    out.set(video.name, dest);
  }
  return out;
}
