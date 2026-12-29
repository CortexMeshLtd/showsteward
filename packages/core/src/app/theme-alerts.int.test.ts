/**
 * Decision 92 through the real Core, as the windows ask for it: a theme's alerts and its folder's animations go with it in a
 * copy, a theme file and a theme page, and leave with it; using a theme changes what every alert plays; and a data folder from
 * the version before is moved at its first start, after a whole backup. The move itself is in ../theme-alerts.
 */
import { access, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appContract } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpcClient } from "../ipc/index.js";
import { patient, until } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { STARTER_ALERT_IDS } from "../starter-rules/index.js";
import { createCore } from "./core.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const { cheer, raid, follow } = STARTER_ALERT_IDS;
let dir: string;
const cleanup: (() => unknown)[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "showsteward-theme-alerts-"));
});
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function computer(name: string) {
  const root = join(dir, name);
  const core = createCore({ dataRoot: root, app: { version: "1.5.0-test" }, secrets: createMemorySecretStore(), twitchClientId: null, overlayPort: 0 });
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
  const own = async () => (await ipc.request("animations.list", {})).animations.filter((a) => !a.builtIn);
  /** What an alert plays in a theme, by name. */
  const plays = async (theme: string, key: string) => (await ipc.request("themeAlerts.list", { theme })).alerts.find((a) => a.key === key)!;
  return { root, ipc, stop, own, plays };
}
const picture = (id: string, name: string, asset: string) => ({
  ...{ format: "showsteward-animation", version: 1, id, name, stage: { width: 1920, height: 1080 }, durationMs: 4000 },
  layers: [{ type: "image", id: "pic", name: "Logo", width: 200, height: 200, asset }],
});

it("takes a theme's alerts and its folder's animations along in a copy, a file and a page, and away again with it", async () => {
  const one = await computer("one");
  const logo = join(dir, "logo.png");
  await writeFile(logo, PNG);
  const added = await one.ipc.request("assets.import", { path: logo });
  if (!added.added) throw new Error(added.reason);
  const theme = await one.ipc.request("overlayThemes.create", { name: "Creeper Cosy", from: { kind: "built-in", id: "cosy" } });
  await one.ipc.request("animations.save", { document: picture("boom", "Boom", added.asset.id), folder: theme.id });
  await one.ipc.request("animations.save", { document: picture("spare", "Spare", added.asset.id), folder: theme.id });
  // One from another folder that an alert plays, and a built-in one for a variation.
  await one.ipc.request("animations.save", { document: picture("waving", "Waving", added.asset.id) });
  await one.ipc.request("alerts.saveVariations", { id: cheer, variations: [{ min: 1000, max: null }] });
  for (const [key, animation] of [
    [raid, "boom"],
    [follow, "waving"],
    [`${cheer}/1`, "neon-raid"],
  ] as const)
    await one.ipc.request("themeAlerts.pick", { theme: theme.id, key, animation });

  // Using it: every alert plays something else than Marquee's own.
  const { alerts } = await one.ipc.request("overlayTheme.use", { theme: theme.id });
  expect(alerts).toEqual({ changed: (await one.ipc.request("alerts.list", {})).alerts.length, note: null });
  expect((await one.ipc.request("alerts.preview", { id: raid })).animation).toBe("boom");

  const copy = await one.ipc.request("overlayThemes.create", { name: "Copy", from: { kind: "own", id: theme.id } });
  expect(
    (await one.own())
      .filter((a) => a.folder === copy.id)
      .map((a) => a.name)
      .sort(),
  ).toEqual(["Boom", "Spare"]);
  const its = await one.plays(copy.id, raid);
  expect([its.name, its.pick === "boom"]).toEqual(["Boom", false]);
  expect([(await one.plays(copy.id, follow)).pick, (await one.plays(copy.id, `${cheer}/1`)).pick]).toEqual(["waving", "neon-raid"]);
  // A copy's own go with it when the streamer says so, else to Base; what another theme plays stays its own.
  await one.ipc.request("overlayThemes.remove", { id: copy.id, animations: "delete" });
  expect((await one.own()).map((a) => [a.id, a.folder]).sort()).toEqual(
    [
      ["boom", theme.id],
      ["spare", theme.id],
      ["waving", "base"],
    ].sort(),
  );

  const two = await computer("two");
  // The same amount is another variation here.
  const lines = [
    { min: 1, max: 9 },
    { min: 1000, max: null },
  ];
  await two.ipc.request("alerts.saveVariations", { id: cheer, variations: lines });
  for (const kind of ["file", "page"] as const) {
    const file = join(dir, kind === "page" ? "cosy.showsteward.html" : "cosy.showsteward-theme");
    expect((await one.ipc.request("overlayThemes.exportCheck", { id: theme.id })).animations?.slice().sort()).toEqual(["Boom", "Spare", "Waving"]);
    expect(await one.ipc.request("overlayThemes.export", { id: theme.id, path: file, kind })).toMatchObject({ saved: true });
    const seen = await two.ipc.request("overlayThemes.inspect", { path: file });
    expect(seen.ok && [seen.animations?.slice().sort(), seen.picks], kind).toEqual([["Boom", "Spare", "Waving"], 3]);
    expect(await two.own(), kind).toEqual([]);
    const { theme: here, animations } = await two.ipc.request("overlayThemes.import", { path: file });
    expect(animations, kind).toBe(3);
    expect((await two.own()).map((a) => [a.name, a.folder]).sort(), kind).toEqual([
      ["Boom", here.id],
      ["Spare", here.id],
      ["Waving", here.id],
    ]);
    expect([(await two.plays(here.id, raid)).name, (await two.plays(here.id, follow)).name, (await two.plays(here.id, `${cheer}/2`)).pick], kind).toEqual([
      "Boom",
      "Waving",
      "neon-raid",
    ]);
    expect(await two.ipc.request("overlayThemes.undoImport", { id: here.id }), kind).toMatchObject({ ok: true });
    expect([await two.own(), (await two.ipc.request("overlayTheme.get", {})).picks], kind).toEqual([[], {}]);
  }
}, 60_000);

