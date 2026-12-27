import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { limitsFrom } from "./test-limits.js";

let folder: string;
let file: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(os.tmpdir(), "showsteward-limits-"));
  mkdirSync(path.join(folder, "data"));
  file = path.join(folder, "limits.json");
  writeFileSync(file, JSON.stringify({ hueButtonMs: 4_000 }));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));
const env = (change: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  SHOWSTEWARD_TEST_LIMITS: file,
  SHOWSTEWARD_DATA_DIR: path.join(folder, "data"),
  SHOWSTEWARD_SECRET_STORE: "memory",
  ...change,
});

describe("limitsFrom", () => {
  it("shortens only the limit named, read again each time", () => {
    const limits = limitsFrom(env());
    expect(limits("hueButtonMs", 30_000)).toBe(4_000);
    expect(limits("pretendSilenceMs", 60_000)).toBe(60_000);
    writeFileSync(file, "{}");
    expect(limits("hueButtonMs", 30_000)).toBe(30_000);
    rmSync(file);
    expect(limits("hueButtonMs", 30_000)).toBe(30_000);
  });

  it("never lengthens a limit, or makes it nothing", () => {
    const limits = limitsFrom(env());
    for (const asked of [90_000, 0, -5, "4000", null]) {
      writeFileSync(file, JSON.stringify({ hueButtonMs: asked }));
      expect(limits("hueButtonMs", 30_000)).toBe(30_000);
    }
  });

  it("is never taken by a copy with its own data, secrets or folder", () => {
    for (const change of [
      { SHOWSTEWARD_DATA_DIR: undefined },
      { SHOWSTEWARD_DATA_DIR: path.resolve(os.tmpdir(), "..", "real-data") },
      { SHOWSTEWARD_SECRET_STORE: undefined },
      { SHOWSTEWARD_TEST_LIMITS: undefined },
      { SHOWSTEWARD_TEST_LIMITS: "limits.json" },
    ])
      expect(limitsFrom(env(change))("hueButtonMs", 30_000)).toBe(30_000);
  });
});
