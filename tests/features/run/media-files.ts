/**
 * Pictures, videos, sounds and fonts a scenario can have, and files that are none of these: each made in code, with a real one's
 * beginning and no pixels or sound after it. No two names have the same in them. What is in each is kept for the stand-in of
 * FFmpeg (converter.ts), which has to know what a real one would find there.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { apng, font, gif, jpeg, mp4, oggVorbis, png, svg, wav, webm, webpLossless, woff2 } from "../../../packages/core/src/assets/fixtures.js";
import { songFile } from "./song-file.js";

/** What FFprobe finds in a file. The picture is as it is stored: `turned` has it shown a quarter round, as a phone held upright films. */
export interface Inside {
  ms: number | null;
  picture: { codec: string; width: number; height: number; alpha: boolean; turned: boolean } | null;
  sound: { codec: string; channels: number } | null;
}
/** What a scenario says of a file, beside its name. */
export interface Like {
  /** What it really is, whatever its name says: "a PNG", "an MP3 of 11 minutes", "a font of 21 MB". Left out, what its name ends in. */
  really?: string;
  /** In ms. */
  length?: number;
  width?: number;
  height?: number;
  /** In bytes. */
  size?: number;
  alpha?: boolean;
  turned?: boolean;
}

export const MB = 1024 * 1024;
const BUNGEE = readFileSync(new URL("../../../packages/core/built-in-assets/bungee.ttf", import.meta.url));
const known = new Map<string, Inside>();
const key = (content: Buffer): string => createHash("sha256").update(content).digest("hex");
export const insideOf = (content: Buffer): Inside | undefined => known.get(key(content));
/** What FFmpeg has made of one. */
export const hasInside = (content: Buffer, inside: Inside): void => void known.set(key(content), inside);

/** As large as this, with nothing in the rest. */
export function grown(content: Buffer, size: number): Buffer {
  if (content.length > size) throw new Error(`It is ${content.length} bytes already, and can't be ${size}`);
  return Buffer.concat([content, Buffer.alloc(size - content.length)]);
}

interface Made {
  content: Buffer;
  inside?: Inside;
}
type Whole = Required<Omit<Like, "really" | "size">>;
const picture = (codec: string, { width, height, alpha, turned }: Whole): Inside["picture"] => ({ codec, width, height, alpha, turned });
const still = (content: Buffer, codec: string, like: Whole): Made => ({ content, inside: { ms: null, picture: picture(codec, like), sound: null } });
const moving = (content: Buffer, codec: string, like: Whole): Made => ({ content, inside: { ms: like.length, picture: picture(codec, like), sound: null } });
const video = (content: Buffer, codec: string, like: Whole): Made => ({
  content,
  inside: { ms: like.length, picture: picture(codec, like), sound: { codec: "aac", channels: 2 } },
});
const sound = (content: Buffer, codec: string, { length }: Whole): Made => ({ content, inside: { ms: length, picture: null, sound: { codec, channels: 2 } } });
const text = (words: string): Made => ({ content: Buffer.from(words, "latin1") });
/** A drawing of one circle that is used ten times, ten times over, and again: a hundred thousand circles in a few hundred bytes. */
const OVER_AND_OVER = [1, 2, 3, 4, 5]
  .map((nth) => `<g id="g${nth}">${`<use href="#${nth === 1 ? "one" : `g${nth - 1}`}"/>`.repeat(10)}</g>`)
  .reduce((all, one) => all + one, '<circle id="one" r="3"/>');

