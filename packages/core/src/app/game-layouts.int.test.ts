/**
 * Layout groups and game layouts (decision 77) through the real Core: arranged by an assistant over the real MCP server with
 * nothing changing on stream, and a profile's file with them brought in on another computer.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, MIXER_DEFAULTS, type ASSISTANT_GROUPS, type MixerSettings } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { patient, until } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createCore } from "./core.js";
import { every, saveHtml, wearOwnTheme } from "./testing/save-html.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-game-layouts-"));
});
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

/** A computer with ShowSteward on it. */
async function computer(name: string) {
  const root = join(dir, name);
  await mkdir(root, { recursive: true });
  const core = createCore({
    dataRoot: root,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: null,
    overlayPort: 0,
    assistants: { port: 0, claudeDesktopConfig: null, appConfigs: { vscode: null, devin: null } },
    // What a restore starts again: nothing here, as the test does it.
    windowCommand: { command: process.execPath, args: ["-e", "", "--"] },
  });
  expect(await core.start()).toBe("started");
  const ipc = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  let running = true;
  const stop = async () => {
    if (!running) return;
    running = false;
    ipc.close();
    await core.stop();
  };
  cleanup.push(stop);
  const mixerFile = join(root, "settings", "mixer.json");
  const connect = async (groups: readonly (typeof ASSISTANT_GROUPS)[number][]) => {
    const { listening } = await ipc.request("assistants.setEnabled", { enabled: true });
    const { assistant, key } = await ipc.request("assistants.add", { name: "Claude Desktop", kind: "claude-desktop", groups: [...groups] });
    // Asked only where it always asks.
    await ipc.request("assistants.update", { id: assistant.id, askFirst: false });
    const tool = async (name: string, args: Record<string, unknown> = {}) => {
      const reply = await fetch(listening!.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      });
      const { result } = (await reply.json()) as { result?: { content: { text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean } };
      return { ok: result !== undefined && !result.isError, text: result?.content.map((c) => c.text).join("\n") ?? "", data: result?.structuredContent ?? {} };
    };
    return { assistant, tool };
  };
  /** What viewers see: the layouts and widgets of the group in use, and the theme. */
  const onStream = async () => {
    const [{ widgets }, { theme }, { group, layouts }] = [
      await ipc.request("overlayWidgets.list", { layout: "main" }),
      await ipc.request("overlayTheme.get", {}),
      await ipc.request("overlayLayouts.get", {}),
    ];
    return { widgets, theme, group, layouts };
  };
  const mixer = async () => (JSON.parse(await readFile(mixerFile, "utf8")) as { data: MixerSettings }).data;
  return { ipc, stop, mixerFile, mixer, connect, onStream, games: () => ipc.request("gameLayouts.get", {}) };
}

