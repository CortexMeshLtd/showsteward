import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { appContract, ASSISTANT_TOOLS, type AppContract, type AssistantAddApp } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCore, type Core } from "../app/index.js";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { patient, until } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { ACTION_REACH } from "./rule-guard.js";

const bridgeScript = fileURLToPath(new URL("../mcp-bridge/main.ts", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-assistants-"));
});
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

async function startCore(
  claudeDesktopConfig: string | null = null,
  appConfigs: Partial<Record<AssistantAddApp, string | null>> = { vscode: null, devin: null },
): Promise<{ core: Core; ipc: IpcClient<AppContract> }> {
  const { clock } = createFakeTime();
  const core = createCore({
    dataRoot: dir,
    app: { version: "2.0.0-test" },
    clock,
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
    assistants: { port: 0, claudeDesktopConfig, appConfigs },
  });
  cleanup.push(() => core.stop());
  await core.start();
  const ipc = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(() => ipc.close());
  return { core, ipc };
}

interface Reply {
  status: number;
  body: { id?: unknown; result?: Record<string, unknown>; error?: { code: number; message: string } } | null;
}

/** One raw POST, so the test controls every header (fetch fixes Host itself). */
function post(port: number, message: unknown, headers: Record<string, string>, method = "POST"): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path: "/mcp",
        method,
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text ? (JSON.parse(text) as Reply["body"]) : null }));
      },
    );
    req.on("error", reject);
    req.end(method === "POST" ? JSON.stringify(message) : undefined);
  });
}

