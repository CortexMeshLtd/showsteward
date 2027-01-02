/** Games in files, as somebody else's ShowSteward writes them, and the other files a person may choose by mistake. */
import { png } from "../../../packages/core/src/assets/fixtures.js";
import { gameFileBytes, sha256Of } from "../../../packages/core/src/overlay/game-file.js";
import { themeFileBytes } from "../../../packages/core/src/overlay/theme-file.js";
import { emptyLook } from "../../../packages/core/src/widget-looks/built-in.js";
import { zipToBuffer } from "../../../packages/core/src/zip/index.js";
import {
  GAME_FILE_FORMAT,
  GAME_FILE_VERSION,
  scratchThemeParts,
  THEME_FILE_FORMAT,
  themeFileSettingsSchema,
  type GameFileList,
  type GameFileWidget,
  type LookType,
} from "../../../packages/protocol/src/index.js";

export type Rows = readonly { what?: string; is?: string }[];
/** A colour that no built-in theme has. */
export const COLOUR_IN_FILE = "#12ab34";
export const PICTURE_IN_FILE = "Castle.png";

/** "Main for Live Scene, and Building for BRB". */
const layoutsIn = (said: string): { name: string; scenes: string[] }[] => {
  // "2, with a picture": only how many.
  const [, many] = /^(\d+)(?:, with a picture)?$/.exec(said) ?? [];
  if (many !== undefined) return Array.from({ length: Number(many) }, (_, i) => ({ name: i === 0 ? "Main" : `Layout ${i + 1}`, scenes: [] }));
  return said.split(/, and |, /).map((one) => {
    const [name = "", scene] = one.split(" for ");
    return { name, scenes: scene === undefined ? [] : [scene] };
  });
};
const sizeIn = (said: string): { width: number; height: number } => {
  const [width = 0, height = 0] = said.split(" by ").map(Number);
  return { width, height };
};

/** Each in a corner of its own, a little way in, so that it can be seen whether it stays there. */
function widgetsIn(said: string, canvas: { width: number; height: number }): { widgets: GameFileWidget[]; counters: { name: string }[]; hasPicture: boolean } {
  const [width, height, gap] = [384, 216, 48];
  const [right, bottom] = [canvas.width - width - gap, canvas.height - height - gap];
  const corners = [
    [gap, gap],
    [right, gap],
    [gap, bottom],
    [right, bottom],
  ] as const;
  const counters: { name: string }[] = [];
  let hasPicture = false;
  const widgets = said
    .split(", ")
    .filter((one) => one !== "" && !one.startsWith("which "))
    .map((one, i): GameFileWidget => {
      const [x, y] = corners[i % corners.length]!;
      const place = { number: i + 1, x, y, width, height, layer: i, visible: true };
      const [, kind, name = ""] = /^(Counter|Goal bar): (.+)$/.exec(one) ?? [];
      if (kind === "Counter") return { ...place, type: "counter", settings: {}, counter: counters.push({ name }) };
      if (kind === "Goal bar") return { ...place, type: "goal", settings: { label: name, target: 50, counts: "donations", currency: "GBP" } };
      if (one === "Chat") return { ...place, type: "chat", settings: {} };
      if (one === "Text") return { ...place, type: "text-label", settings: { text: "Mining" } };
      if (one !== "a picture") throw new Error(`Say what "${one}" in a game's file is, in run/game-files.ts`);
      hasPicture = true;
      return { ...place, type: "image", settings: {}, media: 1 };
    });
  return { widgets, counters, hasPicture };
}

/** Which widgets a theme has HTML for, by their names here. */
const HTML_FOR: Readonly<Record<string, LookType>> = { "Goal bar": "goal", Chat: "chat" };
/** 'Creeper Cosy, with HTML for "Goal bar"'. */
async function themeIn(said: string): Promise<Buffer> {
  const [name = "", html] = said.split(", with HTML for ");
  const type = html === undefined ? null : HTML_FOR[html.replaceAll('"', "")];
  if (type === undefined) throw new Error(`Say what ${html} is, in run/game-files.ts`);
  const parts = Object.fromEntries(Object.entries(scratchThemeParts()).map(([part, its]) => [part, { ...its, accent: COLOUR_IN_FILE }]));
  const settings = themeFileSettingsSchema.parse({
    ...{ format: THEME_FILE_FORMAT, version: 1, name, madeFrom: null, look: "marquee", alertSet: "clean", picture: null, font: null },
    parts,
  });
  const looks = type === null ? [] : [{ name: "From the file", type, ...emptyLook(type), files: [] }];
  return themeFileBytes({ settings, picture: null, font: null, looks }, new Date(0));
}

