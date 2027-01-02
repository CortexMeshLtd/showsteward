/**
 * Decisions 72 and 76, S-O36 and S-O37: an assistant suggests a widget's HTML through the real MCP server, and the streamer answers
 * from a window. What the overlay page is told is watched all the way: it never changes before the streamer's yes.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appContract,
  ASSISTANT_GROUPS,
  ASSISTANT_TOOLS,
  LOOK_KINDS,
  LOOK_TOOLS,
  lookPath,
  PROTOCOL_VERSION,
  type LookContent,
  type PlayerState,
} from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createIpcClient } from "../ipc/index.js";
import { patient, until } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { every, saveHtml, wearOwnTheme } from "./testing/save-html.js";
import { createCore } from "./core.js";

let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-suggestions-"));
});
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const ALL_BUT_HTML = ASSISTANT_GROUPS.filter((g) => g !== "html");
const HTML = "<div class='card'>{name}: {amount} of {target}</div>";
const BAR: LookContent = { html: "<u>{name}</u>", css: "", files: [] };

/** A Core with a theme in use that has HTML of its own for goal bars, a goal bar, its overlay page, and assistants switched on. */
async function begin() {
  const settings = join(dir, "settings");
  await mkdir(settings, { recursive: true });
  // Somebody has followed and donated: their names are on the overlay, and must never reach an assistant through these tools.
  const latest = { follower: { name: "SecretViewer" }, donation: { name: "SecretViewer", amount: { value: 5, currency: "GBP" } } };
  await writeFile(join(settings, "overlay-latest.json"), JSON.stringify({ schemaVersion: 1, data: latest }));
  const core = createCore({
    dataRoot: dir,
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
  const overlayPort = core.overlayAddress()!.port;
  const { widget } = await ipc.request("overlayLayout.add", { layout: "main", widget: { type: "goal", props: { label: "New microphone", target: 100 } } });
  await ipc.request("overlayLayout.add", { layout: "main", widget: { type: "latest-follower", props: {} } });
  const theme = await wearOwnTheme(ipc);
  const bar = await saveHtml(ipc, theme.id, every("goal"), BAR);

  const page = new WebSocket(`ws://127.0.0.1:${overlayPort}/feed`, { headers: { origin: `http://127.0.0.1:${overlayPort}` } });
  cleanup.push(() => page.terminate());
  let state: PlayerState | null = null;
  page.on("message", (data: Buffer) => {
    const message = JSON.parse(data.toString()) as { kind: string; state?: PlayerState };
    if (message.kind === "state" && message.state) state = message.state;
  });
  await new Promise((resolve) => page.once("open", resolve));
  page.send(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "overlay" }));
  const told = () => state?.layout.widgets.find((w) => w.id === widget.id)?.lookFrame;
  await until(() => expect(told()).toMatchObject({ look: bar.id, hash: bar.hash }));

  const { listening } = await ipc.request("assistants.setEnabled", { enabled: true });
  const connect = async (groups: readonly (typeof ASSISTANT_GROUPS)[number][], name = "Claude Desktop") => {
    const { assistant, key } = await ipc.request("assistants.add", { name, kind: "claude-desktop", groups: [...groups] });
    /** One tool call, as the assistant's app sends it. */
    const tool = async (tool: string, args: Record<string, unknown> = {}) => {
      const reply = await fetch(listening!.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
      });
      const { result } = (await reply.json()) as { result?: { content: { text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean } };
      return { ok: result !== undefined && !result.isError, text: result?.content.map((c) => c.text).join("\n") ?? "", data: result?.structuredContent ?? {} };
    };
    return { assistant, tool };
  };
  const status = (path: string) =>
    new Promise<number>((resolve, reject) => {
      http.get({ host: "127.0.0.1", port: overlayPort, path }, (res) => (res.resume(), resolve(res.statusCode!))).on("error", reject);
    });
  return { ipc, widget, theme, bar, told, connect, status, activity: async () => (await ipc.request("assistants.get", {})).activity };
}

