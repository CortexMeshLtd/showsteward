/**
 * Command pack files: one `.showsteward-pack` file that carries chat commands with the animations, pictures and
 * sounds they play, to share with a friend or the community (S-12 "Import a pack file" in Add from a pack, S-25
 * "Import a command pack", W-10; S-12 "Share as a pack"). The format is described in docs/v2/02-architecture.md,
 * "Command packs"; this file is its written agreement (lesson 239). The Core's packages/core/src/command-pack-files
 * reads and writes it.
 *
 * ## The file
 *
 * The same container as a `.showsteward-anim` file (animation-packages.ts: a zip in one fixed shape, read strictly),
 * with `pack.json` where an animation file has `manifest.json`:
 *
 *   pack.json             what is inside: the pack's name, who made it, a note, the commands, and the lists below
 *   animations/<n>.json   the animations of the sender's own that the commands play, numbered from 1 in `animations`' order
 *   media/<sha256>        each picture, video or sound the commands or their animations use
 *   fonts/<sha256>        each font file the animations' text uses
 *
 * - A command is its words (`name`, `aliases`), who can use it, its two waits, "Mods skip the cooldown", "Only while
 *   I'm live", whether it is on, and its steps. A step plays one of the file's animations by that animation's `ref`,
 *   and uses one of its pictures or sounds as `{ "asset": <the media's ref> }`; the importer gives each the id this
 *   computer gives it and rewrites the steps to match. A step may also play one of ShowSteward's own animations by
 *   its usual id.
 * - It holds media and settings only, never code. No script or program is inside, a Run a program step names no
 *   program and no folder, a web request's kept-secret header is LEFT_OUT_SECRET_REF (web-and-programs.ts), and
 *   nothing of the sender's own set-up travels: no roles, groups, prices, hotkeys, deck buttons or other triggers,
 *   and no sign-in.
 * - It is read strictly, as an animation file is: a file that breaks any rule or limit is refused with the reason,
 *   and nothing is changed. Nothing is tidied up to make it fit.
 * - A web request, a Home Assistant step that can reach beyond the lights, and a Run a program step arrive held
 *   until the streamer has looked at them (needs-look.ts), as from a set-up file.
 * - Commands the streamer already has (the same word, as "Add from a pack" decides) are skipped, so nothing of
 *   theirs is overwritten; only what the commands that come in use is added.
 *
 * Versions: 1. A file from a newer ShowSteward is refused, with the reason, and nothing changes.
 */
import { z } from "zod";
import { animationIdSchema } from "./animation.js";
import { PACKAGE_LIMITS, packageFontSchema, packageMediaSchema } from "./animation-packages.js";
import { ASSET_LIMITS } from "./assets.js";
import { COMMAND_STEPS_MAX, COMMANDS_LIMITS, commandPermissionSchema, commandsItemIdSchema } from "./commands.js";
import { actionNodeSchema } from "./rules.js";

const MB = 1024 * 1024;

export const COMMAND_PACK_FORMAT = "showsteward-pack";
/** The newest version this ShowSteward writes and reads. */
export const COMMAND_PACK_VERSION = 1;
export const COMMAND_PACK_EXTENSION = ".showsteward-pack";

export const COMMAND_PACK_LIMITS = {
  /** The whole file: an animation file's limit. */
  maxFileBytes: PACKAGE_LIMITS.maxFileBytes,
  /** Every entry unpacked, added up. */
  maxUnpackedBytes: PACKAGE_LIMITS.maxUnpackedBytes,
  maxCommands: 50,
  maxAnimations: PACKAGE_LIMITS.maxAnimations,
  maxMedia: PACKAGE_LIMITS.maxMedia,
  maxFonts: PACKAGE_LIMITS.maxFonts,
  /** pack.json, unpacked: room for 50 commands of many steps. */
  maxListBytes: 2 * MB,
  /** The pack's name, as the import shows it. */
  maxNameLength: 60,
  maxMadeByLength: PACKAGE_LIMITS.maxMadeByLength,
  maxNoteLength: PACKAGE_LIMITS.maxNoteLength,
  /** What one command does, in words, for the import: one that does more than this can say is refused, never cut short. */
  maxDoesLength: 4_000,
  /** How long an opened file waits for "Add", ms. */
  importKeepMs: 30 * 60 * 1000,
} as const;

/** The most entries a file can have: pack.json, the animations, the media and the fonts. */
export const COMMAND_PACK_MAX_ENTRIES = 1 + COMMAND_PACK_LIMITS.maxAnimations + COMMAND_PACK_LIMITS.maxMedia + COMMAND_PACK_LIMITS.maxFonts;

/** The longest name part of a file name S-12's Share as a pack offers, before ".showsteward-pack". */
const FILE_NAME_LETTERS = 60;

