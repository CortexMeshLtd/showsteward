/**
 * A game as a file (decision 78) through the real Core, on computers each with its own data folder: out of one with nothing
 * private in it, into another with nothing on stream changed, taken back whole, and nothing left behind by an import that failed
 * or was cut short. What the reader refuses is in ../overlay/game-file.unit.test.ts.
 */
import { mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract, type GameFileInspection, type GameFileList } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { patient } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { STARTER_ALERT_IDS } from "../starter-rules/index.js";
import { openZipFile } from "../zip/index.js";
import { createCore } from "./core.js";
import { every, saveHtml, wearOwnTheme } from "./testing/save-html.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-game-file-"));
});
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const sceneOf = (name: string) => ({ name, uuid: `uuid-${name.toLowerCase().replaceAll(" ", "-")}` });

/** A computer with ShowSteward on it, where OBS had these scenes when it was last seen. */
async function computer(name: string, scenes: readonly string[] = []) {
  const root = join(dir, name);
  const settingsFile = (area: string) => join(root, "settings", `${area}.json`);
  await mkdir(join(root, "settings"), { recursive: true });
  if (scenes.length > 0)
    await writeFile(
      settingsFile("overlay-scenes"),
      JSON.stringify({ schemaVersion: 1, data: { seen: scenes.map((s) => ({ ...sceneOf(s), overlay: false })) } }),
    );
  const secrets = createMemorySecretStore();
  const core = createCore({
    dataRoot: root,
    app: { version: "1.5.0-test" },
    secrets,
    twitchClientId: null,
    overlayPort: 0,
    assistants: { port: 0, claudeDesktopConfig: null, appConfigs: { vscode: null, devin: null } },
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
  const games = () => ipc.request("gameLayouts.get", {});
  const widgetsOf = async (layout: string) => (await ipc.request("overlayWidgets.list", { layout })).widgets;
  /** What viewers see: the layouts and widgets of the group in use, and the theme. */
  const onStream = async () => ({
    widgets: await widgetsOf("main"),
    theme: (await ipc.request("overlayTheme.get", {})).theme,
    layouts: (await ipc.request("overlayLayouts.get", {})).layouts,
  });
  /** Everything an import could add to. */
  const everything = async () => ({
    games: await games(),
    stream: await onStream(),
    themes: (await ipc.request("overlayThemes.list", {})).themes,
    looks: (await ipc.request("widgetLooks.list", {})).looks,
    counters: (await ipc.request("counters.list", {})).counters,
    picks: (await ipc.request("overlayTheme.get", {})).picks,
    animations: (await ipc.request("animations.list", {})).animations.flatMap((a) => (a.builtIn ? [] : [[a.id, a.folder]])),
    files: (await ipc.request("assets.list", { origin: "mine" })).assets.map((a) => a.id),
  });
  return { root, settingsFile, secrets, ipc, stop, games, widgetsOf, onStream, everything };
}
type Computer = Awaited<ReturnType<typeof computer>>;

/** A game with two layouts, everything a file takes and everything it doesn't, exported to a file. */
async function minecraft() {
  const pc = await computer("one", ["Live Scene", "BRB"]);
  const { ipc } = pc;
  await mkdir(join(dir, "planted-folder"));
  const logo = join(dir, "planted-folder", "logo.png");
  await writeFile(logo, PNG);
  const picture = await ipc.request("assets.import", { path: logo });
  if (!picture.added) throw new Error(picture.reason);
  await pc.secrets.set("planted.key", "PlantedKey");
  const counter = await ipc.request("counters.create", { name: "Deaths", value: 41 });
  const theme = await wearOwnTheme(ipc, "Creeper Cosy", false);

  // An animation of theirs in the theme's folder, which its raid alert plays (decision 92).
  const boom = {
    ...{ format: "showsteward-animation", version: 1, id: "boom", name: "Boom", stage: { width: 1920, height: 1080 }, durationMs: 4000 },
    layers: [{ type: "image", id: "pic", name: "Logo", width: 200, height: 200, asset: picture.asset.id }],
  };
  await ipc.request("animations.save", { document: boom, folder: theme.id });
  await ipc.request("themeAlerts.pick", { theme: theme.id, key: STARTER_ALERT_IDS.raid, animation: "boom" });

  const made = await ipc.request("layoutGroups.create", { name: "Mining" });
  const main = made.state.groups.find((g) => g.id === made.id)!.layouts[0]!.id;
  const { id: talk } = await ipc.request("overlayLayouts.create", { group: made.id, name: "Talk", start: { kind: "empty" } });
  await ipc.request("overlayLayouts.setScenes", { layout: main, scenes: [sceneOf("Live Scene")] });
  await ipc.request("overlayLayouts.setScenes", { layout: talk, scenes: [sceneOf("BRB")] });
  const add = async (layout: string, type: "image" | "goal" | "counter" | "countdown" | "chat" | "text-label", props: Record<string, unknown>) =>
    (await ipc.request("overlayLayout.add", { layout, widget: { type, x: 192, y: 108, width: 384, height: 216, props } })).widget;
  await add(main, "image", { asset: picture.asset.id });
  const goal = await add(main, "goal", { label: "Diamonds", target: 5000, counts: "bits", current: 1234.5 });
  await add(main, "counter", { counter: counter.id });
  const countdown = await add(talk, "countdown", {});
  await ipc.request("overlayWidgets.setCountdown", { layout: talk, id: countdown.id, seconds: 3600 });
  await add(talk, "chat", { hiddenNames: ["PlantedViewer"] });
  // A setting this ShowSteward doesn't know, as a file edited by hand has it.
  await add(talk, "text-label", { text: "Mining away", lastDonor: "PlantedDonor" });

  await saveHtml(ipc, theme.id, every("goal"), { html: "<u>{name}</u>", css: "", files: [] });
  await saveHtml(ipc, theme.id, { kind: "widget", type: "goal", widget: goal.id }, { html: "<b>{name}</b>", css: "", files: [] });
  const { id } = await ipc.request("gameLayouts.add", { name: "Minecraft", group: made.id, theme: theme.id });
  const file = join(dir, "minecraft.showsteward-game");
  expect(await ipc.request("gameLayouts.export", { id, path: file })).toMatchObject({ saved: true });
  const ids = [id, made.id, main, talk, theme.id, counter.id, goal.id, countdown.id];
  return { pc, id, file, ids };
}

/** Each entry of a game's file, unpacked, the theme's among them. */
async function unpacked(file: string): Promise<Map<string, Buffer>> {
  const zip = await openZipFile(file, { maxFileBytes: Infinity, maxEntryBytes: () => Infinity });
  const all = new Map<string, Buffer>();
  for (const name of zip.entries.keys()) all.set(name, await zip.read(name));
  await zip.close();
  const theme = all.get("theme.showsteward-theme");
  if (theme) {
    const at = join(dir, "inside.showsteward-theme");
    await writeFile(at, theme);
    for (const [name, data] of await unpacked(at)) all.set(`theme/${name}`, data);
  }
  return all;
}
const listIn = async (file: string) => JSON.parse((await unpacked(file)).get("game.json")!.toString("utf8")) as GameFileList;

/** What the window is shown of a file that can be added. */
async function look(pc: Computer, file: string): Promise<Extract<GameFileInspection, { ok: true }>> {
  const seen = await pc.ipc.request("gameLayouts.inspect", { path: file });
  if (!seen.ok) throw new Error(`${seen.refusal.title}. ${seen.refusal.text}`);
  return seen;
}

it("takes a game to another computer with nothing private in the file, changes nothing on stream, and is taken back whole", async () => {
  const one = await minecraft();
  expect(await one.pc.ipc.request("gameLayouts.exportCheck", { id: one.id })).toEqual({
    name: "Minecraft",
    layouts: 2,
    media: 1,
    theme: { name: "Creeper Cosy", own: true, looks: 2, looksLeftOut: [] },
    counters: 1,
    goals: 1,
    notes: [],
  });
  const inside = await unpacked(one.file);
  for (const planted of ["PlantedDonor", "PlantedViewer", "PlantedKey", "planted-folder", "1234.5", ...one.ids])
    for (const [name, data] of inside) expect(`${name}\n${data.toString("latin1")}`.includes(planted), `${planted} in ${name}`).toBe(false);
  const list = await listIn(one.file);
  expect(list.counters).toEqual([{ name: "Deaths" }]);

  const two = await computer("two", ["Starting Soon", "BRB"]);
  const before = await two.everything();
  const seen = await look(two, one.file);
  expect(seen).toMatchObject({
    name: "Minecraft",
    suggested: "Minecraft",
    taken: null,
    layouts: [
      { name: "Main", scenes: ["Live Scene"], match: null },
      { name: "Talk", scenes: ["BRB"], match: sceneOf("BRB") },
    ],
    scenes: [sceneOf("Starting Soon"), sceneOf("BRB")],
    media: 1,
    theme: { name: "Creeper Cosy", own: true },
    adds: { counters: ["Deaths"], goals: ["Diamonds"] },
  });
  expect(await two.everything()).toEqual(before);

  // The HTML for the one goal bar is kept, and the HTML for every goal bar isn't.
  const [forAll, forOne] = ["<u>", "<b>"].map((tag) => seen.theme!.looks.find((l) => l.html?.text.includes(tag))!);
  const add = { path: one.file, hash: seen.hash, name: "Minecraft", scenes: seen.layouts.map((l) => l.match), looks: [forOne!.hash!] };
  await expect(two.ipc.request("gameLayouts.import", { ...add, hash: "0".repeat(64) })).rejects.toThrow("has changed since you looked at it");
  const added = await two.ipc.request("gameLayouts.import", add);
  expect(added).toMatchObject({ name: "Minecraft", leftOut: [forAll!.name], problem: null });

  const after = await two.everything();
  expect(after.stream).toEqual(before.stream);
  expect(after.games).toMatchObject({ group: null, game: null, games: [{ id: added.id, name: "Minecraft", wrong: [] }] });
  const group = after.games.groups.find((g) => g.id === after.games.games[0]!.group)!;
  expect(group.layouts.map((l) => [l.name, l.scenes])).toEqual([
    ["Main", []],
    ["Talk", ["BRB"]],
  ]);
  const [main, talk] = [await two.widgetsOf(group.layouts[0]!.id), await two.widgetsOf(group.layouts[1]!.id)];
  const goal = main.find((w) => w.type === "goal")!;
  expect(goal.props).toMatchObject({ label: "Diamonds", target: 5000, counts: "bits", current: 0 });
  expect(talk.find((w) => w.type === "countdown")!.props.endsAt ?? null).toBeNull();
  expect(after.counters).toMatchObject([{ name: "Deaths", value: 0, chat: { enabled: false } }]);
  expect(after.looks.map((l) => l.home.place)).toEqual([{ kind: "widget", type: "goal", widget: goal.id }]);
  // The theme's own animation came with it, and its raid alert plays it.
  const [theme] = after.themes;
  expect(after.animations).toEqual([[expect.any(String), theme!.id]]);
  expect(after.picks).toEqual({ [theme!.id]: { [STARTER_ALERT_IDS.raid]: after.animations[0]![0] } });
  // The same layouts, pictures, counters and theme: exported from here, the list is the one that came.
  const back = join(dir, "back.showsteward-game");
  expect(await two.ipc.request("gameLayouts.export", { id: added.id, path: back })).toMatchObject({ saved: true });
  // A picture from somebody else's file is saved anew by the converter, where there is one (FFmpeg isn't in every checkout).
  const anew = (all: GameFileList) => ({ ...all, media: all.media.map((m) => ({ ...m, sha256: null })) });
  const again = anew(await listIn(back));
  expect(again).toEqual({ ...anew(list), layouts: list.layouts.map((l) => (l.name === "Main" ? { ...l, scenes: [] } : l)) });

  expect(await two.ipc.request("gameLayouts.undoImport", { id: added.id })).toMatchObject({ ok: true, kept: [] });
  expect(await two.everything()).toEqual(before);

  // On stream it can't be taken back, and what something else has come to use stays, and is said.
  const more = await two.ipc.request("gameLayouts.import", add);
  await two.ipc.request("gameLayouts.use", { id: more.id });
  expect(await two.ipc.request("gameLayouts.undoImport", { id: more.id })).toMatchObject({
    ok: false,
    reason: expect.stringContaining("on your stream now") as string,
  });
  await two.ipc.request("gameLayouts.use", { id: null });
  await two.ipc.request("gameLayouts.add", { name: "Terraria", group: more.state.games[0]!.group, theme: "neon" });
  const undone = await two.ipc.request("gameLayouts.undoImport", { id: more.id });
  expect(undone).toMatchObject({
    ok: true,
    state: { games: [{ name: "Terraria", wrong: [] }] },
    kept: [
      "Its layouts stay, because Terraria uses them.",
      "The counter Deaths stays, because something else uses it.",
      expect.stringContaining("media library") as string,
    ],
  });
  expect((await two.everything()).themes).toEqual([]);
}, 60_000);

it("adds a game beside one of the same name, fits it to another canvas, and uses the counter and the goal that are there", async () => {
  const { file } = await minecraft();
  const two = await computer("two");
  const { ipc } = two;
  await ipc.request("overlayLayout.fitCanvas", { layout: "main", width: 1280, height: 720 });
  const mine = await ipc.request("counters.create", { name: "deaths", value: 3 });
  const { widget: goal } = await ipc.request("overlayLayout.add", {
    layout: "main",
    widget: { type: "goal", props: { label: "Diamonds", target: 900, counts: "bits", current: 20 } },
  });
  await ipc.request("gameLayouts.add", { name: "minecraft", group: null, theme: "neon" });
  const before = await two.everything();

  const seen = await look(two, file);
  expect(seen).toMatchObject({ taken: "minecraft", suggested: "Minecraft 2", adds: { counters: [], goals: [] } });
  const add = { path: file, hash: seen.hash, scenes: [null, null] };
  await expect(ipc.request("gameLayouts.import", { ...add, name: "Minecraft" })).rejects.toThrow("in the list already");
  expect(await two.everything()).toEqual(before);
  const added = await ipc.request("gameLayouts.import", { ...add, name: seen.suggested });

  const after = await two.everything();
  expect(after.stream).toEqual(before.stream);
  expect(after.counters).toEqual(before.counters);
  expect(after.games.games.map((g) => g.name)).toEqual(["minecraft", "Minecraft 2"]);
  const group = after.games.groups.find((g) => g.id === added.state.games[1]!.group)!;
  const main = await two.widgetsOf(group.layouts[0]!.id);
  expect(main.find((w) => w.type === "image")).toMatchObject({ x: 128, y: 72, width: 256, height: 144 });
  expect(main.find((w) => w.type === "counter")).toMatchObject({ props: { counter: mine.id } });
  expect(main.find((w) => w.type === "goal")).toMatchObject({ id: goal.id, props: { current: 20 } });
}, 60_000);

it("leaves nothing behind when it fails at the last step, or when ShowSteward stopped before it", async () => {
  const { file } = await minecraft();
  const two = await computer("two");
  // So that there is a file of the overlay's.
  await two.ipc.request("layoutGroups.create", { name: "Racing" });
  const before = await two.everything();
  const { hash, theme } = await look(two, file);
  const add = { path: file, hash, name: "Minecraft", scenes: [null, null], looks: theme!.looks.map((l) => l.hash!) };
  const record = join(two.root, "game-import.json");
  const gone = async (path: string) =>
    readFile(path).then(
      () => false,
      (err: NodeJS.ErrnoException) => err.code === "ENOENT",
    );

  // The overlay can't be saved: there is a folder where its file goes.
  const overlayFile = two.settingsFile("overlay-layout");
  const saved = await readFile(overlayFile);
  await rm(overlayFile);
  await mkdir(overlayFile);
  await expect(two.ipc.request("gameLayouts.import", add)).rejects.toThrow();
  await rmdir(overlayFile);
  await writeFile(overlayFile, saved);
  expect(await two.everything()).toEqual(before);
  expect(await gone(record)).toBe(true);

  // As the disk is when the power goes just before the last step: everything but the game and its layouts is there.
  const added = await two.ipc.request("gameLayouts.import", add);
  const now = await two.everything();
  await two.stop();
  await writeFile(overlayFile, saved);
  const { group } = now.games.games[0]!;
  await writeFile(
    record,
    JSON.stringify({
      ...{ format: "showsteward-game-import", version: 1, done: false, game: added.id, group },
      ...{ theme: now.themes[0]!.id, counters: now.counters.map((c) => c.id), files: now.files },
    }),
  );
  const next = await computer("two");
  expect(await next.everything()).toEqual(before);
  expect(await gone(record)).toBe(true);
}, 60_000);
