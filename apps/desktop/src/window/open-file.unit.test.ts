/** Double-clicking a shared animation: which argument is the file, which files are opened, and the grant to the Studio window. */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFileGrants, importRefusal } from "../bridge/file-grants.js";
import { createGivenPackages, openablePackage, packageArg } from "./open-file.js";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "showsteward-open-file-"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("the file on a command line", () => {
  it("is the last absolute path ending in the package extension, and nothing else", () => {
    const file = path.join(dir, "Raid stampede.showsteward-anim");
    const other = path.join(dir, "Second.SHOWSTEWARD-ANIM");
    const exe = path.join(dir, "ShowSteward.exe");
    // As Windows starts it from a double-click; in development the app folder comes first; Chromium adds switches.
    expect(packageArg([exe, file])).toBe(file);
    expect(packageArg([exe, dir, "--allow-file-access-from-files", file, "--original-process-start-time=13379"])).toBe(file);
    expect(packageArg([exe, file, other])).toBe(other);
    for (const argv of [
      [exe],
      [exe, "--background"],
      [exe, "relative.showsteward-anim"],
      [exe, "-x.showsteward-anim"],
      [exe, path.join(dir, "a.showsteward-anim.exe")],
      [exe, path.join(dir, "a.zip")],
      [exe, `${path.join(dir, "a")}\0.showsteward-anim`],
      [exe, path.join(dir, `${"x".repeat(5000)}.showsteward-anim`)],
      // The program itself is never the file, whatever it is called.
      [path.join(dir, "odd.showsteward-anim")],
    ]) {
      expect(packageArg(argv), argv.join(" ").slice(0, 80)).toBeNull();
    }
  });

  it("is opened only when it is an existing regular file", async () => {
    const file = path.join(dir, "shared.showsteward-anim");
    await writeFile(file, "PK");
    const folder = path.join(dir, "folder.showsteward-anim");
    await mkdir(folder);
    expect(await openablePackage(file)).toBe(path.resolve(file));
    expect(await openablePackage(folder)).toBeNull();
    expect(await openablePackage(path.join(dir, "missing.showsteward-anim"))).toBeNull();
    expect(await openablePackage("shared.showsteward-anim")).toBeNull();
    expect(await openablePackage(path.join(dir, "notes.txt"))).toBeNull();
    expect(await openablePackage(undefined)).toBeNull();
    expect(await openablePackage(42)).toBeNull();
  });
});

describe("the file given to the Studio window", () => {
  it("is granted to that window only, handed over once, and gone with the page", () => {
    const grants = createFileGrants();
    const given = createGivenPackages(grants);
    const studio = {};
    const dashboard = {};
    const file = path.join(dir, "shared.showsteward-anim");

    expect(given.take(studio)).toBeNull();
    given.give(studio, file);
    // The grant is the window's own: another window, and any other path, are refused.
    expect(grants.allows(studio, file)).toBe(true);
    expect(grants.allows(dashboard, file)).toBe(false);
    expect(importRefusal(grants, studio, "assets.importStart", { path: path.join(dir, "other.png") })).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(given.take(dashboard)).toBeNull();
    expect(given.take(studio)).toBe(file);
    expect(given.take(studio)).toBeNull();

    // A reload (a new page in the window) forgets the grant, so a file not yet taken is not handed over.
    given.give(studio, file);
    grants.forget(studio);
    expect(given.take(studio)).toBeNull();
  });
});
