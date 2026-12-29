/** What a release is built with: Read aloud's model is the pinned one, file by file (apps/desktop/scripts/fetch-pocket-tts.mjs). */
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POCKET_FILES } from "./pocket.js";

interface Manifest {
  readonly model: string;
  readonly licence: string;
  readonly page: string;
  readonly commit: string;
  readonly files: Readonly<Record<string, { readonly bytes: number; readonly sha256: string }>>;
}
const scripts = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "apps", "desktop", "scripts");
const { ensurePocketTts } = (await import(pathToFileURL(path.join(scripts, "fetch-pocket-tts.mjs")).href)) as {
  ensurePocketTts: (options: { dir: string; checkOnly?: boolean; manifest: Manifest }) => Promise<string>;
};
const pinned = JSON.parse(await readFile(path.join(scripts, "pocket-tts-manifest.json"), "utf8")) as Manifest;

const WORDS: Readonly<Record<string, string>> = { "a.onnx": "the model", LICENSE: "its licence" };
const manifest: Manifest = {
  ...{ model: "m", licence: "CC-BY-4.0", page: "https://example.org/model", commit: "c0ffee" },
  files: Object.fromEntries(
    Object.entries(WORDS).map(([file, words]) => [file, { bytes: words.length, sha256: createHash("sha256").update(words).digest("hex") }]),
  ),
};

let dir: string;
let asked: string[];
let answer: (file: string) => Response;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-pocket-"));
  asked = [];
  answer = (file) => new Response(WORDS[file]);
  // A folder of the developer's own named here would make every call only check.
  vi.stubEnv("SHOWSTEWARD_TTS_POCKET_DIR", "");
  vi.stubGlobal("fetch", (url: string) => {
    asked.push(url);
    return Promise.resolve(answer(url.split("/").at(-1)!));
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

describe("Read aloud's model in a release", () => {
  it("is pinned by commit and SHA-256: every file the reader loads, the licence, and nothing else", () => {
    expect(Object.keys(pinned.files)).toEqual([...POCKET_FILES, "LICENSE", "README.md"]);
    expect(pinned.commit).toMatch(/^[0-9a-f]{40}$/);
    for (const { sha256 } of Object.values(pinned.files)) expect(sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("downloads only what is missing or isn't the pinned file, from the pinned commit", async () => {
    await writeFile(path.join(dir, "a.onnx"), "an older model");
    await writeFile(path.join(dir, "LICENSE"), WORDS.LICENSE!);
    await ensurePocketTts({ dir, manifest });
    expect(asked).toEqual(["https://example.org/model/resolve/c0ffee/a.onnx"]);
    expect(await readFile(path.join(dir, "a.onnx"), "utf8")).toBe("the model");
    await ensurePocketTts({ dir, manifest });
    expect(asked).toHaveLength(1);
  });

  it("refuses a file that isn't the pinned one and keeps nothing of it, but tries a broken download again", async () => {
    answer = () => new Response("something else");
    await expect(ensurePocketTts({ dir, manifest })).rejects.toThrow(/REFUSED/);
    expect(asked).toHaveLength(1);
    expect(await readdir(dir)).toEqual([]);
    answer = (file) => (asked.length === 2 ? new Response("busy", { status: 503 }) : new Response(WORDS[file]));
    await ensurePocketTts({ dir, manifest });
    expect((await readdir(dir)).sort()).toEqual(["LICENSE", "a.onnx"]);
  });

  it("only checks when asked to, and says which file is wrong", async () => {
    await writeFile(path.join(dir, "LICENSE"), "another licence");
    await expect(ensurePocketTts({ dir, manifest, checkOnly: true })).rejects.toThrow("a.onnx is missing, LICENSE is not the pinned file");
    expect(asked).toEqual([]);
  });
});