/** By what a scenario calls it, or how its name ends. */
const MAKES: Record<string, (like: Whole) => Made> = {
  png: (like) => still(png(like.width, like.height, { alpha: like.alpha }), "png", like),
  jpg: (like) => still(jpeg(like.width, like.height), "mjpeg", like),
  webp: (like) => still(webpLossless(like.width, like.height, like.alpha), "webp", like),
  gif: (like) => still(gif(like.width, like.height, 1, 10), "gif", like),
  "animated gif": (like) => moving(gif(like.width, like.height, 20, like.length / 200), "gif", { ...like, alpha: true }),
  "animated png": (like) => moving(apng(like.width, like.height, [like.length / 2, like.length / 2]), "apng", { ...like, alpha: true }),
  svg: () => ({ content: svg('<circle r="3"/>') }),
  "drawing that uses one circle three times": () => ({ content: svg(`<circle id="one" r="3"/>${'<use href="#one"/>'.repeat(3)}`) }),
  "drawing with a script in it": () => ({ content: svg("<script>alert(1)</script>") }),
  "few hundred bytes that draw the same shapes thousands of times over": () => ({ content: svg(OVER_AND_OVER) }),
  webm: (like) => video(webm({ ...like, ms: like.length }), "vp9", like),
  mp4: (like) => video(mp4({ ...like, ms: like.length }), "h264", like),
  mov: (like) => video(mp4({ ...like, ms: like.length, brand: "qt  " }), like.alpha ? "prores" : "h264", like),
  "damaged video": (like) => ({ content: mp4({ ...like, ms: like.length, brand: "qt  " }) }),
  mp3: (like) => sound(songFile(like.length / 1_000), "mp3", like),
  ogg: (like) => sound(oggVorbis(like.length), "vorbis", like),
  wav: (like) => sound(wav(like.length), "pcm_s16le", like),
  flac: (like) => sound(Buffer.from("fLaC and what it was played from", "latin1"), "flac", like),
  // A real one, whose letters a page can write in.
  ttf: () => ({ content: BUNGEE }),
  otf: () => ({ content: font("otf") }),
  woff2: () => ({ content: woff2() }),
  "photoshop file": () => text("8BPS and its layers"),
  program: () => text("MZ and what it does"),
  "zip file": () => text("PK\u0003\u0004 and what is in it"),
  pdf: () => text("%PDF-1.7 and its pages"),
  "text file": () => text("Milk, eggs, a new microphone"),
};
const SAME: Record<string, string> = { jpeg: "jpg", font: "ttf", psd: "photoshop file", exe: "program", zip: "zip file", txt: "text file" };
/** Said of any file of that kind: which one it is, its name says. */
const BY_NAME = new Set(["picture", "video", "sound"]);

/** "an MP3 of 11 minutes": what it is, and how much of it. */
function read(said: string): { what: string; more: Like } {
  const [, what = "", size, minutes] = /^(?:an? )?(.*?)(?: of (?:([\d.]+) MB|(\d+) minutes))?$/i.exec(said)!;
  return { what, more: { ...(size ? { size: Number(size) * MB } : {}), ...(minutes ? { length: Number(minutes) * 60_000 } : {}) } };
}

/** What is in a file of this name. */
export function mediaFile(name: string, like: Like = {}): Buffer {
  const ending = name.split(".").pop()!.toLowerCase();
  const { what, more } = read(like.really ?? ending);
  if (what === "empty") return Buffer.alloc(0);
  const said = BY_NAME.has(what.toLowerCase()) ? ending : what.toLowerCase();
  // One that has a length moves.
  const kind = said === "gif" && like.length !== undefined ? "animated gif" : said;
  const makes = MAKES[SAME[kind] ?? kind];
  if (!makes)
    throw new Error(`Say what is in "${name}", ${like.really ?? "by its ending"}, in run/media-files.ts. There are: ${Object.keys(MAKES).join(" · ")}`);
  const whole = { ...{ length: 4_000, width: 1_280, height: 720, alpha: false, turned: false }, ...like, ...more };
  const { content, inside } = makes(whole);
  // Its name is in it, after its end: no two are the same.
  const named = kind === "woff2" ? content : Buffer.concat([content, Buffer.from(kind.includes("draw") || kind === "svg" ? `<!-- ${name} -->` : `\0${name}`)]);
  const { size } = whole as Like;
  const file = size === undefined ? named : grown(named, size);
  if (inside) known.set(key(file), inside);
  return file;
}
