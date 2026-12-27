/** The packaging's own checks (scripts/check-packed.mjs) that keep a release's updates genuine. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildersFolders, checkFuses, checkPublisher, isSigned, PUBLISHER } from "../../scripts/check-packed.mjs";
import { madeUpInstaller } from "../../../../tools/made-up-installer.mjs";
import { namesPublisher } from "./policy.js";

let dir: string;
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "showsteward-packed-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const saved = (bytes: Buffer): string => {
  const file = path.join(dir, "ShowSteward.exe");
  writeFileSync(file, bytes);
  return file;
};
/** The made-up program with the place of a signature written in its header. */
const signed = (): string => {
  const bytes = madeUpInstaller("1.0.0");
  bytes.writeUInt32LE(0x1000, 0x40 + 24 + 96 + 4 * 8 + 4);
  return saved(bytes);
};
const FEED = "provider: generic\nurl: https://dl.showsteward.com\nupdaterCacheDirName: showsteward-updater\n";

describe("a signed release", () => {
  it("isn't finished unless its update settings name the publisher", () => {
    const program = signed();
    expect(isSigned(program)).toBe(true);
    for (const feed of ["", FEED, `${FEED}publisherName: []\n`, `${FEED}publisherName:\n  - Somebody Else\n`, `# publisherName: ${PUBLISHER}\n`])
      expect(checkPublisher(program, feed), feed).toHaveLength(1);
    // As electron-builder writes it, and as the app reads it.
    const right = `${FEED}publisherName:\n  - ${PUBLISHER}\n`;
    expect(checkPublisher(program, right)).toEqual([]);
    expect(namesPublisher(right)).toBe(true);
  });

  it("leaves an unsigned test build alone", () => {
    const program = saved(madeUpInstaller("1.0.0"));
    expect(isSigned(program)).toBe(false);
    expect(checkPublisher(program, FEED)).toEqual([]);
  });
});

describe("the folder of whoever built it", () => {
  it("is looked for on somebody's own computer, and not on GitHub's, whose shared account names nobody", () => {
    expect(buildersFolders({}, ["C:\\Users\\somebody"])).toEqual(["C:\\Users\\somebody"]);
    expect(buildersFolders({ GITHUB_ACTIONS: "true" }, ["/Users/runner"])).toEqual([]);
  });
});

describe("the switches in Electron's program", () => {
  const withFuses = (wire: string): string =>
    saved(Buffer.concat([Buffer.from("code dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX"), Buffer.from([1, wire.length]), Buffer.from(wire)]));

  it("are what the release needs, and one that isn't is named", () => {
    expect(checkFuses(withFuses("110011011"))).toEqual([]);
    expect(checkFuses(withFuses("101100011"))).toHaveLength(5);
    expect(checkFuses(withFuses("010011"))).toEqual(["the switch for running as Node, which the Core needs should be on"]);
    expect(checkFuses(withFuses("1100"))).toHaveLength(2);
    expect(checkFuses(saved(Buffer.from("no fuses here")))).toHaveLength(1);
  });
});
