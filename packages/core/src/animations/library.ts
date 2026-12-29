/**
 * The animation library (mock-up S-A01, roadmap 7.4): the streamer's own animation documents
 * ("Mine"), and what every animation, built-in or own, is used by.
 *
 * Each document of the streamer's own is one file, `<id>.json`, in the library folder, written
 * atomically, and checked with the protocol's animation schema on the way in and on every read.
 * Not a settings area: settings areas travel whole to every window on each change, and a document
 * may be up to 512 KB, so a few of them would pass the IPC message limit. A damaged file is renamed
 * `<id>.json.unreadable` at start-up, so it is kept but not read again. A file that can't be read
 * just now (locked by another program), or that a newer ShowSteward saved, is left exactly where it
 * is and held: its id stays taken, nothing is written over it, and a locked one is tried again.
 *
 * Built-in animations stay in the protocol's catalogue; their documents are built by the player
 * package, which the Core does not load. So copying a built-in takes its document from the window
 * (`source`), which must carry the built-in's id; the copy is then an ordinary document of the
 * streamer's own.
 *
 * Each is in one folder, kept in its file: Base, or a theme (decision 92).
 *
 * "Used by" comes from the rule store: every rule that plays it now, an alert as the theme on stream has it (`plays`),
 * then the alerts another theme has picked it for.
 * Alerts are named as the Alerts screen names them ("Follow alert"), commands as "!hype". Then each
 * profile not in use that plays it (`addProfileUses`, from ../profiles), by its name: such an
 * animation can't be deleted (theme-alerts refuses), as the media library keeps its files.
 *
 * Asset files (pictures, video, sound) live in the media library (roadmap 7.2); a document names
 * them by id and is stored as it is. `assetUses` tells the media library which files the streamer's
 * own documents use, so one in use is not removed.
 */
import path from "node:path";
import {
  ANIMATION_LIBRARY_LIMITS,
  ANIMATION_MAX_BYTES,
  animationFilesAndFonts,
  animationFolderSchema,
  animationKindOf,
  animationSounds,
  animationVideos,
  animationWords,
  BASE_FOLDER,
  isBuiltInOverlayTheme,
  BUILT_IN_ANIMATIONS,
  BUILT_IN_SOUNDS,
  builtInAnimation,
  builtInSound,
  layerDocumentOf,
  parseAnimationDocument,
  themeSlotOf,
  type ActionNode,
  type AnimationDocument,
  type AnimationEntry,
  type AnimationFolder,
  type AnimationsList,
  type AnimationLibraryUse,
} from "@showsteward/protocol";
import type { AssetUseOf } from "../assets/index.js";
import type { RuleStore } from "../engine/index.js";
import { ANIMATION_ACTION_NAME } from "../overlay/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { READ_RETRY_MS, retryWait, type SettingsFileSystem } from "../settings/index.js";

export type AnimationLibraryErrorCode = "invalid" | "not-found" | "built-in" | "full" | "changed" | "unreadable" | "write-failed";

/** Every message is plain words a streamer can read. */
export class AnimationLibraryError extends Error {
  readonly code: AnimationLibraryErrorCode;
  constructor(code: AnimationLibraryErrorCode, message: string) {
    super(message);
    this.name = "AnimationLibraryError";
    this.code = code;
  }
}

/** One animation a profile not in use plays (profiles.animationUses). */
export interface ProfileAnimationUse {
  animation: string;
  /** The profile's id and name. */
  id: string;
  name: string;
}

export interface AnimationLibraryDeps {
  /** The folder that holds the streamer's own animations. Created when missing. */
  dir: string;
  fs: SettingsFileSystem;
  rules: Pick<RuleStore, "list">;
  /** Decision 92: what a step naming no animation plays now for this rule. Default: nothing. */
  plays?: (rule: string, params: Record<string, unknown>) => string | null;
  /** The alerts themes other than the one on stream have picked an animation for: "Raid in Cosy". */
  picks?: () => readonly { readonly animation: string; readonly name: string }[];
  /** Whether the profile in use has this theme. An animation in the folder of one it hasn't is shown in Base. Default: the built-in ones. */
  isTheme?: (id: string) => boolean;
  clock: Clock;
  logger: Logger;
  /** When a file that could not be read is tried again. Default: setTimeout, unref'd. */
  schedule?: Schedule;
}

