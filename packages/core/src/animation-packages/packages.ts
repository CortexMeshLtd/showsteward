/**
 * Exporting and importing animation packages (roadmap 7.5; mock-ups S-A13 Export and S-A14 Import).
 * The file's layout and the checks on it are in format.ts; this module does the reading and writing
 * of files, and talks to the animation library and the media library.
 *
 * Export (S-A13): one of the streamer's own animations, with the pictures, videos and sounds it
 * uses (built-in ones too, with their licence), written to the path the window's save dialog gave.
 * Files the streamer unticks are left out with the layers that use them; so are files no longer in
 * the media library. Fonts go in too, each with its licence and designer: a built-in font whose
 * file this ShowSteward has, and the streamer's own font files. Text keeps its font when its file is
 * left out: a built-in font is then found on the other computer by its id, and a font file of the
 * streamer's becomes a font from the computer of the same family. A font from the computer is never
 * packed (people without it see the fallback font). The file is written beside its target under a
 * temporary name and renamed into place once complete.
 *
 * Import (S-A14) is two steps:
 *
 *   inspect  copies the chosen file into the media library's folder under a temporary name (so what
 *            was checked is what is added, whatever happens to the original), checks all of it, and
 *            says what is inside, what would be added, which names are taken, and what to know.
 *            Nothing is added. The copy is kept, by an import id, for 30 minutes at most.
 *   apply    adds each media file through the media library's own import (the same checks, the
 *            same refusals, "Not checked" for anything new), opened and re-saved by ShowSteward's
 *            converter on the way in (a video larger than 1080p scaled to 1080p; without the
 *            converter, added as it is), then each animation into "Mine" with
 *            the streamer's choice where a name is taken: keep both, replace theirs, or rename.
 *            A file the media library refuses stops the whole import, and anything already added
 *            by it is taken away again. Fonts are added the same way (the same bytes are kept
 *            once); a built-in font this computer has, or a font file with the same bytes as one,
 *            is used as it is. Text layers are pointed at the fonts as this computer holds them.
 *            "Cancel" while it works also takes away anything added. How far it is goes to
 *            subscribers (the `animationPackages.importing` topic).
 *
 * Temporary files start ".import-", which the media library clears at start-up, so a copy left by a
 * crash does not stay. Nothing is written anywhere else: never under a name from the file.
 */
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, realpath, rename, rm, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";
import {
  allLayers,
  ANIMATION_LIBRARY_LIMITS,
  animationTextVariables,
  ASSET_EXTENSIONS,
  ASSET_LIMITS,
  BUILT_IN_FONTS,
  builtInFont,
  cutAtWord,
  PACKAGE_EXTENSION,
  PACKAGE_FONT_FORMATS,
  PACKAGE_FORMAT,
  PACKAGE_LIMITS,
  packageName,
  parseAnimationDocument,
  oneLine,
  type AnimationDocument,
  type AnimationLayer,
  type Asset,
  type BuiltInFontId,
  type FontFaceRef,
  type PackageApplyParams,
  type PackageApplyResult,
  type PackageExportResult,
  type PackageFont,
  NO_PACKAGE_IMPORT,
  type AssetImportResult,
  type PackageImportProgress,
  type PackageInspection,
  type PackageLicence,
  type PackageManifest,
  type PackageMedia,
  type PackagePlan,
  type PackagePlanFont,
} from "@showsteward/protocol";
import type { AnimationLibrary } from "../animations/index.js";
import { IMPORT_CANCELLED, type AssetStore, type ByteSource } from "../assets/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { fontInfo, type FontInfo } from "./font-info.js";
import { createImportLine } from "./import-line.js";
import {
  animationEntry,
  assetsUsed,
  faceFamily,
  faceKey,
  facesUsed,
  fontEntry,
  manifestText,
  MANIFEST_ENTRY,
  measure,
  mediaEntry,
  openPackage,
  PACKAGE_REFUSALS,
  withFaces,
  writePackage,
  type OpenedFont,
  type OpenedMedia,
  type OpenedPackage,
  type WriteEntry,
} from "./format.js";

export class AnimationPackagesError extends Error {
  readonly code: "invalid" | "not-found";
  constructor(code: AnimationPackagesError["code"], message: string) {
    super(message);
    this.name = "AnimationPackagesError";
    this.code = code;
  }
}

export interface AnimationPackagesDeps {
  library: Pick<AnimationLibrary, "list" | "get" | "openedAt" | "has" | "save" | "addAll" | "remove" | "profilesUsing">;
  /** `prepare` with `resave`: every picture, video and sound from a file is opened and re-saved as it is added (S-A14). */
  assets: Pick<AssetStore, "get" | "resolve" | "prepare" | "remove">;
  /** Whether files can be re-saved (the converter is there), and if not, why. Default: not available. */
  converterStatus?: () => { readonly available: boolean; readonly reason: string | null };
  /**
   * Where files being checked are kept: the media library's own folder (<media>/assets), whose
   * ".import-" files it clears at start-up.
   */
  stagingDir: string;
  /** The channel's name, for S-A13's "Made by"; null when not signed in. */
  channelName: () => string | null;
  clock: Clock;
  logger: Logger;
}

export interface PackageExportInput {
  id: string;
  path: string;
  name: string;
  madeBy: string;
  licence: PackageLicence;
  note: string;
  leaveOut: readonly string[];
  /** The plan's refs of the fonts the streamer unticked. */
  leaveOutFonts?: readonly string[];
}

export interface AnimationPackages {
  /** S-A13: what an export of one of the streamer's own animations would hold. */
  plan(id: string): Promise<PackagePlan>;
  export(input: PackageExportInput): Promise<PackageExportResult>;
  /** S-A14 step 1. */
  inspect(file: string): Promise<PackageInspection>;
  /** One animation of an opened file, for its preview. */
  document(importId: string, index: number): AnimationDocument;
  /** S-A14 step 2. */
  apply(params: PackageApplyParams): Promise<PackageApplyResult>;
  /** Forgets an opened file; while it is being added, stops that and takes away anything already added. */
  cancel(importId: string): Promise<void>;
  /** S-A14 "Add to library" while it works (the `animationPackages.importing` topic). */
  progress(): PackageImportProgress;
  subscribe(listener: (progress: PackageImportProgress) => void): () => void;
  /** Whether an import is waiting, being added or being taken away again, a command pack's animations and files included. */
  importing(): boolean;
  /** Cancels every import, waits until what they had added is taken away, then forgets every opened file and removes its copy. */
  stop(): Promise<void>;
  /**
   * For a command pack's Export (command-pack-files): the streamer's own animations `ids` and the files `assets`
   * names, as they go in a file. Built-in fonts stay out (every ShowSteward has them); the streamer's own font
   * files go in. A file no longer in the media library is left out with its layers, as S-A13 does.
   */
  collect(ids: readonly string[], assets: readonly string[]): Promise<CollectedContents>;
  /**
   * For a command pack's Import (command-pack-files): adds checked files and animations from another kind of
   * opened file, as S-A14's "Add to library" does (the same checks and re-saving, one at a time), each animation
   * into Mine under a free name. All or nothing; `undo` takes it all away again later.
   */
  addContents(input: AddContentsInput): Promise<AddContentsResult>;
}

/** What a command pack's Export puts in its file (AnimationPackages.collect). */
export type CollectedContents =
  | { readonly refused: string }
  | {
      /** The animations, in the order asked for, each under its own id (`ref`), its files and fonts as the file names them. */
      readonly documents: readonly { readonly ref: string; readonly name: string; readonly text: string; readonly bytes: number }[];
      readonly media: readonly { readonly item: PackageMedia; readonly file: string; readonly crc: number }[];
      readonly fonts: readonly { readonly item: PackageFont; readonly file: string; readonly crc: number }[];
      /** The ref the file names each of `assets` by: its own id, or another's when the two are the same bytes. */
      readonly refOf: ReadonlyMap<string, string>;
    };

