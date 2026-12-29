/** The tag reader's own thread: the real one, one that hangs, one that ends, and none at all. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Logger } from "../ports/index.js";
import { pretendTime, realTime, until } from "../ports/testing.js";
import { createTagReader, type TagReader } from "./reader.js";
import { gainOf, WORKER_DATA } from "./read-tags.js";
import { mp3 } from "./songs.js";

let dir: string;
let file: string;
let warned: string[];
const readers: TagReader[] = [];
const logger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: (line) => warned.push(line),
  error: (line) => warned.push(line),
  child: () => logger,
};
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-tags-"));
  file = path.join(dir, "a.mp3");
  await writeFile(file, mp3({ title: "One" }));
  warned = [];
});
afterEach(async () => {
  realTime();
  for (const reader of readers.splice(0)) reader.stop();
  await rm(dir, { recursive: true, force: true });
});
const make = (options: Partial<Parameters<typeof createTagReader>[0]> = {}): TagReader => {
  const reader = createTagReader({ logger, ...options });
  readers.push(reader);
  return reader;
};
const script = (code: string) => () => new Worker(code, { eval: true });

it("reads in a thread of its own, and starts it again after a rest", async () => {
  const threads: Worker[] = [];
  const readTags = new URL("./read-tags.ts", import.meta.url);
  const startWorker = (): Worker => {
    const thread = new Worker(readTags, { workerData: WORKER_DATA });
    threads.push(thread);
    return thread;
  };
  const time = pretendTime();
  const reader = make({ idleMs: 20, startWorker });
  expect(await reader.read({ file, folderName: "x" })).toMatchObject({ result: "track", title: "One" });
  await time.advance(20);
  // A thread that has ended has no number any more.
  await until(() => expect(threads.map((t) => t.threadId)).toEqual([-1]));
  expect(await reader.read({ file, folderName: "x" })).toMatchObject({ result: "track", title: "One" });
  expect(threads).toHaveLength(2);
  // And the thread as the app starts it: one that can't be started would be warned of.
  expect(await make().read({ file: path.join(dir, "gone.mp3"), folderName: "" })).toEqual({ result: "busy", code: "ENOENT" });
  expect(warned).toEqual([]);
});

it("gives up on a file that takes too long, without saying anything about the file", async () => {
  const time = pretendTime();
  const reader = make({ timeoutMs: 100, startWorker: script("require('node:worker_threads').parentPort.on('message', () => {})") });
  const answer = reader.read({ file, folderName: "" });
  await time.advance(100);
  expect(await answer).toEqual({ result: "busy", code: "ETIMEDOUT" });
});

it("calls the file that ends the thread unreadable, and reads the next ones", async () => {
  const reader = make({
    startWorker: script(
      `const { parentPort } = require('node:worker_threads');
       parentPort.on('message', ({ id, request }) => { if (request.file === 'bad') throw new Error('ended'); parentPort.postMessage({ id, result: { result: 'unplayable', format: request.file } }); });`,
    ),
  });
  expect(await reader.read({ file: "good", folderName: "" })).toMatchObject({ format: "good" });
  const [bad, next] = await Promise.all([reader.read({ file: "bad", folderName: "" }), reader.read({ file: "next", folderName: "" })]);
  expect(bad).toEqual({ result: "unplayable", format: "Can't be read" });
  expect(next).toMatchObject({ format: "next" });
});

it("reads the files itself where no thread can be started", async () => {
  const reader = make({
    startWorker: () => {
      throw new Error("no threads here");
    },
  });
  expect(await reader.read({ file, folderName: "" })).toMatchObject({ result: "track", title: "One" });
  expect(await reader.read({ file, folderName: "" })).toMatchObject({ result: "track", title: "One" });
  expect(warned).toHaveLength(1);
});

it("reads only a track's loudness tag just before it plays: ReplayGain, and Opus's R128 against its own reference", async () => {
  const reader = make();
  const tagged = path.join(dir, "tagged.mp3");
  await writeFile(tagged, mp3({ title: "Loud", replayGain: "-7.25 dB" }));
  expect(await reader.read({ file: tagged, folderName: "", gainOnly: true })).toEqual({ result: "gain", gainDb: -7.25 });
  // No tag: nothing to go on, so the page measures it as it plays.
  expect(await reader.read({ file, folderName: "", gainOnly: true })).toEqual({ result: "gain", gainDb: null });
  expect(await reader.read({ file: path.join(dir, "gone.mp3"), folderName: "", gainOnly: true })).toEqual({ result: "gain", gainDb: null });
  // R128_TRACK_GAIN is in 1/256 dB against -23 LUFS: -1536 is 6 dB over it, so 1 dB over ReplayGain's -18 (gain -1).
  // The bug this catches: reading it as ReplayGain's own decibels, or ignoring it, turns an Opus file down by the wrong amount.
  const native = (id: string, value: string) => ({ common: {}, native: { vorbis: [{ id, value }] } });
  expect(gainOf(native("R128_TRACK_GAIN", "-1536"))).toBe(-1);
  expect(gainOf({ common: { replayGainTrackGain: { dB: -3 } }, native: { vorbis: [{ id: "R128_TRACK_GAIN", value: "256" }] } })).toBe(6);
  expect(gainOf(native("R128_TRACK_GAIN", "loud"))).toBeNull();
  expect(gainOf({ common: { replayGainTrackGain: { dB: 400 } }, native: {} })).toBeNull();
});

it("uses the album's gain only for a track with none of its own that can be used", async () => {
  const reader = make();
  const read = async (name: string, tags: Parameters<typeof mp3>[0]) => {
    const at = path.join(dir, name);
    await writeFile(at, mp3(tags));
    return reader.read({ file: at, folderName: "", gainOnly: true });
  };
  expect(await read("album.mp3", { albumGain: "-9.50 dB" })).toEqual({ result: "gain", gainDb: -9.5 });
  // The bug this catches: a quiet song on a loud album turned down by the album's gain, though its own is there.
  expect(await read("both.mp3", { replayGain: "-2.00 dB", albumGain: "-9.50 dB" })).toEqual({ result: "gain", gainDb: -2 });
  const album = { replayGainAlbumGain: { dB: -9 } };
  expect(gainOf({ common: { ...album, replayGainTrackGain: { dB: 400 } }, native: {} })).toBe(-9);
  const opus = (...tags: [string, string][]) => ({ vorbis: tags.map(([id, value]) => ({ id, value })) });
  // Opus's album tag has the same 5 dB between the two references, and wins over ReplayGain's album gain.
  expect(gainOf({ common: album, native: opus(["R128_ALBUM_GAIN", "-1536"]) })).toBe(-1);
  expect(gainOf({ common: album, native: opus(["R128_ALBUM_GAIN", "-1536"], ["R128_TRACK_GAIN", "0"]) })).toBe(5);
  expect(gainOf({ common: { ...album, replayGainTrackGain: { dB: -3 } }, native: opus(["R128_ALBUM_GAIN", "-1536"]) })).toBe(-3);
  expect(gainOf({ common: { replayGainAlbumGain: { dB: -61 } }, native: {} })).toBeNull();
});