it("moves a data folder from the version before at its first start, with a whole backup the streamer can find", async () => {
  const before = await computer("one");
  const theme = await before.ipc.request("overlayThemes.create", { name: "My show", from: { kind: "built-in", id: "marquee" } });
  await before.ipc.request("overlayTheme.use", { theme: theme.id });
  const asset = "0123456789abcdef0123456789abcdef.png";
  await before.ipc.request("animations.save", { document: picture("intermission-raid", "Intermission · Raid", asset) });
  await before.stop();
  const file = (area: string) => join(before.root, "settings", `${area}.json`);
  // The disk as that version left it: ids in the alerts' rules, no picks, and the streamer's alert set.
  const rules = await readFile(file("rules"), "utf8");
  await writeFile(
    file("rules"),
    rules.replace(
      /"theme:([a-z-]+)"/g,
      (_all, slot: string) => `"${slot === "raid" ? "intermission-raid" : slot === "subscription" ? "marquee-subscriber" : `marquee-${slot}`}"`,
    ),
  );
  await writeFile(file("overlay-theme"), JSON.stringify({ schemaVersion: 1, data: { theme: theme.id, tweaks: {} } }));
  const sets = join(before.root, "animation-sets.json");
  await writeFile(
    sets,
    JSON.stringify({
      format: "showsteward-animation-sets",
      version: 1,
      sets: [{ id: "intermission", name: "Intermission", members: { raid: "intermission-raid" } }],
    }),
  );

  const after = await computer("one");
  // The mark goes last, so by then all of it is done.
  await until(async () => {
    const gone = await access(sets).then(
      () => false,
      () => true,
    );
    return gone && !(await after.ipc.request("overlayTheme.get", {})).moving;
  });
  expect((await after.ipc.request("overlayTheme.get", {})).picks).toEqual({ [theme.id]: { [raid]: "intermission-raid" } });
  expect((await after.own()).map((a) => [a.id, a.folder])).toEqual([["intermission-raid", theme.id]]);
  expect((await after.ipc.request("alerts.preview", { id: raid })).animation).toBe("intermission-raid");
  expect(await readdir(join(before.root, "backups", "whole"))).toEqual([expect.stringMatching(/^Before alerts moved into themes, .*\.showsteward-backup$/)]);
}, 60_000);