/** S-12 Share as a pack: the file name offered, from the pack's name. "Friday games!" -> "friday-games.showsteward-pack". */
export function commandPackFileName(name: string): string {
  const words = name
    .normalize("NFKD")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let base = "";
  for (const word of words) {
    const next = base ? `${base}-${word}` : word;
    if (next.length > FILE_NAME_LETTERS) {
      if (!base) base = word.slice(0, FILE_NAME_LETTERS);
      break;
    }
    base = next;
  }
  return `${base || "commands"}${COMMAND_PACK_EXTENSION}`;
}

const L = COMMANDS_LIMITS;
const word = z.string().min(1).max(L.maxNameLength);
const seconds = z.number().int().min(0).max(L.maxCooldownSeconds);

/** One command in pack.json. Its steps are checked again by the Core, step by step. */
export const packCommandSchema = z.strictObject({
  /** Without the "!": "hype". */
  name: word,
  aliases: z.array(word).max(L.maxAliases),
  permission: commandPermissionSchema,
  cooldownSeconds: seconds,
  userCooldownSeconds: seconds,
  modsSkipCooldown: z.boolean(),
  liveOnly: z.boolean(),
  enabled: z.boolean(),
  steps: z.array(actionNodeSchema).min(1).max(COMMAND_STEPS_MAX),
});
export type PackCommand = z.output<typeof packCommandSchema>;

/** One animation in pack.json. Its entry is `animations/<n>.json`, n counting from 1 in this list's order. */
export const packAnimationSchema = z.strictObject({
  /** The id the commands' steps play it by: the document's own id, as the sender had it. */
  ref: animationIdSchema,
  /** Must be the document's own name. */
  name: z.string().min(1).max(PACKAGE_LIMITS.maxNameLength),
  bytes: z.number().int().min(1).max(PACKAGE_LIMITS.maxAnimationBytes),
});

/** pack.json. */
export const commandPackManifestSchema = z.strictObject({
  format: z.literal(COMMAND_PACK_FORMAT),
  version: z.literal(COMMAND_PACK_VERSION),
  /** "Friday games". */
  name: z.string().min(1).max(COMMAND_PACK_LIMITS.maxNameLength),
  /** Who made it; may be empty. */
  madeBy: z.string().max(COMMAND_PACK_LIMITS.maxMadeByLength),
  /** A note for whoever imports it; may be empty. */
  note: z.string().max(COMMAND_PACK_LIMITS.maxNoteLength),
  commands: z.array(packCommandSchema).min(1).max(COMMAND_PACK_LIMITS.maxCommands),
  animations: z.array(packAnimationSchema).max(COMMAND_PACK_LIMITS.maxAnimations),
  media: z.array(packageMediaSchema).max(COMMAND_PACK_LIMITS.maxMedia),
  fonts: z.array(packageFontSchema).max(COMMAND_PACK_LIMITS.maxFonts),
});
export type CommandPackManifest = z.output<typeof commandPackManifestSchema>;

// ---------------------------------------------------------------- the commandPacks.* methods

/** An opened file waiting for "Add". */
export const commandPackImportIdSchema = z.string().regex(/^[0-9a-f-]{36}$/, "must be an import id");