export interface AnimationLibrary {
  /** Reads the folder. Call once before anything else. */
  open(): Promise<void>;
  /** S-A01: built-ins, then the streamer's own (newest change first), each with what uses it. */
  list(): AnimationsList;
  /** One of the streamer's own documents. */
  get(id: string): AnimationDocument;
  /** The same with when it was last changed, which a save made from it gives back; null when it is not there. */
  openedAt(id: string): { document: AnimationDocument; updatedAt: number } | null;
  /**
   * Adds or replaces one of the streamer's own documents by its id. `madeFrom` is the `updatedAt` of
   * the version the document was made from: refused ("changed") when the animation has changed since,
   * so an editor and an AI assistant never save over each other.
   */
  save(document: unknown, madeFrom?: number, folder?: AnimationFolder): Promise<AnimationEntry>;
  /** Copies an animation into Mine under a new id and name. A built-in needs its document as `source`. */
  duplicate(id: string, source?: unknown, folder?: AnimationFolder): Promise<AnimationEntry>;
  /** To another folder. It isn't a change of the animation: whoever has it open can go on. */
  move(id: string, folder: AnimationFolder): Promise<AnimationEntry>;
  /** The streamer's own in this folder, by id. */
  inFolder(folder: AnimationFolder): string[];
  /** S-A01 "Rename": a new name for one of the streamer's own. */
  rename(id: string, name: string): Promise<AnimationEntry>;
  /**
   * Adds new documents of the streamer's own in one go (a set's animations, S-A15 and "Copy to
   * Mine"): all or none. Refused when an id is taken or there is not room for all of them.
   */
  addAll(drafts: readonly { document: unknown; basedOn: string | null; folder?: AnimationFolder }[]): Promise<AnimationEntry[]>;
  /** Whether an id is taken, by a built-in, one of the streamer's own, or a file that can't be read yet. */
  has(id: string): boolean;
  /** Whether this one's file is there but can't be read yet, or is from a newer ShowSteward. */
  isHeld(id: string): boolean;
  /** One that is still kept as it was made of layers, up to 0.1.0-beta.7: those layers. Null for any other. */
  layersOf(id: string): unknown;
  /** Whether the folder has been read, so that an animation missing from it is really missing. */
  isRead(): boolean;
  /** What Diagnostics says about files that could not be read. */
  problems(): string[];
  /** Removes the file only; animations.remove (../theme-alerts) first moves everything that plays it. */
  remove(id: string): Promise<void>;
  /** S-A03 "Used in": every asset a document of the streamer's own names, once per document (a usage source for the media library). */
  assetUses(): AssetUseOf[];
  /** Where the animations the profiles not in use play come from (the profiles are made after the library). */
  addProfileUses(source: () => readonly ProfileAnimationUse[]): void;
  /** The names of the profiles not in use that play this animation; one they play can't be deleted (lesson 25). */
  profilesUsing(id: string): string[];
  /**
   * Called after every change to the streamer's own documents (saved, copied, renamed, added,
   * removed), whoever asked for it: a window, an AI assistant or an import. Gives back the way to stop.
   */
  subscribe(listener: () => void): () => void;
  /** Waits for every write this module started. */
  stop(): Promise<void>;
}

/** What the library calls an animation's sound: ShowSteward's own by its name; null for one with nothing to hear. */
export function soundOf(doc: AnimationDocument): string | null {
  const [sound] = animationSounds(doc);
  if (sound) return BUILT_IN_SOUNDS.find((s) => s.asset === sound.asset)?.name ?? "Your own sound";
  return animationVideos(doc).some((video) => video.volume > 0) ? "In the video" : null;
}

const FILE_FORMAT = "showsteward-library-animation";
/**
 * What is written. 1 held an animation made of layers, up to 0.1.0-beta.7, and is still read. A version that doesn't know the
 * number leaves the file as it is; with the old number it took one of HTML for damaged and put it aside.
 */
const FILE_VERSION = 2;
const EXT = ".json";
const UNREADABLE = ".unreadable";

