/**
 * Reading a command pack (`.showsteward-pack`; protocol command-pack-files.ts, docs/v2/02-architecture.md
 * "Command packs"). The container is an animation file's (animation-packages/format.ts), read by the same strict
 * reader with this file's shape: `pack.json` for its list, and its own words and limits.
 *
 * A pack comes from a stranger, so it is refused, never tidied: any key the schema does not know, any step
 * ShowSteward does not have, a program or a folder named for a Run a program step, a kept-secret reference in a web
 * request, a path from another computer, a file or animation inside that nothing uses, a word given twice, or a
 * command that is not written as ShowSteward writes it. The reason says which, and nothing is changed.
 */
import {
  actionStepsOf,
  actionTreeSchema,
  builtInAnimation,
  COMMAND_PACK_FORMAT,
  COMMAND_PACK_LIMITS,
  COMMAND_PACK_MAX_ENTRIES,
  COMMAND_PACK_VERSION,
  commandPackManifestSchema,
  LEFT_OUT_SECRET_REF,
  POINTS_TAKE_ACTION,
  RUN_PROGRAM_ACTION,
  themeSlotOf,
  WEB_REQUEST_ACTION,
  type ActionNode,
  type CommandPackManifest,
} from "@showsteward/protocol";
import {
  ANIMATION_SHAPE,
  openContents,
  parseJson,
  PACKAGE_REFUSALS,
  readDirectory,
  readText,
  type ContainerRead,
  type ContainerRefusals,
  type ContainerShape,
  type OpenedContents,
} from "../animation-packages/index.js";
import { assetsIn, type ByteSource } from "../assets/index.js";
import { parseCommand } from "../commands/index.js";
import { ANIMATION_ACTION_NAME, ANIMATION_HIDE_ACTION_NAME } from "../overlay/index.js";

const MB = 1024 * 1024;

export const PACK_LIST_ENTRY = "pack.json";

/** The actions that name an animation to play or hide, as `params.animation`. */
export const ANIMATION_ACTIONS: readonly string[] = [ANIMATION_ACTION_NAME, ANIMATION_HIDE_ACTION_NAME];

/** It puts a file from this computer on stream by its path, which a pack never carries. */
export const FILE_PATH_ACTION = "obs.set-file";

/** What the importer says, as sentences that start "It"; the window adds what to do next. */
export const COMMAND_PACK_REFUSALS: ContainerRefusals = {
  notPackage: "It is not a ShowSteward command pack, or it is damaged.",
  damaged: PACKAGE_REFUSALS.damaged,
  notExport: "It was not made by ShowSteward's Share as a pack, or it was changed after it was made.",
  locked: "It is locked with a password, which ShowSteward command packs never are.",
  tooLarge: `It is larger than ${COMMAND_PACK_LIMITS.maxFileBytes / MB} MB, the most a command pack can be.`,
  tooLargeUnpacked: `Unpacked, it would be larger than ${COMMAND_PACK_LIMITS.maxUnpackedBytes / MB} MB, the most a command pack can hold.`,
  tooMany: `It holds more files than a command pack can (at most ${COMMAND_PACK_MAX_ENTRIES}).`,
  entryTooLarge: "One of the files inside is larger than a command pack allows.",
  duplicate: "It contains the same thing twice, which ShowSteward's Share as a pack never does.",
  outside: "It contains a file stored in a folder of its own, outside the pack, which is not allowed.",
  notListed: PACKAGE_REFUSALS.notListed,
  missing: PACKAGE_REFUSALS.missing,
  badManifest: PACKAGE_REFUSALS.badManifest,
  newer: PACKAGE_REFUSALS.newer,
  missingFile: "One of its commands or animations uses a file that is not inside it.",
  wrongKind: "One of its commands or animations uses a file of the wrong kind.",
  unused: "It holds files or animations that its commands do not use.",
  changed: "It is damaged: one of the files inside was changed after it was made.",
  notWhatItSays: PACKAGE_REFUSALS.notWhatItSays,
  notFont: PACKAGE_REFUSALS.notFont,
  game: PACKAGE_REFUSALS.game,
};

/** Further reasons only a command pack has. */
export const PACK_REFUSALS = {
  animationFile: "It is an animation file, not a command pack. Import it from Animations instead.",
  sameWord: "Two of its commands answer to the same word, which ShowSteward's Share as a pack never makes.",
  tooDeep: "One of its commands has more steps, or steps inside steps deeper, than ShowSteward allows.",
  program: "One of its commands names a program or a folder on another computer, which a command pack never carries.",
  secret: "One of its commands has a web request that points at a kept-secret value, which a command pack never carries.",
  filePath: "One of its commands shows a file from another computer in OBS, which a command pack never carries.",
  price: "One of its commands has a step that takes viewers' points, which a command pack never carries.",
  noAnimation: "One of its commands plays an animation that is not inside it and is not one of ShowSteward's own.",
  builtInRef: "It gives one of its animations the name of one of ShowSteward's own, which is not allowed.",
} as const;

