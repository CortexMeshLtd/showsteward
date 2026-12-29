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

it("makes a theme with its own colours, picture and widgets, changes it, and undoes each step, with nothing on stream until it is chosen", async () => {
  const { ipc, tool, undo, themes, mine } = await assistant();
  const before = await ipc.request("overlayTheme.get", {});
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

  const made = await tool("create_overlay_theme", {
    name: "Creeper Cosy",
    from: "cosy",
    parts: { all: { accent: "#5fa83f" }, chat: { fill: "picture", fit: "tile" } },
    extras: { edge: "#3a5f2b" },
    picture: stone.id,
  });
  expect(made, made.text).toMatchObject({ ok: true, data: { name: "Creeper Cosy", inUse: false, madeFrom: "Cosy", picture: { asset: stone.id } } });
  const [theme] = await themes();
  expect(theme!.knobs).toEqual({ edge: "#3a5f2b" });
  expect((await tool("get_overlay_theme", { theme: theme!.id })).data).toMatchObject({
    extras: [
      { key: "edge", is: "#3a5f2b" },
      { key: "track", is: "#f3ddcb" },
      { key: "second", is: "#7fb69a" },
    ],
  });
  expect(theme!.parts).toMatchObject({ alerts: { accent: "#5fa83f", fill: "colour" }, chat: { accent: "#5fa83f", fill: "picture", fit: "tile" } });

  // Its widgets' HTML goes to the streamer, with the picture it drew.
  const html = { html: '<img src="border.svg"><b>{name}</b>', css: "", files: [{ name: "border.svg", asset: border.id }] };
  expect(await tool("suggest_widget_look", { ...html, theme: theme!.id, place: "goal", revision: null })).toMatchObject({ ok: true });
  expect((await ipc.request("lookSuggestions.list", {})).waiting).toMatchObject([{ home: { theme: theme!.id } }]);
  expect(await ipc.request("overlayTheme.get", {})).toEqual(before);

  // A change that can't be made changes nothing (lesson 287).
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
  expect(await tool("get_overlay_theme", { theme: theme!.id })).toMatchObject({ ok: true, data: { name: "Creeper", madeFrom: "Cosy" } });
  expect(await undo("change_overlay_theme")).toMatchObject({ ok: true });
  expect((await themes())[0]).toMatchObject({ name: "Creeper Cosy", parts: theme!.parts, knobs: theme!.knobs, picture: { asset: stone.id } });

  // A file in use stays until what uses it is gone.
  expect(await undo("add_assets")).toMatchObject({ ok: false });
  expect(await mine()).toEqual(["border.svg", "stone.png"]);
  await ipc.request("overlayTheme.use", { theme: theme!.id });
  expect(await undo("create_overlay_theme")).toMatchObject({ ok: false });
  await ipc.request("overlayTheme.use", { theme: before.theme });
  expect(await undo("create_overlay_theme")).toMatchObject({ ok: true });
  expect(await themes()).toEqual([]);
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

it("asks before it opens a file on the PC, naming it, and never fetches one in a copy that doesn't", async () => {
  const { tool, answer, undo, mine } = await assistant();
  const at = join(dir, "holiday photo.png");
  await writeFile(at, PNG);
  const add = () => tool("add_assets", { files: [{ name: "stone.png", file: at }] });
  const refused = add();
  expect(await answer(false)).toMatchObject({ title: "Add 1 file to your media library", why: expect.stringContaining(at) as string });
  expect((await refused).ok).toBe(false);
  expect(await mine()).toEqual([]);
  const allowed = add();
  await answer(true);
  expect((await allowed).ok).toBe(true);
  expect(await mine()).toEqual(["stone.png"]);
  expect(await undo("add_assets")).toMatchObject({ ok: true });
  expect(await mine()).toEqual([]);

  // Nothing is asked for one that can't be added anyway.
  for (const file of [
    { file: "stone.png" },
    { url: "https://fonts.example/a.woff2" },
    { url: "http://fonts.example/a.woff2" },
    { file: at, svg: SVG },
    { file: `${at}\u202e` },
    ...(process.platform === "win32" ? [{ file: "\\\\evil.example\\share\\a.png" }] : []),
  ])
    expect((await tool("add_assets", { files: [{ name: "x.png", ...file }] })).ok, JSON.stringify(file)).toBe(false);
  expect(await mine()).toEqual([]);
}, 40_000);
