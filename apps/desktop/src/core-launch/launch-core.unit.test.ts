import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { launchCore } from "./launch-core.js";

it("runs the Core in its program's own folder, not the one the app was opened from", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "showsteward-launch-"));
  const said = path.join(dir, "cwd");
  try {
    await launchCore({
      execPath: process.execPath,
      args: ["-e", "require('node:fs').writeFileSync(process.env.SAID, process.cwd())"],
      env: { ...process.env, SAID: said },
      endpoint: "unused",
      isListening: () => Promise.resolve(existsSync(said)),
      pollMs: 10,
    });
    await expect.poll(() => readFile(said, "utf8")).toBe(path.dirname(process.execPath));
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