export interface AddContentsInput {
  /** The opened file, read through. */
  readonly source: ByteSource;
  /** The checked media and fonts to add (only those wanted). */
  readonly media: readonly OpenedMedia[];
  readonly fonts: readonly OpenedFont[];
  /** The animations to add, in order. */
  readonly documents: readonly AnimationDocument[];
  /** Who made them, for an animation that does not say; may be empty. */
  readonly madeBy: string;
  /** What the progress topic names this import by. */
  readonly importId: string;
  /** Stops it; anything already added is taken away. */
  readonly signal?: AbortSignal;
  /** Told what is added, for a record that can take it away after a crash. It is waited for; if it fails, nothing is added. */
  readonly note?: {
    /** A file that has just been added (never one that was there already). */
    file(file: Asset): Promise<void>;
    /** The animations about to be added, as they will be kept: all of them each time, in place of what was said before. */
    animations(documents: readonly AnimationDocument[]): Promise<void>;
  };
}

export type AddContentsResult =
  | {
      readonly added: true;
      /** The id each animation was given, in the order given. */
      readonly animations: readonly string[];
      /** The id this computer gives each media and font ref. */
      readonly assets: ReadonlyMap<string, string>;
      /** Files that were not in the media library before. */
      readonly newFiles: number;
      /** Takes the animations and the new files away again. Says the names of what had to stay (used or changed since, or it could not be removed). */
      readonly undo: () => Promise<string[]>;
    }
  | { readonly added: false; readonly reason: string };

const TEMP_PREFIX = ".import-package-";
/** How often names are chosen again when another animation took one first. */
const NAME_TRIES = 5;

/** The answer to an import that was cancelled, when everything it added is gone again or none was. */
export { IMPORT_CANCELLED } from "../assets/index.js";