export const COMMAND_PACK_SHAPE: ContainerShape = {
  listEntry: PACK_LIST_ENTRY,
  entryName: /^(?:pack\.json|animations\/[1-9][0-9]?\.json|(?:media|fonts)\/[0-9a-f]{64})$/,
  maxFileBytes: COMMAND_PACK_LIMITS.maxFileBytes,
  maxUnpackedBytes: COMMAND_PACK_LIMITS.maxUnpackedBytes,
  maxEntries: COMMAND_PACK_MAX_ENTRIES,
  maxListBytes: COMMAND_PACK_LIMITS.maxListBytes,
  refusals: COMMAND_PACK_REFUSALS,
  carriers: "command packs",
};

/** The deepest pack.json may nest: steps inside steps, with their settings. */
const MAX_JSON_DEPTH = 64;

export interface OpenedCommandPack extends OpenedContents {
  readonly manifest: CommandPackManifest;
}

export interface PackChecks {
  /** Whether this ShowSteward has an action by this name. */
  hasAction(name: string): boolean;
}

const fail = <T>(reason: string): ContainerRead<T> => ({ ok: false, reason });

/** How deep a JSON value nests, counted without recursion so a hostile file cannot overflow the stack. */
export function jsonDepth(value: unknown, stopAt: number): number {
  let deepest = 0;
  const stack: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  while (stack.length > 0) {
    const { value: v, depth } = stack.pop()!;
    if (depth > deepest) deepest = depth;
    if (deepest > stopAt) return deepest;
    if (typeof v !== "object" || v === null) continue;
    for (const child of Array.isArray(v) ? v : Object.values(v)) stack.push({ value: child, depth: depth + 1 });
  }
  return deepest;
}

/**
 * True when every key in `raw` is in `parsed` too, at every depth: the schema threw nothing away. A schema
 * that strips unknown keys would otherwise tidy a file instead of refusing it.
 */
export function keptEveryKey(raw: unknown, parsed: unknown, depth = 0): boolean {
  if (depth > MAX_JSON_DEPTH) return false;
  if (Array.isArray(raw)) {
    if (!Array.isArray(parsed) || parsed.length !== raw.length) return false;
    return raw.every((item, i) => keptEveryKey(item, parsed[i], depth + 1));
  }
  if (typeof raw !== "object" || raw === null) return true;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return false;
  const out = parsed as Record<string, unknown>;
  return Object.keys(raw).every((key) => Object.hasOwn(out, key) && keptEveryKey((raw as Record<string, unknown>)[key], out[key], depth + 1));
}

type Step = Extract<ActionNode, { type: "action" }>;

/** The animation a step plays or hides, if it names one. */
export function animationOf(step: Step): string | null {
  // An alert's step names none: which one plays is the theme's (decision 92).
  return ANIMATION_ACTIONS.includes(step.action) && typeof step.params.animation === "string" && !themeSlotOf(step.params.animation)
    ? step.params.animation
    : null;
}

/** Why one step cannot come in from a pack, or null. */
function stepProblem(step: Step, checks: PackChecks): string | null {
  if (!checks.hasAction(step.action))
    return `One of its commands uses a step this ShowSteward does not have ("${step.action.slice(0, 64)}"). If it came from a newer version, update ShowSteward, then try again.`;
  const p = step.params;
  if (step.action === RUN_PROGRAM_ACTION && (p.program != null || p.startIn != null)) return PACK_REFUSALS.program;
  if (step.action === WEB_REQUEST_ACTION && Array.isArray(p.headers)) {
    for (const header of p.headers as unknown[]) {
      const ref = typeof header === "object" && header !== null ? (header as Record<string, unknown>).secretRef : null;
      if (ref != null && ref !== LEFT_OUT_SECRET_REF) return PACK_REFUSALS.secret;
    }
  }
  if (step.action === POINTS_TAKE_ACTION) return PACK_REFUSALS.price;
  if (step.action === FILE_PATH_ACTION && typeof p.file === "string" && p.file.trim() !== "") return PACK_REFUSALS.filePath;
  return null;
}

