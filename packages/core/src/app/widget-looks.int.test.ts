/**
 * A widget's own HTML through the real Core (decisions 72 and 76), as a window and an overlay page see it: a page is told
 * nothing of it until a widget has some, then only which; its frame's own address holds it, under its own policy; and one
 * that OBS finds too slow is taken off and says so in Diagnostics.
 */
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, lookPath, PROTOCOL_VERSION, type LookContent, type PlayerState } from "@showsteward/protocol";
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

it("serves a widget's HTML apart from the state, in a frame of its own that may reach nothing", async () => {
  const { client, port, told, sent } = await begin();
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
});
