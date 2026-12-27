/**
 * Which files a window may add to the media library (S-A04, S-10 "Choose a file…").
 *
 * `assets.import` and `assets.importStart` take a path, and the Core copies whatever is there. So a page is never trusted
 * to name a file: the main process remembers, per window, the paths the streamer gave it (chosen in
 * the file dialog the main process opened, or dropped on the window, where the preload reads the
 * path from the dropped file itself) and refuses both for any other path. A window's
 * grants go when its page goes. Pure (no Electron), so it is tested alone.
 */
import path from "node:path";
import { ASSET_LIMITS, GAME_FILE_EXTENSION, LOOK_FILE_EXTENSION } from "@showsteward/protocol";
import { FILE_PICK_KINDS, type BridgeResponse, type FilePickKind, type PickedFile } from "./api.js";

/** Most files one dialog or one drop may give. */
export const MAX_FILES_AT_ONCE = 100;

// With the ones the Core converts as they are added (MOV, FLAC, BMP...; media-convert/plan.ts).
const IMAGE = ["png", "apng", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "tif", "tiff", "avif", "heic"];
const VIDEO = ["webm", "mp4", "mov", "m4v", "mkv", "avi"];
const SOUND = ["mp3", "ogg", "wav", "flac", "m4a", "aac", "aif", "aiff", "opus"];
const FONT = ["ttf", "otf", "woff2"];

/** The file dialog's filters for each kind: what the media library takes (it checks the content too). */
export function filePickFilters(kind: FilePickKind): { name: string; extensions: string[] }[] {
  switch (kind) {
    case "image":
      return [{ name: "Pictures", extensions: IMAGE }];
    case "video":
      return [{ name: "Videos", extensions: VIDEO }];
    case "sound":
      return [{ name: "Sounds", extensions: SOUND }];
    case "font":
      return [{ name: "Fonts", extensions: FONT }];
    case "firebot-setup":
      return [
        { name: "Firebot Setup files", extensions: ["firebotsetup"] },
        { name: "All files", extensions: ["*"] },
      ];
    case "firebot-quotes":
      return [
        { name: "Quotes export (CSV)", extensions: ["csv"] },
        { name: "All files", extensions: ["*"] },
      ];
    case "v1-config":
      return [
        { name: "Intermission settings", extensions: ["json"] },
        { name: "All files", extensions: ["*"] },
      ];
    case "v1-folder":
    case "program-folder":
      // A folder is chosen, not a file.
      return [];
    case "heard-program":
      return [{ name: "Programs", extensions: ["exe"] }];
    case "program":
      // Windows: programs only; ShowSteward refuses .bat and .cmd files (decision record 63). A Mac app is a folder, chosen as a file.
      return process.platform === "win32"
        ? [
            { name: "Programs", extensions: ["exe", "com"] },
            { name: "All files", extensions: ["*"] },
          ]
        : [];
    case "theme":
      // A theme page is a web page (decision 73): .showsteward.html, or whatever a browser or a chat app made of that.
      return [{ name: "ShowSteward themes", extensions: ["showsteward-theme", "html", "htm"] }];
    case "look":
      return [{ name: "ShowSteward widgets", extensions: [LOOK_FILE_EXTENSION.slice(1)] }];
    case "game":
      return [{ name: "ShowSteward games", extensions: [GAME_FILE_EXTENSION.slice(1)] }];
    case "media":
      return [
        { name: "Pictures, videos, sounds and fonts", extensions: [...IMAGE, ...VIDEO, ...SOUND, ...FONT] },
        // So a file the library cannot take can still be chosen, and S-A04 says why it was not added.
        { name: "All files", extensions: ["*"] },
      ];
  }
}

/** The file dialog's title, whether several files may be chosen (one file to read from another app), and whether it chooses a folder. */
export function filePickDialog(kind: FilePickKind): { title: string; multiple: boolean; folder?: boolean } {
  switch (kind) {
    case "v1-folder":
      return { title: "Choose V1's folder: the one with start.bat in it", multiple: false, folder: true };
    case "program":
      return { title: "Choose the program to run", multiple: false };
    case "heard-program":
      return { title: "Choose the program to hear", multiple: false };
    case "program-folder":
      return { title: "Choose the folder it starts in", multiple: false, folder: true };
    case "firebot-setup":
      return { title: "Choose your Firebot Setup file", multiple: false };
    case "firebot-quotes":
      return { title: "Choose your Firebot quotes export", multiple: false };
    case "v1-config":
      return { title: "Choose Intermission's settings file", multiple: false };
    case "theme":
      return { title: "Import a theme", multiple: false };
    case "look":
      return { title: "Choose a widget's file", multiple: false };
    case "game":
      return { title: "Import a game", multiple: false };
    default:
      return { title: "Add files to ShowSteward", multiple: true };
  }
}

