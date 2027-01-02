/**
 * Command pack files (protocol command-pack-files.ts; docs/v2/02-architecture.md "Command packs"): S-12 "Export a
 * pack" writes the streamer's chosen commands, with the animations, pictures, videos, sounds and fonts they use, to
 * one `.showsteward-pack` file; S-12's "Import a pack file", S-25's "Import a command pack" and W-10's "Import a
 * pack file" read one back.
 *
 * Import is two steps, as an animation file's is (S-A14):
 *
 *   inspect  copies the chosen file into the media library's folder under a temporary name (what was checked is
 *            what is added), checks all of it (format.ts: refused, never tidied), and says what each command does,
 *            which are skipped because a word of the streamer's already answers to them, and which steps arrive
 *            held. Nothing is added. The copy is kept, by an import id, for 30 minutes at most.
 *   apply    adds only what the commands that come in use, through the animation packages' own import (the media
 *            library's checks and re-saving, the animations into Mine under free names), then each command, its
 *            steps pointed at the ids this computer gave, and made ready for another computer as a set-up file's
 *            are (no program, web requests and Home Assistant steps held until looked at). All or nothing: if
 *            anything fails, or Cancel is pressed, everything it added is taken away again. How far it is through
 *            the files goes out on the animation packages' own topic (`animationPackages.importing`), under this
 *            import's id; no topic of its own. What it adds is noted on the disk first (import-record.ts), and
 *            `recover` takes it away at the next start if ShowSteward stopped part-way.
 *
 * Commands are saved as the streamer's own (rules of kind "command"), so the files their steps use register as used
 * by them, and the animations they play as used by them, as for any command (lesson 25).
 */
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, realpath, rename, rm, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";
import {
  actionStepsOf,
  animationFiles,
  animationFonts,
  builtInAnimation,
  COMMAND_PACK_EXTENSION,
  COMMAND_PACK_FORMAT,
  COMMAND_PACK_LIMITS,
  COMMAND_PACK_VERSION,
  commandPackManifestSchema,
  forAnotherComputerTree,
  LEFT_OUT_SECRET_REF,
  lookedAt,
  mapActionSteps,
  needsLook,
  POINTS_TAKE_ACTION,
  RUN_PROGRAM_ACTION,
  WEB_REQUEST_ACTION,
  type ActionNode,
  type AppMethodHandlers,
  type CommandPackApplyResult,
  type CommandPackExportParams,
  type CommandPackExportResult,
  type CommandPackIncoming,
  type CommandPackInspection,
  type CommandPackManifest,
  type PackCommand,
} from "@showsteward/protocol";
import {
  animationEntry,
  cleanText,
  createImportLine,
  fontEntry,
  IMPORT_CANCELLED,
  mediaEntry,
  undoneReason,
  writePackage,
  type AddContentsResult,
  type AnimationPackages,
  type WriteEntry,
} from "../animation-packages/index.js";
import type { AnimationLibrary } from "../animations/index.js";
import { assetsIn, type AssetStore, type ByteSource } from "../assets/index.js";
import { CommandsError, formSteps, MAX_COMMANDS, type Commands, type CommandWords } from "../commands/index.js";
import type { ActionRegistry, RuleStore } from "../engine/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { SettingsFileSystem } from "../settings/index.js";
import { animationOf, COMMAND_PACK_SHAPE, FILE_PATH_ACTION, openCommandPack, PACK_LIST_ENTRY, type OpenedCommandPack } from "./format.js";
import { reachesFurther, riskPlace, stepWords } from "./step-words.js";
import { contentHash, createImportRecord } from "./import-record.js";