interface Stored {
  document: AnimationDocument;
  createdAt: number;
  updatedAt: number;
  basedOn: string | null;
  folder: AnimationFolder;
  /** As it was made of layers, while its file still is: what an import from V1 noted of it (settings-import). */
  layers?: unknown;
}

const MESSAGE_START = /^This animation cannot be used\. /;

/** The schema's own sentence, without the generic start when there is a more useful one. */
/**
 * Who made one of the streamer's own, when it came from someone else ("shared by Rookwood"), or
 * null. A copy of a built-in made before copies dropped the built-in's credit still says
 * "ShowSteward": that copy is the streamer's own.
 */
function sharedBy(stored: Stored): string | null {
  const madeBy = stored.document.credit?.madeBy ?? null;
  if (madeBy === BUILT_IN_CREDIT && stored.basedOn !== null && builtInAnimation(stored.basedOn)) return null;
  return madeBy;
}

/** The credit every built-in document carries (packages/player animation-packs/kit.ts). */
const BUILT_IN_CREDIT = "ShowSteward";

function invalid(raw: unknown): AnimationDocument {
  const bytes = Buffer.byteLength(JSON.stringify(raw ?? null));
  if (bytes > ANIMATION_MAX_BYTES)
    throw new AnimationLibraryError("invalid", `This animation is too large (${Math.ceil(bytes / 1024)} KB); the most is ${ANIMATION_MAX_BYTES / 1024} KB.`);
  const parsed = parseAnimationDocument(raw);
  if (!parsed.ok) throw new AnimationLibraryError("invalid", parsed.error.replace(MESSAGE_START, "This animation cannot be saved. "));
  return parsed.value;
}

/** Every animation id a rule's actions play. */
function animationsIn(node: ActionNode, plays: (params: Record<string, unknown>) => string | null, out = new Set<string>()): Set<string> {
  switch (node.type) {
    case "action": {
      const id = node.action === ANIMATION_ACTION_NAME ? plays(node.params) : null;
      if (id !== null) out.add(id);
      break;
    }
    case "sequence":
      node.steps.forEach((step) => animationsIn(step, plays, out));
      break;
    case "parallel":
      node.branches.forEach((branch) => animationsIn(branch, plays, out));
      break;
    case "random":
      node.choices.forEach((choice) => animationsIn(choice.action, plays, out));
      break;
    case "first":
      node.cases.forEach((c) => animationsIn(c.action, plays, out));
      if (node.otherwise) animationsIn(node.otherwise, plays, out);
      break;
    default:
      break;
  }
  return out;
}

/** "Marquee · Follow" -> "marquee-follow". */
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

