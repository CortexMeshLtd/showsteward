/**
 * What the reader of a game's file (decision 78) lets in and what it refuses: exactly what ShowSteward writes, and in words
 * what is wrong with anything else. ShowSteward's other files are told where they go in, and theirs say it of a game.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { GAME_FILE_FORMAT, GAME_FILE_VERSION, type GameFileList, type GameFileRefusal } from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { readLookFile } from "../look-files/index.js";
import { zipToBuffer, type ZipInput } from "../zip/index.js";
import { gameFileBytes, notAGame, readGameFile, sha256Of } from "./game-file.js";
import { readThemeFile } from "./theme-file.js";
import { png } from "./theme-fixtures.test.js";

const AT = new Date(Date.UTC(2026, 11, 24, 12));
const LOGO = png(64, 36);
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-game-file-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

type Widget = GameFileList["layouts"][number]["widgets"][number];
const widget = (number: number, type: string, more: Partial<Widget> = {}): Widget => ({
  ...{ number, type, x: 0, y: 0, width: 100, height: 100, layer: 1, visible: true, settings: {} },
  ...more,
});
const list = (more: Partial<GameFileList> = {}): GameFileList => ({
  format: GAME_FILE_FORMAT,
  version: GAME_FILE_VERSION,
  name: "Minecraft",
  canvas: { width: 1920, height: 1080 },
  layouts: [
    {
      name: "Main",
      scenes: ["Live Scene"],
      widgets: [widget(1, "image", { media: 1 }), widget(2, "counter", { counter: 1 }), widget(3, "goal", { settings: { label: "Diamonds", target: 5000 } })],
    },
  ],
  defaultLayout: 1,
  media: [{ name: "logo.png", format: "png", sha256: sha256Of(LOGO) }],
  counters: [{ name: "Deaths" }],
  theme: { kind: "built-in", id: "neon" },
  widgetHtml: [],
  ...more,
});
const withWidget = (one: Widget): GameFileList => {
  const { layouts, ...rest } = list();
  return { ...rest, layouts: [{ ...layouts[0]!, widgets: [...layouts[0]!.widgets, one] }] };
};
/** A file as somebody else could make it: any list, and any files beside it. */
const zipOf = (raw: unknown, ...more: readonly ZipInput[]): Promise<Buffer> =>
  zipToBuffer(
    [{ name: "game.json", data: typeof raw === "string" ? raw : JSON.stringify(raw), deflate: true }, { name: "media/1.png", data: LOGO }, ...more],
    AT,
  );

/** As the window asks: what it is first, then all of it. Null when it is let in. */
async function refusalOf(bytes: Buffer, name = "minecraft.showsteward-game"): Promise<GameFileRefusal | null> {
  const file = path.join(dir, name);
  await writeFile(file, bytes);
  const other = await notAGame(file, name);
  if (other) return other;
  const read = await readGameFile(file, name, path.join(dir, "theme"));
  return read.ok ? null : read.refusal;
}

it("reads what ShowSteward writes, and refuses a file with anything more, less or other in it", async () => {
  const good = await gameFileBytes({ list: list(), media: [LOGO], theme: null, widgetLooks: [] }, AT);
  expect(await refusalOf(good)).toBeNull();
  expect(await refusalOf(await zipOf(list()))).toBeNull();

  const bad: Record<string, Buffer> = {
    "cut short": good.subarray(0, good.length - 40),
    "a file the list doesn't name": await zipOf(list(), { name: "media/2.png", data: LOGO }),
    "a program": await zipOf(list(), { name: "run.exe", data: "MZ" }),
    "HTML the list doesn't name": await zipOf(list(), { name: "looks/1.txt", data: "[html]" }),
    "a theme the list doesn't name": await zipOf(list(), { name: "theme.showsteward-theme", data: "theme" }),
    "a picture that isn't there": await zipToBuffer([{ name: "game.json", data: JSON.stringify(list()) }], AT),
    "another picture than the list's": await zipOf(list({ media: [{ name: "logo.png", format: "png", sha256: sha256Of(png(1, 1)) }] })),
    "a picture that is something else": await zipToBuffer(
      [
        { name: "game.json", data: JSON.stringify(list({ media: [{ name: "logo.png", format: "png", sha256: sha256Of(Buffer.from("<svg/>")) }] })) },
        { name: "media/1.png", data: "<svg/>" },
      ],
      AT,
    ),
    "no JSON": await zipOf("{ not json"),
    "another format": await zipOf({ ...list(), format: "showsteward-theme" }),
    "a field of its own": await zipOf({ ...list(), path: "C:\\Users" }),
    "a name with spaces round it": await zipOf(list({ name: " Minecraft " })),
    "a default layout there isn't": await zipOf(list({ defaultLayout: 2 })),
    "a counter nothing uses": await zipOf(list({ counters: [{ name: "Deaths" }, { name: "Wins" }] })),
    "a picture there isn't": await zipOf(withWidget(widget(4, "image", { media: 2 }))),
    "an amount already raised": await zipOf(withWidget(widget(4, "goal", { settings: { current: 10 } }))),
    "a setting its widget can't use": await zipOf(withWidget(widget(4, "goal", { settings: { target: "lots" } }))),
    "HTML with no theme": await zipOf(list({ widgetHtml: [{ widget: 3 }] }), { name: "looks/1.txt", data: "[html]" }),
  };
  for (const [what, bytes] of Object.entries(bad)) expect(await refusalOf(bytes), what).toMatchObject({ kind: "damaged" });

  const newer: Record<string, unknown> = {
    "a later version": { ...list(), version: GAME_FILE_VERSION + 1, more: true },
    "a kind of widget from later": withWidget(widget(4, "hologram")),
    "a setting from later": withWidget(widget(4, "goal", { settings: { glow: true } })),
    "a built-in theme from later": list({ theme: { kind: "built-in", id: "vaporwave" } }),
  };
  for (const [what, raw] of Object.entries(newer)) expect(await refusalOf(await zipOf(raw)), what).toMatchObject({ kind: "newer" });
});

it("says where ShowSteward's other files go in, and theirs say it of a game", async () => {
  const holding = (name: string) => zipToBuffer([{ name, data: "{}" }], AT);
  // By what is inside, whatever it is called.
  for (const [entry, where] of [
    ["theme.json", "Overlay themes"],
    ["manifest.json", "Animations"],
    ["pack.json", "Commands"],
    ["look.json", "HTML editor"],
    ["profile.json", "Import and export"],
  ] as const)
    expect(await refusalOf(await holding(entry)), entry).toMatchObject({ kind: "other-file", text: expect.stringContaining(where) as string });
  expect(await refusalOf(Buffer.from("hello"), "notes.txt")).toMatchObject({
    kind: "other-file",
    text: expect.stringContaining(".showsteward-game") as string,
  });

  const file = path.join(dir, "game.zip");
  await writeFile(file, await zipOf(list()));
  expect(await readThemeFile(file)).toMatchObject({ ok: false, reason: expect.stringContaining("Game layouts") as string });
  expect(await readLookFile(file)).toMatchObject({ ok: false, reason: expect.stringContaining("Game layouts") as string });
});
