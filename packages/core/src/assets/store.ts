/**
 * The media asset store (roadmap 7.2; mock-ups S-A03, S-A04, S-A09).
 *
 * The streamer's own files are copied into `<media>/assets/`, never anywhere else, under an id made
 * from their content (the first 128 bits of the SHA-256 and the format's extension), so the same
 * file added twice is kept once. The index (name, kind, size, pixels, length, label) is the
 * settings area "assets". Built-in files are read from their own folder, are listed from the
 * built-in manifest with their credits, and cannot be renamed or removed.
 *
 * Importing: the file is copied first (with a hard byte limit) and only the copy is examined, so a
 * file changed while it is being added cannot slip past the check. It is recognised by content
 * (sniff.ts), checked against the limits, and only then given its id. A refusal is a result with a
 * reason, not an error.
 *
 * Removing: refused while an alert, rule, animation, theme or overlay widget uses the file ("so
 * nothing breaks on stream", S-A03); the result says what uses it. Users are found through usage
 * sources: anything that stores an asset id adds one, in the same change (rules: rule-usage.ts; the
 * overlay's widgets: overlay-usage.ts; animations and themes their own). When a source cannot
 * answer, nothing is removed.
 */
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import {
  ASSET_EXTENSIONS,
  ASSET_LIMITS,
  ASSET_MIME,
  assetsIndexSchema,
  CONVERT_LIMITS,
  oneLine,
  type Asset,
  type AssetConversion,
  type AssetImportResult,
  type AssetKind,
  type AssetOrigin,
  type AssetRemoveResult,
  type AssetsIndex,
  type AssetsList,
  type AssetUse,
  type StoredAsset,
  type StreamSafety,
} from "@showsteward/protocol";
import type { Clock, Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import { BUILT_IN_ASSETS, type BuiltInAssetEntry } from "./built-in.js";
import { sniffMedia, type ByteSource, type MediaFacts, type Sniffed } from "./sniff.js";

export class AssetsError extends Error {
  readonly code: "not-found" | "invalid" | "read-only" | "write-failed";
  constructor(code: AssetsError["code"], message: string) {
    super(message);
    this.name = "AssetsError";
    this.code = code;
  }
}

/** The index of the streamer's own files. */
export const assetsArea = defineArea<AssetsIndex>({
  name: "assets",
  version: 1,
  defaults: { items: [] },
  parse(data) {
    const index = assetsIndexSchema.parse(data);
    for (const item of index.items) {
      if (!USER_ASSET_ID.test(item.id)) throw new Error(`"${item.id.slice(0, 80)}" is not the id of a file of the streamer's own`);
    }
    return index;
  },
});

/** The ids of the streamer's own files: 32 hex digits of the content's hash and the format's extension. */
export const USER_ASSET_ID = /^[0-9a-f]{32}\.(?:png|jpg|webp|gif|svg|webm|mp4|mp3|ogg|wav|ttf|otf|woff2)$/;
const BUILT_IN_ID = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const NOT_SAVED = "ShowSteward could not save the media library. Check there is space on the disk, then try again.";
/** Copies being made start with a dot, so the /media/ mount never serves them. */
const TEMP_PREFIX = ".import-";
/** Where the originals of converted files are kept (S-A04: "so it can be converted again later"). A dot folder: the /media/ mount never serves it. */
const ORIGINALS = ".originals";

/** One use of an asset, from a usage source. */
export interface AssetUseOf extends AssetUse {
  readonly asset: string;
}

/** Lists what uses assets. Called on each list, usage and remove; keep it cheap. */
export type AssetUsageSource = () => readonly AssetUseOf[];

/** A file the overlay server can send for `/assets/<id>`. */
export interface ResolvedAsset {
  /** The folder the file must be inside (checked again, after links are followed). */
  readonly root: string;
  readonly file: string;
  readonly contentType: string;
  /** True for the streamer's own files, whose content never changes for an id. */
  readonly immutable: boolean;
}

/** A sound file of the streamer's own, for the alerts' sound list. */
export interface SoundFileInfo {
  readonly asset: string;
  readonly name: string;
  readonly durationMs: number | null;
  readonly streamSafety: StreamSafety;
}

export interface AssetImportInput {
  /** The file the streamer picked: an absolute path. */
  path: string;
  name?: string;
  streamSafety?: StreamSafety;
  /** S-A14: open and re-save every file through the converter, even one OBS could play as it is (a shared animation's files). */
  resave?: boolean;
  /**
   * S-O07: added for a theme of the streamer's own. It goes with the theme, unless the streamer also
   * adds it themselves; a picture bigger than 1920 × 1080 is scaled down to fit (when FFmpeg is there).
   */
  forTheme?: boolean;
  /** With `forTheme`, for a widget look's own picture: kept at its size, as its CSS may count on it. */
  fullSize?: boolean;
}

/** The reason a cancelled import gives. */
export const IMPORT_CANCELLED = "Cancelled. Nothing was added.";

/** What a conversion is given besides its files. */
export interface ConversionOptions {
  signal?: AbortSignal;
  onProgress?: (progress: ConversionProgress) => void;
  /** The caller does the waiting (the importer). */
  whileLive?: boolean;
  /** It now waits for the stream to end (true), or no longer does (false). */
  onHold?: (held: boolean) => void;
}

/**
 * Converting on import (../media-convert implements it). The store asks it about every copied-in
 * file; it answers keep (the store's own check decides), refuse, or convert. A converted file goes
 * through the store's normal content check and limits before it is added, and the original is kept
 * in `<media>/.originals` so it can be converted again later (S-A04).
 */
export interface ImportConverter {
  /** False when FFmpeg is missing: files are then taken or refused exactly as the store's own check says. */
  available(): boolean;
  /** `fitPicture`: a picture bigger than 1920 × 1080 is scaled down to fit, keeping its shape (S-O07, a theme's picture). */
  decide(input: { file: string; sniffed: Sniffed; bytes: number; resave: boolean; fitPicture?: boolean }): Promise<ImportDecision>;
}

export type ImportDecision =
  { readonly action: "keep" } | { readonly action: "refuse"; readonly reason: string } | { readonly action: "convert"; readonly conversion: PlannedConversion };

export interface ConversionProgress {
  /** 0 to 1, or null when it cannot be told. */
  readonly fraction: number | null;
  readonly secondsLeft: number | null;
}

/** A conversion the converter has planned, said before it starts (S-A04's line while it works). */
export interface PlannedConversion {
  /** What the file becomes. */
  readonly kind: AssetKind;
  /** A video conversion: the long kind that waits while live when the streamer asks. */
  readonly video: boolean;
  /** The format it arrived in ("MOV") and the original's file extension ("mov"). */
  readonly from: string;
  readonly originalExtension: string;
  /** The converted file's extension ("webm"). */
  readonly extension: string;
  /**
   * A still picture's size once converted, when the plan knows it. The same file converted before is
   * only kept once when that copy has this size: a theme's picture scaled to fit is not reused for a
   * shared animation's full-size one, nor the other way round.
   */
  readonly size?: { readonly width: number; readonly height: number } | null;
  /** S-A04's line while it works: "This video is 4K. It will be scaled to 1080p to keep OBS smooth." */
  readonly doing: string;
  /** What it did, with the sizes: becomes the asset's `conversion`. */
  describe(bytesBefore: number, bytesAfter: number): AssetConversion;
  run(options: { input: string; output: string } & ConversionOptions): Promise<{ ok: true } | { ok: false; reason: string; cancelled: boolean }>;
}

/** A file copied in and checked, not yet added: an import job holds it while it waits its turn. */
export interface PreparedImport {
  readonly bytes: number;
  /** What it will be once added. */
  readonly kind: AssetKind;
  /** Null when it is added as it is. */
  readonly conversion: PlannedConversion | null;
  /** Converts it (when needed) and adds it. Call once. */
  finish(options?: ConversionOptions): Promise<AssetImportResult>;
  /** Drops the copy. */
  discard(): Promise<void>;
}

export type PrepareResult = { readonly ready: PreparedImport } | { readonly result: AssetImportResult };

export interface AssetStoreDeps {
  /** Open, with `assetsArea` registered. */
  settings: Settings;
  /** The data folder's media directory. The streamer's files go in its `assets` folder. */
  mediaDir: string;
  /** Where the built-in files are. Default: none (no built-in assets are listed). */
  builtInDir?: string;
  /** Default: BUILT_IN_ASSETS. */
  builtIns?: readonly BuiltInAssetEntry[];
  usage?: readonly AssetUsageSource[];
  /** Converting on import. Without it, files OBS cannot play as they are are refused with the reason. */
  converter?: ImportConverter;
  clock: Clock;
  logger: Logger;
}

export interface AssetStore {
  /** Makes the folder and clears copies left by an import that was cut off. Call once, after settings open. */
  open(): Promise<void>;
  list(filter?: { kind?: AssetKind; origin?: AssetOrigin }): Promise<AssetsList>;
  get(id: string): Promise<Asset>;
  /** prepare, then finish: copies in, converts when needed, and adds. */
  import(input: AssetImportInput): Promise<AssetImportResult>;
  /** Copies the file in and decides what happens to it, without converting or adding it yet (import jobs). */
  prepare(input: AssetImportInput, options?: { signal?: AbortSignal }): Promise<PrepareResult>;
  rename(id: string, name: string): Promise<Asset>;
  setStreamSafety(id: string, streamSafety: StreamSafety): Promise<Asset>;
  /** `onlyForTheme`: only a file that was added for a theme (`forTheme`), never one the streamer added themselves. */
  remove(id: string, options?: { onlyForTheme?: boolean }): Promise<AssetRemoveResult>;
  usage(id: string): AssetUse[];
  /** Adds a source of uses (the animation store's, say). Returns a function that takes it away. */
  addUsageSource(source: AssetUsageSource): () => void;
  /** For the overlay server's /assets/<id>. Null when there is no such asset. */
  resolve(id: string): Promise<ResolvedAsset | null>;
  /** The streamer's own sound files, for alerts (synchronous: read from the index). */
  soundFiles(): SoundFileInfo[];
  soundFile(id: string): SoundFileInfo | undefined;
}

const MB = 1024 * 1024;
const LARGEST = Math.max(...Object.values(ASSET_LIMITS.maxBytes));
const KIND_WORDS: Readonly<Record<AssetKind, string>> = {
  image: "Pictures",
  "animated-image": "Moving pictures",
  video: "Videos",
  sound: "Sounds",
  font: "Fonts",
};
const megabytes = (bytes: number): string => `${Math.round(bytes / MB)} MB`;

/** The name to show: the one given, or the file's own; plain text, at most the limit. */
export function cleanName(name: string | undefined, fallback: string): string {
  const clean = (text: string) => oneLine(text).replace(/\s+/g, " ").trim();
  const chosen = clean(name ?? "") || clean(fallback) || "Untitled";
  return [...chosen].slice(0, ASSET_LIMITS.maxNameLength).join("").trim();
}

/** Checks a recognised file against the limits. Null when it may be added; otherwise why not. */
export function limitProblem(facts: MediaFacts, bytes: number): string | null {
  const max = ASSET_LIMITS.maxBytes[facts.kind];
  if (bytes > max) return `${KIND_WORDS[facts.kind]} can be at most ${megabytes(max)}; this one is ${megabytes(bytes)}.`;
  if (facts.format === "svg" && bytes > ASSET_LIMITS.maxSvgBytes) return `SVG pictures can be at most ${megabytes(ASSET_LIMITS.maxSvgBytes)}.`;
  const side = Math.max(facts.width ?? 0, facts.height ?? 0);
  if (side > ASSET_LIMITS.maxSide)
    return `This is ${facts.width} × ${facts.height} pixels. Pictures and videos can be at most ${ASSET_LIMITS.maxSide} pixels on each side; scale it down, then add it.`;
  if ((facts.durationMs ?? 0) > ASSET_LIMITS.maxDurationMs)
    return `This is longer than ${ASSET_LIMITS.maxDurationMs / 60_000} minutes, the most a sound or video can be.`;
  if ((facts.frames ?? 0) > ASSET_LIMITS.maxFrames) return `This moving picture has ${facts.frames} frames; at most ${ASSET_LIMITS.maxFrames} can be used.`;
  return null;
}

/** Things worth saying that do not stop the file being used (S-A04's line under each file). */
export function importWarnings(facts: MediaFacts): string[] {
  const warnings: string[] = [];
  if (facts.kind === "video" && ((facts.width ?? 0) > 1920 || (facts.height ?? 0) > 1080)) {
    warnings.push("This video is larger than 1080p. It plays, but OBS may not keep up while you stream; a 1080p copy plays more smoothly.");
  }
  if (facts.kind === "image" && Math.max(facts.width ?? 0, facts.height ?? 0) > 3840) {
    warnings.push("This picture is larger than 4K. It works, but takes a lot of memory in OBS; a smaller copy looks the same on stream.");
  }
  if (facts.kind === "animated-image") {
    warnings.push(
      "Moving pictures play as pictures: they cannot pause or start in time with the rest of an animation. Converting them to video is not available yet.",
    );
  }
  return warnings;
}

async function sniffFile(file: string): Promise<{ sniffed: Sniffed; size: number }> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    const source: ByteSource = {
      size,
      async read(offset, length) {
        const buffer = Buffer.alloc(Math.max(0, Math.min(length, size - offset)));
        if (buffer.length === 0) return buffer;
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
        return buffer.subarray(0, bytesRead);
      },
    };
    return { sniffed: await sniffMedia(source), size };
  } finally {
    await handle.close();
  }
}

