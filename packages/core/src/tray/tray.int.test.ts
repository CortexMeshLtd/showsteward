import { describe, expect, it, vi } from "vitest";
import { silentLogger, type Logger } from "../ports/index.js";
import { createTray, spawnHelperProcess, type HelperProcess } from "./tray.js";

/**
 * A stand-in for the Rust helper, speaking the same line protocol: says "ready", answers every
 * status line with "open", and exits when its stdin closes, as the real one does.
 */
const fakeHelper = `
const rl = require("node:readline").createInterface({ input: process.stdin });
process.stdout.write("ready\\n");
rl.on("line", (line) => { if (line.startsWith("status ")) process.stdout.write("open\\n"); });
rl.on("close", () => process.exit(0));
`;

/** Starting a real process can take seconds on a busy PC. */
const SLOW = { timeout: 10_000 };

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("tray helper process", () => {
  it("talks to a real child over its pipes, restarts it when it is killed, and ends it by closing stdin", async () => {
    const helpers: HelperProcess[] = [];
    const warnings: string[] = [];
    const logger: Logger = { ...silentLogger, child: () => logger, warn: (message) => void warnings.push(message) };
    let opens = 0;
    const tray = createTray({
      helper: { command: process.execPath, args: ["-e", fakeHelper] },
      logger,
      onOpen: () => opens++,
      onQuit: () => undefined,
      spawn: (command, args) => {
        const helper = spawnHelperProcess(command, args);
        helpers.push(helper);
        return helper;
      },
      restarts: { delayMs: 50 },
      stopTimeoutMs: 10_000,
    });
    try {
      tray.setStatus({ state: "ok", text: "Running · overlays on port 4800" });
      tray.start();
      // The status line reached the child's stdin and its "open" came back on stdout.
      await vi.waitFor(() => expect(opens).toBe(1), SLOW);

      // Killed from outside: a new helper starts and is given the status again.
      helpers[0]!.kill();
      await vi.waitFor(() => expect(opens).toBe(2), SLOW);
      expect(helpers).toHaveLength(2);
      expect(alive(helpers[0]!.pid!)).toBe(false);

      // Stop closes stdin; the helper exits by itself. Having to kill it would be a warning.
      warnings.length = 0;
      await tray.stop();
      expect(warnings).toEqual([]);
      await vi.waitFor(() => expect(alive(helpers[1]!.pid!)).toBe(false), SLOW);
      expect(helpers).toHaveLength(2);
    } finally {
      for (const helper of helpers) helper.kill();
    }
  });
});
