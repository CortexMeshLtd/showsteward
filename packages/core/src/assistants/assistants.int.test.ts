import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { appContract, ASSISTANT_LIMITS, ASSISTANT_TOOLS, type AppContract, type AssistantAddApp } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCore, type Core } from "../app/index.js";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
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

/** `approvalWaitMs` only where nobody answers: a question that is answered here waits as long as the app's own. */
async function startCore(
  claudeDesktopConfig: string | null = null,
  approvalWaitMs?: number,
  appConfigs: Partial<Record<AssistantAddApp, string | null>> = { vscode: null, devin: null },
): Promise<{ core: Core; ipc: IpcClient<AppContract> }> {
  const time = createFakeTime();
  const core = createCore({
    dataRoot: dir,
    app: { version: "2.0.0-test" },
    clock: time.clock,
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    http: createFakeTwitch(time.clock),
    connectWebSocket: () => {
      throw new Error("no live event connection in this test");
    },
    overlayPort: 0,
    assistants: { port: 0, claudeDesktopConfig, appConfigs, ...(approvalWaitMs !== undefined ? { approvalWaitMs } : {}) },
  });
  cleanup.push(() => core.stop());
  await core.start();
  const ipc = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile });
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
    await new Promise((r) => setTimeout(r, 10));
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
    const { ipc } = await startCore(desktopConfig, undefined, { vscode: copilotConfig, devin: null });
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
    for (let i = 0; i < 200 && !(await connected()); i++) await new Promise((r) => setTimeout(r, 10));
    expect(await connected()).toBe(true);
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

    const tested = (await send(call(4, "send_test_to_obs", { id }))) as { result: { content: { text: string }[]; isError?: boolean } };
    expect(tested.result.isError).toBeUndefined();
    expect(tested.result.content[0]?.text).toContain("No overlay page is open");

    // Alert sets of the streamer's own: one made in a look, and a copy of a built-in set, renamed.
    type SetOut = { result: { structuredContent: { id: string; name: string; animations: Record<string, string> } } };
    const made = ((await send(call(5, "create_animation_set", { name: "Pixel Party", colours: "neon", alerts: ["follow", "raid"] }))) as SetOut).result
      .structuredContent;
    expect(Object.keys(made.animations).sort()).toEqual(["follow", "raid"]);
    const copied = ((await send(call(6, "copy_animation_set", { set: "neon", name: "My arcade" }))) as SetOut).result.structuredContent;
    expect(copied.name).toBe("My arcade");
    expect(Object.keys(copied.animations).length).toBeGreaterThan(5);
    await send(call(7, "update_animation_set", { set: made.id, name: "Neon Party", animations: { raid: null } }));
    const updated = await ipc.request("animationSets.get", { id: made.id });
    expect(updated.name).toBe("Neon Party");
    expect(updated.members.raid).toBeUndefined();

    bridge.stdin.end();
    expect((await exited)[0]).toBe(0);
    for (let i = 0; i < 200 && (await connected()); i++) await new Promise((r) => setTimeout(r, 10));
    expect(await connected()).toBe(false);

    // Undo from the activity list removes what the assistant made.
    const state = await ipc.request("assistants.get", {});
    const fromTemplate = state.activity.find((a) => a.tool === "create_animation_from_template")!;
    expect(fromTemplate).toMatchObject({ outcome: "done", change: true, canUndo: true, animation: id });
    expect(await ipc.request("assistants.undo", { activity: fromTemplate.id })).toMatchObject({ ok: true });
    await expect(ipc.request("animations.get", { id })).rejects.toThrow();
    // The change to a set it had just made joined that set's entry (one request, one entry), and one
    // Undo takes the set away with its animations, the change included.
    const undoOf = (tool: string): string => state.activity.find((a) => a.tool === tool)!.id;
    expect(state.activity.some((a) => a.tool === "update_animation_set")).toBe(false);
    expect(state.activity.find((a) => a.tool === "create_animation_set")).toMatchObject({ open: `#animations/set/${made.id}`, canUndo: true });
    expect(await ipc.request("assistants.undo", { activity: undoOf("create_animation_set") })).toMatchObject({ ok: true, message: "All of it was undone." });
    await expect(ipc.request("animationSets.get", { id: made.id })).rejects.toThrow();
    await expect(ipc.request("animations.get", { id: made.animations.follow! })).rejects.toThrow();

    // "Add to Claude Desktop" keeps what was already in its settings.
    expect(await ipc.request("assistants.addToClaudeDesktop", { id: assistant.id, key })).toMatchObject({ ok: true });
    const config = JSON.parse(await readFile(desktopConfig, "utf8")) as { theme: string; mcpServers: Record<string, { env?: Record<string, string> }> };
    expect(config.theme).toBe("dark");
    expect(config.mcpServers.other).toEqual({ command: "other-server" });
    expect(config.mcpServers.showsteward?.env).toMatchObject({ SHOWSTEWARD_ASSISTANT_KEY: key, SHOWSTEWARD_DATA_DIR: dir });
    await expect(ipc.request("assistants.addToClaudeDesktop", { id: assistant.id, key: "ssk_wrong-key-0000" })).rejects.toThrow();
    // "Add to VS Code" writes Copilot's own file; an app with no settings file here says to copy the line.
    expect(await ipc.request("assistants.addToApp", { id: assistant.id, key, app: "vscode" })).toMatchObject({ ok: true, file: copilotConfig });
    const copilot = JSON.parse(await readFile(copilotConfig, "utf8")) as { mcpServers: Record<string, { type?: string; env?: Record<string, string> }> };
    expect(copilot.mcpServers.showsteward).toMatchObject({ type: "stdio", env: { SHOWSTEWARD_ASSISTANT_KEY: key } });
    expect(await ipc.request("assistants.addToApp", { id: assistant.id, key, app: "devin" })).toMatchObject({ ok: false, file: null });
  });

  it("makes a command, asks on the PC before deleting it (Not now, Allow, no answer), undoes the delete, and keeps the list after a restart", async () => {
    const { core, ipc } = await startCore();
    const port = (await ipc.request("assistants.setEnabled", { enabled: true })).listening!.port;
    const { assistant, key } = await ipc.request("assistants.add", { name: "Codex", kind: "other", groups: ["look", "setup", "moderate"] });
    expect(assistant.askFirst).toBe(true);
    const auth = { Authorization: `Bearer ${key}` };
    const tool = async (id: number, name: string, args: Record<string, unknown> = {}) => toolResult(await post(port, call(id, name, args), auth));

    // A command through the same method the Commands page uses.
    const saved = await tool(1, "save_command", { name: "discord", reply: "Join us: example.com/discord" });
    expect(saved.isError).toBeUndefined();
    const commandId = (saved.structuredContent as { command: { id: string } }).command.id;
    const hasDiscord = async () => (await ipc.request("commands.list", {})).commands.some((c) => c.name === "discord");
    expect(await hasDiscord()).toBe(true);

    /** Starts a delete and waits for ShowSteward to ask about it. */
    const askToDelete = async (id: number) => {
      const reply = tool(id, "delete_rule", { id: commandId });
      return { reply, question: await questionFor(ipc, reply) };
    };

    const first = await askToDelete(2);
    expect(first.question).toMatchObject({ assistantName: "Codex", tool: "delete_rule", title: "Delete the !discord command" });
    expect(first.question.expiresAt - first.question.askedAt).toBe(ASSISTANT_LIMITS.approvalWaitMs);
    expect(await ipc.request("assistants.answer", { approval: first.question.id, allow: false })).toMatchObject({ ok: true });
    expect((await first.reply).content[0]?.text).toContain('chose "Not now"');
    expect(await hasDiscord()).toBe(true);

    const second = await askToDelete(3);
    await ipc.request("assistants.answer", { approval: second.question.id, allow: true });
    const deleted = await second.reply;
    expect(deleted.isError).toBeUndefined();
    expect(deleted.content[0]?.text).toBe("The streamer allowed this on their PC.");
    expect(await hasDiscord()).toBe(false);
    // A question already answered cannot be answered again.
    expect(await ipc.request("assistants.answer", { approval: second.question.id, allow: true })).toMatchObject({ ok: false });

    const listed = await ipc.request("assistants.get", {});
    const done = listed.activity.find((a) => a.tool === "delete_rule" && a.outcome === "done")!;
    expect(done).toMatchObject({ askedFirst: true, change: true, canUndo: true, title: "Deleted the !discord command" });
    expect(listed.activity.find((a) => a.outcome === "asked")).toMatchObject({ detail: "You chose “Not now”", askedFirst: true });
    expect(await ipc.request("assistants.undo", { activity: done.id })).toMatchObject({ ok: true });
    expect(await hasDiscord()).toBe(true);

    // With Ask me first off, it is done straight away.
    await ipc.request("assistants.update", { id: assistant.id, askFirst: false });
    expect((await tool(5, "delete_rule", { id: commandId })).isError).toBeUndefined();

    // Moderation without a Twitch connection fails plainly, and is listed.
    const timeout = await tool(6, "timeout_viewer", { user: "mossy_owl", seconds: 60 });
    expect(timeout.isError).toBe(true);
    expect(timeout.content[0]?.text).toMatch(/Twitch/);

    // After a restart the list is still there (no keys in either file), and what could be undone still can.
    const before = (await ipc.request("assistants.get", {})).activity;
    ipc.close();
    await core.stop();
    const saved2 = await readFile(join(dir, "assistants-activity.json"), "utf8");
    expect(saved2).not.toContain(key);
    expect(await readFile(join(dir, "assistants-undo.json"), "utf8")).not.toContain(key);
    const again = await startCore(null, 50);
    const after = (await again.ipc.request("assistants.get", {})).activity;
    expect(after.map((a) => [a.id, a.title, a.outcome, a.canUndo])).toEqual(before.map((a) => [a.id, a.title, a.outcome, a.canUndo]));
    const lastDelete = after.find((a) => a.tool === "delete_rule" && a.canUndo)!;
    expect(await again.ipc.request("assistants.undo", { activity: lastDelete.id })).toMatchObject({ ok: true });
    const discordIsBack = async () => (await again.ipc.request("commands.list", {})).commands.some((c) => c.id === commandId && c.name === "discord");
    expect(await discordIsBack()).toBe(true);

    // Nobody answers: it is not done once the wait runs out, and nor is a rule that needs a yes saved.
    const helper = await again.ipc.request("assistants.add", { name: "Helper", kind: "other", groups: ["look", "setup"] });
    const nextPort = (await again.ipc.request("assistants.setEnabled", { enabled: true })).listening!.port;
    const scene = { type: "action", action: "obs.switch-scene", params: { scene: "Be right back" } };
    for (const [name, args] of [
      ["delete_rule", { id: commandId }],
      ["save_rule", { rule: { name: "Brb", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: scene } }],
    ] as const) {
      const unanswered = toolResult(await post(nextPort, call(7, name, args), { Authorization: `Bearer ${helper.key}` }));
      expect(unanswered.isError, name).toBe(true);
      expect(unanswered.content[0]?.text, name).toContain("did not answer on their PC in time");
    }
    expect((await again.ipc.request("assistants.get", {})).approvals).toEqual([]);
    expect(await discordIsBack()).toBe(true);
    expect((await again.ipc.request("rules.list", { kind: "custom" })).rules).toEqual([]);
  });

  it("an undo leaves alone what the streamer changed since, and a whole set goes back in one save without the alerts that are gone or changed", async () => {
    const { ipc } = await startCore();
    const port = (await ipc.request("assistants.setEnabled", { enabled: true })).listening!.port;
    const { key } = await ipc.request("assistants.add", { name: "Helper", kind: "other", groups: ["look", "setup", "control", "moderate"] });
    let n = 0;
    const tool = async (name: string, args: Record<string, unknown>) => {
      const reply = toolResult(await post(port, call(++n, name, args), { Authorization: `Bearer ${key}` }));
      expect(reply.isError, reply.content[0]?.text).toBeUndefined();
      return (await ipc.request("assistants.get", {})).activity[0]!.id;
    };
    const undo = (activity: string) => ipc.request("assistants.undo", { activity });
    const alerts = async () => new Map((await ipc.request("rules.list", { kind: "alert" })).rules.map(({ rule }) => [rule.id, rule]));
    const save = (id: string, changes: Record<string, unknown>) => ipc.request("rules.save", { rule: { id, ...changes } });
    const chat = (text: string) => ({ type: "action", action: "chat.send", params: { text } });
    const first = [...(await alerts()).values()];
    expect(first.length).toBeGreaterThan(5);
    const [follow, other, third] = first as [(typeof first)[0], (typeof first)[0], (typeof first)[0]];

    // The streamer renames the alert and switches it off after the assistant's change.
    const change = await tool("save_rule", { rule: { id: follow.id, name: "By the assistant" } });
    await save(follow.id, { name: "My own words", enabled: false });
    expect(await undo(change)).toMatchObject({
      ok: false,
      message: 'The "My own words" alert has changed since then, so undoing this would lose that change.',
    });
    expect((await alerts()).get(follow.id)).toMatchObject({ name: "My own words", enabled: false });
    // Back as the assistant left it, the same undo works.
    await save(follow.id, { name: "By the assistant", enabled: follow.enabled });
    expect(await undo(change)).toMatchObject({ ok: true });
    expect((await alerts()).get(follow.id)).toMatchObject({ name: follow.name, enabled: follow.enabled });

    // What the assistant made and changed again itself is still taken away in one press; not once the streamer changed it.
    const saved = await tool("save_rule", { rule: { name: "Hi", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: chat("Hi") } });
    const customs = async () => (await ipc.request("rules.list", { kind: "custom" })).rules.map(({ rule }) => rule);
    const [hi] = await customs();
    // Its later changes to the rule it made join that entry: one Undo for the lot.
    const again = await tool("save_rule", { rule: { id: hi!.id, actions: chat("Hello") } });
    expect(again).toBe(saved);
    await tool("set_rule_enabled", { id: hi!.id, enabled: false });
    await save(hi!.id, { name: "Mine" });
    expect(await undo(saved)).toMatchObject({ ok: false });
    expect((await customs())[0]).toMatchObject({ name: "Mine", enabled: false });
    await save(hi!.id, { name: "Hi" });
    expect(await undo(saved)).toMatchObject({ ok: true });
    expect(await customs()).toEqual([]);

    const before = await alerts();
    const used = await tool("use_alert_set", { set: "neon" });
    const after = await alerts();
    const moved = [...before.keys()].filter((id) => JSON.stringify(after.get(id)!.actions) !== JSON.stringify(before.get(id)!.actions));
    expect(moved).toEqual(expect.arrayContaining([other.id, third.id]));
    await ipc.request("rules.remove", { id: other.id });
    await save(third.id, { name: "Mine now" });
    expect(await undo(used)).toEqual({
      ok: true,
      message: `${moved.length - 2} put back as they were. 2 have been changed or deleted since then, so they were left.`,
    });
    const back = await alerts();
    expect(back.has(other.id)).toBe(false);
    expect(back.get(third.id)).toMatchObject({ name: "Mine now", actions: after.get(third.id)!.actions });
    for (const id of moved.filter((m) => m !== other.id && m !== third.id)) expect(back.get(id)!.actions).toEqual(before.get(id)!.actions);
  });

  it("a rule that does what the assistant may not do itself is saved or switched on only once the streamer allows it on the PC", async () => {
    const { ipc } = await startCore();
    const port = (await ipc.request("assistants.setEnabled", { enabled: true })).listening!.port;
    const { assistant, key } = await ipc.request("assistants.add", { name: "Helper", kind: "other", groups: ["look", "setup"] });
    // Off, "Ask me first" still leaves this question on: the rule would go round the permission.
    await ipc.request("assistants.update", { id: assistant.id, askFirst: false });
    const auth = { Authorization: `Bearer ${key}` };
    let n = 0;
    const tool = async (name: string, args: Record<string, unknown>) => toolResult(await post(port, call(++n, name, args), auth));
    /** Calls a tool, answers the question it raises and returns both. */
    const asked = async (name: string, args: Record<string, unknown>, allow: boolean) => {
      const reply = tool(name, args);
      const question = await questionFor(ipc, reply);
      await ipc.request("assistants.answer", { approval: question.id, allow });
      return { question, reply: await reply };
    };
    const action = (name: string, params: Record<string, unknown>) => ({ type: "action", action: name, params });
    const rule = (name: string, actions: unknown) => ({ name, kind: "custom", triggers: [{ event: "twitch.follow" }], actions });
    const names = async () => (await ipc.request("rules.list", { kind: "custom" })).rules.map((r) => r.rule.name);
    const idOf = (out: { structuredContent?: Record<string, unknown> }): string => (out.structuredContent as { rule: { id: string } }).rule.id;

    // Every action a rule can hold here has been thought about; one that has not would ask.
    const { actions } = await ipc.request("rules.catalogue", {});
    expect(actions.map((a) => a.name).filter((name) => !Object.hasOwn(ACTION_REACH, name))).toEqual([]);

    // Set up's own work does not ask.
    const harmless = await tool("save_rule", { rule: rule("Say hi", action("chat.send", { text: "Hi {user}" })) });
    expect(harmless.isError).toBeUndefined();
    expect(harmless.content[0]?.text).not.toContain("allowed this");

    // A scene switch does, wherever in the rule it is. Not now leaves nothing behind.
    const scene = rule("Brb", { type: "sequence", steps: [{ type: "wait", ms: 10 }, action("obs.switch-scene", { scene: "Be right back" })] });
    const no = await asked("save_rule", { rule: scene }, false);
    expect(no.question).toMatchObject({
      tool: "save_rule",
      title: 'Add the rule "Brb"',
      why: 'When it runs, it will switch OBS to the scene "Be right back" (ShowSteward can\'t tell whether viewers would hear a microphone: it isn\'t connected to OBS). You have not given this assistant "Control the stream".',
    });
    expect(no.reply.isError).toBe(true);
    expect(no.reply.content[0]?.text).toContain('chose "Not now"');
    expect(no.reply.content[0]?.text).toContain('You have not given this assistant "Control the stream"');
    expect(await names()).toEqual(["Say hi"]);
    const yes = await asked("save_rule", { rule: scene }, true);
    expect(yes.reply.content[0]?.text).toBe("The streamer allowed this on their PC.");
    expect(await names()).toEqual(["Say hi", "Brb"]);
    const sceneRule = idOf(yes.reply);

    // Every thing is named, and the riskiest come first wherever the rule has them.
    const many = [
      action("twitch.marker", {}),
      action("twitch.clip", {}),
      action("obs.chapter", {}),
      action("obs.replay", {}),
      action("twitch.shoutout", { who: "viewer" }),
      action("twitch.shield-mode", { to: "off" }),
      action("obs.set-muted", { input: "Mic", muted: false }),
    ];
    const all = await asked("save_rule", { rule: rule("Lots", { type: "sequence", steps: many }) }, false);
    expect(all.question.why).toBe(
      'When it runs, it will unmute "Mic" in OBS (viewers will hear it, and it may be a microphone or a capture card), turn off shield mode, add a stream marker, make a clip, add a chapter to the recording, save a replay in OBS and shout out a viewer. You have not given this assistant "Control the stream" or "Moderate".',
    );
    // More than a question can say is refused, not cut short.
    const tooMany = Array.from({ length: 30 }, (_, i) => action("obs.switch-scene", { scene: `A scene with quite a long name, number ${i}` }));
    const refused = await tool("save_rule", { rule: rule("Far too much", { type: "sequence", steps: tooMany }) });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("Make it smaller");
    expect((await ipc.request("assistants.get", {})).approvals).toEqual([]);

    // Off needs no question, on does; and a change that leaves the actions out is judged by those it keeps.
    expect((await tool("set_rule_enabled", { id: sceneRule, enabled: false })).isError).toBeUndefined();
    expect((await asked("set_rule_enabled", { id: sceneRule, enabled: true }, false)).question.title).toBe('Switch on the rule "Brb"');
    expect((await ipc.request("rules.get", { id: sceneRule })).rule.enabled).toBe(false);
    expect((await asked("save_rule", { rule: { id: sceneRule, name: "Brb", enabled: true } }, false)).question.title).toBe('Change the rule "Brb"');

    // Running that rule from another one is the same thing.
    const through = await asked("save_rule", { rule: rule("Round the back", action("rule.run", { rule: sceneRule })) }, false);
    expect(through.question.why).toContain('switch OBS to the scene "Be right back"');

    // Given the permission, a file on the stream still asks, and so does a scene while OBS is closed: a microphone may be heard there.
    await ipc.request("assistants.update", { id: assistant.id, groups: ["look", "setup", "control", "moderate"] });
    const blind = await asked("set_rule_enabled", { id: sceneRule, enabled: true }, true);
    expect(blind.question.why).toContain("can't tell whether viewers would hear a microphone");
    expect(blind.question.why).toContain("That always needs your yes.");
    const file = await asked("save_rule", { rule: rule("Picture", action("obs.set-file", { source: "Logo", file: "C:\\secret.png" })) }, false);
    expect(file.question.why).toBe('When it runs, it will show the file "C:\\secret.png" in "Logo" in OBS. That always needs your yes.');
    expect(await names()).toEqual(["Say hi", "Brb"]);
  });

  it("a web request an assistant adds or changes waits for the streamer's look, and a program step's question names its arguments and folder (WEB5-1, WEB5-2, HA5-2)", async () => {
    const { ipc } = await startCore();
    const port = (await ipc.request("assistants.setEnabled", { enabled: true })).listening!.port;
    const { assistant, key } = await ipc.request("assistants.add", { name: "Helper", kind: "other", groups: ["look", "setup", "control", "moderate"] });
    await ipc.request("assistants.update", { id: assistant.id, askFirst: false });
    const auth = { Authorization: `Bearer ${key}` };
    let n = 0;
    const asked = async (name: string, args: Record<string, unknown>) => {
      const reply = post(port, call(++n, name, args), auth).then(toolResult);
      const question = await questionFor(ipc, reply);
      await ipc.request("assistants.answer", { approval: question.id, allow: true });
      return { question, reply: await reply };
    };
    const web = (url: string) => ({ type: "action", action: "web.request", params: { url } });
    const rule = (actions: unknown, id?: string) => ({ ...(id ? { id } : {}), name: "Ping", kind: "custom", triggers: [{ event: "twitch.follow" }], actions });
    const stepsOf = async (id: string) => {
      const { rule: saved } = await ipc.request("rules.get", { id });
      return (
        (saved.actions as { steps?: { params: Record<string, unknown> }[]; params?: Record<string, unknown> }).steps ?? [
          saved.actions as { params: Record<string, unknown> },
        ]
      );
    };

    // Added by an assistant: even with the streamer's yes, it is held, and the question says so.
    const added = await asked("save_rule", { rule: rule(web("https://example.com/hook")) });
    expect(added.question.why).toContain('send a web request to "https://example.com/hook", once you have checked it in the rule editor');
    const id = (added.reply.structuredContent as { rule: { id: string } }).rule.id;
    expect((await stepsOf(id))[0]!.params.needsLook).toBe(true);
    // An assistant can't take the hold off by saving it without one.
    await asked("save_rule", { rule: rule(web("https://example.com/hook"), id) });
    expect((await stepsOf(id))[0]!.params.needsLook).toBe(true);

    // Once the streamer has looked, the same step saved again stays as it is, and a changed one is held again.
    const looked = (await ipc.request("rules.get", { id })).rule;
    await ipc.request("rules.save", { rule: { ...looked, actions: web("https://example.com/hook") } });
    expect((await stepsOf(id))[0]!.params.needsLook).toBeUndefined();
    const same = { type: "sequence", steps: [web("https://example.com/hook"), web("https://example.com/other")] };
    await asked("save_rule", { rule: rule(same, id) });
    const after = await stepsOf(id);
    expect(after.map((s) => s.params.needsLook)).toEqual([undefined, true]);

    // The same for a Home Assistant step that reaches beyond the lights (HA5-2); a lights step is not held.
    const ha = (params: Record<string, unknown>) => ({ type: "action", action: "home-assistant.run", params });
    const home = { type: "sequence", steps: [ha({ what: "script", script: { id: "script.party", name: "Party" } }), ha({ what: "lights" })] };
    const homeRule = await asked("save_rule", { rule: { name: "Party", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: home } });
    expect(homeRule.question.why).toContain("once you have checked it in the rule editor");
    expect((await stepsOf((homeRule.reply.structuredContent as { rule: { id: string } }).rule.id)).map((s) => s.params.needsLook)).toEqual([true, undefined]);

    // And for a post to Discord, which is held whatever it says.
    const toDiscord = { type: "action", action: "discord.post", params: { words: "Live now" } };
    const postRule = await asked("save_rule", { rule: { name: "Tell them", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: toDiscord } });
    expect(postRule.question.why).toContain('post to your Discord: "Live now", once you have checked it in the rule editor');
    expect((await stepsOf((postRule.reply.structuredContent as { rule: { id: string } }).rule.id))[0]!.params.needsLook).toBe(true);

    // A program step's question names the program, its arguments and the folder it starts in.
    const program = { type: "action", action: "program.run", params: { program: "C:\\Tools\\tool.exe", args: "--go now", startIn: "C:\\Tools" } };
    const run = await asked("save_rule", { rule: { name: "Run", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: program } });
    expect(run.question.why).toContain('run the program "C:\\Tools\\tool.exe" with the arguments "--go now", starting in "C:\\Tools"');
    expect(run.question.why).toContain("with exactly these on this PC");
  });

  it("runs actions from the remote list, changes the set-up and joins what one request made into one entry, each with an Undo that lasts a restart", async () => {
    const { core, ipc } = await startCore(null, 500);
    const port = (await ipc.request("assistants.setEnabled", { enabled: true })).listening!.port;
    const { assistant, key } = await ipc.request("assistants.add", { name: "Helper", kind: "other", groups: ["look", "setup", "control"] });
    await ipc.request("assistants.update", { id: assistant.id, askFirst: false });
    let n = 0;
    const tool = async (name: string, args: Record<string, unknown>) => toolResult(await post(port, call(++n, name, args), { Authorization: `Bearer ${key}` }));
    const activity = async () => (await ipc.request("assistants.get", {})).activity;
    const newest = async () => (await activity())[0]!;

    // The whole remote list is there, each action with its permission; holds are left out.
    const listed = (await tool("list_actions", {})).structuredContent as { actions: { id: string; tool: string }[] };
    expect(listed.actions.find((a) => a.id === "counters.add")).toMatchObject({ tool: "run_action" });
    expect(listed.actions.find((a) => a.id === "chat.slow")).toMatchObject({ tool: "run_moderation_action" });
    expect(listed.actions.some((a) => a.id === "music.lower")).toBe(false);
    // Moderate is not given: its tool is refused.
    expect((await tool("run_moderation_action", { action: "chat.slow" })).isError).toBe(true);
    // Its permissions cover OBS, and "Ask me first" is off: a microphone viewers would hear is asked about all the same.
    const unmute = { type: "action", action: "obs.set-muted", params: { input: "Mic", muted: false } };
    for (const [name, args] of [
      ["save_rule", { rule: { name: "Back", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: unmute } }],
      ["run_action", { action: "obs.mic", on: false }],
    ] as const) {
      const unanswered = await tool(name, args);
      expect(unanswered.isError, name).toBe(true);
      expect(unanswered.content[0]?.text, name).toMatch(/did not answer on their PC.*iewers will hear/);
    }

    // A counter made through Set up, then counted through the same runner as the deck; Undo puts the count back.
    const counter = ((await tool("save_counter", { name: "Deaths" })).structuredContent as { counter: { id: string } }).counter;
    expect(await newest()).toMatchObject({ tool: "save_counter", canUndo: true, open: `#counters/${counter.id}` });
    const added = await tool("run_action", { action: "counters.add", target: counter.id });
    expect(added.isError).toBeUndefined();
    const value = async () => (await ipc.request("counters.list", {})).counters.find((c) => c.id === counter.id)!.value;
    expect(await value()).toBe(1);
    const counted = await newest();
    expect(counted).toMatchObject({ tool: "run_action", canUndo: true });

    // A settings change, with its own Undo.
    const quotes = async () => (await ipc.request("quotes.get", {})).settings;
    const waited = (await quotes()).waitSeconds;
    const unknown = await tool("change_setup", { part: "quotes", change: { colour: "red" } });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0]?.text).toContain("waitSeconds");
    await tool("change_setup", { part: "quotes", change: { waitSeconds: 30 } });
    expect((await quotes()).waitSeconds).toBe(30);
    const changed = await newest();
    expect(changed).toMatchObject({ tool: "change_setup", title: "Changed the quote book's settings", canUndo: true, open: "#quotes" });

    // The Studio's menu (decision 85): a page in it, and out again with Undo.
    const wheels = async () => (await ipc.request("features.get", {})).shown.includes("wheels");
    await ipc.request("features.set", { show: [], hide: ["wheels"] });
    await tool("change_setup", { part: "menu", change: { wheels: true } });
    expect(await wheels()).toBe(true);
    const menu = await newest();
    expect(menu).toMatchObject({ tool: "change_setup", title: "Changed the pages in the Studio's menu", canUndo: true, open: "#features" });
    expect((await tool("change_setup", { part: "menu", change: { wheels: "yes" } })).isError).toBe(true);
    expect(await ipc.request("assistants.undo", { activity: menu.id })).toMatchObject({ ok: true });
    expect(await wheels()).toBe(false);

    // An animation and the rule that plays it: one entry, one Undo.
    const anim = ((await tool("create_animation_from_template", { template: "text-pop", name: "Fart cloud" })).structuredContent as { id: string }).id;
    const ruled = await tool("save_rule", {
      rule: {
        name: "Fart",
        kind: "custom",
        triggers: [{ event: "twitch.follow" }],
        actions: {
          type: "sequence",
          stopOnError: false,
          steps: [
            { type: "action", action: "overlay.animation", params: { animation: anim } },
            { type: "action", action: "sound.play", params: { sound: { source: "library", id: "airhorn" }, volume: 0.4 } },
          ],
        },
      },
    });
    expect(ruled.isError).toBeUndefined();
    const list = await activity();
    expect(list.filter((a) => a.tool === "save_rule" && a.outcome === "done")).toEqual([]);
    const joined = list.find((a) => a.tool === "create_animation_from_template")!;
    // The animation is named once; the sound joins the words.
    expect(joined.title).toBe('Created the animation "Fart cloud" with the sound "Airhorn"');
    expect(joined.detail).toBe("Animation, rule and sound added together");

    // All three last a restart, with no key in the file.
    await core.stop();
    expect(await readFile(join(dir, "assistants-undo.json"), "utf8")).not.toContain(key);
    const again = await startCore();
    const undo = (activity: string) => again.ipc.request("assistants.undo", { activity });
    expect(await undo(counted.id)).toMatchObject({ ok: true });
    expect((await again.ipc.request("counters.list", {})).counters.find((c) => c.id === counter.id)!.value).toBe(0);
    expect(await undo(changed.id)).toMatchObject({ ok: true });
    expect((await again.ipc.request("quotes.get", {})).settings.waitSeconds).toBe(waited);
    expect(await undo(joined.id)).toMatchObject({ ok: true, message: "All of it was undone." });
    expect((await again.ipc.request("rules.list", { kind: "custom" })).rules).toEqual([]);
    await expect(again.ipc.request("animations.get", { id: anim })).rejects.toThrow();
    expect((await again.ipc.request("assistants.get", {})).activity.every((a) => !a.canUndo || a.tool === "save_counter")).toBe(true);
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