export function isFilePickKind(kind: unknown): kind is FilePickKind {
  return typeof kind === "string" && (FILE_PICK_KINDS as readonly string[]).includes(kind);
}

/** The usable paths from a list the preload or a dialog gave: absolute, not too long, no repeats, at most MAX_FILES_AT_ONCE. */
export function cleanPaths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || item.length === 0 || item.length > ASSET_LIMITS.maxPathLength || item.includes("\0")) continue;
    if (!path.isAbsolute(item) || out.includes(item)) continue;
    out.push(item);
    if (out.length >= MAX_FILES_AT_ONCE) break;
  }
  return out;
}

export interface FileGrants {
  /** Remembers `paths` for `owner` (a window's page) and returns them as picked files. */
  grant(owner: object, paths: readonly string[]): PickedFile[];
  allows(owner: object, file: string): boolean;
  forget(owner: object): void;
}

export function createFileGrants(): FileGrants {
  const byOwner = new WeakMap<object, Set<string>>();
  return {
    grant(owner, paths) {
      let set = byOwner.get(owner);
      if (!set) {
        set = new Set();
        byOwner.set(owner, set);
      }
      for (const p of paths) set.add(p);
      return paths.map((p) => ({ path: p, name: path.basename(p) }));
    },
    allows(owner, file) {
      return byOwner.get(owner)?.has(file) ?? false;
    },
    forget(owner) {
      byOwner.delete(owner);
    },
  };
}

/**
 * Reads files from another app (decision record 39): its paths must have been chosen too. From V1
 * (decision record 59), so must the folder its videos are read from: `folder` in settingsImport.read
 * and settingsImport.findV1.
 */
const SETTINGS_READS: Readonly<Record<string, readonly string[]>> = {
  "settingsImport.read": ["setupFile", "quotesFile", "file", "folder"],
  "settingsImport.findV1": ["folder"],
  // Decision record 63 (S-17-run): a rule runs only a program chosen in this window's own dialog, with a folder chosen there
  // too. Its arguments are bound to it in the Core (the fifth review, WEB5-2), so they can be changed only while this window
  // still holds the program it chose, or by choosing it again.
  "programs.allow": ["path", "startIn"],
};

function settingsReadRefusal(grants: FileGrants, owner: object, params: unknown, keys: readonly string[]): BridgeResponse | null {
  const given = typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {};
  for (const key of keys) {
    const file = given[key];
    if (file === undefined || file === null) continue;
    if (typeof file === "string" && grants.allows(owner, file)) continue;
    return {
      ok: false,
      error: { code: "forbidden", message: "ShowSteward only reads files you choose on this window. Choose the file again." },
    };
  }
  return null;
}

/** The methods that take a path to read: adding to the media library, S-O09's theme files and pages, S-O38's widget files, and S-O83's games. */
const IMPORT_METHODS: readonly string[] = [
  "assets.import",
  "assets.importStart",
  "overlayThemes.inspect",
  "overlayThemes.import",
  "widgetLooks.inspectFile",
  "widgetLooks.importFile",
  "gameLayouts.inspect",
  "gameLayouts.import",
];

/**
 * The main process's check before forwarding a request: `assets.import` and `assets.importStart`
 * only for a path this window was given. Null when the request may go on.
 */
export function importRefusal(grants: FileGrants, owner: object, method: string, params: unknown): BridgeResponse | null {
  const settingsKeys = SETTINGS_READS[method];
  if (settingsKeys) return settingsReadRefusal(grants, owner, params, settingsKeys);
  if (!IMPORT_METHODS.includes(method)) return null;
  const file = typeof params === "object" && params !== null ? (params as { path?: unknown }).path : undefined;
  if (typeof file === "string" && grants.allows(owner, file)) return null;
  return {
    ok: false,
    error: { code: "forbidden", message: "ShowSteward only adds files you choose or drop on this window. Choose the file again." },
  };
}
