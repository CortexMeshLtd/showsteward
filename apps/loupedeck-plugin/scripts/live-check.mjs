/* global process, console */
// A check of the plugin's connection code against the real Remote API: starts throwaway Cores (temp
// data folders, fake Twitch, every port picked by the system, so never 8318 or a running
// ShowSteward, and their own connection folder, never the streamer's) and runs the test harness's
// `live` command, which connects by itself as the plugin does, presses a few things, follows a
// second ShowSteward and comes back after a restart. After `pnpm build:loupedeck`:
//   node --import tsx --conditions=@showsteward/source apps/loupedeck-plugin/scripts/live-check.mjs
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appContract } from "../../../packages/protocol/src/index.ts";
import { createCore } from "../../../packages/core/src/app/index.ts";
import { createIpcClient } from "../../../packages/core/src/ipc/index.ts";
import { createMemorySecretStore } from "../../../packages/core/src/secrets/index.ts";
import { createFakeTime, createFakeTwitch } from "../../../packages/core/src/twitch-fake/index.ts";

const harness = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../build/tests/ShowStewardPluginTests.dll");
const root = await mkdtemp(path.join(tmpdir(), "showsteward-loupedeck-"));
const connectionDir = path.join(root, "connection");

/** A ShowSteward with its own data folder and one counter. */
async function start(name, counter) {
  const time = createFakeTime();
  const core = createCore({
    dataRoot: path.join(root, name),
    app: { version: "2.0.0-loupedeck-check" },
    clock: time.clock,
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(time.clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this check");
    },
    overlayPort: 0,
    remote: { connectionDir },
    assistants: { port: 0, claudeDesktopConfig: null, appConfigs: { vscode: null, devin: null } },
  });
  await core.start();
  const ipc = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
  await ipc.request("counters.create", { name: counter, value: 3, step: 1 });
  const { loopback } = await ipc.request("remote.get", {});
  console.log(`A throwaway ShowSteward ("${name}") is listening on ${loopback?.url}`);
  const copy = {
    ipc,
    stop: async () => {
      running.delete(copy);
      ipc.close();
      await core.stop();
    },
  };
  running.add(copy);
  return copy;
}
const running = new Set();
const stopAll = async () => {
  for (const copy of [...running].reverse()) await copy.stop();
};

let code;
try {
  const first = await start("first", "Deaths");
  code = await new Promise((resolve, reject) => {
    const child = spawn("dotnet", [harness, "live", connectionDir], { stdio: ["ignore", "pipe", "inherit"] });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (text) => {
      process.stdout.write(text);
      const step = async () => {
        if (text.includes("START-ANOTHER")) {
          console.log("ShowSteward sees:", JSON.stringify((await first.ipc.request("remote.get", {})).localApps));
          await start("second", "Second");
        }
        if (text.includes("STOP-ALL")) await stopAll();
        if (text.includes("START-AGAIN")) await start("first", "Another");
      };
      step().catch(reject);
    });
    child.on("exit", (exitCode) => resolve(exitCode ?? 1));
  });
} finally {
  await stopAll();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(code);
