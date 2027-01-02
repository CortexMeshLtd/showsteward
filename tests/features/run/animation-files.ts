/**
 * Animation files, as ".showsteward-anim": one that somebody else's ShowSteward has made, one that no ShowSteward would make, and what
 * is in one that mine has made.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import {
  ANIMATION_SHAPE,
  animationEntry,
  fontEntry,
  measure,
  mediaEntry,
  openPackage,
  writePackage,
  type OpenedPackage,
} from "../../../packages/core/src/animation-packages/index.js";
import { bufferSource, sniffMedia } from "../../../packages/core/src/assets/index.js";
import { PACKAGE_LICENCE_WORDS, PACKAGE_LICENCES, type AnimationDocument, type Asset, type PackageLicence } from "../../../packages/protocol/src/index.js";
import { listed } from "./fields.js";
import { checked, htmlAnimation, newId } from "./my-animations.js";
import { grown, mediaFile, type Like } from "./media-files.js";
import { sizeOf, withEnding } from "./my-files.js";
import type { Under } from "./steps.js";

/** One of its files, as it is in the library of whoever made it: a video is a WebM there by now, and a sound an OGG, whatever they were. */
interface Inside {
  name: string;
  content: Buffer;
  sha256: string;
  asset: Asset;
}
const NOW: Readonly<Record<string, string>> = { mov: "webm", mp4: "webm", wav: "ogg", flac: "ogg" };
async function inside(name: string, like: Like = {}, more = 0): Promise<Inside> {
  const file = withEnding(name);
  const really = NOW[file.split(".").pop()!];
  const usual = mediaFile(file, { ...(really ? { really } : {}), ...like });
  const content = more > 0 ? grown(usual, usual.length + more) : usual;
  const sha256 = createHash("sha256").update(content).digest("hex");
  const sniffed = await sniffMedia(bufferSource(content));
  // What it isn't is found out by whoever opens the file.
  const { kind, format } = sniffed.ok ? sniffed.facts : ({ kind: "image", format: "png" } as const);
  const asset = { id: `${sha256.slice(0, 32)}.${format}`, name, kind, format, bytes: content.length } as Asset;
  return { name, content, sha256, asset };
}
/** Where the layers of one from before stand on its stage of 1920 × 1080, and where its words start when they come in from the left. */
export const OLDER = {
  words: { left: 100, top: 100, right: 900, bottom: 300 },
  picture: { left: 0, top: 400, right: 640, bottom: 760 },
  comesInMs: 1_000,
} as const;
/** The HTML has lines of its own for each file. As it was before, each was a layer. */
function olderAnimation({ name, words, files, durationMs, comesIn }: Older): object {
  const at = ({ left, top, right, bottom }: (typeof OLDER)["words" | "picture"]): object => ({
    ...{ x: left, y: top, width: right - left, height: bottom - top, anchor: [0, 0] },
  });
  const { left, top, right } = OLDER.words;
  const position = [
    { t: 0, value: [-right, top] },
    { t: OLDER.comesInMs, value: [left, top], easing: "ease-out" },
  ];
  const layers = files.map(({ id: asset, kind }, i) => ({
    ...{ id: `layer-${i}`, name: `Layer ${i}`, asset },
    ...(kind === "sound" ? { type: "sound" } : { type: kind === "video" ? "video" : "image", ...at(OLDER.picture) }),
  }));
  const text = { type: "text", id: "words", name: "Words", ...at(OLDER.words), text: words, ...(comesIn ? { tracks: { position } } : {}) };
  return {
    ...{ format: "showsteward-animation", version: 1, id: newId(name), name },
    ...{ stage: { width: 1920, height: 1080 }, durationMs, layers: [text, ...layers] },
  };
}

interface Older {
  name: string;
  words: string;
  files: readonly Asset[];
  durationMs: number;
  comesIn: boolean;
}

/** What the table of a story says of one. */
interface Said {
  animations: string[];
  words: string | null;
  comesIn: boolean;
  files: string[];
  older: boolean;
  /** In ms. */
  length: number;
  madeBy: string;
  note: string;
  licence: PackageLicence;
  /** All of the file, in bytes. */
  size: number | null;
}
const HEADINGS: Record<string, (said: Said, is: string) => void> = {
  Animation: (said, is) => void (said.animations = [is]),
  Animations: (said, is) => void (said.animations = listed(is)),
  Words: (said, is) => void (said.words = is),
  "Words come in": (said, is) => {
    if (is !== "from the left, for 1 second") throw new Error(`The words of an animation file come in "from the left, for 1 second", and not "${is}"`);
    said.comesIn = true;
  },
  Files: (said, is) => void (said.files = listed(is)),
  Fonts: (said, is) => void (is === "none" || said.files.push(...listed(is))),
  "Made with": (said, is) => void (said.older = /before/.test(is)),
  Length: (said, is) => void (said.length = Number.parseFloat(is) * 1_000),
  "Made by": (said, is) => void (said.madeBy = is),
  Note: (said, is) => void (said.note = is),
  Licence: (said, is) => {
    const found = PACKAGE_LICENCES.find((one) => PACKAGE_LICENCE_WORDS[one] === is);
    if (!found) throw new Error(`The licence of an animation file is one of: ${Object.values(PACKAGE_LICENCE_WORDS).join(" · ")}`);
    said.licence = found;
  },
  Size: (said, is) => void (said.size = sizeOf(is)),
};
/** "a game": what is changed of a whole one, by what the story says it really is. */
interface Wrong {
  list?: Record<string, unknown>;
  document?: (document: AnimationDocument) => object;
  file?: Like;
  beside?: { name: string; text: string };
  bytes?: (file: Buffer) => Buffer;
}
export const WRONG: Record<string, Wrong> = {
  "only half downloaded": { bytes: (file) => file.subarray(0, file.length / 2) },
  "an animation with a program in it": { file: { really: "a program" } },
  "an animation with a script beside it": { beside: { name: "setup.js", text: "steals()" } },
  "an animation with a script on line 2 of its HTML": {
    document: (document) => (document.kind === "html" ? { ...document, html: `<p>Party</p>\n<script>steals()</script>\n${document.html}` } : document),
  },
  "from a newer ShowSteward": { list: { version: 99 } },
  "a text file": { bytes: () => Buffer.from("Remember the milk\n") },
  "a game": { beside: { name: "game.json", text: "{}" } },
};

