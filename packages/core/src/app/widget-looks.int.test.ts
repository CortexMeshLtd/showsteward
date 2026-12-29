/**
 * A widget's own HTML through the real Core (decisions 72 and 76), as a window and an overlay page see it: a page is told
 * nothing of it until a widget has some, then only which; its frame's own address holds it, under its own policy; and one
 * that OBS finds too slow is taken off and says so in Diagnostics.
 */
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, lookPath, PROTOCOL_VERSION, type LookContent, type LookPlace, type LookPreviewState, type PlayerState } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createIpcClient } from "../ipc/index.js";
import { patient, until } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { every, saveHtml, wearOwnTheme } from "./testing/save-html.js";
import { createCore } from "./core.js";

const BAR: LookContent = { html: '<div class="card">{name}</div>', css: "", files: [] };

let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-looks-"));
});
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

/** A Core with a goal on its overlay, and an OBS page that listens. */
async function begin() {
  const core = createCore({ dataRoot: dir, app: { version: "1.5.0-test" }, secrets: createMemorySecretStore(), twitchClientId: null, overlayPort: 0 });
  expect(await core.start()).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(
    () => core.stop(),
    () => client.close(),
  );
  const { port } = core.overlayAddress()!;

  const { widget } = await client.request("overlayLayout.add", { layout: "main", widget: { type: "goal", props: { label: "New microphone", target: 100 } } });
  const page = new WebSocket(`ws://127.0.0.1:${port}/feed`, {
    headers: { origin: `http://127.0.0.1:${port}`, "user-agent": "Mozilla/5.0 Chrome/127.0.0.0 OBS/32.0.1 Safari/537.36" },
  });
  cleanup.push(() => page.terminate());
  let state: PlayerState | null = null;
  page.on("message", (data: Buffer) => {
    const message = JSON.parse(data.toString()) as { kind: string; state?: PlayerState };
    if (message.kind === "state" && message.state) state = message.state;
  });
  await new Promise((resolve) => page.once("open", resolve));
  page.send(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: "overlay" }));
  const told = () => state?.layout.widgets.find((w) => w.id === widget.id);
  await until(() => expect(told()).toBeDefined());
  return { client, port, page, widget, told, sent: () => JSON.stringify(state) };
}

it("draws a widget with the HTML of the theme in use, from the theme editor's Save to the page", async () => {
  const { client, widget, told } = await begin();
  const theme = await wearOwnTheme(client, "Photocopy Punk", false);
  const bar = await saveHtml(client, theme.id, every("goal"), BAR);
  expect(bar).toMatchObject({ home: { theme: theme.id, place: every("goal") }, named: true, usedBy: [] });
  expect(told()?.lookFrame).toBeUndefined();
  await client.request("overlayTheme.use", { theme: theme.id });
  await until(() => expect(told()?.lookFrame).toMatchObject({ look: bar.id, hash: bar.hash }));
  // This one bar its own.
  const place: LookPlace = { kind: "widget", type: "goal", widget: widget.id };
  const own = await saveHtml(client, theme.id, place, { ...BAR, css: ".card { color: red }" });
  await until(() => expect(told()?.lookFrame).toMatchObject({ look: own.id, hash: own.hash }));

  // A Save that can't be made is an answer, with the widget's name, and changes nothing.
  const { id, name, parts, picture, font } = theme;
  const typed = await client.request("widgetLooks.saveDraft", { id: own.id, revision: own.revision, content: { ...BAR, html: "<script>1</script>" } });
  if (!typed.ok) throw new Error(typed.reason);
  const change = { place, look: own.id, revision: typed.look.revision, hash: typed.look.check.hash };
  expect(await client.request("overlayThemes.save", { id, name, parts, picture, font, html: [change] })).toMatchObject({
    ok: false,
    why: "problems",
    place,
    reason: expect.stringContaining("the HTML for Goal: New microphone") as string,
  });
  await client.request("overlayThemes.discard", { id });
  expect(await client.request("widgetLooks.get", { id: own.id })).toMatchObject({ draft: null, hash: own.hash });

  // "Make a copy" has the same HTML and shares none of it.
  const copy = await client.request("overlayThemes.create", { name: "Another", from: { kind: "own", id } });
  expect([copy.looks?.goal, copy.ones?.widgets[widget.id]].every((look) => look !== undefined && look !== bar.id && look !== own.id)).toBe(true);
  expect((await client.request("widgetLooks.list", {})).looks).toHaveLength(4);
  await client.request("overlayTheme.use", { theme: "clean" });
  await until(() => expect(told()?.lookFrame).toBeUndefined());
  await client.request("overlayTheme.use", { theme: copy.id });
  await until(() => expect(told()?.lookFrame).toMatchObject({ look: copy.ones!.widgets[widget.id], hash: own.hash }));
  // Deleted, it takes its own with it; the first theme is as it was.
  await client.request("overlayThemes.remove", { id: copy.id, switchTo: id });
  await until(() => expect(told()?.lookFrame).toMatchObject({ look: own.id }));
  expect((await client.request("widgetLooks.list", {})).looks.map((l) => l.id).sort()).toEqual([bar.id, own.id].sort());
  // "Same as the others".
  await saveHtml(client, id, place, null);
  await until(() => expect(told()?.lookFrame).toMatchObject({ look: bar.id }));
});