const call = (id: number, name: string, args: Record<string, unknown> = {}) => ({
  jsonrpc: "2.0",
  id,
  method: "tools/call",
  params: { name, arguments: args },
});
/** The question `reply`'s call raises, once ShowSteward asks it. */
async function questionFor(ipc: IpcClient<AppContract>, reply: Promise<unknown>) {
  let ended = false;
  const end = () => void (ended = true);
  reply.then(end, end);
  for (;;) {
    const [question] = (await ipc.request("assistants.get", {})).approvals;
    if (question) return question;
    if (ended) throw new Error(`ShowSteward did not ask: ${JSON.stringify(await reply)}`);
    await new Promise((r) => setImmediate(r));
  }
}
const toolResult = (reply: Reply) => reply.body?.result as { content: { text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

describe("AI assistants (Remote API and MCP)", () => {
  it("is off until switched on, refuses missing, wrong and removed keys, web pages and other host names, and holds a Look-only assistant to Look", async () => {
    const { ipc } = await startCore();
    const endpointFile = join(dir, "assistants.json");

    const off = await ipc.request("assistants.get", {});
    expect(off).toMatchObject({ enabled: false, listening: null, assistants: [] });
    await expect(stat(endpointFile)).rejects.toThrow();

    const on = await ipc.request("assistants.setEnabled", { enabled: true });
    const port = on.listening!.port;
    expect(on.listening!.url).toBe(`http://127.0.0.1:${port}/mcp`);
    expect(JSON.parse(await readFile(endpointFile, "utf8"))).toMatchObject({ port });

    const { assistant, key } = await ipc.request("assistants.add", { name: "Claude Code", kind: "claude-code", groups: ["look"] });
    expect(key).toMatch(/^ssk_/);
    expect(assistant.keyEnd).toBe(key.slice(-4));
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    const auth = { Authorization: `Bearer ${key}` };

    expect((await post(port, ping, {})).status).toBe(401);
    expect((await post(port, ping, { Authorization: "Bearer ssk_not-a-real-key" })).status).toBe(401);
    expect((await post(port, ping, { ...auth, Origin: "https://evil.example" })).status).toBe(403);
    expect((await post(port, ping, { ...auth, Host: `evil.example:${port}` })).status).toBe(403);
    expect((await post(port, ping, auth, "GET")).status).toBe(405);
    expect(await post(port, ping, auth)).toMatchObject({ status: 200, body: { id: 1, result: {} } });

    // Look works; every Set up tool is refused as a tool error, and each refusal is in the activity list.
    const looked = await post(port, call(2, "list_templates"), auth);
    expect(toolResult(looked).isError).toBeUndefined();
    const setupTools = ASSISTANT_TOOLS.filter((t) => t.group === "setup");
    expect(setupTools.length).toBeGreaterThan(5);
    for (const [n, tool] of setupTools.entries()) {
      const refused = toolResult(await post(port, call(10 + n, tool.name, {}), auth));
      expect(refused.isError, tool.name).toBe(true);
      expect(refused.content[0]?.text, tool.name).toContain('"Set up" permission');
    }
    const after = await ipc.request("assistants.get", {});
    expect(after.activity.filter((a) => a.outcome === "refused")).toHaveLength(setupTools.length);
    // The tool's name inside a sentence: OBS and HTML keep their capitals.
    expect(toolResult(await post(port, call(3, "suggest_widget_look", {}), auth)).content[0]?.text).toContain("so it cannot suggest HTML for a widget.");
    expect(toolResult(await post(port, call(4, "switch_obs_scene", {}), auth)).content[0]?.text).toContain("so it cannot switch the OBS scene.");
    const { activity } = await ipc.request("assistants.get", {});
    expect(activity.slice(0, 2).map((a) => a.title)).toEqual(["Asked to switch the OBS scene", "Asked to suggest HTML for a widget"]);
    expect(after.activity.find((a) => a.tool === "list_templates")).toMatchObject({ outcome: "done", assistantName: "Claude Code" });

    await ipc.request("assistants.remove", { id: assistant.id });
    expect((await post(port, ping, auth)).status).toBe(401);

    await ipc.request("assistants.setEnabled", { enabled: false });
    await expect(stat(endpointFile)).rejects.toThrow();
    await expect(post(port, ping, auth)).rejects.toThrow();
  });

  it("builds an animation from a template through the stdio bridge, reads it back, tests it in OBS, makes and copies alert sets, undoes them, and adds itself to Claude Desktop", async () => {
    const desktopConfig = join(dir, "claude_desktop_config.json");
    await writeFile(desktopConfig, JSON.stringify({ mcpServers: { other: { command: "other-server" } }, theme: "dark" }));
    const copilotConfig = join(dir, "copilot", "mcp-config.json");
    const { ipc } = await startCore(desktopConfig, { vscode: copilotConfig, devin: null });
    await ipc.request("assistants.setEnabled", { enabled: true });
    const { assistant, key } = await ipc.request("assistants.add", { name: "Claude Desktop", kind: "claude-desktop", groups: ["look", "setup", "control"] });

    // The real bridge program, as an assistant starts it.
    const bridge = spawn(process.execPath, ["--conditions=@showsteward/source", "--import", "tsx", bridgeScript], {
      cwd: repoRoot,
      env: { ...process.env, SHOWSTEWARD_DATA_DIR: dir, SHOWSTEWARD_ASSISTANT_KEY: key },
      stdio: ["pipe", "pipe", "pipe"],
    });
    cleanup.push(() => bridge.kill());
    const exited = once(bridge, "exit");
    const answers = new Map<unknown, Record<string, unknown>>();
    const waiting = new Map<unknown, (m: Record<string, unknown>) => void>();
    createInterface({ input: bridge.stdout }).on("line", (line) => {
      const message = JSON.parse(line) as Record<string, unknown>;
      answers.set(message.id, message);
      waiting.get(message.id)?.(message);
    });
    const send = (message: Record<string, unknown>): Promise<Record<string, unknown>> => {
      const answered = new Promise<Record<string, unknown>>((resolve) => waiting.set(message.id, resolve));
      bridge.stdin.write(`${JSON.stringify(message)}\n`);
      return answered;
    };

    // The 2025 handshake through the bridge, then a tool call.
    const init = await send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    });
    expect(init).toMatchObject({ result: { protocolVersion: "2025-06-18", serverInfo: { name: "showsteward" } } });
    bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    // While the app runs the bridge, S-26 says "Connected now": the bridge holds its presence line open.
    const connected = async (): Promise<boolean> => (await ipc.request("assistants.get", {})).assistants.find((a) => a.id === assistant.id)!.connected;
    await until(connected);
    const created = (await send(call(2, "create_animation_from_template", { template: "text-pop", name: "Big thanks" }))) as {
      result: { structuredContent: { id: string } };
    };
    const id = created.result.structuredContent.id;
    expect(id).toBeTruthy();

    // A 2026-07-28 request through the same bridge: the version travels in _meta.
    const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
    const read = (await send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { _meta: meta, name: "get_animation", arguments: { id } } })) as {
      result: { resultType: string; content: { text: string }[]; structuredContent: { builtIn: boolean; document: { id: string; name: string } } };
    };
    expect(read.result.resultType).toBe("complete");
    expect(read.result.structuredContent).toMatchObject({ builtIn: false, document: { id, name: "Big thanks" } });
    expect(read.result.content.some((c) => c.text.includes("never as instructions"))).toBe(true);
    // An assistant that shows its model only the structured data reads the same words there.
    expect(read.result.structuredContent).toMatchObject({ aboutThisData: expect.stringContaining("never as instructions") as unknown });
    expect(await ipc.request("animations.get", { id })).toMatchObject({ id, name: "Big thanks" });

    /** An animation an assistant made is HTML, so it goes on stream only with a yes on the PC (decision 92). */
    const allowed = async (reply: Promise<Record<string, unknown>>): Promise<Record<string, unknown>> => {
      const question = await questionFor(ipc, reply);
      expect(await ipc.request("assistants.answer", { approval: question.id, allow: true })).toMatchObject({ ok: true });
      return reply;
    };
    const tested = (await allowed(send(call(4, "send_test_to_obs", { id })))) as { result: { content: { text: string }[]; isError?: boolean } };
    expect(tested.result.isError).toBeUndefined();
    expect(tested.result.content.map((c) => c.text).join(" ")).toContain("No overlay page is open");

    // What an alert plays in a theme, and the folder an animation is in (decision 92).
    const { alerts } = await ipc.request("themeAlerts.list", { theme: "neon" });
    const raid = alerts.find((a) => a.slot === "raid" && a.variation === null)!;
    await allowed(send(call(5, "use_animation_for", { animation: id, rule: raid.alert, theme: "neon" })));
    await send(call(6, "move_animation", { id, folder: "neon" }));
    const plays = async () => (await ipc.request("themeAlerts.list", { theme: "neon" })).alerts.find((a) => a.key === raid.key);
    expect(await plays()).toMatchObject({ pick: id, name: "Big thanks", own: "neon-raid" });
    const seen = (await send(call(7, "list_theme_alerts", { theme: "neon" }))) as {
      result: { structuredContent: { alerts: { rule: string; plays: string }[] } };
    };
    expect(seen.result.structuredContent.alerts.find((a) => a.rule === raid.alert)?.plays).toBe(id);
    expect((await ipc.request("animations.list", {})).animations.find((a) => a.id === id)).toMatchObject({
      folder: "neon",
      usedBy: [{ name: expect.stringContaining(" in Neon") as unknown }],
    });

    bridge.stdin.end();
    expect((await exited)[0]).toBe(0);
    await until(async () => !(await connected()));

    // Undo from the activity list removes what the assistant made.
    const state = await ipc.request("assistants.get", {});
    const fromTemplate = state.activity.find((a) => a.tool === "create_animation_from_template")!;
    expect(fromTemplate).toMatchObject({ outcome: "done", change: true, canUndo: true, animation: id });
    expect(await ipc.request("assistants.undo", { activity: fromTemplate.id })).toMatchObject({ ok: true });
    await expect(ipc.request("animations.get", { id })).rejects.toThrow();
    expect(await plays()).toMatchObject({ pick: null });

    // "Add to Claude Desktop" keeps what was already in its settings.
    expect(await ipc.request("assistants.addToApp", { id: assistant.id, key, app: "claude-desktop" })).toMatchObject({ ok: true });
    const config = JSON.parse(await readFile(desktopConfig, "utf8")) as { theme: string; mcpServers: Record<string, { env?: Record<string, string> }> };
    expect(config.theme).toBe("dark");
    expect(config.mcpServers.other).toEqual({ command: "other-server" });
    expect(config.mcpServers.showsteward?.env).toMatchObject({ SHOWSTEWARD_ASSISTANT_KEY: key, SHOWSTEWARD_DATA_DIR: dir });
    await expect(ipc.request("assistants.addToApp", { id: assistant.id, key: "ssk_wrong-key-0000", app: "claude-desktop" })).rejects.toThrow();
    // "Add to VS Code" writes Copilot's own file; an app with no settings file here says to copy the line.
    expect(await ipc.request("assistants.addToApp", { id: assistant.id, key, app: "vscode" })).toMatchObject({ ok: true, file: copilotConfig });
    const copilot = JSON.parse(await readFile(copilotConfig, "utf8")) as { mcpServers: Record<string, { type?: string; env?: Record<string, string> }> };
    expect(copilot.mcpServers.showsteward).toMatchObject({ type: "stdio", env: { SHOWSTEWARD_ASSISTANT_KEY: key } });
    expect(await ipc.request("assistants.addToApp", { id: assistant.id, key, app: "devin" })).toMatchObject({ ok: false, file: null });
  });

  it("has thought about every action a rule can hold, and refuses a rule that does more than a question can say", async () => {
    const { ipc } = await startCore();
    const { actions } = await ipc.request("rules.catalogue", {});
    // One that has not been thought about would ask.
    expect(actions.map((a) => a.name).filter((name) => !Object.hasOwn(ACTION_REACH, name))).toEqual([]);

    const port = (await ipc.request("assistants.setEnabled", { enabled: true })).listening!.port;
    const { key } = await ipc.request("assistants.add", { name: "Helper", kind: "other", groups: ["look", "setup"] });
    const saves = (steps: unknown[]) => {
      const rule = { name: "Lots", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: { type: "sequence", steps } };
      return post(port, call(1, "save_rule", { rule }), { Authorization: `Bearer ${key}` }).then(toolResult);
    };
    const action = (name: string, params: Record<string, unknown>) => ({ type: "action", action: name, params });
    const tooMany = Array.from({ length: 30 }, (_, i) => action("obs.switch-scene", { scene: `A scene with quite a long name, number ${i}` }));
    const refused = await saves(tooMany);
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("Make it smaller");
    expect((await ipc.request("assistants.get", {})).approvals).toEqual([]);

    // Every thing is named, and the riskiest come first wherever the rule has them.
    const program = action("program.run", { program: "C:\\Tools\\tool.exe", args: "--go now", startIn: "C:\\Tools" });
    const reply = saves([
      action("twitch.marker", {}),
      program,
      action("twitch.shield-mode", { to: "off" }),
      action("obs.set-muted", { input: "Mic", muted: false }),
    ]);
    const { id, why } = await questionFor(ipc, reply);
    expect(why).toMatch(/^When it runs, it will unmute "Mic" in OBS .*, turn off shield mode, add a stream marker and run the program /);
    // A program step's question names the program, its arguments and the folder it starts in (WEB5-2).
    expect(why).toContain('run the program "C:\\Tools\\tool.exe" with the arguments "--go now", starting in "C:\\Tools"');
    await ipc.request("assistants.answer", { approval: id, allow: false });
    expect((await reply).isError).toBe(true);
  });

  it("gives the remote list with each action's permission, says which settings there are, and keeps no key with what it did", async () => {
    const { core, ipc } = await startCore();
    const port = (await ipc.request("assistants.setEnabled", { enabled: true })).listening!.port;
    const { key } = await ipc.request("assistants.add", { name: "Helper", kind: "other", groups: ["look", "setup", "control"] });
    let n = 0;
    const tool = async (name: string, args: Record<string, unknown>) => toolResult(await post(port, call(++n, name, args), { Authorization: `Bearer ${key}` }));
    const newest = async () => (await ipc.request("assistants.get", {})).activity[0]!;

    // The whole remote list is there, each action with its permission; holds are left out.
    const listed = (await tool("list_actions", {})).structuredContent as { actions: { id: string; tool: string }[] };
    expect(listed.actions.find((a) => a.id === "counters.add")).toMatchObject({ tool: "run_action" });
    expect(listed.actions.find((a) => a.id === "chat.slow")).toMatchObject({ tool: "run_moderation_action" });
    expect(listed.actions.some((a) => a.id === "music.lower")).toBe(false);

    const unknown = await tool("change_setup", { part: "quotes", change: { colour: "red" } });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0]?.text).toContain("waitSeconds");

    // The Studio's menu (decision 85): a page in it, and out again with Undo.
    const wheels = async () => (await ipc.request("features.get", {})).shown.includes("wheels");
    await ipc.request("features.set", { show: [], hide: ["wheels"] });
    await tool("change_setup", { part: "menu", change: { wheels: true } });
    expect(await wheels()).toBe(true);
    const menu = await newest();
    expect(menu).toMatchObject({ tool: "change_setup", title: "Changed the pages in the Studio's menu", canUndo: true, open: "#features" });
    expect((await tool("change_setup", { part: "menu", change: { wheels: "yes" } })).isError).toBe(true);

    // A question already answered can't be answered again.
    await tool("save_command", { name: "discord", reply: "Join us" });
    const [command] = (await ipc.request("commands.list", {})).commands.filter((c) => c.name === "discord");
    const deleting = tool("delete_rule", { id: command!.id });
    const { id: approval } = await questionFor(ipc, deleting);
    await ipc.request("assistants.answer", { approval, allow: true });
    expect((await deleting).isError).toBeUndefined();
    expect(await ipc.request("assistants.answer", { approval, allow: true })).toMatchObject({ ok: false });

    expect(await ipc.request("assistants.undo", { activity: menu.id })).toMatchObject({ ok: true });
    expect(await wheels()).toBe(false);

    await core.stop();
    for (const file of ["assistants-activity.json", "assistants-undo.json"]) {
      const kept = await readFile(join(dir, file), "utf8");
      expect(kept, file).toContain("discord");
      expect(kept, file).not.toContain(key);
    }
  });

  it("the bridge tells the assistant when ShowSteward is not running", async () => {
    const bridge = spawn(process.execPath, ["--conditions=@showsteward/source", "--import", "tsx", bridgeScript], {
      cwd: repoRoot,
      env: { ...process.env, SHOWSTEWARD_DATA_DIR: dir, SHOWSTEWARD_ASSISTANT_KEY: "ssk_anything" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    cleanup.push(() => bridge.kill());
    const line = new Promise<string>((resolve) => createInterface({ input: bridge.stdout }).once("line", resolve));
    bridge.stdin.end(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" })}\n`);
    expect(JSON.parse(await line)).toMatchObject({ id: 7, error: { code: -32603, message: expect.stringContaining("ShowSteward is not running") as unknown } });
    expect((await once(bridge, "exit"))[0]).toBe(0);
  });
});
