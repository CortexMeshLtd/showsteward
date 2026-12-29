/**
 * The animations in a theme's folder, and what its alerts were given, as they go with the theme (decision 92): in a copy of
 * it, in a theme file or page, in a game's file, and when it is deleted.
 *
 * In a file they are one or more animation files (../animation-packages), so they are written, checked and re-saved exactly
 * as a shared animation is. A file's picks count its animations from 1, through all of its parts.
 */
import {
  builtInAnimation,
  PACKAGE_FORMAT,
  PACKAGE_LIMITS,
  THEME_FILE_ANIMATIONS,
  themePickOf,
  type PackageManifest,
  type ThemeFilePick,
  type ThemePicks,
} from "@showsteward/protocol";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import type { AlertInThemes } from "../alerts/index.js";
import {
  animationEntry,
  fontEntry,
  manifestText,
  MANIFEST_ENTRY,
  mediaEntry,
  openPackage,
  writePackage,
  type AnimationPackages,
  type CollectedContents,
  type OpenedPackage,
  type WriteEntry,
} from "../animation-packages/index.js";
import type { AnimationLibrary } from "../animations/index.js";
import { bufferSource, type ByteSource } from "../assets/index.js";
import { sizeWords } from "../media-convert/index.js";
import type { BroughtAnimations, ThemeFolders } from "../overlay/index.js";
import type { Logger } from "../ports/index.js";

export interface ThemeFoldersDeps {
  library: Pick<AnimationLibrary, "list" | "get" | "openedAt" | "has" | "isHeld" | "inFolder" | "addAll" | "move" | "remove" | "profilesUsing">;
  packages: Pick<AnimationPackages, "collect" | "addContents">;
  picks: (theme: string) => ThemePicks;
  /** Every alert and variation a theme can pick for. */
  steps: () => readonly Pick<AlertInThemes, "key" | "alert" | "slot">[];
  /** Deletes one, with everything that plays it moved off it first. */
  remove: (animation: string) => Promise<unknown>;
  logger: Logger;
}