export function createAnimationLibrary(deps: AnimationLibraryDeps): AnimationLibrary {
  const { fs, dir } = deps;
  const log = deps.logger.child("animations");
  const mine = new Map<string, Stored>();
  let writing: Promise<unknown> = Promise.resolve();
  const now = (): number => deps.clock.now().getTime();
  const fileOf = (id: string): string => path.join(dir, `${id}${EXT}`);
  const listeners = new Set<() => void>();
  const schedule = deps.schedule ?? systemSchedule;
  /** Files left where they are: "locked" is tried again, "newer" is from a newer ShowSteward. */
  const held = new Map<string, "locked" | "newer">();
  /** How many files this run could make nothing of, and put aside. */
  let aside = 0;
  let folderRead = false;
  let failures = 0;
  let cancelRetry: (() => void) | null = null;
  const profileSources: (() => readonly ProfileAnimationUse[])[] = [];
  /** Tells every listener the documents changed; one that fails does not stop the others. */
  function notify(): void {
    for (const listener of listeners) {
      try {
        listener();
      } catch (err) {
        log.warn("An animation change listener failed", { error: err });
      }
    }
  }

  /** Runs file changes one at a time, in the order asked. */
  function serial<T>(run: () => Promise<T>): Promise<T> {
    const next = writing.then(run, run);
    writing = next.catch(() => undefined);
    return next;
  }

  const anyLocked = (): boolean => !folderRead || [...held.values()].includes("locked");

  function retryLater(): void {
    cancelRetry?.();
    cancelRetry = null;
    if (!anyLocked()) {
      failures = 0;
      return;
    }
    cancelRetry = schedule(
      () => {
        cancelRetry = null;
        void serial(lookAgain);
      },
      retryWait(READ_RETRY_MS, failures++),
    );
  }

  /** Reads what could not be read before, and tells everyone when there is more. */
  async function lookAgain(): Promise<void> {
    const before = mine.size;
    if (!folderRead) await readFolder();
    else for (const [id, why] of [...held]) if (why === "locked") await readFile(`${id}${EXT}`);
    retryLater();
    if (mine.size === before) return;
    log.info("animation files could be read again", { animations: mine.size - before });
    notify();
  }

  async function readFolder(): Promise<void> {
    let names: string[];
    try {
      names = await fs.list(dir);
    } catch (err) {
      log.error("The animations folder could not be read; trying again later", { error: err });
      return;
    }
    folderRead = true;
    for (const name of names) {
      if (name.endsWith(".tmp")) await fs.remove(path.join(dir, name)).catch(() => undefined);
      else if (name.endsWith(EXT)) await readFile(name);
    }
  }

  async function readFile(name: string): Promise<void> {
    const file = path.join(dir, name);
    const id = name.slice(0, -EXT.length);
    let text: string | null;
    try {
      text = await fs.readText(file);
    } catch (err) {
      log.error("An animation file could not be read; it is left as it is and tried again", { file: name, error: err });
      held.set(id, "locked");
      return;
    }
    held.delete(id);
    if (text === null) return;
    const stored = read(text);
    if (stored === "newer") {
      log.warn("An animation file is from a newer ShowSteward; it is left as it is", { file: name });
      held.set(id, "newer");
      return;
    }
    if (stored && stored.document.id === id && !builtInAnimation(id)) {
      mine.set(id, stored);
      return;
    }
    log.warn("An animation file is damaged; it is kept aside", { file: name });
    try {
      await fs.rename(file, `${file}${UNREADABLE}`);
      aside++;
    } catch (err) {
      log.error("A damaged animation file could not be moved aside, so it is left as it is", { file: name, error: err });
      held.set(id, "locked");
    }
  }

  const heldError = (id: string): AnimationLibraryError =>
    new AnimationLibraryError(
      "unreadable",
      held.get(id) === "newer"
        ? "That animation was saved by a newer ShowSteward. Update ShowSteward to use it."
        : "ShowSteward couldn't read that animation's file yet, so it is left as it is. It keeps trying: try again in a moment.",
    );

  /** Nothing is written over a file that could not be read. */
  async function mustBeFree(id: string): Promise<void> {
    if (folderRead && !held.has(id)) return;
    if (held.get(id) !== "newer") await lookAgain();
    if (!folderRead)
      throw new AnimationLibraryError("unreadable", "ShowSteward couldn't read your animations folder yet, so nothing was saved. Try again in a moment.");
    if (held.has(id)) throw heldError(id);
    // It was asked for without knowing what is there.
    if (mine.has(id))
      throw new AnimationLibraryError("unreadable", "ShowSteward has only just read that animation's file, so nothing was saved over it. Try again.");
  }

  async function write(stored: Stored): Promise<void> {
    await mustBeFree(stored.document.id);
    const text = `${JSON.stringify({ format: FILE_FORMAT, version: FILE_VERSION, createdAt: stored.createdAt, updatedAt: stored.updatedAt, basedOn: stored.basedOn, folder: stored.folder, document: stored.document }, null, 2)}\n`;
    try {
      await fs.ensureDir(dir);
      await fs.writeAtomic(fileOf(stored.document.id), text);
    } catch (err) {
      log.error("An animation could not be saved", { id: stored.document.id, error: err });
      throw new AnimationLibraryError("write-failed", "ShowSteward could not save this animation to disk. Check there is free space, then try again.");
    }
  }

  function read(text: string): Stored | "newer" | null {
    try {
      const raw = JSON.parse(text) as Record<string, unknown>;
      if (raw.format === FILE_FORMAT && typeof raw.version === "number" && raw.version > FILE_VERSION) return "newer";
      if (raw.format !== FILE_FORMAT || (raw.version !== FILE_VERSION && raw.version !== 1)) return null;
      const parsed = parseAnimationDocument(raw.document);
      if (!parsed.ok) return null;
      const layers = layerDocumentOf(raw.document);
      const time = (v: unknown): number => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0);
      const basedOn = typeof raw.basedOn === "string" && raw.basedOn ? raw.basedOn : null;
      return {
        document: { ...parsed.value, group: "mine" },
        createdAt: time(raw.createdAt),
        updatedAt: time(raw.updatedAt),
        basedOn,
        folder: animationFolderSchema.safeParse(raw.folder).data ?? BASE_FOLDER,
        ...(layers === null ? {} : { layers: { ...layers, group: "mine" } }),
      };
    } catch {
      return null;
    }
  }

  /** What the profiles not in use play, once per profile and animation. */
  function profileUses(): ProfileAnimationUse[] {
    const seen = new Set<string>();
    const out: ProfileAnimationUse[] = [];
    for (const source of profileSources) {
      for (const use of source()) {
        const key = JSON.stringify([use.animation, use.id]);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(use);
      }
    }
    return out;
  }

  function usage(): Map<string, AnimationLibraryUse[]> {
    const uses = new Map<string, AnimationLibraryUse[]>();
    const add = (id: string, use: AnimationLibraryUse): void => {
      const list = uses.get(id) ?? [];
      if (list.length < ANIMATION_LIBRARY_LIMITS.maxUsedBy) list.push(use);
      uses.set(id, list);
    };
    for (const rule of deps.rules.list()) {
      const plays = (params: Record<string, unknown>): string | null =>
        typeof params.animation !== "string" ? null : themeSlotOf(params.animation) === null ? params.animation : (deps.plays?.(rule.id, params) ?? null);
      for (const id of animationsIn(rule.actions, plays)) add(id, { kind: rule.kind, name: rule.name.slice(0, 120) });
    }
    for (const { animation, name } of deps.picks?.() ?? []) add(animation, { kind: "alert", name: name.slice(0, 120) });
    for (const use of profileUses()) add(use.animation, { kind: "profile", name: use.name.slice(0, 120) });
    return uses;
  }

  const folderNow = (folder: AnimationFolder): AnimationFolder =>
    folder === BASE_FOLDER || isBuiltInOverlayTheme(folder) || deps.isTheme?.(folder) ? folder : BASE_FOLDER;

  function entryOf(stored: Stored, uses: Map<string, AnimationLibraryUse[]>): AnimationEntry {
    const doc = stored.document;
    return {
      id: doc.id,
      name: doc.name,
      group: "mine",
      set: doc.set ?? null,
      forAlert: null,
      durationMs: doc.durationMs,
      footprint: doc.footprint ?? "part",
      variables: animationWords(doc).variables.slice(0, 64),
      sound: soundOf(doc),
      builtIn: false,
      folder: folderNow(stored.folder),
      kind: animationKindOf(doc),
      usedBy: uses.get(doc.id) ?? [],
      basedOn: stored.basedOn,
      madeBy: sharedBy(stored),
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
    };
  }

  function own(id: string): Stored {
    const stored = mine.get(id);
    if (!stored && held.has(id)) throw heldError(id);
    if (!stored) throw new AnimationLibraryError("not-found", "That animation is not in your library any more.");
    return stored;
  }

  /** A free id and name for a copy: "marquee-follow-mine", "Marquee · Follow (mine)"; " 2", " 3" when taken. */
  function freeCopy(source: AnimationDocument, fromBuiltIn: boolean): { id: string; name: string } {
    const suffix = fromBuiltIn ? "mine" : "copy";
    const names = new Set([...mine.values()].map((s) => s.document.name));
    const taken = (id: string): boolean => mine.has(id) || held.has(id) || builtInAnimation(id) !== undefined;
    const base = `${slug(source.name)}-${suffix}`;
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}-${n}`;
      const words = n === 1 ? ` (${suffix})` : ` (${suffix} ${n})`;
      const name = `${source.name.slice(0, 80 - words.length)}${words}`;
      if (!taken(id) && !names.has(name)) return { id, name };
    }
  }

  /** When a change is stamped: never the same as, or before, the version it replaces, whatever the clock does. */
  const stamp = (before: Stored | undefined): number => Math.max(now(), (before?.updatedAt ?? -1) + 1);

  function roomForOneMore(): void {
    if (mine.size >= ANIMATION_LIBRARY_LIMITS.maxMine) {
      throw new AnimationLibraryError(
        "full",
        `Your library is full: it holds at most ${ANIMATION_LIBRARY_LIMITS.maxMine} animations of your own. Remove one you no longer use first.`,
      );
    }
  }

  return {
    async open() {
      await fs.ensureDir(dir).catch((err: unknown) => log.error("The animations folder could not be made", { error: err }));
      await serial(readFolder);
      retryLater();
    },

    list() {
      const uses = usage();
      const builtIns: AnimationEntry[] = BUILT_IN_ANIMATIONS.map((a) => ({
        id: a.id,
        name: a.name,
        group: a.group,
        set: a.set,
        forAlert: a.forAlert,
        durationMs: a.durationMs,
        footprint: a.footprint,
        variables: [...a.variables],
        sound: a.sound ? (builtInSound(a.sound)?.name ?? null) : null,
        builtIn: true,
        folder: a.set ?? BASE_FOLDER,
        kind: "html",
        usedBy: uses.get(a.id) ?? [],
        basedOn: null,
        madeBy: null,
        createdAt: null,
        updatedAt: null,
      }));
      const own = [...mine.values()].sort((a, b) => b.updatedAt - a.updatedAt).map((s) => entryOf(s, uses));
      return {
        animations: [...builtIns, ...own],
        limits: { maxMine: ANIMATION_LIBRARY_LIMITS.maxMine },
      };
    },

    get(id) {
      return own(id).document;
    },

    openedAt(id) {
      const stored = mine.get(id);
      return stored ? { document: stored.document, updatedAt: stored.updatedAt } : null;
    },

    async save(raw, madeFrom, folder = BASE_FOLDER) {
      const doc = invalid(raw);
      if (builtInAnimation(doc.id))
        throw new AnimationLibraryError("built-in", "That is a built-in animation, which cannot be changed. Duplicate it to make a copy of your own.");
      // What is there now is read in the queue, after any change asked for before this one.
      return serial(async () => {
        const before = mine.get(doc.id);
        if (madeFrom !== undefined && !before) throw new AnimationLibraryError("not-found", "That animation is not in your library any more.");
        if (madeFrom !== undefined && before?.updatedAt !== madeFrom)
          throw new AnimationLibraryError("changed", "This animation was changed somewhere else since it was opened, so it was not saved over.");
        if (!before) roomForOneMore();
        const at = stamp(before);
        const kept = { createdAt: before?.createdAt ?? at, basedOn: before?.basedOn ?? null, folder: before?.folder ?? folder };
        const stored: Stored = { document: { ...doc, group: "mine" }, updatedAt: at, ...kept };
        await write(stored);
        mine.set(doc.id, stored);
        notify();
        return entryOf(stored, usage());
      });
    },

    async duplicate(id, source, folder) {
      const fromBuiltIn = builtInAnimation(id) !== undefined;
      if (fromBuiltIn && source === undefined) throw new AnimationLibraryError("invalid", "A built-in animation can only be copied with its document.");
      const given = fromBuiltIn ? invalid(source) : null;
      if (given && given.id !== id) throw new AnimationLibraryError("invalid", "The document sent is not the animation asked for.");
      return serial(async () => {
        const from = given ?? own(id).document;
        roomForOneMore();
        const { id: newId, name } = freeCopy(from, fromBuiltIn);
        const at = now();
        // A copy is the streamer's own: it keeps no set, and a built-in's credit stays with the built-in.
        const { set: _set, credit, ...rest } = from;
        const stored: Stored = {
          document: { ...rest, ...(credit && !fromBuiltIn ? { credit } : {}), id: newId, name, group: "mine" },
          createdAt: at,
          updatedAt: at,
          basedOn: id,
          folder: folder ?? (fromBuiltIn ? (builtInAnimation(id)?.set ?? BASE_FOLDER) : own(id).folder),
        };
        await write(stored);
        mine.set(newId, stored);
        notify();
        return entryOf(stored, usage());
      });
    },

    async move(id, folder) {
      return serial(async () => {
        const stored: Stored = { ...own(id), folder };
        await write(stored);
        mine.set(id, stored);
        notify();
        return entryOf(stored, usage());
      });
    },

    inFolder: (folder) => [...mine.values()].filter((s) => s.folder === folder).map((s) => s.document.id),

    async rename(id, name) {
      const clean = name.replace(/\s+/g, " ").trim().slice(0, 80);
      if (!clean) throw new AnimationLibraryError("invalid", "Give the animation a name.");
      return serial(async () => {
        const before = own(id);
        const stored: Stored = { ...before, document: { ...before.document, name: clean }, updatedAt: stamp(before) };
        await write(stored);
        mine.set(id, stored);
        notify();
        return entryOf(stored, usage());
      });
    },

    async addAll(drafts) {
      const docs = drafts.map((d) => ({ document: invalid(d.document), basedOn: d.basedOn, folder: d.folder ?? BASE_FOLDER }));
      return serial(async () => {
        const ids = new Set<string>();
        for (const { document } of docs) {
          if (builtInAnimation(document.id) || mine.has(document.id) || held.has(document.id) || ids.has(document.id))
            throw new AnimationLibraryError("invalid", `There is already an animation called "${document.id}".`);
          ids.add(document.id);
        }
        if (mine.size + docs.length > ANIMATION_LIBRARY_LIMITS.maxMine) {
          throw new AnimationLibraryError(
            "full",
            `There is not room for ${docs.length} more animations: your library holds at most ${ANIMATION_LIBRARY_LIMITS.maxMine} of your own, and has ${mine.size}. Remove some you no longer use first.`,
          );
        }
        const at = now();
        const stored: Stored[] = docs.map(({ document, ...kept }) => ({ document: { ...document, group: "mine" }, createdAt: at, updatedAt: at, ...kept }));
        const written: Stored[] = [];
        try {
          for (const s of stored) {
            await write(s);
            written.push(s);
          }
        } catch (err) {
          // All or none: take back the files already written.
          for (const s of written) await fs.remove(fileOf(s.document.id)).catch(() => undefined);
          throw err;
        }
        for (const s of stored) mine.set(s.document.id, s);
        notify();
        const uses = usage();
        return stored.map((s) => entryOf(s, uses));
      });
    },

    has(id) {
      return mine.has(id) || held.has(id) || builtInAnimation(id) !== undefined;
    },

    isHeld: (id) => held.has(id),
    layersOf: (id) => mine.get(id)?.layers ?? null,
    isRead: () => folderRead,

    problems() {
      if (!folderRead) return ["your animations folder could not be read, so none of your own animations can play or be changed; ShowSteward keeps trying"];
      const count = (why: "locked" | "newer"): number => [...held.values()].filter((w) => w === why).length;
      const some = (n: number): string => (n === 1 ? "1 of your animations" : `${n} of your animations`);
      const notes: string[] = [];
      if (count("locked") > 0) notes.push(`${some(count("locked"))} could not be read, so the file is left as it is and can't play; ShowSteward keeps trying`);
      if (count("newer") > 0) notes.push(`${some(count("newer"))} came from a newer ShowSteward and can't be used until you update`);
      if (aside > 0)
        notes.push(
          `ShowSteward could make nothing of ${some(aside)}, so ${aside === 1 ? "it isn't" : "they aren't"} in the list. ${aside === 1 ? "The file is" : "The files are"} kept in the animations folder, and in your backups`,
        );
      return notes;
    },

    async remove(id) {
      return serial(async () => {
        own(id);
        try {
          await fs.remove(fileOf(id));
        } catch (err) {
          log.error("An animation could not be removed", { id, error: err });
          throw new AnimationLibraryError("write-failed", "ShowSteward could not remove this animation from disk. Try again.");
        }
        mine.delete(id);
        notify();
      });
    },

    assetUses() {
      const uses: AssetUseOf[] = [];
      for (const { document } of mine.values()) {
        for (const asset of animationFilesAndFonts(document)) uses.push({ asset, where: "animation", id: document.id, name: document.name });
      }
      return uses;
    },

    addProfileUses(source) {
      profileSources.push(source);
    },

    profilesUsing(id) {
      return [
        ...new Set(
          profileUses()
            .filter((u) => u.animation === id)
            .map((u) => u.name),
        ),
      ];
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async stop() {
      cancelRetry?.();
      cancelRetry = null;
      await writing;
    },
  };
}
