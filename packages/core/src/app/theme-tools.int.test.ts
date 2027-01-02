/** A theme built by an AI assistant in words alone (decision 79), over the real MCP server and the real Core. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, LOOK_TYPES } from "@showsteward/protocol";
import { partOfKind } from "@showsteward/player/theme-html";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { patient, until } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createCore } from "./core.js";
import { saveHtml } from "./testing/save-html.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#5fa83f"/></svg>';
let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-theme-tools-"));
});
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function assistant() {
  const core = createCore({
    dataRoot: join(dir, "data"),
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    overlayPort: 0,
    assistants: { port: 0, claudeDesktopConfig: null, appConfigs: { vscode: null, devin: null } },
  });
  expect(await core.start()).toBe("started");
  const ipc = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(
    () => core.stop(),
    () => ipc.close(),
  );
  const { listening } = await ipc.request("assistants.setEnabled", { enabled: true });
  const { assistant: added, key } = await ipc.request("assistants.add", { name: "Claude Desktop", kind: "claude-desktop", groups: ["look", "setup", "html"] });
  // "Ask me first" off: what still asks always does.
  await ipc.request("assistants.update", { id: added.id, askFirst: false });
  const tool = async (name: string, args: Record<string, unknown> = {}) => {
    const reply = await fetch(listening!.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const { result } = (await reply.json()) as { result?: { content: { text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean } };
    return { ok: result !== undefined && !result.isError, text: result?.content.map((c) => c.text).join("\n") ?? "", data: result?.structuredContent ?? {} };
  };
  /** Answers the one question on the PC, and says what it was. */
  const answer = async (allow: boolean) => {
    await until(async () => expect((await ipc.request("assistants.get", {})).approvals.length).toBe(1));
    const question = (await ipc.request("assistants.get", {})).approvals[0]!;
    await ipc.request("assistants.answer", { approval: question.id, allow });
    return question;
  };
  const undo = async (name: string) => {
    const entry = (await ipc.request("assistants.get", {})).activity.find((a) => a.tool === name && a.outcome === "done" && a.canUndo)!;
    return ipc.request("assistants.undo", { activity: entry.id });
  };
  const themes = async () => (await ipc.request("overlayThemes.list", {})).themes;
  const mine = async () => (await ipc.request("assets.list", { origin: "mine" })).assets.map((a) => a.name).sort();
  return { ipc, tool, answer, undo, themes, mine };
}
type Added = { files: { id: string; added: boolean; reason?: string }[] };

it("changes nothing of a theme when one part of the change can't be made (lesson 287), and takes one that was made back whole", async () => {
  const { tool, undo, themes } = await assistant();
  const files = (
    await tool("add_assets", {
      files: [
        { name: "border.svg", svg: SVG },
        { name: "stone.png", data: PNG.toString("base64") },
        { name: "junk.png", data: "AAAA" },
      ],
    })
  ).data as unknown as Added;
  expect(files.files).toMatchObject([{ added: true }, { added: true }, { added: false, reason: expect.any(String) as string }]);
  const [border, stone] = files.files as [Added["files"][0], Added["files"][0]];
  const parts = { chat: { fill: "picture", fit: "tile" } };
  const made = await tool("create_overlay_theme", { name: "Creeper Cosy", from: "cosy", parts, extras: { edge: "#3a5f2b" }, picture: stone.id });
  expect(made.ok, made.text).toBe(true);
  const [theme] = await themes();
  for (const wrong of [
    { theme: "cosy", name: "Mine now" },
    { theme: theme!.id },
    { theme: theme!.id, name: "Half done", picture: null },
    { theme: theme!.id, name: "Half done", font: stone.id },
    { theme: theme!.id, name: "Half done", parts: { tags: { font: "own" } } },
    { theme: theme!.id, name: "Half done", picture: border.id },
    { theme: theme!.id, name: "Half done", extras: { number: "#ffffff" } },
    { theme: theme!.id, name: "Half done", extras: { edge: "nunito" } },
  ])
    expect((await tool("change_overlay_theme", wrong)).ok, JSON.stringify(wrong)).toBe(false);
  expect(await themes()).toEqual([theme]);

  const change = { theme: theme!.id, name: "Creeper", picture: null, extras: { edge: "#ffffff" }, parts: { chat: { fill: "colour" } } };
  expect(await tool("change_overlay_theme", change)).toMatchObject({ ok: true, data: { name: "Creeper", picture: null } });
  expect(await undo("change_overlay_theme")).toMatchObject({ ok: true });
  const { name, parts: looks, knobs, picture } = theme!;
  expect((await themes())[0]).toMatchObject({ name, parts: looks, knobs, picture });
}, 40_000);

it("says which of a theme's settings change nothing, going by the streamer's own HTML where there is some, and has every setting of one from scratch", async () => {
  const { ipc, tool } = await assistant();
  type Idle = { changesNothing: { parts: Record<string, string[]>; extras?: string[] }; extras: { key: string }[] };
  const read = async (theme: string) => (await tool("get_overlay_theme", { theme })).data as unknown as Idle;
  expect((await read("cosy")).changesNothing.parts.widgets ?? []).not.toContain("text");

  // Its alerts are Clean's, so Clean's own settings are there too, and can be set.
  const scratch = await tool("create_overlay_theme", { name: "From nothing", from: "scratch", extras: { line: 7 } });
  expect(scratch, scratch.text).toMatchObject({ ok: true });
  const id = scratch.data.id as string;
  const before = await read(id);
  expect(before.extras.map((e) => e.key)).toEqual(expect.arrayContaining(["bulbs", "line", "glass"]));
  expect(before.extras.find((e) => e.key === "line")).toMatchObject({ is: 7 });

  // HTML that uses the text colour alone, for every tag there is.
  const css = "b { color: var(--ss-card-text); }";
  for (const type of LOOK_TYPES.filter((t) => partOfKind(t) === "tags")) {
    await saveHtml(ipc, id, { kind: "type", type }, { html: "<b>Hello</b>", css, files: [] });
  }
  const { parts } = (await read(id)).changesNothing;
  expect(parts.tags).toEqual(expect.arrayContaining(["accent", "font", "corners", "borderWidth", "fill", "opacity"]));
  expect(parts.tags).not.toContain("text");
  expect(parts.chat).toEqual(before.changesNothing.parts.chat);
}, 40_000);

it("never adds a file by an address that isn't allowed, and asks nothing for it", async () => {
  const { ipc, tool, mine } = await assistant();
  const at = join(dir, "holiday photo.png");
  await writeFile(at, PNG);
  for (const file of [
    { file: "stone.png" },
    { url: "https://fonts.example/a.woff2" },
    { url: "http://fonts.example/a.woff2" },
    { file: at, svg: SVG },
    { file: `${at}\u202e` },
    ...(process.platform === "win32" ? [{ file: "\\\\evil.example\\share\\a.png" }] : []),
  ])
    expect((await tool("add_assets", { files: [{ name: "x.png", ...file }] })).ok, JSON.stringify(file)).toBe(false);
  expect((await ipc.request("assistants.get", {})).approvals).toEqual([]);
  expect(await mine()).toEqual([]);
}, 40_000);
