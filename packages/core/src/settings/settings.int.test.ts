import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { build, type Rolldown } from "vite";
import { silentLogger, systemClock } from "../ports/index.js";
import { createSettings, defineArea } from "./index.js";
import { killArea, valueFor } from "./kill-fixture.js";

/** Kill count for the crash test. The acceptance run uses SHOWSTEWARD_KILL_COUNT=1000. */
const KILLS = Number(process.env.SHOWSTEWARD_KILL_COUNT ?? 40);
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-settings-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** kill-child.ts as one plain script, made once: compiling it at each of the 40 starts was nearly all of the test's work. */
async function childScript(): Promise<string> {
  const built = (await build({
    configFile: false,
    logLevel: "error",
    publicDir: false,
    resolve: { conditions: ["@showsteward/source", "node", "module", "import", "default"] },
    build: { write: false, target: "node22", minify: false, ssr: fileURLToPath(new URL("./kill-child.ts", import.meta.url)) },
    ssr: { noExternal: true },
  })) as Rolldown.RolldownOutput;
  const file = join(dir, "kill-child.mjs");
  await writeFile(file, built.output[0].code);
  return file;
}

const area = defineArea<{ name: string; list: number[] }>({
  name: "app",
  version: 1,
  defaults: { name: "", list: [] },
  parse: (d) => d as { name: string; list: number[] },
});

describe("settings on a real disk", () => {
  it("writes atomically, reloads, and round-trips a profile file", async () => {
    const a = createSettings({ root: dir, clock: systemClock, logger: silentLogger, areas: [area] });
    await a.open();
    await a.set(area, { name: "first", list: [1, 2, 3] });
    const exported = await a.exportProfileTo(join(dir, "mine"));
    await a.set(area, { name: "second", list: [] });

    const b = createSettings({ root: dir, clock: systemClock, logger: silentLogger, areas: [area] });
    await b.open();
    expect(b.get(area)).toEqual({ name: "second", list: [] });
    expect(JSON.parse(await readFile(join(dir, "app.json"), "utf8"))).toEqual({ schemaVersion: 1, data: { name: "second", list: [] } });

    expect(exported).toBe(join(dir, "mine.showsteward-profile"));
    await b.importProfileFrom(exported);
    expect(b.get(area)).toEqual({ name: "first", list: [1, 2, 3] });
    const files = [...(await readdir(dir)), ...(await readdir(join(dir, "backups")))];
    expect(files.filter((f) => f.endsWith(".tmp"))).toEqual([]);
    expect(files.some((f) => f.endsWith(".pre-import.json"))).toBe(true);
  });

  it(
    `survives being killed mid-write ${KILLS} times with no corrupt file`,
    async () => {
      const script = await childScript();
      const root = join(dir, "settings");
      let last = -1;
      let midWrite = 0; // kills that left a temp file behind, i.e. landed during a write
      for (let i = 0; i < KILLS; i++) {
        const child = spawn(process.execPath, [script, root, String(last + 1)], { stdio: ["ignore", "pipe", "inherit"] });
        const exited = once(child, "exit");
        // Killed as soon as it says it has asked for one more save than the last one did, up to 12: mid-write, or between two.
        await new Promise<void>((resolve, reject) => {
          let asked = 0;
          child.stdout.on("data", (chunk: Buffer) => {
            asked += chunk.toString().split("\n").length - 1;
            if (asked > i % 12) resolve();
          });
          child.once("exit", (code) => reject(new Error(`child exited early with code ${code}`)));
        });
        child.kill("SIGKILL");
        await exited;
        if ((await readdir(root)).some((f) => f.endsWith(".tmp"))) midWrite++;

        const reopened = createSettings({ root, clock: systemClock, logger: silentLogger, areas: [killArea] });
        await reopened.open();
        const status = reopened.status(killArea).state;
        const value = reopened.get(killArea);
        expect(status === "loaded" || (status === "defaults" && last === -1), `kill ${i}: status ${status}`).toBe(true);
        expect(value.payload, `kill ${i}: torn value`).toBe(status === "defaults" ? "" : valueFor(value.n).payload);
        expect(value.n, `kill ${i}: went backwards`).toBeGreaterThanOrEqual(last);
        last = value.n;
      }
      const leftovers = (await readdir(root)).filter((f) => f.includes("corrupt") || f.endsWith(".tmp"));
      expect(leftovers).toEqual([]);
      expect(midWrite, "no kill landed during a write, so the test proved nothing").toBeGreaterThan(0);
      console.log(`kill test: ${KILLS} kills, ${midWrite} during a write, last committed value n=${last}`);
    },
    KILLS * 2_000 + 10_000,
  );
});
