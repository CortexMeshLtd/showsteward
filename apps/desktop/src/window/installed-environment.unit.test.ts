import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dropDevelopmentVariables } from "./installed-environment.js";

const after = (env: NodeJS.ProcessEnv, packaged = true): NodeJS.ProcessEnv => {
  dropDevelopmentVariables(env, packaged);
  return env;
};

/** Every SHOWSTEWARD_ variable the window process and the Core say they read. */
const written = [new URL("../main.ts", import.meta.url), new URL("../../../../packages/core/src/app/main.ts", import.meta.url)]
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");
const EVERY = [...new Set(written.match(/\bSHOWSTEWARD_[A-Z0-9_]*[A-Z0-9]\b/g))];

describe("a packaged ShowSteward's environment", () => {
  it("ignores every variable that picks an address, a program, a page folder or code, and any new one", () => {
    expect(EVERY.length).toBeGreaterThan(40);
    const left = after(Object.fromEntries(EVERY.map((name) => [name, "C:\\elsewhere\\thing"])));
    expect(Object.keys(left).sort()).toEqual(["SHOWSTEWARD_DATA_DIR", "SHOWSTEWARD_HOTKEYS_TAKEN"]);
    expect(after({ SHOWSTEWARD_UPDATE_URL: "https://example.com/", SHOWSTEWARD_SOMETHING_NEW: "1", showsteward_core_entry: "x.js" })).toEqual({});
    // Kept only for the one value that holds back.
    expect(after({ SHOWSTEWARD_SECRET_STORE: "dev", SHOWSTEWARD_OVERLAY_PORT: "9000" })).toEqual({});
  });

  it("keeps what only hides, holds back or switches off, and what isn't ours", () => {
    const kept = {
      SHOWSTEWARD_DATA_DIR: "D:\\scratch",
      SHOWSTEWARD_HIDDEN_WINDOW: "1",
      SHOWSTEWARD_HOTKEYS: "record",
      SHOWSTEWARD_OVERLAY_PORT: "0",
      SHOWSTEWARD_SECRET_STORE: "memory",
      SHOWSTEWARD_COUNTRY: "GB",
      SHOWSTEWARD_OBS: "off",
      PATH: "C:\\Windows",
    };
    expect(after({ ...kept })).toEqual(kept);
  });

  it("changes nothing when run from source", () => {
    const env = { SHOWSTEWARD_CORE_ENTRY: "x.js", SHOWSTEWARD_UPDATE_URL: "http://127.0.0.1:1/" };
    expect(after({ ...env }, false)).toEqual(env);
  });
});
