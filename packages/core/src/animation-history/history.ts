/**
 * What an animation's HTML editor keeps between visits (S-O87): the draft, `<id>.draft.json`, and the last twenty versions,
 * `<id>.json`, in a folder beside the library's.
 *
 * The versions are of the library's own changes, whoever made them: this window, another, an assistant, or a file that
 * replaced it. Each time an animation in the library is another than it was, the one before is put aside here. A new name or
 * another folder is no new version. When an animation goes, so does what is kept of it.
 *
 * The files a draft or an earlier version has count as in use in the media library (`assetUses`), so what can be put back can
 * still be played. Which those are is kept in memory, and is read in the background once the library is open.
 *
 * Nothing here is needed for a stream. A file that is there and can't be read for now (another program has it) is never taken for
 * an empty one: nothing is written over it, whoever asked is told, and what it uses isn't known, so none of the media library's
 * files go. One whose text is damaged is as if it weren't there. A version that can't be written is said in the log.
 */
import path from "node:path";
import {
  ANIMATION_HISTORY_LIMITS,
  animationDraftSchema,
  animationFilesAndFonts,
  parseAnimationDocument,
  type AnimationDocument,
  type AnimationDraft,
  type AnimationHistory,
} from "@showsteward/protocol";
import type { AnimationLibrary } from "../animations/index.js";
import type { AssetUseOf } from "../assets/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { Logger } from "../ports/index.js";
import type { SettingsFileSystem } from "../settings/index.js";

export interface AnimationHistoryDeps {
  dir: string;
  fs: SettingsFileSystem;
  library: Pick<AnimationLibrary, "list" | "openedAt" | "subscribe" | "isRead" | "isHeld">;
  logger: Logger;
}

export interface AnimationHistoryStore {
  /** Call once the library is open. Gives back the way to stop, which waits for what is being written. */
  start(): () => Promise<void>;
  get(id: string): Promise<AnimationHistory>;
  keepDraft(id: string, draft: AnimationDraft | null): Promise<void>;
  version(id: string, number: number): Promise<AnimationDocument>;
  /** What the media library's files are in use by here. Throws until it has all been read, so that no file goes meanwhile. */
  assetUses(): AssetUseOf[];
}

interface Version {
  readonly number: number;
  readonly at: number;
  readonly document: unknown;
}
interface Known {
  readonly updatedAt: number;
  readonly document: AnimationDocument;
}

/** The files its draft has, and those its earlier versions have. */
interface Files {
  readonly draft: readonly string[];
  readonly versions: readonly string[];
}
const NO_FILES: Files = { draft: [], versions: [] };

/** A draft's, as it is typed and as it last was without mistakes. */
const draftFiles = ({ html, css, document }: AnimationDraft): string[] => [
  ...animationFilesAndFonts(document),
  ...(document.kind === "html" ? animationFilesAndFonts({ ...document, html, css }) : []),
];
const versionFiles = (versions: readonly Version[]): string[] =>
  versions.flatMap(({ document }) => {
    const parsed = parseAnimationDocument(document);
    return parsed.ok ? animationFilesAndFonts(parsed.value) : [];
  });

/** What makes two versions different: everything but what it is called and where it is kept. */
const content = (document: AnimationDocument): string => JSON.stringify({ ...document, name: "", folder: null });

