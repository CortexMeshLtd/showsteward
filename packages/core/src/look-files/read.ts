/**
 * Widget looks as they arrive in somebody's file (decision 73; S-O38, S-O52 to S-O55), and as they leave in one. A theme page,
 * a theme file and a look's own file hold the same words (look-text.ts in the protocol), and every look that comes in, from
 * any of them, is read, checked and named here and nowhere else.
 *
 * Each stands alone: a mistake in one leaves the others as they are. Its pictures and fonts are recognised by their
 * content with the media library's own checks. `hash` names exactly what is in the file, files and all: "Keep it" is said to
 * one hash, and only what still has it is added.
 */
import { createHash } from "node:crypto";
import { setImmediate as breath } from "node:timers/promises";
import {
  LOOK_FILE_NAME,
  lookFileProblem,
  lookNames,
  lookTextReader,
  WIDGET_TYPES,
  type LookLineProblem,
  type LookReading,
  type LookText,
} from "@showsteward/protocol";
import { bufferSource, limitProblem, sniffMedia, type MediaFacts } from "../assets/index.js";
import { lookHash, tooManyPixels } from "./check.js";

/** One of a look's own pictures or fonts, whole. */
export interface LookFileBytes {
  readonly name: string;
  readonly data: Buffer;
}

/** A look as it goes into a file. */
export interface CarriedLook extends LookText {
  readonly files: readonly LookFileBytes[];
}

export interface ArrivedFile extends LookFileBytes {
  readonly kind: "picture" | "font";
  readonly format: MediaFacts["format"];
  readonly width: number | null;
  readonly height: number | null;
}

export interface ArrivedLook extends LookReading {
  /** The ones it uses. One it never names is left behind. */
  readonly files: readonly ArrivedFile[];
  /** Null without a kind of widget it is for. One with mistakes has a hash too, for "Open in the editor". */
  readonly hash: string | null;
  /** For a kind of widget that can't have a look in this version: another ShowSteward may know how. */
  readonly newer: boolean;
}

/** A look's words in a file, the number of their first line there, and its files; `data` null for one that can't be read out. */
export interface LookBlock {
  readonly text: string;
  readonly line: number;
  readonly files: readonly { readonly name: string; readonly data: Buffer | null }[];
}

export const sha32 = (data: Buffer): string => createHash("sha256").update(data).digest("hex").slice(0, 32);
const isFont = (name: string): boolean => /\.(?:ttf|otf|woff2)$/.test(name);
/** The files a look names anywhere, which are the ones the overlay page is told of (widget-looks.ts `document`). */
export const usedFiles = <F extends { readonly name: string }>({ html, css }: { readonly html: string; readonly css: string }, files: readonly F[]): F[] =>
  files.filter(({ name }) => lookNames({ html, css }, name));

const LATER = new Set(Object.values(WIDGET_TYPES).map((t) => t.name.toLowerCase()));

/** The file as the media library knows it, or why a look can't use it. */
async function readFileOf({ name, data }: LookBlock["files"][number]): Promise<ArrivedFile | string> {
  const wanted = isFont(name) ? "font" : "picture";
  if (data === null || data.length === 0) return `${name} is damaged, so it can't be used. Ask for the file again.`;
  const sniffed = await sniffMedia(bufferSource(data));
  if (!sniffed.ok) return `${name} is damaged, or it isn't a ${wanted}.`;
  const { facts } = sniffed;
  if (facts.kind === "animated-image") return `${name} is a moving picture. Only still ones can be used: move it with CSS instead.`;
  if (facts.kind !== (wanted === "font" ? "font" : "image")) return `${name} isn't a ${wanted}.`;
  const limit = limitProblem(facts, data.length);
  return limit ? `${name} can't be used. ${limit}` : { name, data, kind: wanted, format: facts.format, width: facts.width, height: facts.height };
}

/**
 * Reads and checks every look of one file, one after another and each by itself. Forty large ones take a while, and an alert
 * or the panic button must not wait for them: everything else has its turn between two, and between two files.
 */
export async function readLooks(blocks: readonly LookBlock[]): Promise<ArrivedLook[]> {
  const read = lookTextReader();
  const looks: ArrivedLook[] = [];
  for (const block of blocks) {
    await breath();
    looks.push(await arrived(block, read({ text: block.text, line: block.line, files: block.files.map((f) => f.name) })));
  }
  return looks;
}

async function arrived(block: LookBlock, reading: LookReading): Promise<ArrivedLook> {
  const named = new Map<string, LookBlock["files"][number]>();
  const wrong: LookLineProblem[] = [];
  const say = (name: string, short: string, text: string): void => void wrong.push(lookFileProblem(reading, name, short, text));
  for (const file of usedFiles(reading, block.files)) {
    if (!LOOK_FILE_NAME.test(file.name)) continue;
    const low = file.name.toLowerCase();
    if (named.has(low)) say(file.name, "Two files with one name", `${file.name} is in the file twice.`);
    else named.set(low, file);
  }
  const files: ArrivedFile[] = [];
  for (const file of named.values()) {
    await breath();
    const read = await readFileOf(file);
    if (typeof read === "string") say(file.name, "A file can't be used", read);
    else files.push(read);
  }
  const large = tooManyPixels(files.map((f) => ({ name: f.name, size: f })));
  if (large) say(large.name, "Pictures too large", large.text);
  const { type, html, css, ownWay } = reading;
  return {
    ...reading,
    ok: reading.ok && wrong.length === 0,
    problems: [...wrong, ...reading.problems].slice(0, 30).sort((a, b) => a.line - b.line),
    errors: reading.errors + wrong.length,
    files,
    // As the media library would name the files, were they kept to the byte.
    hash: type === null ? null : lookHash(type, { html, css, ownWay, files: files.map((f) => ({ name: f.name, asset: `${sha32(f.data)}.${f.format}` })) }),
    newer: type === null && LATER.has(reading.widget),
  };
}