it("draws the HTML in a file being imported, before anything is added, with a widget made up for it", async () => {
  const { client, port } = await begin();
  const theme = await wearOwnTheme(client, "Tally", false);
  const { id } = await saveHtml(client, theme.id, every("counter"), { ...BAR, html: "<p>{name}: {amount}</p>" });
  const file = join(dir, "tally.showsteward-look");
  expect(await client.request("widgetLooks.export", { id, path: file, replace: false })).toMatchObject({ saved: true });
  const seen = await client.request("widgetLooks.inspectFile", { path: file });
  if (!seen.ok) throw new Error(seen.reason);
  const { look, hash } = seen.look.frame!;
  const states: LookPreviewState[] = [];
  client.subscribe("widgetLooks.preview", (state) => states.push(state));
  await client.request("widgetLooks.showPreview", {
    canvas: { width: 360, height: 560 },
    items: [
      { key: "a", type: "counter", x: 0, y: 0, look: { id: look, hash } },
      { key: "b", type: "counter", x: 0, y: 280, look: { id: look, hash: "0".repeat(64) } },
    ],
  });
  await until(() =>
    expect(states.at(-1)?.items.map((i) => [i.sample, i.drawn?.state, i.drawn?.why])).toEqual([
      [true, "loading", undefined],
      [true, "undrawn", "gone"],
    ]),
  );
  const status = await new Promise((resolve) => http.get({ host: "127.0.0.1", port, path: lookPath(look, hash) }, (res) => resolve(res.resume().statusCode)));
  expect(status).toBe(200);
  expect((await client.request("widgetLooks.list", {})).looks).toHaveLength(1);
});

it("gives a widget its HTML, serves it apart from the state, and takes it off when it slows OBS", async () => {
  const { client, port, page, widget, told, sent } = await begin();
  expect(Object.keys(told()!).filter((key) => /look/i.test(key))).toEqual([]);

  const theme = await wearOwnTheme(client);
  const { id, hash } = await saveHtml(client, theme.id, every("goal"), BAR);
  await until(() => expect(told()?.lookFrame).toMatchObject({ look: id, hash, turn: 0 }));
  expect(sent()).not.toContain("<div");

  const get = (path: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; csp: string; body: string }>((resolve, reject) => {
      const req = http.get({ host: "127.0.0.1", port, path, headers }, (res) => {
        let body = "";
        res.on("data", (chunk: Buffer) => (body += chunk.toString()));
        res.on("end", () => resolve({ status: res.statusCode!, csp: String(res.headers["content-security-policy"]), body }));
      });
      req.on("error", reject);
    });
  const frame = await get(lookPath(id, hash));
  expect(frame.status).toBe(200);
  expect(frame.csp).toContain("default-src 'none'; script-src http://127.0.0.1:");
  expect(frame.csp).toContain("sandbox allow-scripts");
  expect(frame.csp).not.toMatch(/script-src[^;]*('self'|unsafe)/);
  expect(frame.body).toContain("\\u003cdiv class=");
  // Another version, another look, and a page with no origin asking for anything but a font.
  expect((await get(lookPath(id, "0".repeat(64)))).status).toBe(404);
  expect((await get(lookPath("look-000000000000", hash))).status).toBe(404);
  expect((await get(lookPath(id, hash), { origin: "null" })).status).toBe(404);
  expect((await get("/overlay/", { origin: "null" })).status).toBe(404);

  const report = { widget: widget.id, look: id, hash, turn: 0, state: "slow", fps: 14, smooth: 60, counts: [14, 14, 14, 14] };
  page.send(JSON.stringify({ kind: "status", fps: 0, visible: true, errors: [], looks: [report] }));
  await until(() => expect(told()?.lookFrame).toBeUndefined());
  const health = await client.request("diagnostics.getHealth", {});
  expect(JSON.stringify(health)).toContain("The HTML for the goal bar in Creeper Cosy was slowing your stream, so the built-in one is showing.");
  expect((await client.request("widgetLooks.get", { id })).fault).toMatchObject({ kind: "slow", fps: 14 });
  await client.request("widgetLooks.tryAgain", { id });
  await until(() => expect(told()?.lookFrame).toMatchObject({ hash, turn: 1 }));
});
