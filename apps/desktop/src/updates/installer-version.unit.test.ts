import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { madeUpInstaller } from "../../../../tools/made-up-installer.mjs";
import { checkInstaller, InstallerRefused, plistVersion } from "./installer-version.js";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(tmpdir(), "showsteward-installer-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

const saved = async (bytes: Buffer): Promise<string> => {
  const file = path.join(dir, "setup.exe");
  await writeFile(file, bytes);
  return file;
};
const check = (file: string, promised: string, newer = true) => checkInstaller(file, promised, () => newer, "win32");

describe("the version of a downloaded installer", () => {
  it("has to be the one the feed promised, and newer than this copy", async () => {
    const beta = await saved(madeUpInstaller("0.3.0-beta.1"));
    await expect(check(beta, "0.3.0-beta.1")).resolves.toBeUndefined();
    await expect(check(beta, "0.3.0-beta.1", false)).rejects.toThrow(InstallerRefused);
    // An old release offered under a new number.
    const old = await saved(madeUpInstaller("0.1.0"));
    await expect(check(old, "9.9.9")).rejects.toThrow("promised version 9.9.9 and sent 0.1.0");
  });

  it("isn't taken from anything added to the file, and a file it can't be read from is refused", async () => {
    const added = await saved(Buffer.concat([madeUpInstaller("0.1.0"), Buffer.from("ProductVersion\u00009.9.9\u0000", "utf16le")]));
    await expect(check(added, "9.9.9")).rejects.toThrow(InstallerRefused);
    for (const bytes of [Buffer.from("not a program\n".repeat(100)), Buffer.alloc(0), madeUpInstaller("9.9.9").subarray(0, 0x210)])
      await expect(check(await saved(bytes), "9.9.9")).rejects.toThrow(InstallerRefused);
    await expect(check(path.join(dir, "gone.exe"), "9.9.9")).rejects.toThrow(InstallerRefused);
  });

  it.runIf(process.platform === "win32")("is read from a real program", async () => {
    await expect(check(process.execPath, process.versions.node)).resolves.toBeUndefined();
  });

  it("is read from a Mac app's Info.plist", () => {
    expect(plistVersion("<dict><key>CFBundleShortVersionString</key>\n\t<string>0.2.0</string><key>CFBundleVersion</key><string>7</string></dict>")).toBe(
      "0.2.0",
    );
    expect(() => plistVersion("<dict><key>CFBundleVersion</key><string>7</string></dict>")).toThrow();
  });
});