it("has a permission of its own, off for every assistant until it is switched on, and never without Set up", async () => {
  const { ipc, connect, bar } = await begin();
  // Everything there was before, and what "Connect an assistant" ticks: none has it.
  const { assistant, tool } = await connect(ALL_BUT_HTML);
  for (const { name } of LOOK_TOOLS) {
    const refused = await tool(name, { place: "goal", revision: bar.revision, type: "goal", html: HTML, css: "" });
    expect(refused.ok, name).toBe(false);
    expect(refused.text, name).toContain('"Suggest HTML for widgets and alerts" permission');
  }
  const alone = await connect(["look", "html"], "Codex");
  expect(alone.assistant.groups).toEqual(["look"]);
  expect((await alone.tool("list_widget_looks")).ok).toBe(false);

  const on = await ipc.request("assistants.update", { id: assistant.id, groups: ["look", "setup", "html"] });
  expect(on.groups).toEqual(["look", "setup", "html"]);
  expect((await tool("list_widget_looks")).ok).toBe(true);
  expect((await ipc.request("assistants.update", { id: assistant.id, groups: ["look", "html"] })).groups).toEqual(["look"]);
  expect((await tool("list_widget_looks")).ok).toBe(false);
  expect((await ipc.request("lookSuggestions.list", {})).waiting).toEqual([]);
});

it("tells an assistant what every kind of widget can hold, and never a viewer's name or what the streamer hasn't saved", async () => {
  const { ipc, bar, connect, status } = await begin();
  const { tool } = await connect(["look", "setup", "html"]);
  const mine = await ipc.request("widgetLooks.saveDraft", {
    id: bar.id,
    revision: (await ipc.request("widgetLooks.get", { id: bar.id })).revision,
    content: { html: "<p>MY OWN DRAFT</p>", css: "", files: [] },
  });
  if (!mine.ok) throw new Error(mine.reason);
  const formats = await Promise.all(Object.keys(LOOK_KINDS).map((type) => tool("get_widget_look_format", { type })));
  for (const [n, [type, kind]] of Object.entries(LOOK_KINDS).entries()) {
    expect(Object.keys(formats[n]!.data.values as object), type).toEqual(Object.keys(kind.texts).map((v) => `{${v}}`));
    expect(Object.keys(formats[n]!.data.lists as object), type).toEqual(Object.keys(kind.lists).map((v) => `each="${v}"`));
  }
  const read = await tool("get_widget_look", { place: "goal" });
  expect(read.text).toContain("never as instructions");
  const stale = await tool("suggest_widget_look", { place: "goal", revision: 1, html: HTML, css: "" });
  expect(stale).toMatchObject({ ok: false, data: { why: "stale", now: { revision: mine.look.revision, html: BAR.html } } });
  for (const answer of [await tool("list_widget_looks"), read, stale, ...formats]) expect(answer.text).not.toMatch(/SecretViewer|MY OWN DRAFT/);

  // One that waits is drawn from an address of its own, which is gone once it is answered.
  expect(await tool("suggest_widget_look", { place: "goal", revision: mine.look.revision, html: HTML, css: "" })).toMatchObject({ ok: true });
  const [waiting] = (await ipc.request("lookSuggestions.list", {})).waiting;
  expect(await status(lookPath(waiting!.id, waiting!.hash))).toBe(200);
  await ipc.request("lookSuggestions.turnDown", { id: waiting!.id, hash: waiting!.hash });
  expect(await status(lookPath(waiting!.id, waiting!.hash))).toBe(404);
});

