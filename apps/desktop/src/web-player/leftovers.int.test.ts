import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { clearLeftovers } from "./leftovers.js";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "showsteward-sites-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

it("deletes what a removed site kept, and nothing else", async () => {
  for (const name of ["web-player-epidemic", "web-player-site-a1", "web-player-site-b2", "something-else"]) {
    await mkdir(path.join(folder, name, "Network"), { recursive: true });
    await writeFile(path.join(folder, name, "Network", "Cookies"), "signed in");
  }
  await clearLeftovers(folder, ["epidemic", "site-b2"]);
  expect((await readdir(folder)).sort()).toEqual(["something-else", "web-player-epidemic", "web-player-site-b2"]);
});

it("is fine with no site ever opened", async () => {
  await expect(clearLeftovers(path.join(folder, "not-there"), [])).resolves.toBeUndefined();
});