export function createAnimationHistory(deps: AnimationHistoryDeps): AnimationHistoryStore {
  const { dir, fs, library } = deps;
  const log = deps.logger.child("animation-history");
  const versionsFile = (id: string): string => path.join(dir, `${id}.json`);
  const draftFile = (id: string): string => path.join(dir, `${id}.draft.json`);
  let known = new Map<string, Known>();
  let writing: Promise<unknown> = Promise.resolve();
  const files = new Map<string, Files>();
  /** Whose draft and versions haven't been read yet, so what they use isn't known. */
  const unread = new Set<string>();
  let started = false;
  const keepFiles = (id: string, change: Partial<Files>): void => void files.set(id, { ...(files.get(id) ?? NO_FILES), ...change });

  /** One at a time, so a version is never lost between a read and a write. */
  function serial<T>(run: () => Promise<T>): Promise<T> {
    const next = writing.then(run, run);
    writing = next.catch(() => undefined);
    return next;
  }

  /** Null when there is none, or its text is damaged. Throws when it can't be read. */
  async function readJson(file: string): Promise<unknown> {
    let text: string | null;
    try {
      text = await fs.readText(file);
    } catch (err) {
      log.warn("What was kept of an animation could not be read", { file: path.basename(file), error: err });
      throw new IpcMethodError("internal", "ShowSteward couldn't read what it keeps of this animation. Another program may have the file open. Try again.");
    }
    try {
      return text === null ? null : (JSON.parse(text) as unknown);
    } catch (err) {
      log.warn("What was kept of an animation is damaged", { file: path.basename(file), error: err });
      return null;
    }
  }

  async function readVersions(id: string): Promise<Version[]> {
    const raw = await readJson(versionsFile(id));
    const list = raw !== null && typeof raw === "object" && "versions" in raw && Array.isArray(raw.versions) ? (raw.versions as unknown[]) : [];
    return list.filter(
      (v): v is Version =>
        typeof v === "object" && v !== null && "number" in v && Number.isInteger(v.number) && "at" in v && Number.isInteger(v.at) && "document" in v,
    );
  }

  async function readDraft(id: string): Promise<AnimationDraft | null> {
    const draft = animationDraftSchema.safeParse(await readJson(draftFile(id)));
    return draft.success ? draft.data : null;
  }

  const look = (): Map<string, Known> =>
    new Map(
      library
        .list()
        .animations.filter((a) => !a.builtIn)
        .flatMap((a) => {
          const opened = library.openedAt(a.id);
          return opened ? [[a.id, opened] as const] : [];
        }),
    );

  /** What the draft and versions of those not read yet use. One that can't be read stays, for the next time it is asked. */
  function readFiles(): void {
    void serial(async () => {
      for (const id of [...unread]) {
        try {
          const draft = await readDraft(id);
          const versions = await readVersions(id);
          if (unread.delete(id)) keepFiles(id, { draft: draft ? draftFiles(draft) : [], versions: versionFiles(versions) });
        } catch {
          // Said in the log by readJson.
        }
      }
    });
  }

  async function putAside(id: string, was: Known): Promise<void> {
    const versions = await readVersions(id);
    const number = Math.max(0, ...versions.map((v) => v.number)) + 1;
    const next = [{ number, at: was.updatedAt, document: was.document }, ...versions].slice(0, ANIMATION_HISTORY_LIMITS.versions);
    await fs.ensureDir(dir);
    await fs.writeAtomic(versionsFile(id), `${JSON.stringify({ versions: next })}\n`);
    keepFiles(id, { versions: versionFiles(next) });
  }

  /** Only its name or its folder is another, so a draft made from it is still made from the newest. */
  async function followed(id: string, was: number, now: number): Promise<void> {
    const draft = await readDraft(id);
    if (draft?.madeFrom === was) await fs.writeAtomic(draftFile(id), `${JSON.stringify({ ...draft, madeFrom: now })}\n`);
  }

  function changed(): void {
    const before = known;
    known = look();
    // Also one whose own file couldn't be read when the library was opened.
    const appeared = [...known.keys()].filter((id) => !before.has(id));
    for (const id of appeared) unread.add(id);
    if (appeared.length > 0) readFiles();
    for (const [id, was] of before) {
      const now = known.get(id);
      // A file that can't be read for now isn't one that was deleted.
      if (!now && (!library.isRead() || library.isHeld(id))) {
        known.set(id, was);
        continue;
      }
      if (now?.updatedAt === was.updatedAt) continue;
      const same = now !== undefined && content(now.document) === content(was.document);
      void serial(async () => {
        if (same) await followed(id, was.updatedAt, now.updatedAt);
        else if (now) await putAside(id, was);
        else {
          files.delete(id);
          unread.delete(id);
          await Promise.all([fs.remove(versionsFile(id)), fs.remove(draftFile(id))]);
        }
      }).catch((err: unknown) => log.error("An earlier version of an animation could not be kept", { id, error: err }));
    }
  }

  return {
    start() {
      known = look();
      const stop = library.subscribe(changed);
      for (const id of known.keys()) unread.add(id);
      started = true;
      readFiles();
      return async () => {
        stop();
        await writing;
      };
    },

    get: (id) =>
      serial(async () => {
        const draft = await readDraft(id);
        const versions = await readVersions(id);
        return { draft, versions: versions.map(({ number, at }) => ({ number, at })) };
      }),

    keepDraft: (id, draft) =>
      serial(async () => {
        if (!library.openedAt(id)) {
          if (draft) throw new IpcMethodError("bad_request", "This animation has been deleted, so what you typed can't be kept.");
          return;
        }
        try {
          if (!draft) {
            await fs.remove(draftFile(id));
            return keepFiles(id, { draft: [] });
          }
          // Before it is written: a file it has must not go meanwhile.
          keepFiles(id, { draft: draftFiles(draft) });
          await fs.ensureDir(dir);
          await fs.writeAtomic(draftFile(id), `${JSON.stringify(draft)}\n`);
        } catch (err) {
          log.error("A draft of an animation could not be kept", { id, error: err });
          throw new IpcMethodError("internal", "ShowSteward couldn't keep your draft. Check there is free space on the disk.");
        }
      }),

    version: (id, number) =>
      serial(async () => {
        const found = (await readVersions(id)).find((v) => v.number === number);
        const parsed = found && parseAnimationDocument(found.document);
        if (!parsed?.ok) throw new IpcMethodError("bad_request", "That version isn't there any more.");
        return parsed.value;
      }),

    assetUses() {
      if (!started || unread.size > 0) {
        if (started) readFiles();
        throw new Error("the earlier versions of animations are still being read");
      }
      return [...files].flatMap(([id, { draft, versions }]) => {
        const name = library.openedAt(id)?.document.name;
        if (name === undefined) return [];
        const use = (asset: string, what: string): AssetUseOf => ({ asset, where: "animation", id, name: `${what} ${name}` });
        return [...[...new Set(draft)].map((a) => use(a, "unsaved changes to")), ...[...new Set(versions)].map((a) => use(a, "an earlier version of"))];
      });
    },
  };
}