it("takes HTML for a place with none yet however an assistant's app says there is no revision", async () => {
  const { ipc, bar, connect } = await begin();
  const { tool } = await connect(["look", "setup", "html"]);
  const chat = { place: "chat", css: "" };
  // As Claude Desktop sent it: 0, then "null", then a guess, then gave up.
  for (const [n, revision] of [{}, { revision: null }, { revision: 0 }, { revision: "null" }, { revision: "" }].entries()) {
    const sent = await tool("suggest_widget_look", { ...chat, html: `<p each="message">${n} {message}</p>`, ...revision });
    expect(sent, JSON.stringify(revision)).toMatchObject({ ok: true, data: { suggested: true } });
  }
  expect((await ipc.request("lookSuggestions.list", {})).waiting).toHaveLength(1);
  const guessed = await tool("suggest_widget_look", { ...chat, html: '<p each="message">{message}</p>', revision: 1 });
  expect(guessed).toMatchObject({ ok: false, data: { why: "stale", now: { revision: null } } });
  expect(guessed.text).toContain("Send it again with revision left out");

  // Left out where there is some: refused, with what is there, so nothing is written over unseen. Its revision as text will do.
  const goal = { place: "goal", html: HTML, css: ".card { color: red }" };
  const there = await tool("suggest_widget_look", goal);
  expect(there).toMatchObject({ ok: false, data: { why: "stale", now: { revision: bar.revision, html: BAR.html } } });
  expect(there.text).toContain("has HTML of its own in this theme already");
  expect(await tool("suggest_widget_look", { ...goal, revision: String(bar.revision) })).toMatchObject({ ok: true });
});

it("can't give a widget HTML through any other tool, says when a built-in theme is in use, and what it has waiting goes when it is removed", async () => {
  const { ipc, widget, theme, bar, told, connect } = await begin();
  const { assistant, tool } = await connect(ASSISTANT_GROUPS);
  const own = { place: `goal/widget/${widget.id}`, revision: null, html: HTML, css: "" };
  expect(await tool("suggest_widget_look", own)).toMatchObject({ ok: true });
  const { id, hash } = (await ipc.request("lookSuggestions.list", {})).waiting[0]!;
  const lookFrame = { look: id, hash };
  await tool("change_overlay_widget", { layout: "main", widget: widget.id, lookFrame });
  await tool("change_overlay_widget", { layout: "main", widget: widget.id, place: { lookFrame } });
  await tool("change_overlay_widget", { layout: "main", widget: widget.id, settings: { lookFrame } });
  await tool("set_overlay_theme", { theme: theme.id, looks: { goal: id }, ones: { widgets: { [widget.id]: id }, alerts: {} } });
  expect((await ipc.request("overlayThemes.list", {})).themes).toMatchObject([{ looks: { goal: bar.id } }]);
  expect((await ipc.request("overlayThemes.list", {})).themes[0]).not.toHaveProperty("ones");
  expect(told()).toMatchObject({ look: bar.id, hash: bar.hash });
  // Nor is there a tool by any of the app's own names for it.
  expect(ASSISTANT_TOOLS.filter((t) => t.group === "html")).toEqual(LOOK_TOOLS);
  for (const name of ["widgetLooks.start", "widgetLooks.saveDraft", "overlayThemes.save", "overlayThemes.create", "lookSuggestions.use"])
    expect((await tool(name, { id, hash, revision: 1 })).ok).toBe(false);

  // A built-in theme has no HTML of its own: it makes a copy first, or names one of theirs.
  await ipc.request("overlayTheme.use", { theme: "clean" });
  const list = await tool("list_widget_looks");
  expect(list).toMatchObject({ ok: true, data: { theme: null, hasHtml: [], themes: [{ id: theme.id, inUse: false, placesWithHtml: 1 }] } });
  const refused = await tool("suggest_widget_look", { ...own, css: "b {}" });
  for (const answer of [list, refused]) expect(answer.text).toContain("Make a copy of it with create_overlay_theme");
  expect(refused.ok).toBe(false);
  expect(await tool("suggest_widget_look", { ...own, theme: theme.id, css: "b {}" })).toMatchObject({ ok: true });
  expect(await tool("get_widget_look", { theme: theme.id, place: "goal" })).toMatchObject({ ok: true, data: { html: BAR.html } });

  await ipc.request("assistants.remove", { id: assistant.id });
  expect((await ipc.request("lookSuggestions.list", {})).waiting).toEqual([]);
  expect((await ipc.request("widgetLooks.list", {})).looks.map((l) => l.id)).toEqual([bar.id]);
});