const nameIn = (file: string): string => {
  const name = file.replace(/\..*$/, "").replaceAll("-", " ");
  return name[0]!.toUpperCase() + name.slice(1);
};
const KNOWN = ["Game", "Layouts", "Theme", "In the layouts", "Canvas", "Made by"];
const LEFT_OUT = "left out by who made it";
export async function gameInAFile(file: string, rows: Rows): Promise<Buffer> {
  const strange = rows.find(({ what = "" }) => !KNOWN.includes(what));
  if (strange) throw new Error(`Say what "${strange.what}" of a game's file is, in run/game-files.ts`);
  const said = (what: string): string | undefined => rows.find((row) => row.what === what)?.is;
  const canvas = sizeIn(said("Canvas") ?? "1920 by 1080");
  // One in each corner where nothing is said of them.
  const { widgets, counters, hasPicture } = widgetsIn(
    said("In the layouts") ?? (said("Layouts")?.endsWith("with a picture") ? "a picture" : "Text, Chat, Goal bar: Diamonds, Counter: Falls"),
    canvas,
  );
  const picture = png(384, 216, { seed: 77 });
  const theme = said("Theme") === LEFT_OUT ? undefined : said("Theme");
  const by = said("Made by");
  if (by !== undefined && by !== "a newer ShowSteward") throw new Error(`Say what a game's file made by ${by} is, in run/game-files.ts`);
  const list: GameFileList = {
    format: GAME_FILE_FORMAT,
    version: (GAME_FILE_VERSION + (by === undefined ? 0 : 1)) as typeof GAME_FILE_VERSION,
    name: said("Game") ?? nameIn(file),
    canvas,
    layouts: layoutsIn(said("Layouts") ?? "Main").map((layout, i) => ({ ...layout, widgets: i === 0 ? widgets : [] })),
    defaultLayout: 1,
    media: hasPicture ? [{ name: PICTURE_IN_FILE, format: "png", sha256: sha256Of(picture) }] : [],
    counters,
    theme: theme === undefined ? null : { kind: "own" },
    widgetHtml: [],
  };
  return gameFileBytes({ list, media: hasPicture ? [picture] : [], theme: theme === undefined ? null : await themeIn(theme), widgetLooks: [] }, new Date(0));
}

const holding = (entry: string): Promise<Buffer> => zipToBuffer([{ name: entry, data: "{}" }], new Date(0));
/** Whole and right in all else: a widget has one setting that no ShowSteward writes. */
async function withMore(): Promise<Buffer> {
  const place = { number: 1, x: 0, y: 0, width: 384, height: 216, layer: 0, visible: true };
  const list: GameFileList = {
    ...{ format: GAME_FILE_FORMAT, version: GAME_FILE_VERSION, name: "Minecraft", canvas: { width: 1920, height: 1080 } },
    layouts: [{ name: "Main", scenes: [], widgets: [{ ...place, type: "countdown", settings: { endsAt: 1 } }] }],
    ...{ defaultLayout: 1, media: [], counters: [], theme: null, widgetHtml: [] },
  };
  return gameFileBytes({ list, media: [], theme: null, widgetLooks: [] }, new Date(0));
}
/** What else a file with a game's name may be: by the one entry that only that kind of file has. */
const OTHERWISE: Readonly<Record<string, () => Promise<Buffer>>> = {
  "a game with something ShowSteward doesn't put in": () => withMore(),
  "a theme": () => holding("theme.json"),
  "an animation": () => holding("manifest.json"),
  "a command pack": () => holding("pack.json"),
  "a widget's HTML": () => holding("look.json"),
  "a settings file": () => holding("profile.json"),
};
export function otherFile(is: string): Promise<Buffer> {
  const make = OTHERWISE[is];
  if (!make) throw new Error(`Say what "${is}" is, in run/game-files.ts. There are: ${Object.keys(OTHERWISE).join(" · ")}`);
  return make();
}