it("lets an assistant set a game up with nothing changing on stream, pick it only with Control and a yes to its HTML, and undoes each", async () => {
  const { ipc, connect, onStream, games } = await computer("one");
  const theme = await wearOwnTheme(ipc, "Creeper Cosy", false);
  await saveHtml(ipc, theme.id, every("goal"), { html: "<u>{name}</u>", css: "", files: [] });
  const [start, before] = [await games(), await onStream()];
  const { assistant, tool } = await connect(["look", "setup"]);

  const group = await tool("create_layout_group", { name: "Minecraft", copyOf: "default" });
  expect(group).toMatchObject({ ok: true, data: { name: "Minecraft", inUse: false, layouts: [{ name: "Main" }] } });
  const layout = await tool("create_overlay_layout", { name: "Talk", start: "empty", group: "minecraft" });
  expect(layout.ok, layout.text).toBe(true);
  // By its name alone: the group in use has none called that.
  const widget = await tool("add_overlay_widget", { layout: "Talk", type: "text-label", settings: { text: "Mining" } });
  expect(widget.ok, widget.text).toBe(true);
  const game = await tool("add_game_layout", { name: "Minecraft", group: "Minecraft", theme: theme.id });
  expect(game).toMatchObject({ ok: true, data: { name: "Minecraft", groupName: "Minecraft", theme: theme.id, picked: false } });
  expect((await tool("list_overlay_layouts")).data).toMatchObject({
    groups: [
      { id: "default", inUse: true },
      { name: "Minecraft", layouts: [{ name: "Main" }, { name: "Talk" }] },
    ],
  });
  expect(await onStream()).toEqual(before);

  // Picking it is the stream's: refused without Control, and its theme's HTML needs a yes on the PC.
  expect(await tool("use_game_layout", { game: "Minecraft" })).toMatchObject({ ok: false, text: expect.stringContaining("permission") as string });
  await ipc.request("assistants.update", { id: assistant.id, groups: ["look", "setup", "control"] });
  // Nor by the decks' action for it, which asks nothing. Why not is longer than a line of the list holds, which is cut and still read.
  expect((await tool("run_action", { action: "overlay.game", target: game.data.id })).ok).toBe(false);
  const ask = async (allow: boolean) => {
    const reply = tool("use_game_layout", { game: "Minecraft" });
    await until(async () => expect((await ipc.request("assistants.get", {})).approvals.length).toBe(1));
    const question = (await ipc.request("assistants.get", {})).approvals[0]!;
    expect(question).toMatchObject({ title: 'Put the game layout "Minecraft" on stream', why: expect.stringContaining("HTML of its own") as string });
    await ipc.request("assistants.answer", { approval: question.id, allow });
    return (await reply).ok;
  };
  expect(await ask(false)).toBe(false);
  expect(await onStream()).toEqual(before);
  expect(await ask(true)).toBe(true);
  expect(await games()).toMatchObject({ game: game.data.id, group: group.data.id });
  expect((await ipc.request("overlayTheme.get", {})).theme).toBe(theme.id);

  // Undone one by one, the last first, each from its own line of the list.
  for (const name of ["use_game_layout", "add_game_layout", "add_overlay_widget", "create_overlay_layout", "create_layout_group"]) {
    const entry = (await ipc.request("assistants.get", {})).activity.find((a) => a.tool === name && a.outcome === "done")!;
    expect(await ipc.request("assistants.undo", { activity: entry.id }), name).toMatchObject({ ok: true });
  }
  expect(await games()).toEqual(start);
  expect(await onStream()).toEqual(before);
}, 40_000);

it("brings a profile's groups and games in on another computer, with the files only a group not in use has, ready to pick", async () => {
  const one = await computer("one");
  const { ipc } = one;
  const at = join(dir, "logo.png");
  await writeFile(at, PNG);
  const picture = await ipc.request("assets.import", { path: at });
  if (!picture.added) throw new Error(picture.reason);
  const animation = await ipc.request("animations.save", {
    document: {
      format: "showsteward-animation",
      version: 1,
      id: "party-mine",
      name: "Party",
      stage: { width: 1920, height: 1080 },
      durationMs: 4000,
      layers: [{ type: "text", id: "name", name: "Name", width: 400, height: 80, text: "{user}" }],
    },
  });
  const theme = await wearOwnTheme(ipc, "Creeper Cosy", false);
  const html = await saveHtml(ipc, theme.id, every("goal"), { html: "<u>{name}</u>", css: "", files: [] });
  const { id: minecraft, state } = await ipc.request("layoutGroups.create", { name: "Minecraft", copyOf: null });
  await ipc.request("layoutGroups.create", { name: "Racing" });
  const { id: layout } = state.groups.find((g) => g.id === minecraft)!.layouts[0]!;
  const { widget } = await ipc.request("overlayLayout.add", { layout, widget: { type: "image", props: { asset: picture.asset.id } } });
  await ipc.request("gameLayouts.add", { name: "Minecraft", group: minecraft, theme: theme.id });
  const made = await one.games();
  // Only a group that isn't in use has the picture: it counts as used, so it is never offered as spare.
  expect((await ipc.request("assets.usage", { id: picture.asset.id })).usedBy.length).toBeGreaterThan(0);

  const plan = await ipc.request("settings.exportPlan", { parts: ["overlays"], files: true });
  expect(plan).toMatchObject({ animations: 1, files: 1 });
  expect(plan.parts.find((p) => p.part === "overlays")!.summary).toEqual(expect.arrayContaining(["3 overlay layouts", "2 layout groups", "1 game"]));
  const { path } = await ipc.request("settings.exportProfile", { path: join(dir, "Mine"), parts: ["overlays"], files: true });

  const two = await computer("two");
  const done = await two.ipc.request("settings.importProfile", { path, viewers: false });
  expect(done).toMatchObject({ animations: 1, files: 1, filesRefused: [], profile: { name: "Mine" } });
  // It is said of the profile before it is switched to, and nothing here has changed yet.
  const { profiles } = await two.ipc.request("profiles.get", {});
  expect(profiles.find((p) => p.id === done.profile!.id)!.summary).toEqual(expect.arrayContaining(["2 layout groups", "1 game"]));
  expect((await two.games()).groups).toHaveLength(1);
  expect(await two.ipc.request("profiles.use", { id: done.profile!.id, allow: [] })).toMatchObject({ outcome: "done" });

  expect(await two.games()).toEqual(made);
  const [game] = made.games;
  expect((await two.ipc.request("gameLayouts.use", { id: game!.id })).state).toMatchObject({ group: minecraft, games: [{ wrong: [] }] });
  expect((await two.ipc.request("overlayTheme.get", {})).theme).toBe(theme.id);
  // Somebody else's picture is saved afresh where there is an FFmpeg, and then has an id of its own: the widget has the one that came.
  const arrived = (await two.ipc.request("assets.list", { origin: "mine" })).assets;
  expect(arrived).toHaveLength(1);
  expect((await two.ipc.request("overlayWidgets.list", { layout })).widgets.find((w) => w.id === widget.id)).toMatchObject({
    props: { asset: arrived[0]!.id },
  });
  expect((await two.ipc.request("widgetLooks.list", {})).looks.map((l) => l.id)).toEqual([html.id]);
  expect(await two.ipc.request("animations.get", { id: animation.id })).toMatchObject({ id: animation.id });
}, 40_000);