export interface CommandPackFilesDeps {
  commands: Pick<Commands, "listCommands" | "getCommand" | "saveCommand" | "removeCommand">;
  /** Who already answers to a word: commands, rules, counters and built-ins that are on. */
  words: Pick<CommandWords, "taken">;
  /** Which steps this ShowSteward has, and whether a step's settings are valid. */
  actions: Pick<ActionRegistry, "get" | "check">;
  animations: Pick<AnimationLibrary, "list" | "openedAt" | "remove" | "profilesUsing" | "isRead">;
  /** The animations and files: gathered for Export, added for Import, as an animation file's are. */
  packages: Pick<AnimationPackages, "collect" | "addContents">;
  /** The media library's own folder (<media>/assets), whose ".import-" files it clears at start-up. */
  stagingDir: string;
  /** For an import ShowSteward stopped in the middle of: the record of it, and what tells whether each thing is still as it was added. */
  leftovers: {
    /** pack-import.json, in the data folder. */
    file: string;
    fs: Pick<SettingsFileSystem, "readText" | "writeAtomic" | "remove">;
    assets: Pick<AssetStore, "get" | "remove">;
    /** The rule a command is: when it was made and last changed. */
    rules: Pick<RuleStore, "get">;
    /** Whether the commands, rules, themes and running orders could be read at this start: if not, nothing can be told to be unused. */
    canTell: () => boolean;
    /** Whether an animation is used where the library's own list does not look: a theme's picks, a running order. */
    animationUsed: (id: string) => boolean;
  };
  clock: Clock;
  logger: Logger;
}

export type CommandPackFilesMethod = "commandPacks.export" | "commandPacks.inspect" | "commandPacks.apply" | "commandPacks.cancel";

export interface CommandPackFiles {
  readonly handlers: Pick<AppMethodHandlers, CommandPackFilesMethod>;
  /** Whether an import is waiting, being added or being taken away again. */
  importing(): boolean;
  /**
   * Once at the start, when the rules, the animations and the media library are open: takes away what an import
   * that never ended had added. Anything used or changed since is left alone. Never throws.
   */
  recover(): Promise<void>;
  /** Cancels every import, waits until what they had added is taken away, then forgets every opened file and removes its copy. */
  stop(): Promise<void>;
}

const TEMP_PREFIX = ".import-commands-";
const GONE = "This file is no longer open. Choose it again.";
const MAX_OPEN = 3;
const MB = 1024 * 1024;
/** How many harmless steps "does" names before "and 2 more ...", and the most letters they take. Any other step is always named. */
const DOES_STEPS = 4;
const DOES_HARMLESS_LETTERS = 300;

interface Staged {
  readonly id: string;
  readonly file: string;
  readonly handle: FileHandle;
  readonly source: ByteSource;
  readonly pack: OpenedCommandPack;
  readonly at: number;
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

/** Every "asset" in some settings changed through `map`, however deep. */
function withAssetIds(value: unknown, map: ReadonlyMap<string, string>, depth = 0): unknown {
  if (depth > 16 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => withAssetIds(item, map, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      key === "asset" && typeof child === "string" ? (map.get(child) ?? child) : withAssetIds(child, map, depth + 1),
    ]),
  );
}

/** The tree with its files' and animations' ids changed: for a file going out, or for this computer coming in. */
function withIds(node: ActionNode, assets: ReadonlyMap<string, string>, animations: ReadonlyMap<string, string>): ActionNode {
  return mapActionSteps(node, (step) => {
    const params = withAssetIds(step.params, assets) as Record<string, unknown>;
    const animation = animationOf(step);
    const to = animation === null ? undefined : animations.get(animation);
    return { ...step, params: to === undefined ? params : { ...params, animation: to } };
  });
}

/** A web request's kept-secret values, by reference, left out as a set-up file leaves a key out (WEB5-4). */
const secretsLeftOut = (node: ActionNode): ActionNode =>
  mapActionSteps(node, (step) =>
    step.action === WEB_REQUEST_ACTION && Array.isArray(step.params.headers)
      ? {
          ...step,
          params: {
            ...step.params,
            headers: (step.params.headers as unknown[]).map((h) => {
              if (typeof h !== "object" || h === null) return h;
              const header = h as Record<string, unknown>;
              return header.secretRef != null && header.secretRef !== LEFT_OUT_SECRET_REF
                ? { ...header, value: "", secretRef: LEFT_OUT_SECRET_REF, hint: null }
                : header;
            }),
          },
        }
      : step,
  );

/** Steps that wait for the streamer: held until looked at (needs-look.ts), or a program step with no program yet. */
const heldSteps = (steps: readonly ActionNode[]): number =>
  steps
    .map(forAnotherComputerTree)
    .flatMap(actionStepsOf)
    .filter((s) => needsLook(s.params) || s.action === RUN_PROGRAM_ACTION).length;

const bang = (names: readonly string[]): string => {
  const said = names.map((n) => `!${n}`);
  return said.length < 2 ? said.join("") : `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]!}`;
};