/**
 * Why a file that came in a backup can't go in the media library under its id, or null: the same look at what is in it
 * that an import takes, and it must be the kind of file its id says.
 */
export async function storedFileProblem(file: string, id: string): Promise<string | null> {
  const { sniffed, size } = await sniffFile(file);
  if (!sniffed.ok) return sniffed.reason;
  if (!id.endsWith(`.${ASSET_EXTENSIONS[sniffed.facts.format]}`)) return "It isn't the kind of file its name says.";
  return limitProblem(sniffed.facts, size);
}

const inside = (root: string, file: string): boolean => {
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return file.startsWith(prefix);
};

interface BuiltInFile {
  readonly entry: BuiltInAssetEntry;
  readonly facts: MediaFacts;
  readonly bytes: number;
}

export function createAssetStore(deps: AssetStoreDeps): AssetStore {
  const log = deps.logger.child("assets");
  const assetsDir = path.resolve(deps.mediaDir, "assets");
  const originalsDir = path.resolve(deps.mediaDir, ORIGINALS);
  const builtInDir = deps.builtInDir ? path.resolve(deps.builtInDir) : null;
  const builtIns = deps.builtIns ?? BUILT_IN_ASSETS;
  for (const entry of builtIns) {
    if (!BUILT_IN_ID.test(entry.id) || entry.id.includes("..") || USER_ASSET_ID.test(entry.id))
      throw new AssetsError("invalid", `"${entry.id}" cannot be a built-in asset's id`);
  }
  const sources = new Set<AssetUsageSource>(deps.usage ?? []);
  let builtInFiles: Promise<Map<string, BuiltInFile>> | null = null;
  /** Changes run one at a time. */
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };

  const index = (): AssetsIndex => deps.settings.get(assetsArea);
  const stored = (id: string): StoredAsset | undefined => index().items.find((i) => i.id === id);

  /** Reads each built-in file once; one that is missing or not what its entry says is left out, with a warning in the log. */
  function builtInMap(): Promise<Map<string, BuiltInFile>> {
    builtInFiles ??= (async () => {
      const map = new Map<string, BuiltInFile>();
      if (!builtInDir) return map;
      for (const entry of builtIns) {
        try {
          const { sniffed, size } = await sniffFile(path.join(builtInDir, entry.id));
          if (!sniffed.ok || sniffed.facts.kind !== entry.kind) {
            log.warn("a built-in asset is not what its entry says; it is left out", { id: entry.id });
            continue;
          }
          map.set(entry.id, { entry, facts: sniffed.facts, bytes: size });
        } catch {
          log.warn("a built-in asset's file is missing; it is left out", { id: entry.id });
        }
      }
      return map;
    })();
    return builtInFiles;
  }

  function allUses(): { uses: AssetUseOf[]; complete: boolean } {
    const uses: AssetUseOf[] = [];
    let complete = true;
    for (const source of sources) {
      try {
        uses.push(...source());
      } catch (err) {
        complete = false;
        log.warn("could not tell what uses assets", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    return { uses, complete };
  }

  function usesOf(id: string, uses = allUses().uses): AssetUse[] {
    const seen = new Set<string>();
    const out: AssetUse[] = [];
    for (const use of uses) {
      if (use.asset !== id) continue;
      const key = `${use.where}:${use.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ where: use.where, id: use.id, name: use.name });
    }
    return out;
  }

  function countUses(): Map<string, number> {
    const counts = new Map<string, Set<string>>();
    for (const use of allUses().uses) {
      const set = counts.get(use.asset) ?? new Set<string>();
      set.add(`${use.where}:${use.id}`);
      counts.set(use.asset, set);
    }
    return new Map([...counts].map(([id, set]) => [id, set.size]));
  }

  function mine(item: StoredAsset, uses: number): Asset {
    const { original: _original, conversion, forTheme: _forTheme, ...rest } = item;
    return { ...rest, origin: "mine", mime: ASSET_MIME[item.format], credits: null, useCount: uses, conversion: conversion ?? null };
  }

  function builtIn(file: BuiltInFile, uses: number): Asset {
    const { entry, facts } = file;
    return {
      id: entry.id,
      name: entry.name,
      origin: "built-in",
      kind: facts.kind,
      format: facts.format,
      mime: ASSET_MIME[facts.format],
      bytes: file.bytes,
      width: facts.width,
      height: facts.height,
      durationMs: facts.durationMs,
      alpha: facts.alpha,
      streamSafety: "stream-safe",
      addedAt: null,
      credits: entry.credits,
      useCount: uses,
    };
  }

  async function find(id: string): Promise<Asset> {
    const counts = countUses();
    const item = stored(id);
    if (item) return mine(item, counts.get(id) ?? 0);
    const file = (await builtInMap()).get(id);
    if (file) return builtIn(file, counts.get(id) ?? 0);
    throw new AssetsError("not-found", "That file is no longer in the media library.");
  }

  async function ownItem(id: string, doing: string): Promise<StoredAsset> {
    const item = stored(id);
    if (item) return item;
    if ((await builtInMap()).has(id)) throw new AssetsError("read-only", `Built-in files cannot be ${doing}.`);
    throw new AssetsError("not-found", "That file is no longer in the media library.");
  }

  /** Changes the index. When it can't be saved it is taken back, so a refusal is true: nothing changed, now or at the next try to save. */
  async function saveIndex(change: (items: StoredAsset[]) => StoredAsset[]): Promise<void> {
    const before = index();
    let changed = before;
    try {
      const saved = deps.settings.update(assetsArea, (current) => ({ items: change([...current.items]) }));
      changed = index();
      await saved;
    } catch (err) {
      // Unless something else (a restore) has replaced it since.
      if (changed !== before && index() === changed) await deps.settings.update(assetsArea, () => before).catch(() => undefined);
      log.error("could not save the media library's index", { error: err });
      throw new AssetsError("write-failed", NOT_SAVED);
    }
  }

  async function update(id: string, doing: string, patch: Partial<Pick<StoredAsset, "name" | "streamSafety">>): Promise<Asset> {
    return serial(async () => {
      await ownItem(id, doing);
      await saveIndex((items) => items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
      return find(id);
    });
  }

  /**
   * Copies the file in under a temporary name, hashing it as it goes. Refused (with the reason) when it is too large, or
   * when `signal` says to stop, which is looked at for every piece: a big file can take minutes (REL-24).
   */
  async function copyIn(source: string, limit: number, signal?: AbortSignal): Promise<{ temp: string; hash: string; bytes: number } | { refused: string }> {
    const temp = path.join(assetsDir, `${TEMP_PREFIX}${randomUUID()}.tmp`);
    const hash = createHash("sha256");
    const out = await open(temp, "wx");
    let bytes = 0;
    try {
      for await (const chunk of createReadStream(source, { highWaterMark: 1024 * 1024 }) as AsyncIterable<Buffer>) {
        bytes += chunk.length;
        const refused = signal?.aborted ? IMPORT_CANCELLED : bytes > limit ? `Files can be at most ${megabytes(limit)}.` : null;
        if (refused !== null) {
          await out.close();
          await rm(temp, { force: true });
          return { refused };
        }
        hash.update(chunk);
        await out.write(chunk);
      }
      await out.sync();
      await out.close();
      return { temp, hash: hash.digest("hex"), bytes };
    } catch (err) {
      await out.close().catch(() => undefined);
      await rm(temp, { force: true });
      throw err;
    }
  }

  const refusedResult = (reason: string): AssetImportResult => {
    log.info("file not added", { reason });
    return { added: false, reason };
  };

  async function hashFile(file: string): Promise<{ hash: string; bytes: number }> {
    const hash = createHash("sha256");
    let bytes = 0;
    for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024 }) as AsyncIterable<Buffer>) {
      bytes += chunk.length;
      hash.update(chunk);
    }
    return { hash: hash.digest("hex"), bytes };
  }

  /** A file a theme brought, added again by the streamer themselves, is theirs: it stays when the theme goes. */
  async function nowTheStreamers(id: string, input: AssetImportInput): Promise<void> {
    if (input.forTheme || !stored(id)?.forTheme) return;
    await saveIndex((items) => items.map((i) => (i.id === id ? { ...i, forTheme: undefined } : i)));
  }

  /** Deletes the original `id` was made from, unless another file was too: a picture's full-size and scaled copies share one. */
  async function removeOriginal(file: string, id: string): Promise<void> {
    if (index().items.some((i) => i.id !== id && i.original?.file === file)) return;
    await rm(path.join(originalsDir, file), { force: true }).catch(() => undefined);
  }

  /** Adds a checked file that is already in the assets folder under a temporary name. Runs one at a time with other changes. */
  function commit(
    temp: string,
    hash: string,
    bytes: number,
    facts: MediaFacts,
    input: AssetImportInput,
    converted: { conversion: AssetConversion; original: { temp: string; file: string; bytes: number; format: string } } | null,
    signal: AbortSignal | undefined,
  ): Promise<AssetImportResult> {
    return serial(async () => {
      // The last moment a cancel can stop it: from here on it is added, and the answer says so.
      if (signal?.aborted) return refusedResult(IMPORT_CANCELLED);
      const id = `${hash.slice(0, 32)}.${ASSET_EXTENSIONS[facts.format]}`;
      if (stored(id)) {
        log.info("file added again; kept once", { id });
        await nowTheStreamers(id, input);
        return { added: true, asset: await find(id), duplicate: true, warnings: [], conversion: stored(id)?.conversion ?? null };
      }
      if (index().items.length >= ASSET_LIMITS.maxAssets)
        return refusedResult(`The media library holds at most ${ASSET_LIMITS.maxAssets} files of your own. Remove some you no longer use first.`);
      const file = path.join(assetsDir, id);
      await rename(temp, file);
      // Keeping the original is worth trying but not worth losing the file over.
      let originalFile: string | null = null;
      if (converted) {
        try {
          await mkdir(originalsDir, { recursive: true });
          await rename(converted.original.temp, path.join(originalsDir, converted.original.file));
          originalFile = path.join(originalsDir, converted.original.file);
        } catch (err) {
          log.warn("could not keep the original of a converted file", { error: err instanceof Error ? err.message : String(err) });
        }
      }
      const item: StoredAsset = {
        id,
        name: cleanName(input.name, path.basename(input.path)),
        kind: facts.kind,
        format: facts.format,
        bytes,
        width: facts.width,
        height: facts.height,
        durationMs: facts.durationMs,
        alpha: facts.alpha,
        streamSafety: input.streamSafety ?? "unchecked",
        addedAt: deps.clock.now().getTime(),
        ...(input.forTheme ? { forTheme: true } : {}),
        ...(converted ? { conversion: converted.conversion } : {}),
        ...(converted && originalFile
          ? { original: { file: converted.original.file, bytes: converted.original.bytes, format: converted.original.format } }
          : {}),
      };
      try {
        await saveIndex((items) => [...items.filter((i) => i.id !== id), item]);
      } catch (err) {
        await rm(file, { force: true });
        if (converted && originalFile) await removeOriginal(converted.original.file, id);
        throw err;
      }
      log.info("file added", { id, kind: facts.kind, format: facts.format, bytes, converted: converted !== null });
      return { added: true, asset: await find(id), duplicate: false, warnings: importWarnings(facts), conversion: converted?.conversion ?? null };
    });
  }

  /** Converts the copy, checks what came out as any other file, and adds it with its original kept. */
  async function convertAndAdd(
    copy: { temp: string; hash: string; bytes: number },
    conversion: PlannedConversion,
    input: AssetImportInput,
    options: ConversionOptions,
  ): Promise<AssetImportResult> {
    const content = copy.hash.slice(0, 32);
    const originalName = `${content}.${conversion.originalExtension}`;
    // The same file converted before, or one of a shared animation's that is here as it came: kept once, without converting it again.
    const size = conversion.size ?? null;
    const before = index().items.find(
      (i) =>
        (i.original?.file === originalName || (input.resave && i.id.startsWith(`${content}.`))) &&
        (!size || (i.width === size.width && i.height === size.height)),
    );
    if (before) {
      log.info("file added again; kept once", { id: before.id });
      await serial(() => nowTheStreamers(before.id, input));
      return { added: true, asset: await find(before.id), duplicate: true, warnings: [], conversion: before.conversion ?? null };
    }
    const output = path.join(assetsDir, `${TEMP_PREFIX}${randomUUID()}.${conversion.extension}`);
    let added = false;
    try {
      const ran = await conversion.run({ input: copy.temp, output, ...options });
      if (!ran.ok) return refusedResult(ran.reason);
      const { sniffed } = await sniffFile(output);
      if (!sniffed.ok || sniffed.facts.kind !== conversion.kind) {
        log.warn("a converted file did not pass the store's check", { reason: sniffed.ok ? sniffed.facts.kind : sniffed.reason });
        return refusedResult("ShowSteward could not convert this file into one OBS can play.");
      }
      const out = await hashFile(output);
      const problem = limitProblem(sniffed.facts, out.bytes);
      if (problem) return refusedResult(`Even after converting: ${problem}`);
      const original = { temp: copy.temp, file: originalName, bytes: copy.bytes, format: conversion.from };
      const converted = { conversion: conversion.describe(copy.bytes, out.bytes), original };
      const result = await commit(output, out.hash, out.bytes, sniffed.facts, input, converted, options.signal);
      added = result.added && !result.duplicate;
      return result;
    } finally {
      if (!added) await rm(output, { force: true }).catch(() => undefined);
    }
  }

  async function prepareFile(input: AssetImportInput, { signal }: { signal?: AbortSignal } = {}): Promise<PrepareResult> {
    const refused = (reason: string): PrepareResult => ({ result: refusedResult(reason) });
    const converter = deps.converter?.available() ? deps.converter : null;
    const sourceLimit = converter ? Math.max(LARGEST, CONVERT_LIMITS.maxSourceBytes) : LARGEST;
    if (!path.isAbsolute(input.path)) return refused("ShowSteward could not find that file.");
    let source: string;
    let size: number;
    try {
      source = await realpath(input.path);
      const info = await stat(source);
      if (!info.isFile()) return refused("That is a folder, not a file. Choose the pictures, videos or sounds inside it.");
      size = info.size;
    } catch {
      return refused("ShowSteward could not find or open that file.");
    }
    if (size === 0) return refused("The file is empty.");
    if (size > sourceLimit) return refused(`Files can be at most ${megabytes(sourceLimit)}; this one is ${megabytes(size)}.`);
    if (index().items.length >= ASSET_LIMITS.maxAssets)
      return refused(`The media library holds at most ${ASSET_LIMITS.maxAssets} files of your own. Remove some you no longer use first.`);

    await mkdir(assetsDir, { recursive: true });
    let copy: Awaited<ReturnType<typeof copyIn>>;
    try {
      copy = await copyIn(source, sourceLimit, signal);
    } catch (err) {
      log.warn("could not copy a file in", { error: err instanceof Error ? err.message : String(err) });
      if ((err as NodeJS.ErrnoException).code === "ENOSPC") return refused(NOT_SAVED);
      return refused("ShowSteward could not read that file. If another program has it open, close it and try again.");
    }
    if ("refused" in copy) return refused(copy.refused);
    const copied = copy;
    let handedOver = false;
    try {
      const { sniffed } = await sniffFile(copied.temp);
      const decision: ImportDecision = converter
        ? await converter.decide({
            file: copied.temp,
            sniffed,
            bytes: copied.bytes,
            resave: input.resave ?? false,
            fitPicture: input.forTheme === true && input.fullSize !== true,
          })
        : { action: "keep" };
      if (decision.action === "refuse") return refused(decision.reason);
      let finished = false;
      const discard = async () => {
        finished = true;
        await rm(copied.temp, { force: true }).catch(() => undefined);
      };
      const once = async (run: () => Promise<AssetImportResult>): Promise<AssetImportResult> => {
        if (finished) throw new AssetsError("invalid", "This file has already been added or dropped.");
        finished = true;
        try {
          return await run();
        } finally {
          await rm(copied.temp, { force: true }).catch(() => undefined);
        }
      };
      if (decision.action === "convert") {
        handedOver = true;
        const { conversion } = decision;
        return {
          ready: {
            bytes: copied.bytes,
            kind: conversion.kind,
            conversion,
            discard,
            finish: (options = {}) => once(() => convertAndAdd(copied, conversion, input, options)),
          },
        };
      }
      if (!sniffed.ok) return refused(sniffed.reason);
      const facts = sniffed.facts;
      const problem = limitProblem(facts, copied.bytes);
      if (problem) return refused(problem);
      handedOver = true;
      return {
        ready: {
          bytes: copied.bytes,
          kind: facts.kind,
          conversion: null,
          discard,
          finish: (options = {}) => once(() => commit(copied.temp, copied.hash, copied.bytes, facts, input, null, options.signal)),
        },
      };
    } finally {
      if (!handedOver) await rm(copied.temp, { force: true }).catch(() => undefined);
    }
  }

  async function importFile(input: AssetImportInput): Promise<AssetImportResult> {
    const prepared = await prepareFile(input);
    return "result" in prepared ? prepared.result : prepared.ready.finish();
  }

  return {
    async open() {
      await mkdir(assetsDir, { recursive: true });
      for (const name of await readdir(assetsDir)) {
        if (name.startsWith(TEMP_PREFIX)) await rm(path.join(assetsDir, name), { force: true }).catch(() => undefined);
      }
    },

    async list(filter = {}) {
      const counts = countUses();
      const wanted = (a: Asset) => (!filter.kind || a.kind === filter.kind) && (!filter.origin || a.origin === filter.origin);
      const builtInList = [...(await builtInMap()).values()]
        .filter((f) => !f.entry.onlyWhenUsed || (counts.get(f.entry.id) ?? 0) > 0)
        .map((f) => builtIn(f, counts.get(f.entry.id) ?? 0));
      const items = index().items;
      // Of two added in the same millisecond, the later one is further down the index.
      const own = [...items]
        .reverse()
        .sort((x, y) => y.addedAt - x.addedAt)
        .map((i) => mine(i, counts.get(i.id) ?? 0));
      return {
        assets: [...builtInList, ...own].filter(wanted),
        totalBytes: items.reduce((sum, i) => sum + i.bytes, 0),
        limits: {
          maxBytes: { ...ASSET_LIMITS.maxBytes },
          maxSvgBytes: ASSET_LIMITS.maxSvgBytes,
          maxSide: ASSET_LIMITS.maxSide,
          maxDurationMs: ASSET_LIMITS.maxDurationMs,
          maxAssets: ASSET_LIMITS.maxAssets,
          maxNameLength: ASSET_LIMITS.maxNameLength,
        },
      };
    },

    get: find,

    import: importFile,

    prepare: prepareFile,

    rename(id, name) {
      const clean = cleanName(name, "");
      if (name.trim() === "" || clean === "Untitled") return Promise.reject(new AssetsError("invalid", "Give the file a name."));
      return update(id, "renamed", { name: clean });
    },

    setStreamSafety: (id, streamSafety) => update(id, "relabelled", { streamSafety }),

    remove(id, options = {}) {
      return serial(async () => {
        const item = await ownItem(id, "removed");
        if (options.onlyForTheme && !item.forTheme)
          return { removed: false, reason: "You added this file yourself, so it stays in your media library.", usedBy: [] };
        const { uses, complete } = allUses();
        const usedBy = usesOf(id, uses);
        if (usedBy.length > 0) {
          return {
            removed: false,
            reason: `This file is used in ${usedBy.length === 1 ? "one place" : `${usedBy.length} places`}. Change ${usedBy.length === 1 ? "it" : "them"} to use something else first, so nothing breaks on stream.`,
            usedBy: usedBy.slice(0, 1000),
          };
        }
        if (!complete) {
          return {
            removed: false,
            reason: "ShowSteward could not tell whether something still uses this file, so it was kept. Try again in a moment.",
            usedBy: [],
          };
        }
        const original = stored(id)?.original;
        await saveIndex((items) => items.filter((i) => i.id !== id));
        if (original) await removeOriginal(original.file, id);
        await rm(path.join(assetsDir, id), { force: true }).catch((err: unknown) =>
          log.warn("could not delete a removed file; it is no longer listed", { id, error: err }),
        );
        log.info("file removed", { id });
        return { removed: true };
      });
    },

    usage: usesOf,

    addUsageSource(source) {
      sources.add(source);
      return () => sources.delete(source);
    },

    async resolve(id) {
      const item = USER_ASSET_ID.test(id) ? stored(id) : undefined;
      if (item) {
        const file = path.join(assetsDir, id);
        return inside(assetsDir, file) ? { root: assetsDir, file, contentType: ASSET_MIME[item.format], immutable: true } : null;
      }
      if (!builtInDir) return null;
      const builtInFile = (await builtInMap()).get(id);
      if (!builtInFile) return null;
      const file = path.join(builtInDir, id);
      return inside(builtInDir, file) ? { root: builtInDir, file, contentType: ASSET_MIME[builtInFile.facts.format], immutable: false } : null;
    },

    soundFiles: () =>
      index()
        .items.filter((i) => i.kind === "sound")
        .map((i) => ({ asset: i.id, name: i.name, durationMs: i.durationMs, streamSafety: i.streamSafety })),

    soundFile(id) {
      const item = stored(id);
      return item && item.kind === "sound" ? { asset: item.id, name: item.name, durationMs: item.durationMs, streamSafety: item.streamSafety } : undefined;
    },
  };
}