it("takes the mixer with each game's own mix in a profile's file and in a backup, to another computer and back from one", async () => {
  const first = await computer("one");
  const { theme } = await first.ipc.request("overlayTheme.get", {});
  const { id } = await first.ipc.request("gameLayouts.add", { name: "Minecraft", group: null, theme });
  await first.stop();
  // As the mixer leaves it: it needs OBS to be switched on, which this Core hasn't got (../mixer/mixer.int.test.ts does).
  const mix = (volume: number, silentIn: string[]) => ({
    game: { volume, muted: false, duck: 25, silentIn },
    music: { volume: 12, muted: true, duck: 60, silentIn: [] },
  });
  const mixes = { default: mix(65, []), [id]: mix(22, ["uuid-brb"]) };
  const discord = { ...MIXER_DEFAULTS.channels[1]!, id: "app-1", kind: "app", name: "Voice chat", apps: [{ exe: "discord.exe", name: "Discord" }] };
  const mine = { ...MIXER_DEFAULTS, setUp: true, splitMusic: false, channels: [...MIXER_DEFAULTS.channels, discord], mixes };
  await writeFile(first.mixerFile, JSON.stringify({ schemaVersion: 1, data: mine }));

  const one = await computer("one");
  const { path } = await one.ipc.request("settings.exportProfile", { path: join(dir, "All"), parts: ["rules", "overlays", "viewers", "app"], files: true });
  const folder = join(dir, "backups");
  await mkdir(folder);
  await one.ipc.request("backups.setFolder", { path: folder });
  await one.ipc.request("backups.runNow", {});
  const made = async () => (await one.ipc.request("backups.list", {})).files[0];
  await until(async () => {
    expect(await made()).toBeDefined();
    expect((await one.ipc.request("backups.get", {})).running).toBeNull();
  });
  const backup = (await made())!;
  await one.stop();

  const two = await computer("two");
  const done = await two.ipc.request("settings.importProfile", { path, viewers: false });
  expect(await two.ipc.request("profiles.use", { id: done.profile!.id, allow: [] })).toMatchObject({ outcome: "done" });
  await until(async () => expect(await two.mixer()).toMatchObject({ mixes, splitMusic: false }));
  expect((await two.mixer()).channels.map((c) => c.name)).toEqual(mine.channels.map((c) => c.name));
  expect((await two.games()).games.map((g) => g.id)).toEqual([id]);
  await two.stop();
  // Started again with its games there, none of the mixes is taken for one that isn't needed.
  const twoAgain = await computer("two");
  expect((await twoAgain.mixer()).mixes).toEqual(mixes);

  const three = await computer("three");
  const chosen = await three.ipc.request("backups.inspectPath", { path: join(folder, backup.name) });
  expect(await three.ipc.request("backups.restore", { token: chosen.token, fromSetup: false })).toMatchObject({ state: "restarting" });
  await three.stop();
  const restored = await computer("three");
  expect((await restored.games()).games.map((g) => g.name)).toEqual(["Minecraft"]);
  expect(await restored.mixer()).toMatchObject({ mixes, splitMusic: false, on: false });
}, 60_000);