/** The words a command answers to, as ShowSteward writes them; null when they are not written that way. */
function wordsOf(command: CommandPackManifest["commands"][number]): string[] | null {
  try {
    const parsed = parseCommand(
      {
        id: "pack-check",
        name: command.name,
        aliases: command.aliases,
        permission: command.permission,
        cooldownSeconds: command.cooldownSeconds,
        userCooldownSeconds: command.userCooldownSeconds,
        modsSkipCooldown: command.modsSkipCooldown,
        liveOnly: command.liveOnly,
        enabled: command.enabled,
        steps: command.steps,
      },
      () => true,
    );
    const same = parsed.name === command.name && parsed.aliases.length === command.aliases.length && parsed.aliases.every((a, i) => a === command.aliases[i]);
    return same ? [parsed.name, ...parsed.aliases] : null;
  } catch {
    return null;
  }
}

/** Reads and checks a whole command pack. Every byte of every entry is read once. */
export async function openCommandPack(src: ByteSource, checks: PackChecks): Promise<ContainerRead<OpenedCommandPack>> {
  const R = COMMAND_PACK_REFUSALS;
  const directory = await readDirectory(src, COMMAND_PACK_SHAPE);
  if (!directory.ok) {
    // An animation file chosen by mistake says so, rather than naming a file inside it.
    const asAnimation = await readDirectory(src, ANIMATION_SHAPE);
    return fail(asAnimation.ok ? PACK_REFUSALS.animationFile : directory.reason);
  }
  const entries = directory.value;
  const listEntry = entries.get(PACK_LIST_ENTRY);
  if (!listEntry) return fail(R.notPackage);
  const listText = await readText(src, listEntry);
  if (!listText.ok) return listText;
  const raw = parseJson(listText.value);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail(R.badManifest);
  const { format, version } = raw as { format?: unknown; version?: unknown };
  if (format !== COMMAND_PACK_FORMAT) return fail(R.notPackage);
  if (typeof version === "number" && version > COMMAND_PACK_VERSION) return fail(R.newer);
  if (jsonDepth(raw, MAX_JSON_DEPTH) > MAX_JSON_DEPTH) return fail(PACK_REFUSALS.tooDeep);

  let manifest: CommandPackManifest;
  try {
    const parsed = commandPackManifestSchema.safeParse(raw);
    if (!parsed.success) return fail(R.badManifest);
    manifest = parsed.data;
  } catch {
    return fail(R.badManifest);
  }
  if (!keptEveryKey(raw, manifest)) return fail(R.notExport);

  // Each command: written as ShowSteward writes it, within the steps' limits, its words its own.
  const words = new Set<string>();
  for (const command of manifest.commands) {
    if (!actionTreeSchema.safeParse({ type: "sequence", steps: command.steps, stopOnError: false }).success) return fail(PACK_REFUSALS.tooDeep);
    const said = wordsOf(command);
    if (!said) return fail(R.notExport);
    for (const word of said) {
      if (words.has(word)) return fail(PACK_REFUSALS.sameWord);
      words.add(word);
    }
  }

  // The animations inside: each its own id, never one of ShowSteward's own.
  const refs = new Set<string>();
  for (const a of manifest.animations) {
    if (refs.has(a.ref)) return fail(R.duplicate);
    if (builtInAnimation(a.ref)) return fail(PACK_REFUSALS.builtInRef);
    refs.add(a.ref);
  }

  // Each step: one this ShowSteward has, nothing of another computer's, every animation and file it names inside.
  const played = new Set<string>();
  const usedByCommands = new Set<string>();
  for (const command of manifest.commands) {
    for (const step of command.steps.flatMap(actionStepsOf)) {
      const problem = stepProblem(step, checks);
      if (problem) return fail(problem);
      const animation = animationOf(step);
      if (animation !== null) {
        if (refs.has(animation)) played.add(animation);
        else if (!builtInAnimation(animation)) return fail(PACK_REFUSALS.noAnimation);
      }
      for (const asset of assetsIn(step.params)) usedByCommands.add(asset);
    }
  }
  if (played.size !== refs.size) return fail(R.unused);

  const contents = await openContents(src, entries, manifest, COMMAND_PACK_SHAPE, usedByCommands);
  if (!contents.ok) return contents;
  for (const [i, doc] of contents.value.documents.entries()) if (doc.id !== manifest.animations[i]!.ref) return fail(R.notExport);
  // A command's step plays pictures, videos and sounds; a font is for an animation's text.
  for (const m of contents.value.media) if (usedByCommands.has(m.item.ref) && m.item.kind === "font") return fail(R.wrongKind);
  return { ok: true, value: { manifest, ...contents.value } };
}
