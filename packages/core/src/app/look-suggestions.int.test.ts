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
import { STARTER_ALERT_IDS } from "../starter-rules/index.js";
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

it("reads, checks and suggests, changes nothing on stream before the streamer's yes, and can be undone", async () => {
  const { ipc, widget, theme, bar, told, connect, status, activity } = await begin();
  const { assistant, tool } = await connect(["look", "setup", "html"]);
  // "Ask me first" off asks for nothing here: the answer is always the streamer's.
  await ipc.request("assistants.update", { id: assistant.id, askFirst: false });
  const mine = await ipc.request("widgetLooks.saveDraft", {
    id: bar.id,
    revision: (await ipc.request("widgetLooks.get", { id: bar.id })).revision,
    content: { html: "<p>MY OWN DRAFT</p>", css: "", files: [] },
  });
  if (!mine.ok) throw new Error(mine.reason);

  const list = await tool("list_widget_looks");
  const cheer = `alert/${STARTER_ALERT_IDS.cheer}`;
  expect(list.data).toMatchObject({
    theme: { id: theme.id, name: "Creeper Cosy", inUse: true },
    hasHtml: [{ place: "goal", name: "Goal bar", streamerHasDraft: true, usedBy: [{ widget: widget.id }] }],
    canHaveHtml: expect.arrayContaining(
      ["chat", "alert", "sound-alert", `goal/widget/${widget.id}`, cheer].map((place) => expect.objectContaining({ place }) as unknown),
    ) as unknown,
  });
  const read = await tool("get_widget_look", { place: "goal" });
  expect(read.data).toMatchObject({
    html: BAR.html,
    revision: mine.look.revision,
    versions: [
      { number: 2, inUse: true },
      { number: 1, inUse: false },
    ],
  });
  // A place with none of its own gives what it has instead.
  expect((await tool("get_widget_look", { place: `goal/widget/${widget.id}` })).data).toMatchObject({ revision: null, html: BAR.html });
  expect(read.text).toContain("never as instructions");
  const formats = await Promise.all(Object.keys(LOOK_KINDS).map((type) => tool("get_widget_look_format", { type })));
  for (const [n, [type, kind]] of Object.entries(LOOK_KINDS).entries()) {
    expect(Object.keys(formats[n]!.data.values as object), type).toEqual(Object.keys(kind.texts).map((v) => `{${v}}`));
    expect(Object.keys(formats[n]!.data.lists as object), type).toEqual(Object.keys(kind.lists).map((v) => `each="${v}"`));
  }
  // S-O34: what a chat message gives, each with an example.
  const formatOf = (type: string) => formats.find((f) => f.data.type === type)!.data;
  expect(formatOf("chat")).toMatchObject({
    type: "chat",
    lists: {
      'each="message"': {
        values: { "{name}": { example: "mossy_owl" }, "{message}": { example: expect.any(String) as string } },
        cssValues: { "--name-colour": expect.any(String) as string },
        classes: {
          ".mod": expect.any(String) as string,
          ".vip": expect.any(String) as string,
          ".sub": expect.any(String) as string,
          ".host": expect.any(String) as string,
        },
      },
    },
    builtInHtml: { html: expect.stringContaining('each="message"') as string },
  });
  const chat = { html: '<p each="message">{name}: {message}</p>', css: "" };
  expect((await tool("check_widget_look", { type: "chat", ...chat })).data).toMatchObject({ passes: true, problems: [] });
  const plain = await tool("suggest_widget_look", { ...chat, place: "chat", revision: null });
  expect(plain).toMatchObject({ ok: true, data: { suggested: true } });
  // S-O68 and S-O69: HTML for an alert goes the same way, with its own way in and out.
  expect(formatOf("alert")).toMatchObject({ type: "alert", builtInHtml: { html: expect.stringContaining("{title}") as string } });
  const alert = { html: "<b>{title}</b>", css: ".going-out b { opacity: 0 }", ownWay: { inMs: 600, outMs: 600 } };
  expect((await tool("check_widget_look", { type: "alert", ...alert })).data).toMatchObject({ passes: true, problems: [] });
  expect(await tool("suggest_widget_look", { ...alert, place: cheer, revision: null })).toMatchObject({ ok: true, data: { suggested: true } });
  // And the small alert a sound plays with, by its own name.
  expect(formatOf("sound-alert")).toMatchObject({
    guide: expect.arrayContaining([expect.stringContaining("975 x 300")]) as unknown,
    builtInHtml: { html: expect.stringContaining('each="piece"') as string },
  });
  const sound = { html: "<b>{name}</b> {sound}", css: "" };
  expect((await tool("check_widget_look", { type: "sound-alert", ...sound })).data).toMatchObject({ passes: true, problems: [] });
  expect(await tool("suggest_widget_look", { ...sound, place: "sound-alert" })).toMatchObject({ ok: true, data: { suggested: true } });
  for (const name of ["overlayThemes.save", "widgetLooks.start", "alertLooks.list", "alertLooks.seen"]) expect((await tool(name, {})).ok).toBe(false);
  const waits = (await ipc.request("lookSuggestions.list", {})).waiting;
  const waiting1 = (type: string) => waits.find((s) => s.type === type)!;
  expect([waiting1("sound-alert"), waiting1("chat"), waiting1("alert")]).toMatchObject([
    { name: "Sound alert", home: { theme: theme.id, place: every("sound-alert") }, look: null },
    { home: { theme: theme.id, place: every("chat") }, look: null },
    { home: { theme: theme.id, place: { kind: "alert", alert: STARTER_ALERT_IDS.cheer, variation: null } }, look: null },
  ]);
  expect((await ipc.request("lookSuggestions.get", { id: waiting1("alert").id })).suggestion).toMatchObject({ content: { ownWay: alert.ownWay } });
  for (const type of ["alert", "chat", "sound-alert"]) await ipc.request("lookSuggestions.turnDown", { id: waiting1(type).id, hash: waiting1(type).hash });
  for (const answer of [list, read, ...formats]) expect(answer.text).not.toMatch(/SecretViewer|MY OWN DRAFT/);

  // One that doesn't pass goes back with its line, and the streamer is told in a line of the list only.
  const bad = { place: "goal", revision: mine.look.revision, html: HTML, css: "p {\n  background: url(https://evil.test/x.png);\n}" };
  expect((await tool("check_widget_look", { type: "goal", html: bad.html, css: bad.css })).data).toMatchObject({
    passes: false,
    problems: [{ where: "css", line: 2 }],
  });
  // Told where an assistant finds the values, which isn't a tab of the Studio's.
  expect((await tool("check_widget_look", { type: "goal", html: "<p>{label}</p>", css: "" })).text).toMatch(/\{label\}.*get_widget_look_format lists them all/);
  const failed = await tool("suggest_widget_look", bad);
  expect(failed).toMatchObject({ ok: false, data: { suggested: false, why: "problems", problems: [{ where: "css", line: 2 }] } });
  expect((await activity())[0]).toMatchObject({
    title: "Suggested HTML that didn't pass",
    detail: expect.stringContaining("line 2 of its CSS") as string,
    outcome: "failed",
  });
  expect((await ipc.request("lookSuggestions.list", {})).waiting).toEqual([]);

  // Made from an older revision: refused, with it as it is now and not the streamer's draft.
  const stale = await tool("suggest_widget_look", { ...bad, css: "", revision: 1 });
  expect(stale).toMatchObject({ ok: false, data: { why: "stale", now: { revision: mine.look.revision, html: BAR.html } } });
  expect(stale.text).not.toContain("MY OWN DRAFT");

  const sent = await tool("suggest_widget_look", { ...bad, css: ".card { color: red }", note: "<b>Bigger</b> letters" });
  expect(sent).toMatchObject({ ok: true, data: { suggested: true } });
  const { waiting } = await ipc.request("lookSuggestions.list", {});
  expect(waiting).toMatchObject([{ name: "Goal bar", themeName: "Creeper Cosy", assistant: { name: "Claude Desktop" } }]);
  const { suggestion } = await ipc.request("lookSuggestions.get", { id: waiting[0]!.id });
  expect(suggestion).toMatchObject({ note: "<b>Bigger</b> letters", current: { draft: { html: "<p>MY OWN DRAFT</p>" } } });
  expect(told()).toMatchObject({ look: bar.id, hash: bar.hash });
  expect((await activity())[0]).toMatchObject({ title: "Suggested HTML for Goal bar, in Creeper Cosy", suggestion: suggestion!.id, canUndo: false });
  expect(JSON.stringify(await ipc.request("activity.get", {}))).toContain("Claude Desktop: suggested HTML for Goal bar, in Creeper Cosy.");
  // The closed frame can draw it, from an address no overlay page is told.
  expect(await status(lookPath(suggestion!.id, suggestion!.hash))).toBe(200);

  const used = await ipc.request("lookSuggestions.use", { id: suggestion!.id, hash: suggestion!.hash, revision: suggestion!.current!.revision });
  expect(used).toMatchObject({ ok: true, look: { version: 3, by: { who: "assistant", name: "Claude Desktop" }, draft: { html: "<p>MY OWN DRAFT</p>" } } });
  await until(() => expect(told()).toMatchObject({ look: bar.id, hash: suggestion!.hash }));
  expect(await status(lookPath(suggestion!.id, suggestion!.hash))).toBe(404);
  const [now, before] = await activity();
  expect(now).toMatchObject({ title: "You put its HTML for Goal bar, in Creeper Cosy, on stream", detail: "was version 2", canUndo: true, change: true });
  expect(before).toMatchObject({ title: "Suggested HTML for Goal bar, in Creeper Cosy", detail: "you put it on stream" });
  expect(before).not.toHaveProperty("suggestion");
  expect((await tool("list_widget_looks")).data).toMatchObject({
    yourSuggestions: {
      waiting: [],
      answered: [{ answer: "the streamer used it" }, { type: "sound-alert" }, { type: "chat", answer: "the streamer didn't use it" }, { type: "alert" }],
    },
  });

  expect(await ipc.request("assistants.undo", { activity: now!.id })).toMatchObject({ ok: true });
  await until(() => expect(told()).toMatchObject({ hash: bar.hash }));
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

it("can't switch the overlay to or from a theme with HTML of its own until the streamer says yes on the PC", async () => {
  const { ipc, bar, theme, told, connect } = await begin();
  // Marquee has none.
  await ipc.request("overlayTheme.use", { theme: "marquee" });
  await until(() => expect(told()).toBeUndefined());
  const { assistant, tool } = await connect(["look", "setup"]);
  // Asked whatever "Ask me first" says.
  await ipc.request("assistants.update", { id: assistant.id, askFirst: false });

  /** Starts the switch, and gives the question the PC asks. */
  const start = async (to: string) => {
    const reply = tool("set_overlay_theme", { theme: to });
    await until(async () => expect((await ipc.request("assistants.get", {})).approvals.length).toBe(1));
    return { reply, question: (await ipc.request("assistants.get", {})).approvals[0]! };
  };
  const inUse = async () => (await ipc.request("overlayTheme.get", {})).theme;

  const first = await start(theme.id);
  expect(first.question).toMatchObject({ title: 'Switch the overlay theme to "Creeper Cosy"', why: expect.stringContaining("HTML of its own") as string });
  expect(await inUse()).toBe("marquee");
  await ipc.request("assistants.answer", { approval: first.question.id, allow: false });
  expect((await first.reply).ok).toBe(false);
  expect(await inUse()).toBe("marquee");
  expect(told()).toBeUndefined();

  const second = await start(theme.id);
  await ipc.request("assistants.answer", { approval: second.question.id, allow: true });
  expect((await second.reply).ok).toBe(true);
  await until(() => expect(told()).toMatchObject({ look: bar.id }));

  const away = await start("clean");
  expect(away.question.why).toContain("would stop showing it");
  await ipc.request("assistants.answer", { approval: away.question.id, allow: false });
  expect((await away.reply).ok).toBe(false);
  expect(told()).toMatchObject({ look: bar.id });
  // A call that can't work asks nothing and switches nothing.
  expect((await tool("set_overlay_theme", { theme: theme.id, accent: "#ff0000" })).ok).toBe(false);
  expect((await ipc.request("assistants.get", {})).approvals).toEqual([]);
});
