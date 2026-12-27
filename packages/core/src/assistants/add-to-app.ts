/**
 * S-26 "Add to <app>": ShowSteward puts itself into an assistant app's own MCP settings file, for
 * the apps whose documentation names a per-user JSON file with an "mcpServers" object:
 *
 *   Claude Desktop  Windows  %APPDATA%\Claude\claude_desktop_config.json
 *                   macOS    ~/Library/Application Support/Claude/claude_desktop_config.json
 *                   (modelcontextprotocol.io/docs/develop/connect-local-servers)
 *                   Since November 2026 Claude keeps its data in %LOCALAPPDATA%\Claude-Data (claude.com/docs/cowork/changelog,
 *                   5.1231.0): the file was in a folder there named after its package on the PC looked at (2026-12-24). Packaged
 *                   copies before that: %LOCALAPPDATA%\Packages\<its package>\LocalCache\Roaming\Claude
 *   VS Code         $COPILOT_HOME/mcp-config.json, or ~/.copilot/mcp-config.json: GitHub Copilot's
 *                   own file, which VS Code's agent mode reads ("type": "stdio" entries;
 *                   code.visualstudio.com/docs/agents/reference/mcp-configuration)
 *   Devin Desktop   Windows  %APPDATA%\devin\mcp_config.json
 *                   others   ~/.config/devin/mcp_config.json
 *                   (docs.devin.ai/cli/extensibility/mcp/configuration; Windsurf's MCP page now leads there)
 *
 * Everything else in the file is kept as it is; only the "showsteward" entry of "mcpServers" is
 * added or replaced. A file that is not JSON (comments included) is left alone, with the reason.
 * Apps whose settings are a command (Claude Code, Codex, Gemini CLI) or a file with comments (Zed)
 * get a line to copy instead.
 */
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ASSISTANT_SERVER_NAME, assistantServerEntry, copilotServerEntry, type AssistantAddApp, type AssistantLaunch } from "@showsteward/protocol";

/** The app, as messages name it. */
export const APP_NAMES: Readonly<Record<AssistantAddApp, string>> = { "claude-desktop": "Claude Desktop", vscode: "Copilot", devin: "Devin Desktop" };

export type InstallOutcome = { ok: true; file: string } | { ok: false; reason: string };

/** Where an app keeps its MCP settings on this computer, or null on a system it does not run on. */
export function appConfigPath(
  app: AssistantAddApp,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home = os.homedir(),
): string | null {
  const win = platform === "win32";
  const join = (...parts: string[]): string => (win ? path.win32.join(...parts) : path.posix.join(...parts));
  const appData = env.APPDATA ?? path.win32.join(home, "AppData", "Roaming");
  switch (app) {
    case "claude-desktop":
      if (win) return join(appData, "Claude", "claude_desktop_config.json");
      if (platform === "darwin") return join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
      return null;
    case "vscode":
      return join(env.COPILOT_HOME || join(home, ".copilot"), "mcp-config.json");
    case "devin":
      return win ? join(appData, "devin", "mcp_config.json") : join(home, ".config", "devin", "mcp_config.json");
  }
}

/**
 * Every settings file of an app that is in use here. Claude Desktop on Windows has moved house, and nothing tells which
 * of its folders the copy that runs reads, so each that is there counts. With none there, the documented one.
 */
export async function appConfigPaths(
  app: AssistantAddApp,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home = os.homedir(),
): Promise<string[]> {
  const usual = appConfigPath(app, env, platform, home);
  if (usual === null) return [];
  if (app !== "claude-desktop" || platform !== "win32") return [usual];
  const local = env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
  const packagesIn = async (folder: string): Promise<string[]> =>
    (await readdir(folder).catch(() => [])).filter((name) => /^claude/i.test(name)).map((name) => path.join(folder, name));
  const data = path.join(local, "Claude-Data");
  // Straight in the new folder only when a settings file is there: otherwise it just holds a folder for each copy of Claude.
  const straight = await stat(path.join(data, path.basename(usual))).then(
    () => [data],
    () => [],
  );
  const folders = [
    ...straight,
    ...(await packagesIn(data)),
    ...(await packagesIn(path.join(local, "Packages"))).map((folder) => path.join(folder, "LocalCache", "Roaming", "Claude")),
    path.dirname(usual),
  ];
  const there = await Promise.all(
    folders.map((folder) =>
      stat(folder).then(
        (s) => s.isDirectory(),
        () => false,
      ),
    ),
  );
  const files = folders.filter((_, i) => there[i]).map((folder) => path.join(folder, path.basename(usual)));
  return files.length > 0 ? files : [usual];
}

/** The entry an app's file gets for ShowSteward. */
export function appServerEntry(app: AssistantAddApp, launch: AssistantLaunch, key: string): object {
  return app === "vscode" ? copilotServerEntry(launch, key) : assistantServerEntry(launch, key);
}

/** Adds or replaces ShowSteward in the "mcpServers" object of an app's JSON settings file. */
export async function addToApp(app: AssistantAddApp, file: string, entry: object): Promise<InstallOutcome> {
  const name = APP_NAMES[app];
  let config: Record<string, unknown> = {};
  let text: string | null = null;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") return { ok: false, reason: `ShowSteward could not read ${name}’s settings file.` };
  }
  if (text !== null && text.trim() !== "") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, reason: `${name}’s settings file is not plain JSON, so ShowSteward left it alone. Copy the setup line and add it by hand.` };
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return { ok: false, reason: `${name}’s settings file is not what ShowSteward expected, so it was left alone.` };
    config = parsed as Record<string, unknown>;
  }
  const servers = config.mcpServers;
  if (servers !== undefined && (typeof servers !== "object" || servers === null || Array.isArray(servers))) {
    return { ok: false, reason: `${name}’s settings file has an mcpServers entry ShowSteward does not understand, so it was left alone.` };
  }
  const next = { ...config, mcpServers: { ...(servers as Record<string, unknown> | undefined), [ASSISTANT_SERVER_NAME]: entry } };
  try {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.showsteward-${process.pid}.tmp`;
    await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    await rename(temp, file);
  } catch {
    return { ok: false, reason: `ShowSteward could not save ${name}’s settings file.` };
  }
  return { ok: true, file };
}