/** An answer to an import that was undone: `reason`, and the names of what had to stay, when anything did. */
export function undoneReason(reason: string, stayed: readonly string[]): string {
  if (stayed.length === 0) return reason;
  const said = stayed.slice(0, 3).map((name) => `"${cutAtWord(name, 60)}"`);
  const list =
    stayed.length > 3 ? `${said.join(", ")} and ${stayed.length - 3} more` : said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)!}` : said[0]!;
  const why = `ShowSteward could not take away ${list}, so ${stayed.length === 1 ? "it is" : "they are"} still here.`;
  return `${reason === IMPORT_CANCELLED ? "Cancelled." : reason} ${why}`;
}

/** Least time between two progress-only messages, ms. */
const PROGRESS_INTERVAL_MS = 250;
const MAX_OPEN = 3;
const MB = 1024 * 1024;

/** An opened file's media and fonts, and where to read them: an animation file, or a command pack. */
interface Contents {
  readonly source: ByteSource;
  readonly opened: Pick<OpenedPackage, "media" | "fonts">;
}

interface Staged {
  readonly id: string;
  readonly file: string;
  readonly handle: FileHandle;
  readonly source: ByteSource;
  readonly opened: OpenedPackage;
  readonly at: number;
}

/** Plain text on one line, at most `max` characters. */
export function cleanText(text: string, max: number): string {
  const clean = oneLine(text).replace(/\s+/g, " ").trim();
  return [...clean].slice(0, max).join("").trim();
}

/**
 * S-A13's "Name shown in their library" to start with: "Marquee Lights: Follow (mine)" -> "Marquee
 * Lights: Follow". The name stays whole; who made it travels apart, as "Made by" (UX-084).
 */
export function exportName(name: string): string {
  return packageName(name.replace(/\s*\((?:mine|copy)(?: \d+)?\)$/, "").trim() || name);
}

/** An animation id from a name: "Raid stampede (2)" -> "raid-stampede-2". */
function slug(name: string): string {
  const base = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return base || "animation";
}

/** "Raid stampede" taken -> "Raid stampede (2)", "(3)", ... */
export function freeName(name: string, taken: (name: string) => boolean): string {
  if (!taken(name)) return name;
  for (let n = 2; ; n++) {
    const words = ` (${n})`;
    // Cut at a word, so a long name never ends in half a word before "(2)" (UX-084).
    const candidate = `${cutAtWord(name, PACKAGE_LIMITS.maxNameLength - words.length)}${words}`;
    if (!taken(candidate)) return candidate;
  }
}

/** The document with every layer that uses a left-out file taken away (inside groups too). */
function withoutLayers(doc: AnimationDocument, leave: (asset: string) => boolean): AnimationDocument {
  const keep = (layer: AnimationLayer): boolean => !("asset" in layer) || !leave(layer.asset);
  return {
    ...doc,
    layers: doc.layers.filter(keep).map((layer) => (layer.type === "group" ? { ...layer, children: layer.children.filter(keep) } : layer)),
  };
}

/** The document with its asset ids changed through `map`. */
function withAssets(doc: AnimationDocument, map: ReadonlyMap<string, string>): AnimationDocument {
  const swap = <L extends AnimationLayer>(layer: L): L => ("asset" in layer ? { ...layer, asset: map.get(layer.asset) ?? layer.asset } : layer);
  return { ...doc, layers: doc.layers.map((layer) => (layer.type === "group" ? { ...layer, children: layer.children.map(swap) } : swap(layer))) };
}

function handleSource(handle: FileHandle, size: number): ByteSource {
  return {
    size,
    async read(offset, length) {
      const want = Math.max(0, Math.min(length, size - offset));
      if (want === 0 || offset < 0) return Buffer.alloc(0);
      const buffer = Buffer.alloc(want);
      const { bytesRead } = await handle.read(buffer, 0, want, offset);
      return buffer.subarray(0, bytesRead);
    },
  };
}

const lower = (name: string): string => name.trim().toLowerCase();

export function createAnimationPackages(deps: AnimationPackagesDeps): AnimationPackages {
  const log = deps.logger.child("animation-packages");
  const staged = new Map<string, Staged>();
  let queue: Promise<unknown> = Promise.resolve();
  let stopping = false;
  /** One export or inspect at a time; one still waiting when ShowSteward closes is not done. */
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const run = (): Promise<T> => (stopping ? Promise.reject(new AnimationPackagesError("invalid", "ShowSteward is closing.")) : work());
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
  /** One import at a time, in a line of its own: it may wait for the stream to end before converting a video. */
  const line = createImportLine();
  const now = (): number => deps.clock.now().getTime();
  const tempFile = (): string => path.join(deps.stagingDir, `${TEMP_PREFIX}${randomUUID()}.tmp`);
  const converterStatus = (): { available: boolean; reason: string | null } => {
    const status = deps.converterStatus?.();
    return status ? { available: status.available, reason: status.reason } : { available: false, reason: null };
  };

  // S-A14 "Add to library" while it works: how far it is.
  let progress: PackageImportProgress = NO_PACKAGE_IMPORT;
  let progressAt = 0;
  const progressListeners = new Set<(progress: PackageImportProgress) => void>();
  /** Says how far it is: at once for a new file or the end, otherwise at most four times a second. */
  function report(next: PackageImportProgress, force: boolean): void {
    progress = next;
    const at = Date.now();
    if (!force && at - progressAt < PROGRESS_INTERVAL_MS) return;
    progressAt = at;
    for (const listener of progressListeners) {
      try {
        listener(progress);
      } catch (err) {
        log.warn("a progress listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  async function forget(id: string): Promise<void> {
    const s = staged.get(id);
    if (!s) return;
    staged.delete(id);
    await s.handle.close().catch(() => undefined);
    await rm(s.file, { force: true }).catch(() => undefined);
  }

  /** Forgets opened files older than the limit (never one being added, or waiting to be). */
  async function sweep(): Promise<void> {
    for (const s of [...staged.values()]) if (!line.has(s.id) && now() - s.at > PACKAGE_LIMITS.importKeepMs) await forget(s.id);
  }

  function opened(importId: string): Staged {
    const s = staged.get(importId);
    if (!s) throw new AnimationPackagesError("not-found", "This file is no longer open. Choose it again.");
    return s;
  }

  // ---- Fonts ----

  /** A built-in font's upright file on this computer: null when this ShowSteward has none for it. */
  async function builtInFontFile(id: string): Promise<{ asset: Asset; file: string } | null> {
    const ref = builtInFont(id)?.asset;
    if (!ref) return null;
    try {
      const asset = await deps.assets.get(ref);
      if (asset.origin !== "built-in" || asset.kind !== "font") return null;
      const resolved = await deps.assets.resolve(ref);
      return resolved ? { asset, file: resolved.file } : null;
    } catch {
      return null;
    }
  }

  /** The built-in font a media library font file is (its upright or italic file), if it is one. */
  const builtInFontOfAsset = (asset: string): BuiltInFontId | null =>
    (BUILT_IN_FONTS.find((f) => f.asset === asset || f.italicAsset === asset)?.id as BuiltInFontId | undefined) ?? null;

  /** The built-in fonts' upright files on this computer, by the SHA-256 of their bytes. */
  async function builtInFontHashes(): Promise<Map<string, BuiltInFontId>> {
    const hashes = new Map<string, BuiltInFontId>();
    for (const font of BUILT_IN_FONTS) {
      const here = await builtInFontFile(font.id);
      if (!here) continue;
      try {
        hashes.set((await measure(createReadStream(here.file, { highWaterMark: MB }) as AsyncIterable<Buffer>)).sha256, font.id as BuiltInFontId);
      } catch {
        // Unreadable: it matches nothing.
      }
    }
    return hashes;
  }

  /** What a font file on disk says of its licence and designer. */
  async function fileFontInfo(file: string, format: PackageFont["format"]): Promise<FontInfo> {
    const handle = await open(file, "r");
    try {
      return await fontInfo(handleSource(handle, (await handle.stat()).size), format);
    } finally {
      await handle.close();
    }
  }

  const isPackageFontFormat = (format: string): format is PackageFont["format"] => (PACKAGE_FONT_FORMATS as readonly string[]).includes(format);

  // ---- Export ----

  /** S-A13's font rows: built-in fonts, then the streamer's font files, then fonts from the computer. */
  async function planFonts(doc: AnimationDocument): Promise<PackagePlanFont[]> {
    const rows = new Map<string, PackagePlanFont>();
    for (const face of facesUsed(doc)) {
      const builtInId = face.kind === "built-in" ? face.id : face.kind === "asset" ? builtInFontOfAsset(face.asset) : null;
      if (builtInId) {
        const font = builtInFont(builtInId)!;
        const here = await builtInFontFile(builtInId);
        rows.set(`built-in:${builtInId}`, {
          ref: builtInId,
          family: font.family,
          origin: "built-in",
          name: font.family,
          packable: here !== null,
          bytes: here?.asset.bytes ?? 0,
          licence: font.licence,
        });
      } else if (face.kind === "asset") {
        const asset: Asset | null = await deps.assets.get(face.asset).catch(() => null);
        const usable = asset !== null && asset.kind === "font" && isPackageFontFormat(asset.format) && (await deps.assets.resolve(face.asset)) !== null;
        rows.set(faceKey(face), {
          ref: face.asset,
          family: face.family,
          origin: "mine",
          name: usable ? asset.name : face.family,
          packable: usable,
          bytes: usable ? asset.bytes : 0,
          licence: null,
        });
      } else if (face.kind === "system") {
        rows.set(faceKey(face), { ref: face.family, family: face.family, origin: "system", name: face.family, packable: false, bytes: 0, licence: null });
      }
    }
    const order = { "built-in": 0, mine: 1, system: 2 } as const;
    return [...rows.values()].sort((a, b) => order[a.origin] - order[b.origin]).slice(0, 40);
  }

  async function plan(id: string): Promise<PackagePlan> {
    const doc = deps.library.get(id);
    const layers = allLayers(doc);
    const media: PackagePlan["media"] = [];
    const missing: string[] = [];
    for (const ref of assetsUsed(doc).keys()) {
      let asset: Asset;
      try {
        asset = await deps.assets.get(ref);
      } catch {
        missing.push(ref);
        continue;
      }
      media.push({ ref, name: asset.name, kind: asset.kind, origin: asset.origin, streamSafety: asset.streamSafety, alpha: asset.alpha, bytes: asset.bytes });
    }
    // Who made it: the person who shared it, if it came from someone else; otherwise the streamer
    // (their Twitch name when signed in, else left for them to fill). A copy of a built-in is the
    // streamer's own: the library does not count ShowSteward's credit on it as someone else's.
    const sharedBy = deps.library.list().animations.find((a) => a.id === id)?.madeBy ?? null;
    const madeBy = cleanText(sharedBy ?? deps.channelName() ?? "", PACKAGE_LIMITS.maxMadeByLength);
    return {
      animation: {
        id: doc.id,
        name: doc.name,
        layers: layers.length,
        textLayers: layers.filter((l) => l.type === "text").length,
        hasSamples: Object.keys(doc.samples).length > 0,
        bytes: Buffer.byteLength(JSON.stringify(doc)),
      },
      defaults: { name: exportName(doc.name), madeBy, licence: doc.credit?.licence ?? "credit", note: doc.credit?.note ?? "" },
      media,
      missing,
      fonts: await planFonts(doc),
    };
  }

  interface PackedFont {
    readonly item: PackageFont;
    readonly file: string;
    readonly crc: number;
  }

  /**
   * The fonts that go in: each built-in font whose file is here, and each of the streamer's font
   * files, once by content. `faces` says how text changes, by faceKey: a font file of theirs that is
   * left out becomes a font from the computer; one that is a built-in font's file, a built-in face.
   */
  async function exportFonts(
    source: AnimationDocument,
    leaveOutFonts: ReadonlySet<string>,
  ): Promise<{ refused: string } | { packed: PackedFont[]; faces: Map<string, FontFaceRef> }> {
    const packed: PackedFont[] = [];
    const byHash = new Map<string, PackageFont>();
    const faces = new Map<string, FontFaceRef>();
    /** Packs a file once; the same bytes under another face use the first. Returns why not, or null. */
    const pack = async (
      face: FontFaceRef,
      file: string,
      label: string,
      make: (sha256: string, size: number) => Promise<PackageFont>,
    ): Promise<string | null> => {
      let facts: Awaited<ReturnType<typeof measure>>;
      try {
        facts = await measure(createReadStream(file, { highWaterMark: MB }) as AsyncIterable<Buffer>);
      } catch (err) {
        log.warn("a font could not be read for an export", { error: err instanceof Error ? err.message : String(err) });
        return `ShowSteward could not read the font "${label}". Try again, or untick it.`;
      }
      if (facts.size === 0 || facts.size > PACKAGE_LIMITS.maxFontBytes) return `The font "${label}" is too large to share.`;
      const same = byHash.get(facts.sha256);
      if (same) {
        faces.set(
          faceKey(face),
          same.builtIn ? { kind: "built-in", id: same.ref as BuiltInFontId } : { kind: "asset", asset: same.ref, family: faceFamily(face) },
        );
        return null;
      }
      const item = await make(facts.sha256, facts.size);
      byHash.set(item.sha256, item);
      packed.push({ item, file, crc: facts.crc });
      return null;
    };
    for (const face of facesUsed(source)) {
      if (face.kind === "system") continue;
      const builtInId = face.kind === "built-in" ? face.id : builtInFontOfAsset(face.asset);
      if (builtInId) {
        if (face.kind === "asset") faces.set(faceKey(face), { kind: "built-in", id: builtInId });
        if (leaveOutFonts.has(builtInId) || packed.some((p) => p.item.builtIn && p.item.ref === builtInId)) continue;
        const font = builtInFont(builtInId)!;
        const here = await builtInFontFile(builtInId);
        const format = here?.asset.format;
        if (!here || !format || !isPackageFontFormat(format)) continue;
        const problem = await pack({ kind: "built-in", id: builtInId }, here.file, font.family, (sha256, bytes) =>
          Promise.resolve({
            sha256,
            ref: builtInId,
            family: font.family,
            name: font.family,
            format,
            bytes,
            builtIn: true,
            licence: font.licence,
            designer: font.designer,
          }),
        );
        if (problem) return { refused: problem };
        continue;
      }
      if (face.kind !== "asset") continue;
      // One of their own font files: in when ticked and still in the media library; otherwise its
      // text asks for a font of the same family on the other computer.
      const asComputerFont: FontFaceRef = { kind: "system", family: face.family };
      let asset: Asset | null = null;
      let file: string | null = null;
      if (!leaveOutFonts.has(face.asset)) {
        try {
          const found = await deps.assets.get(face.asset);
          const resolved = await deps.assets.resolve(face.asset);
          if (resolved && found.kind === "font" && isPackageFontFormat(found.format)) {
            asset = found;
            file = resolved.file;
          }
        } catch {
          // No longer in the media library.
        }
      }
      if (!asset || !file || !isPackageFontFormat(asset.format)) {
        faces.set(faceKey(face), asComputerFont);
        continue;
      }
      const { name, format } = asset;
      const at = file;
      const problem = await pack(face, at, name, async (sha256, bytes) => {
        const info = await fileFontInfo(at, format).catch((): FontInfo => ({ licence: null, designer: null }));
        return {
          sha256,
          ref: face.asset,
          family: face.family,
          name: cleanText(name, PACKAGE_LIMITS.maxNameLength) || face.family,
          format,
          bytes,
          builtIn: false,
          licence: info.licence,
          designer: info.designer,
        };
      });
      if (problem) return { refused: problem };
    }
    return { packed, faces };
  }

  async function exportPackage(input: PackageExportInput): Promise<PackageExportResult> {
    const refused = (reason: string): PackageExportResult => {
      log.info("animation not exported", { reason });
      return { saved: false, reason };
    };
    const target = input.path;
    if (!path.isAbsolute(target) || !target.toLowerCase().endsWith(PACKAGE_EXTENSION))
      return refused(`ShowSteward saves animations only as files whose names end in ${PACKAGE_EXTENSION}.`);
    const source = deps.library.get(input.id);
    // The name S-A13 shows under its field: whole, or cut at a word (UX-084).
    const name = packageName(oneLine(input.name)) || source.name;
    const madeBy = cleanText(input.madeBy, PACKAGE_LIMITS.maxMadeByLength);
    const note = cleanText(input.note, PACKAGE_LIMITS.maxNoteLength);
    const leaveOut = new Set(input.leaveOut);

    // The files that go in, read once through for their hash; one entry per distinct file.
    const files = new Map<string, { item: PackageMedia; file: string; crc: number }>();
    const refOfHash = new Map<string, string>();
    const refMap = new Map<string, string>();
    for (const [ref] of assetsUsed(source)) {
      if (leaveOut.has(ref)) continue;
      let asset: Asset;
      let file: string;
      try {
        asset = await deps.assets.get(ref);
        const resolved = await deps.assets.resolve(ref);
        if (!resolved) continue;
        file = resolved.file;
      } catch {
        continue;
      }
      let facts: Awaited<ReturnType<typeof measure>>;
      try {
        facts = await measure(createReadStream(file, { highWaterMark: MB }) as AsyncIterable<Buffer>);
      } catch (err) {
        log.warn("a file could not be read for an export", { ref, error: err instanceof Error ? err.message : String(err) });
        return refused(`ShowSteward could not read "${asset.name}" from the media library. Try again, or untick it.`);
      }
      if (facts.size === 0 || facts.size > ASSET_LIMITS.maxBytes[asset.kind]) return refused(`"${asset.name}" is too large to share.`);
      const same = refOfHash.get(facts.sha256);
      if (same) {
        refMap.set(ref, same);
        continue;
      }
      refOfHash.set(facts.sha256, ref);
      files.set(ref, {
        file,
        crc: facts.crc,
        item: {
          sha256: facts.sha256,
          ref,
          name: cleanText(asset.name, PACKAGE_LIMITS.maxNameLength) || ref,
          kind: asset.kind,
          format: asset.format,
          bytes: facts.size,
          builtIn: asset.origin === "built-in",
          licence: asset.origin === "built-in" ? (asset.credits?.licence ?? null) : null,
        },
      });
    }
    const fonts = await exportFonts(source, new Set(input.leaveOutFonts ?? []));
    if ("refused" in fonts) return refused(fonts.refused);
    const kept = (ref: string): boolean => files.has(ref) || refMap.has(ref);
    const { set: _set, ...rest } = withFaces(
      withAssets(
        withoutLayers(source, (ref) => !kept(ref)),
        refMap,
      ),
      (face) => fonts.faces.get(faceKey(face)) ?? face,
    );
    const credit = { ...(madeBy ? { madeBy } : {}), licence: input.licence, ...(note ? { note } : {}) };
    const checked = parseAnimationDocument({ ...rest, name, group: "mine", credit });
    if (!checked.ok) return refused(`It could not be made: ${checked.error}`);
    const docText = JSON.stringify(checked.value);
    const docBytes = Buffer.byteLength(docText);
    if (docBytes > PACKAGE_LIMITS.maxAnimationBytes) return refused("This animation is too large to share.");
    const media = [...files.values()];
    const manifest: PackageManifest = {
      format: PACKAGE_FORMAT,
      // Version 1 when there are no fonts, so a ShowSteward that reads only version 1 opens it too.
      version: fonts.packed.length > 0 ? 2 : 1,
      name,
      madeBy,
      licence: input.licence,
      note,
      animations: [{ name, bytes: docBytes }],
      media: media.map((m) => m.item),
      fonts: fonts.packed.map((f) => f.item),
    };
    const total = [...media, ...fonts.packed].reduce((sum, m) => sum + m.item.bytes, docBytes);
    if (total > PACKAGE_LIMITS.maxUnpackedBytes)
      return refused(
        `Everything together is larger than ${PACKAGE_LIMITS.maxUnpackedBytes / MB} MB, the most an animation file can hold. Untick a large video and try again.`,
      );

    const entries: WriteEntry[] = [
      { name: MANIFEST_ENTRY, text: manifestText(manifest) },
      { name: animationEntry(1), text: docText },
      // Checked again as they are written: a file changed in between fails the export.
      ...media.map(({ item, file, crc }): WriteEntry => ({
        name: mediaEntry(item.sha256),
        size: item.bytes,
        crc,
        sha256: item.sha256,
        chunks: () => createReadStream(file, { highWaterMark: MB }) as AsyncIterable<Buffer>,
      })),
      ...fonts.packed.map(({ item, file, crc }): WriteEntry => ({
        name: fontEntry(item.sha256),
        size: item.bytes,
        crc,
        sha256: item.sha256,
        chunks: () => createReadStream(file, { highWaterMark: MB }) as AsyncIterable<Buffer>,
      })),
    ];

    const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
    let handle: FileHandle | null = null;
    try {
      handle = await open(temp, "wx");
      const out = handle;
      const bytes = await writePackage({ write: async (chunk) => void (await out.write(chunk)) }, entries);
      await out.sync();
      await out.close();
      handle = null;
      await rename(temp, target);
      log.info("animation exported", { id: input.id, media: media.length, fonts: fonts.packed.length, bytes });
      return { saved: true, fileName: path.basename(target), bytes };
    } catch (err) {
      log.warn("an animation file could not be written", { error: err instanceof Error ? err.message : String(err) });
      return refused("ShowSteward could not save the file there. Check the folder can be written to and there is space on the disk, then try again.");
    } finally {
      await handle?.close().catch(() => undefined);
      await rm(temp, { force: true }).catch(() => undefined);
    }
  }

  // ---- Import ----

  async function copyIn(source: string, limit: number): Promise<string | null> {
    await mkdir(deps.stagingDir, { recursive: true });
    const temp = tempFile();
    const out = await open(temp, "wx");
    let bytes = 0;
    try {
      for await (const chunk of createReadStream(source, { highWaterMark: MB }) as AsyncIterable<Buffer>) {
        bytes += chunk.length;
        if (bytes > limit) throw new Error("too large");
        await out.write(chunk);
      }
      await out.close();
      return temp;
    } catch {
      await out.close().catch(() => undefined);
      await rm(temp, { force: true }).catch(() => undefined);
      return null;
    }
  }

  async function inspect(file: string): Promise<PackageInspection> {
    await sweep();
    const fileName = cleanText(path.basename(file), 260) || "the file";
    let size = 0;
    const refused = (reason: string): PackageInspection => {
      log.info("animation file not added", { reason });
      return { ok: false, fileName, bytes: size, reason };
    };
    if (!path.isAbsolute(file)) return refused("It could not be found.");
    let real: string;
    try {
      real = await realpath(file);
      const info = await stat(real);
      if (!info.isFile()) return refused("It is a folder, not a file.");
      size = info.size;
    } catch {
      return refused("It could not be found or opened.");
    }
    if (size > PACKAGE_LIMITS.maxFileBytes) return refused(`It is larger than ${PACKAGE_LIMITS.maxFileBytes / MB} MB, the most an animation file can be.`);
    const copy = await copyIn(real, PACKAGE_LIMITS.maxFileBytes);
    if (!copy) return refused("It could not be read. If another program has it open, close it and try again.");
    let handle: FileHandle | null = null;
    try {
      handle = await open(copy, "r");
      const { size: copied } = await handle.stat();
      const source = handleSource(handle, copied);
      const result = await openPackage(source);
      if (!result.ok) return refused(result.reason);
      const pkg = result.value;
      const id = randomUUID();
      while (staged.size >= MAX_OPEN) {
        const oldest = [...staged.keys()].find((k) => !line.has(k));
        if (oldest === undefined) break;
        await forget(oldest);
      }
      staged.set(id, { id, file: copy, handle, source, opened: pkg, at: now() });
      handle = null;
      return describe(id, fileName, copied, pkg);
    } catch (err) {
      log.warn("an animation file could not be checked", { error: err instanceof Error ? err.message : String(err) });
      return refused("It could not be read. If another program has it open, close it and try again.");
    } finally {
      if (handle) {
        await handle.close().catch(() => undefined);
        await rm(copy, { force: true }).catch(() => undefined);
      }
    }
  }

  /** The names in the library, lower-cased: Mine by name to its id, and every name. */
  function libraryNames(): { mine: Map<string, { id: string; name: string }>; all: Set<string>; ids: Set<string>; mineCount: number } {
    const list = deps.library.list();
    const mine = new Map<string, { id: string; name: string }>();
    for (const a of list.animations) if (!a.builtIn && !mine.has(lower(a.name))) mine.set(lower(a.name), { id: a.id, name: a.name });
    return {
      mine,
      all: new Set(list.animations.map((a) => lower(a.name))),
      ids: new Set(list.animations.map((a) => a.id)),
      mineCount: list.animations.filter((a) => !a.builtIn).length,
    };
  }

  /** The media library's id for a file it would add, to tell whether it is already there. */
  const storeId = (m: PackageMedia): string => `${m.sha256.slice(0, 32)}.${ASSET_EXTENSIONS[m.format]}`;

  async function present(id: string, origin: Asset["origin"]): Promise<boolean> {
    try {
      return (await deps.assets.get(id)).origin === origin;
    } catch {
      return false;
    }
  }

  async function describe(importId: string, fileName: string, bytes: number, pkg: OpenedPackage): Promise<PackageInspection> {
    const names = libraryNames();
    const incomingNames = new Set<string>();
    const animations = pkg.documents.map((doc, index) => {
      const conflict = names.mine.get(lower(doc.name)) ?? null;
      const keepBothName = freeName(doc.name, (n) => names.all.has(lower(n)) || incomingNames.has(lower(n)));
      incomingNames.add(lower(keepBothName));
      const layers = allLayers(doc);
      return {
        index,
        name: doc.name,
        durationMs: doc.durationMs,
        layers: layers.length,
        variables: [...new Set(layers.flatMap((l) => (l.type === "text" ? animationTextVariables(l.text) : [])))].slice(0, 64),
        conflict,
        keepBothName,
      };
    });
    let newSounds = 0;
    for (const m of pkg.media) {
      if (m.item.kind !== "sound") continue;
      const here = (m.item.builtIn && (await present(m.item.ref, "built-in"))) || (await present(storeId(m.item), "mine"));
      if (!here) newSounds++;
    }
    const count = (...kinds: string[]): number => pkg.media.filter((m) => kinds.includes(m.item.kind)).length;
    return {
      ok: true,
      importId,
      fileName,
      bytes,
      madeBy: pkg.manifest.madeBy,
      licence: pkg.manifest.licence,
      note: pkg.manifest.note,
      animations,
      counts: { animations: pkg.documents.length, pictures: count("image", "animated-image"), videos: count("video"), sounds: count("sound") },
      files: pkg.documents.length + pkg.media.length + pkg.fonts.length,
      unpackedBytes: pkg.unpackedBytes,
      newSounds,
      largeVideos: pkg.media
        .filter((m) => m.facts.kind === "video" && ((m.facts.height ?? 0) > 1080 || (m.facts.width ?? 0) > 1920))
        .map((m) => ({ name: m.item.name, height: m.facts.height ?? 0 })),
      fonts: pkg.fonts.map((f) => ({ family: f.item.family, licence: f.info.licence })),
      resave: { ...converterStatus(), drawings: pkg.media.filter((m) => m.item.format === "svg").length },
    };
  }

  /** Writes one media file of an opened package out for the media library's import, checking it again. Throws once `signal` says to stop. */
  async function extract(s: Contents, index: number, signal: AbortSignal): Promise<string> {
    const { item, entry } = s.opened.media[index]!;
    const temp = tempFile();
    const out = await open(temp, "wx");
    try {
      const hash = createHash("sha256");
      for (let at = 0; at < entry.size;) {
        signal.throwIfAborted();
        const chunk = await s.source.read(entry.dataStart + at, Math.min(MB, entry.size - at));
        if (chunk.length === 0) throw new Error("cut short");
        hash.update(chunk);
        await out.write(chunk);
        at += chunk.length;
      }
      await out.close();
      if (hash.digest("hex") !== item.sha256) throw new Error("changed");
      return temp;
    } catch (err) {
      await out.close().catch(() => undefined);
      await rm(temp, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  /** Writes one font file of an opened package out for the media library's import, checking it again. */
  async function extractFont(s: Contents, { item, entry }: OpenedFont, signal: AbortSignal): Promise<string> {
    const temp = tempFile();
    const out = await open(temp, "wx");
    try {
      const hash = createHash("sha256");
      for (let at = 0; at < entry.size;) {
        signal.throwIfAborted();
        const chunk = await s.source.read(entry.dataStart + at, Math.min(MB, entry.size - at));
        if (chunk.length === 0) throw new Error("cut short");
        hash.update(chunk);
        await out.write(chunk);
        at += chunk.length;
      }
      await out.close();
      if (hash.digest("hex") !== item.sha256) throw new Error("changed");
      return temp;
    } catch (err) {
      await out.close().catch(() => undefined);
      await rm(temp, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  /**
   * Adds an opened package's fonts (S-A14 step 2) and says how its text changes, by faceKey. A
   * built-in font this computer has is used as it is; a font with the same bytes as one becomes
   * that built-in font; any other goes through the media library's import (the same bytes kept
   * once). Each font it adds is given to `added`, for the caller to take away again on failure.
   */
  async function importFonts(
    s: Contents,
    signal: AbortSignal,
    added: (asset: Asset) => Promise<void>,
  ): Promise<{ refused: string } | { faces: Map<string, FontFaceRef> }> {
    const faces = new Map<string, FontFaceRef>();
    let hashes: Map<string, BuiltInFontId> | null = null;
    for (const opened of s.opened.fonts) {
      const { item } = opened;
      if (item.builtIn && (await builtInFontFile(item.ref))) continue;
      const from: FontFaceRef = item.builtIn ? { kind: "built-in", id: item.ref as BuiltInFontId } : { kind: "asset", asset: item.ref, family: item.family };
      hashes ??= await builtInFontHashes();
      const same = hashes.get(item.sha256);
      if (same) {
        faces.set(faceKey(from), { kind: "built-in", id: same });
        continue;
      }
      let temp: string | null = null;
      try {
        temp = await extractFont(s, opened, signal);
        // Fonts are kept as they are (no re-saving), through the media library's own checks.
        const prepared = await deps.assets.prepare({ path: temp, name: item.name }, { signal });
        const result = "result" in prepared ? prepared.result : await prepared.ready.finish();
        if (result.added && !result.duplicate) await added(result.asset);
        if (signal.aborted) return { refused: IMPORT_CANCELLED };
        if (!result.added) return { refused: `One of the fonts inside cannot be used. ${result.reason}` };
        if (result.asset.kind !== "font") return { refused: PACKAGE_REFUSALS.notFont };
        faces.set(faceKey(from), { kind: "asset", asset: result.asset.id, family: item.family });
      } catch (err) {
        if (signal.aborted) return { refused: IMPORT_CANCELLED };
        log.warn("a font from an animation file could not be added", { error: err instanceof Error ? err.message : String(err) });
        return { refused: "ShowSteward could not add one of the fonts inside. Check there is space on the disk, then try again." };
      } finally {
        if (temp) await rm(temp, { force: true }).catch(() => undefined);
      }
    }
    return { faces };
  }

  /** S-A14 "Add to library", when its turn comes; `cancel` stops it, and progress goes to subscribers. */
  async function applyTracked(params: PackageApplyParams, signal: AbortSignal): Promise<PackageApplyResult> {
    await sweep();
    const s = opened(params.importId);
    try {
      return await apply(s, params, signal);
    } finally {
      // Cancelled: the opened file is forgotten too, as "Cancel" does when nothing is being added.
      if (signal.aborted) await forget(s.id);
      report(NO_PACKAGE_IMPORT, true);
    }
  }

  /**
   * Adds an opened file's media and fonts (S-A14 step 2, and a command pack's Import), one at a time.
   * Each file it adds is given to `added`, for the caller to take away again when anything fails.
   * Says the id this computer gives each media ref, and how text's fonts change.
   */
  async function addFiles(
    s: Contents & { readonly id: string },
    signal: AbortSignal,
    added: (asset: Asset) => Promise<void>,
  ): Promise<{ refused: string } | { map: Map<string, string>; toFace: (face: FontFaceRef) => FontFaceRef; resaved: number; scaled: number }> {
    // The media, through the media library's own import. Each picture, video and sound is opened
    // and re-saved by ShowSteward (`resave`), and a video larger than 1080p is scaled to 1080p; a
    // drawing (SVG) is checked line by line instead. Without the converter they are added as they are.
    const map = new Map<string, string>();
    const fromFile: number[] = [];
    for (const [index, { item }] of s.opened.media.entries()) {
      if (item.builtIn && (await present(item.ref, "built-in"))) map.set(item.ref, item.ref);
      else fromFile.push(index);
    }
    let resaved = 0;
    let scaled = 0;
    for (const [n, index] of fromFile.entries()) {
      const { item } = s.opened.media[index]!;
      report({ importId: s.id, file: n + 1, files: fromFile.length, name: item.name, progress: null, secondsLeft: null, heldWhileLive: false }, true);
      let temp: string | null = null;
      try {
        temp = await extract(s, index, signal);
        let result: AssetImportResult = { added: false, reason: IMPORT_CANCELLED };
        if (!signal.aborted) {
          const prepared = await deps.assets.prepare({ path: temp, name: item.name, streamSafety: "unchecked", resave: true }, { signal });
          if ("result" in prepared) result = prepared.result;
          else if (signal.aborted) await prepared.ready.discard();
          else {
            result = await prepared.ready.finish({
              signal,
              onProgress: (p) => report({ ...progress, progress: p.fraction, secondsLeft: p.secondsLeft }, false),
              onHold: (held) => report({ ...progress, progress: null, secondsLeft: null, heldWhileLive: held }, true),
            });
          }
        }
        if (result.added && !result.duplicate) await added(result.asset);
        if (signal.aborted) return { refused: IMPORT_CANCELLED };
        if (!result.added) return { refused: `One of the files inside cannot be used. ${result.reason}` };
        if (result.conversion) {
          resaved++;
          if (result.conversion.changes.some((c) => c.endsWith("to 1080p"))) scaled++;
        }
        map.set(item.ref, result.asset.id);
      } catch (err) {
        if (signal.aborted) return { refused: IMPORT_CANCELLED };
        log.warn("a file from an opened file could not be added", { error: err instanceof Error ? err.message : String(err) });
        return { refused: "ShowSteward could not add one of the files inside. Check there is space on the disk, then try again." };
      } finally {
        if (temp) await rm(temp, { force: true }).catch(() => undefined);
      }
    }

    // The fonts, the same way; text layers point at them as this computer holds them.
    const fonts = await importFonts(s, signal, added);
    if ("refused" in fonts) return fonts;
    const toFace = (face: FontFaceRef): FontFaceRef => {
      const to = face.kind === "system" ? undefined : fonts.faces.get(faceKey(face));
      // A font file keeps the family its layer shows it by.
      return to?.kind === "asset" && face.kind === "asset" ? { ...to, family: face.family } : (to ?? face);
    };
    return { map, toFace, resaved, scaled };
  }

  /** One animation of a file, and the id and name it goes into Mine under. */
  interface Plan {
    readonly doc: AnimationDocument;
    readonly id: string;
    readonly name: string;
    readonly replaces: boolean;
  }

  /** The names and ids for a file's animations, from what is in the library now; or why a choice cannot be honoured. */
  function planNames(documents: readonly AnimationDocument[], choices: PackageApplyParams["choices"]): { refused: string } | { plans: Plan[] } {
    const names = libraryNames();
    const takenNames = new Set(names.all);
    const takenIds = new Set(names.ids);
    const plans: Plan[] = [];
    for (const [index, doc] of documents.entries()) {
      const choice = choices.find((c) => c.index === index);
      const conflict = names.mine.get(lower(doc.name));
      let id: string;
      let name: string;
      if (choice?.action === "replace") {
        if (!conflict) return { refused: `There is no animation of yours called "${doc.name}" to replace any more. Choose again.` };
        id = conflict.id;
        name = conflict.name;
      } else {
        if (choice?.action === "rename") {
          name = cleanText(choice.name ?? "", PACKAGE_LIMITS.maxNameLength);
          if (!name) return { refused: "Give the animation a name." };
          if (takenNames.has(lower(name))) return { refused: `You already have an animation called "${name}". Choose another name.` };
        } else {
          name = freeName(doc.name, (n) => takenNames.has(lower(n)));
        }
        const base = slug(name);
        id = base;
        for (let n = 2; takenIds.has(id) || deps.library.has(id); n++) id = `${base}-${n}`;
      }
      takenNames.add(lower(name));
      takenIds.add(id);
      plans.push({ doc, id, name, replaces: choice?.action === "replace" });
    }
    const adding = plans.filter((p) => !p.replaces).length;
    if (names.mineCount + adding > ANIMATION_LIBRARY_LIMITS.maxMine) {
      return {
        refused: `Your library is full: it holds at most ${ANIMATION_LIBRARY_LIMITS.maxMine} animations of your own. Remove one you no longer use first.`,
      };
    }
    return { plans };
  }

  /** What one import has put in the libraries, so that all of it, and only that, can be taken away again. */
  function createAdditions(note?: AddContentsInput["note"]) {
    const files: { id: string; name: string }[] = [];
    /** `before`: what it replaced. `madeAt`: the version this import saved, so one changed since is left alone. */
    const animations: { id: string; name: string; madeAt: number | null; before: AnimationDocument | null }[] = [];
    const failed = (what: string, id: string, err: unknown): void =>
      log.warn(`could not undo ${what}`, { id, error: err instanceof Error ? err.message : String(err) });
    return {
      files,
      async file(asset: Asset): Promise<void> {
        files.push({ id: asset.id, name: asset.name });
        await note?.file(asset);
      },
      animation(entry: { id: string; name: string }, before: AnimationDocument | null): void {
        const madeAt = deps.library.openedAt(entry.id)?.updatedAt ?? null;
        // Two of a file's animations can replace the same one: what was there first is what goes back.
        const again = animations.find((a) => a.id === entry.id);
        if (again) again.madeAt = madeAt;
        else animations.push({ id: entry.id, name: entry.name, madeAt, before });
      },
      /** Takes everything away again, newest first. Says the names of what had to stay. */
      async undo(): Promise<string[]> {
        const stayed: string[] = [];
        for (const { id, name, madeAt, before } of animations.splice(0).reverse()) {
          const here = deps.library.openedAt(id);
          if (!here && !before) continue;
          try {
            if (before) await deps.library.save(before, madeAt ?? undefined);
            else {
              const used = (deps.library.list().animations.find((a) => a.id === id)?.usedBy.length ?? 0) > 0 || deps.library.profilesUsing(id).length > 0;
              if (used || here?.updatedAt !== madeAt) throw new Error("it is used, or was changed, since it was added");
              await deps.library.remove(id);
            }
          } catch (err) {
            failed("an animation", id, err);
            stayed.push(name);
          }
        }
        for (const { id, name } of files.splice(0)) {
          try {
            const result = await deps.assets.remove(id);
            if (result.removed) continue;
            failed("a file", id, result.reason);
          } catch (err) {
            failed("a file", id, err);
          }
          stayed.push(name);
        }
        return stayed;
      },
    };
  }
  type Additions = ReturnType<typeof createAdditions>;

  /**
   * Puts a file's animations into Mine once its files are in. The names and ids are chosen now, not when the
   * import began: re-saving a video can wait until the stream ends, and the streamer may have made an animation
   * by the same name meanwhile. `addAll` refuses an id that is taken, and then they are chosen again. One to
   * be replaced must still be as it was when "Add" was pressed (`replacing`: its version then, by its id).
   */
  async function addAnimations(
    documents: readonly AnimationDocument[],
    choices: PackageApplyParams["choices"],
    replacing: ReadonlyMap<string, number | undefined>,
    made: (plan: Plan) => object,
    additions: Additions,
    note?: AddContentsInput["note"],
  ): Promise<{ refused: string } | { plans: Plan[] }> {
    for (let attempt = 1; ; attempt++) {
      const planned = planNames(documents, choices);
      if ("refused" in planned) return planned;
      const { plans } = planned;
      const fresh = plans.filter((p) => !p.replaces);
      try {
        const drafts = fresh.map((p) => {
          const checked = parseAnimationDocument({ ...made(p), id: p.id, name: p.name, group: "mine" });
          if (!checked.ok) throw new Error(checked.error);
          return checked.value;
        });
        await note?.animations(drafts);
        if (drafts.length > 0) {
          await deps.library.addAll(drafts.map((document) => ({ document, basedOn: null })));
          for (const p of fresh) additions.animation(p, null);
        }
      } catch (err) {
        if (attempt < NAME_TRIES && fresh.some((p) => deps.library.has(p.id))) continue;
        return { refused: err instanceof Error ? err.message : "ShowSteward could not add the animation." };
      }
      const versions = new Map(replacing);
      for (const p of plans) {
        if (!p.replaces) continue;
        const before = deps.library.openedAt(p.id);
        if (!before || versions.get(p.id) !== before.updatedAt)
          return { refused: `Your animation "${p.name}" has changed since you pressed Add, so it was not replaced. Try again.` };
        try {
          await deps.library.save({ ...made(p), id: p.id, name: p.name, group: "mine" }, before.updatedAt);
          additions.animation(p, before.document);
          versions.set(p.id, deps.library.openedAt(p.id)?.updatedAt);
        } catch (err) {
          return { refused: err instanceof Error ? err.message : "ShowSteward could not add the animation." };
        }
      }
      return { plans };
    }
  }

  async function apply(s: Staged, params: PackageApplyParams, signal: AbortSignal): Promise<PackageApplyResult> {
    const { manifest, documents } = s.opened;
    const refused = (reason: string): PackageApplyResult => {
      log.info("animation file not added", { reason });
      return { added: false, reason: reason.slice(0, 600) };
    };
    if (signal.aborted) return refused(IMPORT_CANCELLED);

    // Names and ids first, so nothing is added when a choice cannot be honoured. They are chosen again once the files are in.
    const first = planNames(documents, params.choices);
    if ("refused" in first) return refused(first.refused);
    const replacing = new Map(first.plans.filter((p) => p.replaces).map((p) => [p.id, deps.library.openedAt(p.id)?.updatedAt]));

    // From here on, anything added is taken away again if a later step fails.
    const additions = createAdditions();
    const undone = async (reason: string): Promise<PackageApplyResult> => refused(undoneReason(reason, await additions.undo()));
    const files = await addFiles(s, signal, (asset) => additions.file(asset));
    if ("refused" in files) return undone(files.refused);
    if (signal.aborted) return undone(IMPORT_CANCELLED);

    // The animations, into Mine.
    const credit = { ...(manifest.madeBy ? { madeBy: manifest.madeBy } : {}), licence: manifest.licence, ...(manifest.note ? { note: manifest.note } : {}) };
    const made = (p: Plan): object => {
      const { set: _set, ...rest } = withFaces(withAssets(p.doc, files.map), files.toFace);
      return { ...rest, credit };
    };
    const added = await addAnimations(documents, params.choices, replacing, made, additions);
    if ("refused" in added) return undone(added.refused);
    await forget(s.id);
    const { resaved, scaled } = files;
    log.info("animation file added", { animations: added.plans.length, files: additions.files.length, resaved, scaled });
    return { added: true, animations: added.plans.map((p) => ({ id: p.id, name: p.name, replaced: p.replaces })), resaved, scaled };
  }

  // ---- For command packs (command-pack-files) ----

  async function collect(ids: readonly string[], wanted: readonly string[]): Promise<CollectedContents> {
    const files = new Map<string, { item: PackageMedia; file: string; crc: number }>();
    const refOfHash = new Map<string, string>();
    const refOf = new Map<string, string>();
    const missing = new Set<string>();
    /** Puts one media library file in, once by content. Returns why it cannot, or null (a missing file is noted in `missing`). */
    const take = async (ref: string): Promise<string | null> => {
      if (refOf.has(ref) || missing.has(ref)) return null;
      let asset: Asset;
      let file: string;
      try {
        asset = await deps.assets.get(ref);
        const resolved = await deps.assets.resolve(ref);
        if (!resolved) {
          missing.add(ref);
          return null;
        }
        file = resolved.file;
      } catch {
        missing.add(ref);
        return null;
      }
      let facts: Awaited<ReturnType<typeof measure>>;
      try {
        facts = await measure(createReadStream(file, { highWaterMark: MB }) as AsyncIterable<Buffer>);
      } catch (err) {
        log.warn("a file could not be read for a command pack", { ref, error: err instanceof Error ? err.message : String(err) });
        return `ShowSteward could not read "${asset.name}" from the media library. Try again.`;
      }
      if (facts.size === 0 || facts.size > ASSET_LIMITS.maxBytes[asset.kind]) return `"${asset.name}" is too large to share.`;
      const same = refOfHash.get(facts.sha256);
      if (same) {
        refOf.set(ref, same);
        return null;
      }
      refOfHash.set(facts.sha256, ref);
      refOf.set(ref, ref);
      files.set(ref, {
        file,
        crc: facts.crc,
        item: {
          sha256: facts.sha256,
          ref,
          name: cleanText(asset.name, PACKAGE_LIMITS.maxNameLength) || ref,
          kind: asset.kind,
          format: asset.format,
          bytes: facts.size,
          builtIn: asset.origin === "built-in",
          licence: asset.origin === "built-in" ? (asset.credits?.licence ?? null) : null,
        },
      });
      return null;
    };

    // The files the commands' own steps use: each must still be there.
    for (const ref of wanted) {
      const problem = await take(ref);
      if (problem) return { refused: problem };
      if (missing.has(ref))
        return { refused: "A file one of these commands uses is no longer in the media library. Choose another file in that command, then try again." };
    }

    // The animations, with their files; built-in fonts stay out, the streamer's own font files go in once.
    const builtInFontIds = new Set<string>(BUILT_IN_FONTS.map((f) => f.id));
    const documents: { ref: string; name: string; text: string; bytes: number }[] = [];
    const fonts: PackedFont[] = [];
    const fontByHash = new Map<string, PackageFont>();
    for (const id of ids) {
      let source: AnimationDocument;
      try {
        source = deps.library.get(id);
      } catch {
        return { refused: "An animation one of these commands plays is no longer in your library. Choose another in that command, then try again." };
      }
      for (const [ref] of assetsUsed(source)) {
        const problem = await take(ref);
        if (problem) return { refused: problem };
      }
      const packed = await exportFonts(source, builtInFontIds);
      if ("refused" in packed) return { refused: packed.refused };
      const fontRef = new Map<string, string>();
      for (const p of packed.packed) {
        const same = fontByHash.get(p.item.sha256);
        if (same) {
          if (same.ref !== p.item.ref) fontRef.set(p.item.ref, same.ref);
          continue;
        }
        fontByHash.set(p.item.sha256, p.item);
        fonts.push(p);
      }
      const toFace = (face: FontFaceRef): FontFaceRef => {
        const to = packed.faces.get(faceKey(face)) ?? face;
        const other = to.kind === "asset" ? fontRef.get(to.asset) : undefined;
        return to.kind === "asset" && other ? { ...to, asset: other } : to;
      };
      // A file no longer in the media library is left out with its layers, as S-A13 does.
      const { set: _set, ...rest } = withFaces(
        withAssets(
          withoutLayers(source, (ref) => !refOf.has(ref)),
          refOf,
        ),
        toFace,
      );
      const checked = parseAnimationDocument({ ...rest, group: "mine" });
      if (!checked.ok) return { refused: `"${source.name}" could not be put in the pack: ${checked.error}` };
      const text = JSON.stringify(checked.value);
      const bytes = Buffer.byteLength(text);
      if (bytes > PACKAGE_LIMITS.maxAnimationBytes) return { refused: `The animation "${source.name}" is too large to share.` };
      documents.push({ ref: source.id, name: source.name, text, bytes });
    }
    return { documents, media: [...files.values()], fonts, refOf };
  }

  async function addContents(input: AddContentsInput, signal: AbortSignal): Promise<AddContentsResult> {
    const refused = (reason: string): AddContentsResult => {
      log.info("command pack's files not added", { reason });
      return { added: false, reason };
    };
    if (signal.aborted) return refused(IMPORT_CANCELLED);
    const first = planNames(input.documents, []);
    if ("refused" in first) return refused(first.refused);
    const additions = createAdditions(input.note);
    const undone = async (reason: string): Promise<AddContentsResult> => refused(undoneReason(reason, await additions.undo()));
    try {
      const files = await addFiles({ id: input.importId, source: input.source, opened: { media: input.media, fonts: input.fonts } }, signal, (asset) =>
        additions.file(asset),
      );
      if ("refused" in files) return await undone(files.refused);
      if (signal.aborted) return await undone(IMPORT_CANCELLED);
      const assets = new Map(files.map);
      for (const f of input.fonts) {
        const face: FontFaceRef = f.item.builtIn
          ? { kind: "built-in", id: f.item.ref as BuiltInFontId }
          : { kind: "asset", asset: f.item.ref, family: f.item.family };
        const to = files.toFace(face);
        if (to.kind === "asset") assets.set(f.item.ref, to.asset);
      }
      // Each animation into Mine under a free name and id, keeping who made it.
      const made = ({ doc }: Plan): object => {
        const { set: _set, ...rest } = withFaces(withAssets(doc, files.map), files.toFace);
        const credit = doc.credit ?? (input.madeBy ? { madeBy: input.madeBy, licence: "credit" as const } : undefined);
        return { ...rest, ...(credit ? { credit } : {}) };
      };
      const added = await addAnimations(input.documents, [], new Map(), made, additions, input.note);
      if ("refused" in added) return await undone(added.refused);
      const newFiles = additions.files.length;
      log.info("command pack's files added", { animations: added.plans.length, files: newFiles, resaved: files.resaved, scaled: files.scaled });
      return { added: true, animations: added.plans.map((p) => p.id), assets, newFiles, undo: () => additions.undo() };
    } finally {
      report(NO_PACKAGE_IMPORT, true);
    }
  }

  return {
    plan,
    export: (input) => serial(() => exportPackage(input)),
    inspect: (file) => serial(() => inspect(file)),
    document(importId, index) {
      const doc = opened(importId).opened.documents[index];
      if (!doc) throw new AnimationPackagesError("not-found", "That animation is not in this file.");
      return doc;
    },
    apply: (params) =>
      line.run(
        params.importId,
        (signal) => applyTracked(params, signal),
        async () => {
          await forget(params.importId);
          return { added: false, reason: IMPORT_CANCELLED };
        },
      ),
    async cancel(importId) {
      // Being added: it takes away what was added and forgets the file. Waiting its turn: it is answered and forgotten now.
      if (!line.cancel(importId)) await forget(importId);
    },
    collect: (ids, assets) => serial(() => collect(ids, assets)),
    // In the same line as S-A14's "Add to library": one import at a time, whichever kind of file.
    addContents: (input) =>
      line.run(
        input.importId,
        (signal) => addContents(input, signal),
        () => ({ added: false, reason: IMPORT_CANCELLED }),
        input.signal,
      ),
    importing: () => line.busy(),
    progress: () => progress,
    subscribe(listener) {
      progressListeners.add(listener);
      return () => progressListeners.delete(listener);
    },
    async stop() {
      stopping = true;
      await Promise.all([queue, line.stop()]);
      for (const id of [...staged.keys()]) await forget(id);
    },
  };
}
