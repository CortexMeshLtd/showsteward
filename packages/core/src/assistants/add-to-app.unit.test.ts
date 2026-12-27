/** "Add to <app>" (S-26): where each app's settings file is, and a merge that keeps everything else. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AssistantLaunch } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addToApp, appConfigPath, appConfigPaths, appServerEntry } from "./add-to-app.js";

const launch: AssistantLaunch = { command: "C:\\ShowSteward\\ShowSteward.exe", args: ["C:\\ShowSteward\\main.js"], env: { SHOWSTEWARD_DATA_DIR: "C:\\data" } };
const key = "ssk_abcdefghijklmnopqrstuvwxyz012345";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-add-to-app-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("adding ShowSteward to an assistant app", () => {
  it("finds each app's settings file where its documentation says, on Windows and macOS", () => {
    const winEnv = { APPDATA: "C:\\Users\\Sam\\AppData\\Roaming" };
    expect(appConfigPath("claude-desktop", winEnv, "win32", "C:\\Users\\Sam")).toBe("C:\\Users\\Sam\\AppData\\Roaming\\Claude\\claude_desktop_config.json");
    expect(appConfigPath("claude-desktop", {}, "darwin", "/Users/sam")).toBe("/Users/sam/Library/Application Support/Claude/claude_desktop_config.json");
    expect(appConfigPath("claude-desktop", {}, "linux", "/home/sam")).toBeNull();
    expect(appConfigPath("vscode", winEnv, "win32", "C:\\Users\\Sam")).toBe("C:\\Users\\Sam\\.copilot\\mcp-config.json");
    expect(appConfigPath("vscode", { COPILOT_HOME: "/opt/copilot" }, "darwin", "/Users/sam")).toBe("/opt/copilot/mcp-config.json");
    expect(appConfigPath("devin", winEnv, "win32", "C:\\Users\\Sam")).toBe("C:\\Users\\Sam\\AppData\\Roaming\\devin\\mcp_config.json");
    expect(appConfigPath("devin", {}, "darwin", "/Users/sam")).toBe("/Users/sam/.config/devin/mcp_config.json");
  });

  it.runIf(process.platform === "win32")("finds Claude Desktop in its new folder and in its older ones", async () => {
    const env = { APPDATA: join(dir, "Roaming"), LOCALAPPDATA: join(dir, "Local") };
    const find = (): Promise<string[]> => appConfigPaths("claude-desktop", env, "win32", dir);
    const name = "claude_desktop_config.json";
    const usual = join(dir, "Roaming", "Claude");
    // No Claude at all: the place its documentation names.
    expect(await find()).toEqual([join(usual, name)]);

    const store = join(dir, "Local", "Claude-Data", "claude_pzs8sxrjxfjjc");
    await mkdir(store, { recursive: true });
    await mkdir(join(dir, "Local", "Claude-Data", "something-else"));
    // Its package folder is there too, without settings in it.
    await mkdir(join(dir, "Local", "Packages", "Claude_pzs8sxrjxfjjc", "LocalCache", "Roaming"), { recursive: true });
    expect(await find()).toEqual([join(store, name)]);

    const older = join(dir, "Local", "Packages", "Claude_pzs8sxrjxfjjc", "LocalCache", "Roaming", "Claude");
    await mkdir(older);
    await mkdir(usual, { recursive: true });
    expect(await find()).toEqual([join(store, name), join(older, name), join(usual, name)]);
    // The settings straight in the new folder, should a copy of Claude keep them there.
    await writeFile(join(dir, "Local", "Claude-Data", name), "{}");
    expect((await find())[0]).toBe(join(dir, "Local", "Claude-Data", name));
    expect(await appConfigPaths("devin", env, "win32", dir)).toEqual([join(dir, "Roaming", "devin", "mcp_config.json")]);
  });

  it("keeps everything else in the file, replaces only its own entry, and leaves a file with comments alone", async () => {
    const file = join(dir, "mcp-config.json");
    await writeFile(file, JSON.stringify({ theme: "dark", mcpServers: { other: { command: "x" }, showsteward: { command: "old" } } }));
    expect(await addToApp("vscode", file, appServerEntry("vscode", launch, key))).toEqual({ ok: true, file });
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      theme: "dark",
      mcpServers: { other: { command: "x" }, showsteward: { type: "stdio", ...launch, env: { ...launch.env, SHOWSTEWARD_ASSISTANT_KEY: key } } },
    });

    // A file that does not exist yet is made, folders and all.
    const fresh = join(dir, "devin", "mcp_config.json");
    expect(await addToApp("devin", fresh, appServerEntry("devin", launch, key))).toMatchObject({ ok: true });
    expect(JSON.parse(await readFile(fresh, "utf8"))).toEqual({
      mcpServers: { showsteward: { ...launch, env: { ...launch.env, SHOWSTEWARD_ASSISTANT_KEY: key } } },
    });

    const commented = join(dir, "commented.json");
    const text = '{\n  // mine\n  "mcpServers": {}\n}\n';
    await writeFile(commented, text);
    expect(await addToApp("devin", commented, {})).toEqual({
      ok: false,
      reason: "Devin Desktop’s settings file is not plain JSON, so ShowSteward left it alone. Copy the setup line and add it by hand.",
    });
    expect(await readFile(commented, "utf8")).toBe(text);
  });
});