type Collected = Exclude<CollectedContents, { refused: string }>;

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createThemeFolders(deps: ThemeFoldersDeps): ThemeFolders {
  const { library } = deps;
  const log = deps.logger.child("theme-folders");

  /** Takes away what was just added; one that is used, or was changed, stays. */
  const takeAway = (made: readonly { readonly id: string; readonly updatedAt: number | undefined }[]) => async (): Promise<void> => {
    const entries = library.list().animations;
    for (const { id, updatedAt } of made) {
      if (library.openedAt(id)?.updatedAt !== updatedAt || (entries.find((a) => a.id === id)?.usedBy.length ?? 0) > 0) continue;
      await library.remove(id).catch((err: unknown) => log.warn("an animation could not be taken away again", { id, error: messageOf(err) }));
    }
  };

  /** The streamer's own that go with a theme: those in its folder, then those it picks from another. */
  function goingWith(theme: string): string[] {
    const own = new Set(library.inFolder(theme));
    for (const id of Object.values(deps.picks(theme))) if (!builtInAnimation(id) && library.openedAt(id)) own.add(id);
    return [...own];
  }

  /** What goes in one animation file; in two or more when they, or what they use, don't fit in one. No media is read yet. */
  async function gathered(ids: readonly string[]): Promise<Collected[]> {
    const halves = async (): Promise<Collected[]> => {
      const half = Math.ceil(ids.length / 2);
      return [...(await gathered(ids.slice(0, half))), ...(await gathered(ids.slice(half)))];
    };
    if (ids.length === 0) return [];
    if (ids.length > PACKAGE_LIMITS.maxAnimations) return halves();
    const contents = await deps.packages.collect(ids, []);
    if ("refused" in contents) throw new Error(contents.refused);
    if (ids.length > 1 && (contents.media.length > PACKAGE_LIMITS.maxMedia || contents.fonts.length > PACKAGE_LIMITS.maxFonts)) return halves();
    return [contents];
  }

  async function fileOf({ documents, media, fonts }: Collected): Promise<Buffer> {
    const manifest: PackageManifest = {
      format: PACKAGE_FORMAT,
      version: fonts.length > 0 ? 2 : 1,
      name: documents[0]!.name,
      madeBy: "",
      licence: "credit",
      note: "",
      animations: documents.map(({ name, bytes }) => ({ name, bytes })),
      media: media.map((m) => m.item),
      fonts: fonts.map((f) => f.item),
    };
    const file = (name: string, { item, file: at, crc }: { item: { sha256: string; bytes: number }; file: string; crc: number }): WriteEntry => ({
      name,
      size: item.bytes,
      crc,
      sha256: item.sha256,
      chunks: () => createReadStream(at) as AsyncIterable<Buffer>,
    });
    const chunks: Buffer[] = [];
    await writePackage({ write: (chunk) => Promise.resolve(void chunks.push(chunk)) }, [
      { name: MANIFEST_ENTRY, text: manifestText(manifest) },
      ...documents.map((d, i): WriteEntry => ({ name: animationEntry(i + 1), text: d.text })),
      ...media.map((m) => file(mediaEntry(m.item.sha256), m)),
      ...fonts.map((f) => file(fontEntry(f.item.sha256), f)),
    ]);
    return Buffer.concat(chunks);
  }

  async function opened(animations: readonly Buffer[]): Promise<{ source: ByteSource; opened: OpenedPackage }[]> {
    const out: { source: ByteSource; opened: OpenedPackage }[] = [];
    for (const data of animations) {
      const source = bufferSource(data);
      const read = await openPackage(source);
      if (!read.ok) throw new Error(read.reason);
      out.push({ source, opened: read.value });
    }
    return out;
  }

  return {
    async copy(from, to) {
      const given = new Set<string>();
      const ids = new Map<string, string>();
      const drafts = library
        .inFolder(from)
        .filter((id) => !library.isHeld(id))
        .map((id) => {
          const document = library.get(id);
          const base = id.replace(/-\d+$/, "").slice(0, 56);
          let free = base;
          for (let n = 2; library.has(free) || given.has(free); n++) free = `${base}-${n}`;
          given.add(free);
          ids.set(id, free);
          return { document: { ...document, id: free }, basedOn: id, folder: to };
        });
      if (drafts.length > 0) await library.addAll(drafts);
      const picks = Object.fromEntries(Object.entries(deps.picks(from)).map(([key, animation]) => [key, ids.get(animation) ?? animation]));
      const made = [...ids.values()].map((id) => ({ id, updatedAt: library.openedAt(id)?.updatedAt }));
      return { picks, names: drafts.map((d) => d.document.name), undo: takeAway(made) };
    },

    names: (theme) => goingWith(theme).map((id) => library.openedAt(id)?.document.name ?? id),

    async leaving(theme, mostBytes) {
      const ids = goingWith(theme);
      if (ids.length > THEME_FILE_ANIMATIONS)
        throw new Error(
          `A theme can take up to ${THEME_FILE_ANIMATIONS} animations with it, and this one has ${ids.length}. Move some to Base in Animations first.`,
        );
      const mustFit = (bytes: number): void => {
        if (bytes > mostBytes)
          throw new Error(
            `Its animations are ${sizeWords(bytes)}, and the file can be up to ${sizeWords(mostBytes)}. Move one with a large video or picture to Base first, and pick another for the alerts that play it.`,
          );
      };
      const contents = await gathered(ids);
      // Before any of it is read: together they can be more than the PC has memory for.
      mustFit(contents.flatMap(({ media, fonts }) => [...media, ...fonts]).reduce((sum, { item }) => sum + item.bytes, 0));
      const animations: Buffer[] = [];
      for (const each of contents) animations.push(await fileOf(each));
      mustFit(animations.reduce((sum, part) => sum + part.length, 0));
      const picks: ThemeFilePick[] = [];
      const given = deps.picks(theme);
      for (const { key, slot } of deps.steps()) {
        const pick = given[key];
        if (pick === undefined) continue;
        const number = ids.indexOf(pick) + 1;
        if (number > 0) picks.push({ key, slot, animation: number });
        else if (builtInAnimation(pick)) picks.push({ key, slot, animation: pick });
      }
      return { picks, animations };
    },

    check: async (animations) => (await opened(animations)).flatMap((part) => part.opened.documents.map((d) => d.name)),

    async bring(theme, { settings, animations = [] }, noted) {
      const parts = await opened(animations);
      const undos: (() => Promise<unknown>)[] = [];
      const undo = async (): Promise<void> => {
        for (const take of undos.splice(0).reverse()) await take();
      };
      const ids: string[] = [];
      const names: string[] = [];
      try {
        for (const { source, opened: part } of parts) {
          const { media, fonts, documents, manifest } = part;
          const added = await deps.packages.addContents({
            source,
            media,
            fonts,
            documents,
            madeBy: manifest.madeBy,
            importId: randomUUID(),
            ...(noted ? { note: { file: (file) => noted(file.id), animations: () => Promise.resolve() } } : {}),
          });
          if (!added.added) throw new Error(added.reason);
          undos.push(added.undo);
          for (const id of added.animations) names.push((await library.move(id, theme)).name);
          ids.push(...added.animations);
        }
      } catch (err) {
        await undo();
        throw err;
      }
      const brought: Omit<BroughtAnimations, "picks"> = { names, undo };
      if (settings.picks === undefined && parts.length === 0) return { ...brought, picks: null };
      const steps = deps.steps();
      const picks: Record<string, string> = {};
      for (const pick of settings.picks ?? []) {
        const animation = typeof pick.animation === "number" ? ids[pick.animation - 1] : builtInAnimation(pick.animation)?.id;
        // This streamer's variation for the same amount can have another number.
        const { alert, variation } = themePickOf(pick.key);
        const here =
          steps.find((s) => s.key === pick.key && s.slot === pick.slot) ??
          steps.find((s) => variation !== null && s.alert === alert && s.key !== alert && s.slot === pick.slot);
        if (animation && here) picks[here.key] = animation;
      }
      return { ...brought, picks };
    },

    async empty(theme, animations) {
      for (const id of library.inFolder(theme)) {
        try {
          if (animations === "base" || library.profilesUsing(id).length > 0) await library.move(id, "base");
          else if (library.list().animations.some((a) => a.id === id && a.usedBy.length > 0)) await deps.remove(id);
          else await library.remove(id);
        } catch (err) {
          // Its theme has gone, so it is shown in Base.
          log.warn("an animation of a deleted theme stays", { id, error: messageOf(err) });
        }
      }
    },
  };
}
