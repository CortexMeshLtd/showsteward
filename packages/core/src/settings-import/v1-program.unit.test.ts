/**
 * Finding V1's command videos (decision record 59): inside a made-up app archive, beside it in
 * app.asar.unpacked, or loose in V1's own folder. Only made-up WebM files are used.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readAsarIndex } from "./asar.js";
import { madeUpV1Videos, makeAsar } from "./fixtures.js";
import { copyV1Videos, defaultV1ProgramDir, findV1Videos, V1_COMMAND_VIDEOS } from "./v1-program.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "showsteward-v1-program-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe("V1's program", () => {
  it("is looked for where V1 installs itself, and nowhere when there is no such folder", () => {
    expect(defaultV1ProgramDir({ LOCALAPPDATA: "C:\\Users\\x\\AppData\\Local" }, "win32")).toBe(
      path.join("C:\\Users\\x\\AppData\\Local", "Programs", "Intermission"),
    );
    expect(defaultV1ProgramDir({}, "win32")).toBeNull();
    expect(V1_COMMAND_VIDEOS).toHaveLength(20);
  });

  it("reads an app archive's index and copies each video out byte for byte, packed or unpacked", async () => {
    const files = madeUpV1Videos(["party", "rip", "hype"]);
    const unpacked = "public/media/commands/cmd_hype.webm";
    const resources = path.join(dir, "resources");
    await mkdir(path.join(resources, "app.asar.unpacked", "public", "media", "commands"), { recursive: true });
    await writeFile(path.join(resources, "app.asar"), makeAsar({ ...files, "package.json": Buffer.from("{}") }, [unpacked]));
    await writeFile(path.join(resources, "app.asar.unpacked", ...unpacked.split("/")), files[unpacked]!);

    const index = await readAsarIndex(path.join(resources, "app.asar"));
    expect([...index.entries.keys()]).toEqual(expect.arrayContaining(["package.json", "public/media/commands/cmd_party.webm"]));

    const found = await findV1Videos(dir);
    expect(found).toMatchObject({ found: true, folder: dir });
    expect(found.archive).not.toBeNull();
    expect(found.videos.map((v) => v.name)).toEqual(["party", "rip", "hype"]);
    expect(found.bytes).toBe(Object.values(files).reduce((n, b) => n + b.length, 0));

    const out = path.join(dir, "out");
    const copied = await copyV1Videos(found, out);
    expect([...copied.keys()]).toEqual(["party", "rip", "hype"]);
    for (const [name, file] of copied) expect((await readFile(file)).equals(files[`public/media/commands/cmd_${name}.webm`]!)).toBe(true);
  });

  it("finds the videos loose in V1's own folder, and says when there are none", async () => {
    const files = madeUpV1Videos(["dance"]);
    const loose = path.join(dir, "intermission", "public", "media", "commands");
    await mkdir(loose, { recursive: true });
    await writeFile(path.join(loose, "cmd_dance.webm"), files["public/media/commands/cmd_dance.webm"]!);
    const found = await findV1Videos(path.join(dir, "intermission"));
    expect(found).toMatchObject({ found: true, archive: null, videos: [{ name: "dance", file: path.join(loose, "cmd_dance.webm") }] });

    // A damaged archive, an empty folder and no folder at all.
    await mkdir(path.join(dir, "broken", "resources"), { recursive: true });
    await writeFile(path.join(dir, "broken", "resources", "app.asar"), Buffer.from("not an archive"));
    expect(await findV1Videos(path.join(dir, "broken"))).toMatchObject({ found: false, videos: [] });
    expect(await findV1Videos(path.join(dir, "nowhere"))).toMatchObject({ found: false });
    expect(await findV1Videos(null)).toMatchObject({ found: false, folder: null });
  });
});