/** S-12 Share as a pack, as the window sends it. The window process adds the path from its save dialog. */
const commandPackExportOptionsShape = z.object({
  /** The commands ticked, by id. */
  ids: z.array(commandsItemIdSchema).min(1).max(COMMAND_PACK_LIMITS.maxCommands),
  name: z.string().max(COMMAND_PACK_LIMITS.maxNameLength * 4),
  madeBy: z.string().max(COMMAND_PACK_LIMITS.maxMadeByLength * 4),
  note: z.string().max(COMMAND_PACK_LIMITS.maxNoteLength * 4),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandPackExportOptions extends z.output<typeof commandPackExportOptionsShape> {}
export const commandPackExportOptionsSchema: z.ZodType<CommandPackExportOptions, CommandPackExportOptions> = commandPackExportOptionsShape;

/** `commandPacks.export`: called by the window's main process only, with the path from its save dialog. */
const commandPackExportParamsShape = commandPackExportOptionsShape.extend({ path: z.string().min(1).max(ASSET_LIMITS.maxPathLength) });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandPackExportParams extends z.output<typeof commandPackExportParamsShape> {}
export const commandPackExportParamsSchema: z.ZodType<CommandPackExportParams, CommandPackExportParams> = commandPackExportParamsShape;

const commandPackExportResultShape = z.discriminatedUnion("saved", [
  z.object({
    saved: z.literal(true),
    fileName: z.string().max(260),
    bytes: z.number().int().min(0),
    commands: z.number().int().min(0),
    animations: z.number().int().min(0),
    /** Pictures, videos, sounds and fonts inside. */
    files: z.number().int().min(0),
  }),
  z.object({ saved: z.literal(false), reason: z.string().max(600) }),
]);
export type CommandPackExportResult =
  { saved: true; fileName: string; bytes: number; commands: number; animations: number; files: number } | { saved: false; reason: string };
export const commandPackExportResultSchema: z.ZodType<CommandPackExportResult, CommandPackExportResult> = commandPackExportResultShape;

/** `commandPacks.inspect`: called by the window's main process only, with the path from its open dialog. */
const commandPackInspectParamsShape = z.object({ path: z.string().min(1).max(ASSET_LIMITS.maxPathLength) });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandPackInspectParams extends z.output<typeof commandPackInspectParamsShape> {}
export const commandPackInspectParamsSchema: z.ZodType<CommandPackInspectParams, CommandPackInspectParams> = commandPackInspectParamsShape;

/** One command in an opened file, and what would happen to it. */
const commandPackIncomingShape = z.object({
  name: word,
  /** Its other names that come with it. */
  aliases: z.array(word).max(L.maxAliases),
  /** Its other names already used here: left out. */
  aliasesLeftOut: z.array(word).max(L.maxAliases),
  /** A word of yours already answers to its name: it is skipped, and yours is left as it is. */
  taken: z.boolean(),
  /** Who can use it, as the pack says. */
  permission: commandPermissionSchema,
  /**
   * What it does: Play "Party popper", say "Thanks {user}" in chat. Every step that reaches further than the overlay,
   * sounds, chat and counters is named, the riskiest first; only harmless ones are shortened.
   */
  does: z.string().max(COMMAND_PACK_LIMITS.maxDoesLength),
  /** Its steps that arrive held until you have looked at them (a web request, a Home Assistant step, a program to run). */
  held: z.number().int().min(0),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandPackIncoming extends z.output<typeof commandPackIncomingShape> {}

const countShape = z.object({
  /** Commands that would be added (not taken). */
  adding: z.number().int().min(0),
  skipped: z.number().int().min(0),
  /** Animations, pictures (moving ones included), videos, sounds and fonts that would be added with them. */
  animations: z.number().int().min(0),
  pictures: z.number().int().min(0),
  videos: z.number().int().min(0),
  sounds: z.number().int().min(0),
  fonts: z.number().int().min(0),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandPackCounts extends z.output<typeof countShape> {}

const commandPackInspectionShape = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    importId: commandPackImportIdSchema,
    fileName: z.string().max(260),
    /** The file's size. */
    bytes: z.number().int().min(0),
    name: z.string().max(COMMAND_PACK_LIMITS.maxNameLength),
    madeBy: z.string().max(COMMAND_PACK_LIMITS.maxMadeByLength),
    note: z.string().max(COMMAND_PACK_LIMITS.maxNoteLength),
    commands: z.array(commandPackIncomingShape).min(1).max(COMMAND_PACK_LIMITS.maxCommands),
    counts: countShape,
    unpackedBytes: z.number().int().min(0),
  }),
  z.object({
    ok: z.literal(false),
    fileName: z.string().max(260),
    bytes: z.number().int().min(0),
    /** Why, as sentences that start "It ...". Nothing was changed. */
    reason: z.string().max(600),
  }),
]);
export type CommandPackInspection =
  | {
      ok: true;
      importId: string;
      fileName: string;
      bytes: number;
      name: string;
      madeBy: string;
      note: string;
      commands: CommandPackIncoming[];
      counts: CommandPackCounts;
      unpackedBytes: number;
    }
  | { ok: false; fileName: string; bytes: number; reason: string };
export const commandPackInspectionSchema: z.ZodType<CommandPackInspection, CommandPackInspection> = commandPackInspectionShape;

/** `commandPacks.apply` and `commandPacks.cancel`: an opened file. */
const commandPackTargetShape = z.object({ importId: commandPackImportIdSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandPackTarget extends z.output<typeof commandPackTargetShape> {}
export const commandPackTargetSchema: z.ZodType<CommandPackTarget, CommandPackTarget> = commandPackTargetShape;

const names = z.array(word).max(COMMAND_PACK_LIMITS.maxCommands);
const commandPackApplyResultShape = z.discriminatedUnion("added", [
  z.object({
    added: z.literal(true),
    /** Names added, without the "!". */
    commands: names,
    /** Already yours when it was added, so left alone. */
    skipped: names,
    /** Of those added, the ones with a step that waits for you to look at it. */
    held: names,
    animations: z.number().int().min(0),
    /** Pictures, videos, sounds and fonts that were not in your media library yet. */
    files: z.number().int().min(0),
  }),
  /** Nothing was added: why, in plain words. */
  z.object({ added: z.literal(false), reason: z.string().max(600) }),
]);
export type CommandPackApplyResult =
  { added: true; commands: string[]; skipped: string[]; held: string[]; animations: number; files: number } | { added: false; reason: string };
export const commandPackApplyResultSchema: z.ZodType<CommandPackApplyResult, CommandPackApplyResult> = commandPackApplyResultShape;