/** The files inside each, by what its HTML calls them: none of them is anywhere until it is added. */
export const bringsWith = new WeakMap<Buffer, readonly string[]>();

/** `more`: so many bytes more in the last of its files, for one that is as large as the story says. */
export async function animationFile(rows: Under["rows"], more = 0): Promise<Buffer> {
  const said: Said = {
    animations: ["Party"],
    words: null,
    comesIn: false,
    files: [],
    older: false,
    length: 4_000,
    madeBy: "",
    note: "",
    licence: "credit",
    size: null,
  };
  let wrong: Wrong = {};
  for (const { what = "", is = "" } of rows) {
    if (what === "Really") {
      if (!(is in WRONG)) throw new Error(`Say what "${is}" is, in run/animation-files.ts. There are: ${Object.keys(WRONG).join(" · ")}`);
      wrong = WRONG[is]!;
      continue;
    }
    const reads = HEADINGS[what];
    if (!reads) throw new Error(`Say what "${what}" of an animation file is, in run/animation-files.ts. There are: ${Object.keys(HEADINGS).join(" · ")}`);
    reads(said, is);
  }
  const files = await Promise.all(
    (wrong.file ? ["Pink card.png"] : said.files).map((name, i, all) => inside(name, wrong.file, i === all.length - 1 ? more : 0)),
  );
  const documents = said.animations.map((name) => {
    const words = said.words ?? name;
    if (said.older) return olderAnimation({ name, words, files: files.map(({ asset }) => asset), durationMs: said.length, comesIn: said.comesIn });
    if (said.comesIn) throw new Error("Only one from before says how its words come in");
    const document = checked({
      ...htmlAnimation(name, words, {
        files: files.map(({ asset }) => asset),
        css: "@keyframes grows { from { opacity: 0 } }\n.words { animation: grows 3s }",
      }),
      durationMs: said.length,
      leavesAt: said.length - 500,
    });
    return wrong.document?.(document) ?? document;
  });
  const texts = documents.map((one) => JSON.stringify(one));
  const family = (name: string): string => name.replace(/\.\w+$/, "");
  const fonts = files.filter(({ asset }) => asset.kind === "font");
  const media = files.filter(({ asset }) => asset.kind !== "font");
  const about = ({ asset, sha256, content, name }: Inside) => ({ sha256, ref: asset.id, name, format: asset.format, bytes: content.length, builtIn: false });
  const list = {
    ...{ format: "showsteward-anim", version: fonts.length > 0 ? 2 : 1, name: said.animations[0], madeBy: said.madeBy, licence: said.licence, note: said.note },
    animations: said.animations.map((name, i) => ({ name, bytes: Buffer.byteLength(texts[i]!) })),
    media: media.map((one) => ({ ...about(one), kind: one.asset.kind, licence: null })),
    fonts: fonts.map((one) => ({ ...about(one), family: family(one.name), licence: null, designer: null })),
    ...wrong.list,
  };
  const whole = async (name: string, content: Buffer) => {
    const chunks = (): AsyncIterable<Buffer> => Readable.from([content]) as AsyncIterable<Buffer>;
    return { name, ...(await measure(chunks())), chunks };
  };
  const parts: Buffer[] = [];
  await writePackage(
    { write: (chunk) => Promise.resolve(void parts.push(Buffer.from(chunk))) },
    [
      { name: "manifest.json", text: JSON.stringify(list) },
      ...texts.map((text, i) => ({ name: animationEntry(i + 1), text })),
      ...(await Promise.all(media.map((one) => whole(mediaEntry(one.sha256), one.content)))),
      ...(await Promise.all(fonts.map((one) => whole(fontEntry(one.sha256), one.content)))),
      ...(wrong.beside ? [wrong.beside] : []),
    ],
    wrong.beside ? { ...ANIMATION_SHAPE, entryName: /./ } : ANIMATION_SHAPE,
  );
  const made = Buffer.concat(parts);
  if (said.size !== null && more === 0) {
    if (files.length === 0 || made.length > said.size) throw new Error(`It is ${made.length} bytes with those files, and can't be ${said.size}`);
    return animationFile(rows, said.size - made.length);
  }
  const file = wrong.bytes?.(made) ?? made;
  bringsWith.set(
    file,
    files.map(({ asset }) => asset.id),
  );
  return file;
}

/** What is in one, as whoever I send it to would find it. */
export const inTheAnimationFile = async (file: string): Promise<OpenedPackage> => inThatAnimationFile(await readFile(file), file);
/** The same of one that is inside another file, as a theme's are. */
export async function inThatAnimationFile(content: Buffer, file: string): Promise<OpenedPackage> {
  const opened = await openPackage(bufferSource(content));
  if (!opened.ok) throw new Error(`${file} can't be opened: ${opened.reason}`);
  return opened.value;
}
