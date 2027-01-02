/**
 * What S-12's Share as a pack and Import a pack file (and S-25's Import a command pack, W-10's Import a pack file) count
 * and say about command pack files (pack-file.tsx). The Core checks and adds; these are the words.
 */
import type { CommandPackApplyResult, CommandPackCounts, CommandPackExportResult, CommandPackIncoming, PackageImportProgress } from "@showsteward/protocol";
import { importingLine } from "../animations/package-format.js";
import { bangs, commandsWord } from "./command-packs-format.js";
import { whoCanUse } from "./commands-format.js";

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "a, b and c". */
function andList(items: readonly string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]!}`;
}

/** Under the ticks of Share as a pack: what goes in, what stays, and what can't be shared (decision 103). */
export const PACK_TAKES =
  "Who can use them, their cooldowns and their steps go in. Roles, groups, prices, other triggers (hotkeys and deck buttons too) and Running settings stay here. A command with a check of its own can't go in a pack.";

/** "With 2 animations, 3 sounds and 1 picture." for what comes with the commands that are added; "" for nothing. */
export function packContentsLine(counts: CommandPackCounts): string {
  const parts = [
    counts.animations > 0 ? plural(counts.animations, "animation", "animations") : "",
    counts.pictures > 0 ? plural(counts.pictures, "picture", "pictures") : "",
    counts.videos > 0 ? plural(counts.videos, "video", "videos") : "",
    counts.sounds > 0 ? plural(counts.sounds, "sound", "sounds") : "",
    counts.fonts > 0 ? plural(counts.fonts, "font", "fonts") : "",
  ].filter(Boolean);
  return parts.length === 0 ? "" : `With ${andList(parts)}.`;
}

/** The button that adds them: "Add 3 commands", or "Nothing to add" when every one is already yours. */
export const packAddLabel = (counts: CommandPackCounts): string => (counts.adding > 0 ? `Add ${commandsWord(counts.adding)}` : "Nothing to add");

/** Who may use one incoming command, as the commands list says it: "Who can use it: Subs, VIPs". */
export function incomingWho(command: CommandPackIncoming): string {
  const { text } = whoCanUse(command.permission);
  return `Who can use it: ${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** Under the toast's "Cancelled": the Core's answer without that word. It names anything that had to stay. */
export const cancelledText = (reason: string): string => reason.replace(/^Cancelled\. /, "");

/** What to know about one incoming command, each as a short line. */
export function incomingNotes(command: CommandPackIncoming): string[] {
  if (command.taken) return [`You already have !${command.name}, so it is skipped and yours stays as it is.`];
  const notes: string[] = [];
  if (command.held > 0)
    notes.push(
      `${command.held === 1 ? "1 step waits" : `${command.held} steps wait`} for you to check ${command.held === 1 ? "it" : "them"} in the command before ${command.held === 1 ? "it does" : "they do"} anything.`,
    );
  if (command.aliasesLeftOut.length > 0)
    notes.push(
      `${bangs(command.aliasesLeftOut)} ${command.aliasesLeftOut.length === 1 ? "is" : "are"} left out: you already use ${command.aliasesLeftOut.length === 1 ? "that word" : "those words"}.`,
    );
  return notes;
}

/** While it is added: "Adding 2 of 6: raid-intro.webm · 62%. About 40 seconds left.", as S-A14 says it; the commands go in after the files. */
export const packAddingLine = (progress: PackageImportProgress | null): string =>
  progress === null || progress.file === 0 ? "Adding the commands." : importingLine(progress, false);

/** The toast once a pack is added. */
export function packAddedToast(result: CommandPackApplyResult & { added: true }): { title: string; text?: string } {
  if (result.commands.length === 0) return { title: "Nothing was added: you already have them all" };
  const lines = [
    result.skipped.length > 0
      ? `${bangs(result.skipped)} ${result.skipped.length === 1 ? "was" : "were"} already yours, so left as ${result.skipped.length === 1 ? "it was" : "they were"}.`
      : "",
    result.held.length > 0
      ? `${bangs(result.held)} ${result.held.length === 1 ? "has a step that waits" : "have steps that wait"} for you: open ${result.held.length === 1 ? "it" : "each"} and press Use this step.`
      : "",
  ].filter(Boolean);
  return { title: `Added ${commandsWord(result.commands.length)}: ${bangs(result.commands)}`, ...(lines.length > 0 ? { text: lines.join(" ") } : {}) };
}

/** The toast once a pack is saved: "Saved friday-games.showsteward-pack" and where, with what is inside. */
export function packSavedToast(result: CommandPackExportResult & { saved: true }, folder: string): { title: string; text: string } {
  const inside = [
    commandsWord(result.commands),
    result.animations > 0 ? plural(result.animations, "animation", "animations") : "",
    result.files > 0 ? plural(result.files, "file", "files") : "",
  ].filter(Boolean);
  return { title: `Saved ${result.fileName}`, text: `In ${folder}. It holds ${andList(inside)}.` };
}