export function createCommandPackFiles(deps: CommandPackFilesDeps): CommandPackFiles {
  const log = deps.logger.child("command-pack-files");
  const staged = new Map<string, Staged>();
  let queue: Promise<unknown> = Promise.resolve();
  let stopping = false;
  /** One export or inspect at a time; one still waiting when ShowSteward closes is not done. */
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const run = (): Promise<T> => (stopping ? Promise.reject(new CommandsError("invalid", "ShowSteward is closing.")) : work());
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
  /** One import at a time: two windows adding the same pack must not both find a word free. */
  const line = createImportLine();
  const record = createImportRecord({ ...deps.leftovers, clock: deps.clock, logger: log });
  const now = (): number => deps.clock.now().getTime();

  /** A switched-off command of theirs keeps its word too: it is theirs, and may be switched on again ("Add from a pack"). */
  const taken = (name: string): boolean =>
    deps.commands.listCommands().some((c) => c.name === name || c.aliases.includes(name)) || deps.words.taken([name]) !== null;

  const hasAction = (name: string): boolean => deps.actions.get(name) !== undefined;

  async function forget(id: string): Promise<void> {
    const s = staged.get(id);
    if (!s) return;
    staged.delete(id);
    await s.handle.close().catch(() => undefined);
    await rm(s.file, { force: true }).catch(() => undefined);
  }

  /** Forgets opened files older than the limit (never one being added, or waiting to be). */
  async function sweep(): Promise<void> {
    for (const s of [...staged.values()]) if (!line.has(s.id) && now() - s.at > COMMAND_PACK_LIMITS.importKeepMs) await forget(s.id);
  }

  // ---- What a command does, in a few words ----

  function animationName(id: unknown, pack: OpenedCommandPack | null): string | null {
    if (typeof id !== "string") return null;
    const inside = pack?.documents.find((d) => d.id === id);
    if (inside) return inside.name;
    return builtInAnimation(id)?.name ?? deps.animations.list().animations.find((a) => a.id === id)?.name ?? null;
  }

  /**
   * "Play "Hype burst", say "Thanks {user}" in chat". Every step that reaches further than the overlay, sounds, chat
   * and counters (ACTION_REACH) is named, the riskiest first, so nothing the import asks about is hidden (lesson 99);
   * only harmless ones are shortened. Null when they are more than the import can show.
   */
  function does(steps: readonly ActionNode[], pack: OpenedCommandPack | null): string | null {
    const words = (step: Extract<ActionNode, { type: "action" }>): string =>
      stepWords(step, { animation: (id) => animationName(id, pack), label: (action) => deps.actions.get(action)?.label ?? null });
    const all = steps.flatMap(actionStepsOf);
    const parts = [
      ...new Set(
        all
          .filter((s) => reachesFurther(s.action))
          .sort((a, b) => riskPlace(a.action) - riskPlace(b.action))
          .map(words),
      ),
    ];
    const harmless = all.filter((s) => !reachesFurther(s.action)).map(words);
    let shown = 0;
    let letters = 0;
    while (shown < Math.min(DOES_STEPS, harmless.length) && letters + harmless[shown]!.length <= DOES_HARMLESS_LETTERS) letters += harmless[shown++]!.length;
    parts.push(...harmless.slice(0, shown));
    if (harmless.length > shown) parts.push(`and ${harmless.length - shown} more that only use your overlay, sounds, chat or counters`);
    const text = parts.join(", ");
    return text.length > COMMAND_PACK_LIMITS.maxDoesLength ? null : text.charAt(0).toUpperCase() + text.slice(1);
  }

  // ---- Export (S-12 "Share as a pack") ----

  async function exportPack(params: CommandPackExportParams): Promise<CommandPackExportResult> {
    const refused = (reason: string): CommandPackExportResult => {
      log.info("command pack not exported", { reason });
      return { saved: false, reason: reason.slice(0, 600) };
    };
    const target = params.path;
    if (!path.isAbsolute(target) || !target.toLowerCase().endsWith(COMMAND_PACK_EXTENSION))
      return refused(`ShowSteward saves command packs only as files whose names end in ${COMMAND_PACK_EXTENSION}.`);
    const name = cleanText(params.name, COMMAND_PACK_LIMITS.maxNameLength);
    if (!name) return refused("Give the pack a name.");
    const madeBy = cleanText(params.madeBy, COMMAND_PACK_LIMITS.maxMadeByLength);
    const note = cleanText(params.note, COMMAND_PACK_LIMITS.maxNoteLength);

    // The commands, as the streamer has them: their steps, their words, who can use them and their waits.
    const chosen: { name: string; aliases: string[]; command: NonNullable<ReturnType<typeof deps.commands.getCommand>>; steps: ActionNode[] }[] = [];
    const words = new Set<string>();
    for (const id of [...new Set(params.ids)]) {
      const command = deps.commands.getCommand(id);
      if (!command) return refused("One of the commands you chose is no longer there. Choose again.");
      if (command.builtIn) return refused(`!${command.name} is one of ShowSteward's own, which every ShowSteward has. Untick it, then try again.`);
      if (!command.editable) return refused(`!${command.name} is changed in the rule editor, so it can't go in a pack. Untick it, then try again.`);
      // Without its check, the command would run for people the streamer kept it from (decision 103).
      if ((command.extraChecks ?? []).length > 0)
        return refused(`!${command.name} has a check of its own under "Only if", which a pack can't carry. Untick it, then try again.`);
      const steps = command.steps ?? formSteps(command);
      if (steps.length === 0) return refused(`!${command.name} does nothing yet. Untick it, then try again.`);
      for (const step of steps.flatMap(actionStepsOf)) {
        if (!hasAction(step.action)) return refused(`!${command.name} has a step ShowSteward no longer has. Take it out, then try again.`);
        if (step.action === FILE_PATH_ACTION)
          return refused(`!${command.name} shows a file from this computer in OBS, which a pack can't carry. Untick it, then try again.`);
        if (step.action === POINTS_TAKE_ACTION)
          return refused(`!${command.name} has a step that takes points, which a pack can't carry. Untick it, then try again.`);
      }
      if (does(steps, null) === null)
        return refused(`!${command.name} does more than an import can list for people to check, so it can't go in a pack. Untick it, then try again.`);
      for (const word of [command.name, ...command.aliases]) {
        if (words.has(word)) return refused(`Two of the commands you chose answer to !${word}. Untick one, then try again.`);
        words.add(word);
      }
      chosen.push({ name: command.name, aliases: [...command.aliases], command, steps });
    }
    if (chosen.length === 0) return refused("Choose at least one command.");

    // The animations of their own they play, and every file their steps use.
    const own = deps.animations.list().animations;
    const animationIds: string[] = [];
    const wanted = new Set<string>();
    for (const { name: word, steps } of chosen) {
      for (const step of steps.flatMap(actionStepsOf)) {
        const animation = animationOf(step);
        if (animation !== null && !builtInAnimation(animation)) {
          if (!own.some((a) => a.id === animation && !a.builtIn))
            return refused(`!${word} plays an animation that is no longer in your library. Choose another in that command, then try again.`);
          if (!animationIds.includes(animation)) animationIds.push(animation);
        }
        for (const asset of assetsIn(step.params)) wanted.add(asset);
      }
    }
    const collected = await deps.packages.collect(animationIds, [...wanted]);
    if ("refused" in collected) return refused(collected.refused);

    const commands: PackCommand[] = chosen.map(({ name: word, aliases, command, steps }) => ({
      name: word,
      aliases,
      permission: command.permission,
      cooldownSeconds: command.cooldownSeconds,
      userCooldownSeconds: command.userCooldownSeconds,
      modsSkipCooldown: command.modsSkipCooldown,
      liveOnly: command.liveOnly,
      enabled: command.enabled,
      // Nothing of this computer's: no program or folder, no key in an address, no kept-secret value.
      steps: steps.map((step) => secretsLeftOut(forAnotherComputerTree(withIds(step, collected.refOf, new Map())))),
    }));
    const manifest: CommandPackManifest = {
      format: COMMAND_PACK_FORMAT,
      version: COMMAND_PACK_VERSION,
      name,
      madeBy,
      note,
      commands,
      animations: collected.documents.map((d) => ({ ref: d.ref, name: d.name, bytes: d.bytes })),
      media: collected.media.map((m) => m.item),
      fonts: collected.fonts.map((f) => f.item),
    };
    const checked = commandPackManifestSchema.safeParse(manifest);
    if (!checked.success) return refused(`It could not be made: ${checked.error.issues[0]?.message ?? "something in it is not valid"}.`);
    const listText = `${JSON.stringify(checked.data, null, 2)}\n`;
    if (Buffer.byteLength(listText) > COMMAND_PACK_LIMITS.maxListBytes)
      return refused("These commands are too large for one pack. Choose fewer, then try again.");
    const total = [...collected.media, ...collected.fonts].reduce(
      (sum, m) => sum + m.item.bytes,
      collected.documents.reduce((sum, d) => sum + d.bytes, Buffer.byteLength(listText)),
    );
    if (total > COMMAND_PACK_LIMITS.maxUnpackedBytes)
      return refused(
        `Everything together is larger than ${COMMAND_PACK_LIMITS.maxUnpackedBytes / MB} MB, the most a command pack can hold. Choose fewer commands.`,
      );

    const stream = (file: string): AsyncIterable<Buffer> => createReadStream(file, { highWaterMark: MB }) as AsyncIterable<Buffer>;
    const entries: WriteEntry[] = [
      { name: PACK_LIST_ENTRY, text: listText },
      ...collected.documents.map((d, i): WriteEntry => ({ name: animationEntry(i + 1), text: d.text })),
      // Checked again as they are written: a file changed in between fails the export.
      ...collected.media.map(({ item, file, crc }): WriteEntry => ({
        name: mediaEntry(item.sha256),
        size: item.bytes,
        crc,
        sha256: item.sha256,
        chunks: () => stream(file),
      })),
      ...collected.fonts.map(({ item, file, crc }): WriteEntry => ({
        name: fontEntry(item.sha256),
        size: item.bytes,
        crc,
        sha256: item.sha256,
        chunks: () => stream(file),
      })),
    ];

    const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
    let handle: FileHandle | null = null;
    try {
      handle = await open(temp, "wx");
      const out = handle;
      const bytes = await writePackage({ write: async (chunk) => void (await out.write(chunk)) }, entries, COMMAND_PACK_SHAPE);
      await out.sync();
      await out.close();
      handle = null;
      await rename(temp, target);
      const files = collected.media.length + collected.fonts.length;
      log.info("command pack exported", { commands: commands.length, animations: collected.documents.length, files, bytes });
      return { saved: true, fileName: path.basename(target), bytes, commands: commands.length, animations: collected.documents.length, files };
    } catch (err) {
      log.warn("a command pack could not be written", { error: err instanceof Error ? err.message : String(err) });
      return refused("ShowSteward could not save the file there. Check the folder can be written to and there is space on the disk, then try again.");
    } finally {
      await handle?.close().catch(() => undefined);
      await rm(temp, { force: true }).catch(() => undefined);
    }
  }

  // ---- Import, step 1: what is inside ----

  async function copyIn(source: string): Promise<string | null> {
    await mkdir(deps.stagingDir, { recursive: true });
    const temp = path.join(deps.stagingDir, `${TEMP_PREFIX}${randomUUID()}.tmp`);
    const out = await open(temp, "wx");
    let bytes = 0;
    try {
      for await (const chunk of createReadStream(source, { highWaterMark: MB }) as AsyncIterable<Buffer>) {
        bytes += chunk.length;
        if (bytes > COMMAND_PACK_LIMITS.maxFileBytes) throw new Error("too large");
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

  async function inspect(file: string): Promise<CommandPackInspection> {
    await sweep();
    const fileName = cleanText(path.basename(file), 260) || "the file";
    let size = 0;
    const refused = (reason: string): CommandPackInspection => {
      log.info("command pack not opened", { reason });
      return { ok: false, fileName, bytes: size, reason: reason.slice(0, 600) };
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
    if (size > COMMAND_PACK_LIMITS.maxFileBytes)
      return refused(`It is larger than ${COMMAND_PACK_LIMITS.maxFileBytes / MB} MB, the most a command pack can be.`);
    const copy = await copyIn(real);
    if (!copy) return refused("It could not be read. If another program has it open, close it and try again.");
    let handle: FileHandle | null = null;
    try {
      handle = await open(copy, "r");
      const { size: copied } = await handle.stat();
      const source = handleSource(handle, copied);
      const result = await openCommandPack(source, { hasAction });
      if (!result.ok) return refused(result.reason);
      const tooMuch = result.value.manifest.commands.find((c) => does(c.steps, result.value) === null);
      if (tooMuch) return refused(`One of its commands, !${tooMuch.name}, does more than ShowSteward can list for you to check.`);
      const id = randomUUID();
      while (staged.size >= MAX_OPEN) {
        const oldest = [...staged.keys()].find((k) => !line.has(k));
        if (oldest === undefined) break;
        await forget(oldest);
      }
      staged.set(id, { id, file: copy, handle, source, pack: result.value, at: now() });
      handle = null;
      return describe(id, fileName, copied, result.value);
    } catch (err) {
      log.warn("a command pack could not be checked", { error: err instanceof Error ? err.message : String(err) });
      return refused("It could not be read. If another program has it open, close it and try again.");
    } finally {
      if (handle) {
        await handle.close().catch(() => undefined);
        await rm(copy, { force: true }).catch(() => undefined);
      }
    }
  }

  /** What the commands that come in need from the file: their animations, and the files those and their steps use. */
  function needed(pack: OpenedCommandPack, commands: readonly PackCommand[]): Pick<OpenedCommandPack, "documents" | "media" | "fonts"> {
    const animations = new Set<string>();
    const assets = new Set<string>();
    for (const step of commands.flatMap((c) => c.steps).flatMap(actionStepsOf)) {
      const animation = animationOf(step);
      if (animation !== null) animations.add(animation);
      for (const asset of assetsIn(step.params)) assets.add(asset);
    }
    const documents = pack.documents.filter((d) => animations.has(d.id));
    const fonts = new Set<string>();
    for (const doc of documents) {
      for (const asset of animationFiles(doc).keys()) assets.add(asset);
      for (const font of animationFonts(doc)) {
        if (font.kind === "asset") fonts.add(font.asset);
        else if (font.kind === "built-in") fonts.add(font.id);
      }
    }
    return { documents, media: pack.media.filter((m) => assets.has(m.item.ref)), fonts: pack.fonts.filter((f) => fonts.has(f.item.ref)) };
  }

  function describe(importId: string, fileName: string, bytes: number, pack: OpenedCommandPack): CommandPackInspection {
    const commands: CommandPackIncoming[] = pack.manifest.commands.map((c) => ({
      name: c.name,
      aliases: [...c.aliases],
      aliasesLeftOut: c.aliases.filter(taken),
      taken: taken(c.name),
      permission: c.permission,
      does: does(c.steps, pack) ?? "",
      held: heldSteps(c.steps),
    }));
    const adding = pack.manifest.commands.filter((_, i) => !commands[i]!.taken);
    const need = needed(pack, adding);
    const count = (...kinds: string[]): number => need.media.filter((m) => kinds.includes(m.item.kind)).length;
    return {
      ok: true,
      importId,
      fileName,
      bytes,
      name: pack.manifest.name,
      madeBy: pack.manifest.madeBy,
      note: pack.manifest.note,
      commands,
      counts: {
        adding: adding.length,
        skipped: commands.length - adding.length,
        animations: need.documents.length,
        pictures: count("image", "animated-image"),
        videos: count("video"),
        sounds: count("sound"),
        fonts: need.fonts.length,
      },
      unpackedBytes: pack.unpackedBytes,
    };
  }

  // ---- Import, step 2: add ----

  const notAdded = (reason: string): CommandPackApplyResult => {
    log.info("command pack not added", { reason });
    return { added: false, reason: reason.slice(0, 600) };
  };

  async function apply(importId: string, signal: AbortSignal): Promise<CommandPackApplyResult> {
    await sweep();
    const s = staged.get(importId);
    if (!s) return notAdded(GONE);
    let result: CommandPackApplyResult | null = null;
    try {
      result = await add(s, signal, notAdded);
      return result;
    } finally {
      // Added, or cancelled: the file is done with. Refused: it stays open, to try again.
      if (signal.aborted || result?.added === true) await forget(s.id);
    }
  }

  async function add(s: Staged, signal: AbortSignal, refused: (reason: string) => CommandPackApplyResult): Promise<CommandPackApplyResult> {
    const { manifest } = s.pack;
    // Taken is asked again now: a word may have been used since the file was opened.
    const adding: PackCommand[] = [];
    const skipped: string[] = [];
    for (const c of manifest.commands) {
      if (taken(c.name)) skipped.push(c.name);
      else adding.push(c);
    }
    if (adding.length === 0) {
      log.info("command pack added nothing", { skipped: skipped.length });
      return { added: true, commands: [], skipped, held: [], animations: 0, files: 0 };
    }
    const have = deps.commands.listCommands().length;
    if (have + adding.length > MAX_COMMANDS)
      return refused(`ShowSteward keeps at most ${MAX_COMMANDS} commands. You have ${have}, and this pack would add ${adding.length}. Remove some first.`);

    // What is added is on the disk before it is added, so a crash part-way can be cleared up (lesson 7).
    try {
      await record.begin();
    } catch (err) {
      log.warn("a pack's import could not be noted down", { error: err instanceof Error ? err.message : String(err) });
      await record.end();
      return refused("ShowSteward could not write to its folder, so nothing was added. Check there is space on the disk, then try again.");
    }

    // The animations and files, through the animation packages' import (all or nothing).
    const need = needed(s.pack, adding);
    let contents: AddContentsResult;
    try {
      contents = await deps.packages.addContents({
        source: s.source,
        media: need.media,
        fonts: need.fonts,
        documents: need.documents,
        madeBy: manifest.madeBy,
        importId: s.id,
        signal,
        note: record,
      });
    } catch (err) {
      await record.end();
      throw err;
    }
    if (!contents.added) {
      await record.end();
      return refused(contents.reason);
    }
    const { undo: undoContents } = contents;
    const addedCommands: { id: string; name: string; updated: number | null }[] = [];
    /** Takes it all away again, and says why it was not added and what had to stay. */
    const undone = async (reason: string): Promise<CommandPackApplyResult> => {
      const stayed: string[] = [];
      for (const { id, name, updated } of addedCommands.reverse()) {
        const here = deps.commands.getCommand(id);
        if (!here) continue;
        try {
          if (here.updated !== updated) throw new Error("it was changed since it was added");
          await deps.commands.removeCommand(id);
        } catch (err) {
          log.warn("could not undo a command", { id, error: err instanceof Error ? err.message : String(err) });
          stayed.push(`!${name}`);
        }
      }
      stayed.push(...(await undoContents()));
      await record.end();
      return refused(undoneReason(reason, stayed));
    };
    if (signal.aborted) return undone(IMPORT_CANCELLED);

    // Each command's steps pointed at this computer's ids, then made ready for another computer, as a set-up file's are.
    const animationIds = new Map(need.documents.map((d, i) => [d.id, contents.animations[i]!]));
    const planned = adding.map((c) => ({
      command: c,
      aliases: c.aliases.filter((a) => !taken(a)),
      steps: c.steps.map((step) => forAnotherComputerTree(withIds(step, contents.assets, animationIds))),
    }));
    // Every step's settings are checked by the step itself before any command is saved. A held step says only that it
    // needs a look, so it is checked as it will be once the streamer has looked.
    for (const p of planned) {
      const steps = p.steps.map((step) => mapActionSteps(step, (one) => ({ ...one, params: lookedAt(one.params) })));
      const bad = deps.actions
        .check({ type: "sequence", steps, stopOnError: false })
        .find((problem) => problem.reason.startsWith("Its settings are not valid"));
      if (bad) return undone(`!${p.command.name} cannot be added. One of its steps: ${bad.reason}`);
    }
    try {
      await record.commands(planned.map((p) => p.command.name).filter((name) => !taken(name)));
    } catch (err) {
      log.warn("a pack's import could not be noted down", { error: err instanceof Error ? err.message : String(err) });
      return undone("ShowSteward could not write to its folder, so the pack was not added. Check there is space on the disk, then try again.");
    }

    const added: string[] = [];
    const held: string[] = [];
    for (const p of planned) {
      if (signal.aborted) break;
      const c = p.command;
      try {
        const saved = await deps.commands.saveCommand({
          name: c.name,
          aliases: p.aliases,
          permission: c.permission,
          cooldownSeconds: c.cooldownSeconds,
          userCooldownSeconds: c.userCooldownSeconds,
          modsSkipCooldown: c.modsSkipCooldown,
          liveOnly: c.liveOnly,
          enabled: c.enabled,
          steps: p.steps,
          group: null,
        });
        addedCommands.push({ id: saved.id, name: c.name, updated: saved.updated });
      } catch (err) {
        // "write-failed" is in use and saved later, so it was added all the same.
        const kept = err instanceof CommandsError && err.code === "write-failed" ? deps.commands.listCommands().find((x) => x.name === c.name) : undefined;
        if (kept) addedCommands.push({ id: kept.id, name: c.name, updated: kept.updated });
        else {
          log.warn("a command from a pack could not be added", { command: c.name, error: err instanceof Error ? err.message : String(err) });
          return undone(`!${c.name} could not be added, so the pack was not. ${err instanceof Error ? err.message : ""}`.trim());
        }
      }
      added.push(c.name);
      if (heldSteps(p.steps) > 0) held.push(c.name);
    }
    // Cancel pressed while the commands went in, the last one included.
    if (signal.aborted) return undone(IMPORT_CANCELLED);
    // While the record says it is not finished, the next start would take it all away.
    if (!(await record.end()))
      return undone("ShowSteward could not write to its folder, so the pack was not added. Check there is space on the disk, then try again.");
    log.info("command pack added", {
      commands: added.length,
      skipped: skipped.length,
      held: held.length,
      animations: contents.animations.length,
      files: contents.newFiles,
    });
    if (skipped.length > 0) log.info("commands already yours were left as they are", { words: bang(skipped) });
    return { added: true, commands: added, skipped, held, animations: contents.animations.length, files: contents.newFiles };
  }

  // ---- An import ShowSteward stopped in the middle of ----

  async function recover(): Promise<void> {
    const left = await record.left();
    if (left) {
      const kept: string[] = [];
      let gone = 0;
      const each = async (what: string, take: () => Promise<boolean>): Promise<void> => {
        try {
          if (await take()) gone++;
          else kept.push(what);
        } catch (err) {
          log.warn("something a pack's import left could not be taken away", { what, error: err instanceof Error ? err.message : String(err) });
          kept.push(what);
        }
      };
      const { assets, rules, canTell, animationUsed } = deps.leftovers;
      if (canTell() && deps.animations.isRead()) {
        // The commands first: then an animation or file still used is used by something of the streamer's.
        for (const name of left.commands) {
          const command = deps.commands.listCommands().find((c) => c.name === name);
          if (!command) continue;
          await each(`!${name}`, async () => {
            const meta = rules.get(command.id)?.meta;
            // Made by that import, and not changed or used since.
            if (!meta || meta.createdAt < left.commandsFrom || meta.updatedAt !== meta.createdAt || command.uses > 0) return false;
            await deps.commands.removeCommand(command.id);
            return true;
          });
        }
        for (const { id, hash } of left.animations) {
          const here = deps.animations.openedAt(id);
          if (!here) continue;
          await each(id, async () => {
            const used = (deps.animations.list().animations.find((a) => a.id === id)?.usedBy.length ?? 0) > 0;
            if (contentHash(here.document) !== hash || used || deps.animations.profilesUsing(id).length > 0 || animationUsed(id)) return false;
            await deps.animations.remove(id);
            return true;
          });
        }
        for (const { id, name, streamSafety } of left.files) {
          const here = await assets.get(id).catch(() => null);
          if (!here) continue;
          // One that something uses is refused by the media library itself.
          await each(name, async () => here.name === name && here.streamSafety === streamSafety && (await assets.remove(id)).removed);
        }
        log.info("a pack's import that was cut short was taken away", { gone, kept });
      } else log.warn("a pack's import was cut short, and what it added stays: your commands or animations could not be read");
    }
    // Only ever for the next start: after that, what it lists may be in use.
    await record.end();
  }

  return {
    importing: () => line.busy(),
    recover,
    handlers: {
      "commandPacks.export": (params) => serial(() => exportPack(params)),
      "commandPacks.inspect": ({ path: file }) => serial(() => inspect(file)),
      "commandPacks.apply": ({ importId }) =>
        line.run(
          importId,
          (signal) => apply(importId, signal),
          async () => {
            await forget(importId);
            return notAdded(IMPORT_CANCELLED);
          },
        ),
      "commandPacks.cancel": async ({ importId }) => {
        // Being added: it takes away what was added and forgets the file. Waiting its turn: it is answered and forgotten now.
        if (!line.cancel(importId)) await serial(() => forget(importId));
        return null;
      },
    },
    async stop() {
      stopping = true;
      await Promise.all([queue, line.stop()]);
      for (const id of [...staged.keys()]) await forget(id);
    },
  };
}
