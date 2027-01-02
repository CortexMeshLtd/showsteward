/**
 * Pictures of a theme on a page: a stream drawn small, with the theme's things on it as the overlay draws them. What is read here
 * is what is really drawn: a border counts when something in the picture has that border.
 */
import type { Locator } from "@playwright/test";
import {
  builtInThemeParts,
  OVERLAY_THEMES,
  OWN_THEME_FONT_LABELS,
  OWN_THEME_PART_LABELS,
  ownFontAlias,
  ownFontStack,
  type OwnThemeFont,
  themeStyle,
  WIDGET_TYPES,
  drawnTheme,
  type OverlayThemeId,
  type OwnThemePart,
} from "../../../packages/protocol/src/index.js";
import { inWords, partCalled, settingOf } from "./theme-looks.js";
import type { Screen } from "./screen.js";
import type { World } from "./world.js";

/** A part of a theme, by what of it is in the pictures. */
const DRAWN_AS: Readonly<Record<OwnThemePart, string>> = {
  alerts: "alert",
  chat: "chat",
  "now-playing": "now-playing",
  widgets: "goal",
  tags: "name-tag",
};

/** What a function that runs in the page needs to know of it. */
interface Style extends Iterable<string> {
  getPropertyValue(name: string): string;
}
interface El {
  style: Style;
  parentElement: El | null;
  children: Iterable<El>;
  shadowRoot: El | null;
  dataset: Record<string, string>;
  childElementCount: number;
  textContent: string | null;
  querySelector(selector: string): El | null;
  querySelectorAll(selector: string): Iterable<El>;
}

interface DOMBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Drawn {
  /** The theme of ShowSteward's that it is drawn from. */
  readonly look: OverlayThemeId;
  /** What it was told to be. */
  readonly told: Readonly<Record<string, string>>;
  /** What something in it is, for all that can be seen of one. */
  readonly borders: readonly string[];
  readonly colours: readonly string[];
  readonly fonts: readonly string[];
  /** The fonts that the page has read, by the names it has for them. */
  readonly read: readonly string[];
  readonly pictures: readonly string[];
  readonly outline: string;
}

export const hasStage = async (screen: Screen): Promise<boolean> =>
  (await (await screen.front()).locator(".stage.ovs").filter({ visible: true }).count()) === 1;
/** The picture of a whole stream there is now: on a theme's page, or in the question in front. */
export async function stage(screen: Screen): Promise<Locator> {
  const all = (await screen.front()).locator(".stage.ovs").filter({ visible: true });
  if ((await all.count()) !== 1) throw new Error(`There are ${await all.count()} pictures of a theme in the ${screen.name}`);
  return all;
}
/** What else is drawn on the stream that an alert plays over, on a theme's Alerts tab. */
export const aroundTheAlert = (screen: Screen): Promise<string[]> =>
  screen.page
    .locator(".th-stream .ovs-around .ovs-themed:has(.ss-drawn)")
    .filter({ visible: true })
    .evaluateAll((all) => all.map((one) => (one as unknown as { dataset: Record<string, string> }).dataset.kind ?? ""));
export function partIn(within: Locator, part: string): Locator {
  const id = partCalled(part);
  const kind = id ? DRAWN_AS[id] : Object.entries(WIDGET_TYPES).find(([, { name }]) => name === part)?.[0];
  if (!kind) throw new Error(`There is no part of a theme and no widget called "${part}"`);
  return within.locator(`.ovs-themed[data-kind="${kind}"]`);
}

const readPart = (part: Locator): Promise<Drawn> =>
  part.first().evaluate((el) => {
    const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown, pseudo?: string) => Record<string, string> };
    const it = el as unknown as El;
    const root = it.querySelector(".ss-drawn")?.shadowRoot?.querySelector("html");
    if (!root) throw new Error("Nothing is drawn there yet");
    const told: Record<string, string> = {};
    for (const { name } of [...root.style].map((name) => ({ name })).filter(({ name }) => name.startsWith("--ss-x-")))
      told[name.slice("--ss-".length)] = root.style.getPropertyValue(name);
    for (const name of ["accent", "font", "card-text", "size", "border-width", "border-colour", "card"])
      told[name] = root.style.getPropertyValue(`--ss-${name}`);
    const all = [...root.querySelectorAll("*")].flatMap((one) => [undefined, "::before", "::after"].map((pseudo) => getComputedStyle(one, pseudo)));
    const each = (value: (style: Record<string, string>) => string | null): string[] => [...new Set(all.map(value).filter((one) => one !== null))];
    return {
      look: it.dataset.look as never,
      told,
      borders: each((s) => (s.borderTopStyle === "none" ? null : `${s.borderTopWidth} ${s.borderTopColor}`)),
      colours: each((s) => s.color ?? null),
      fonts: each((s) => s.fontFamily ?? null),
      read: [...(globalThis as unknown as { document: { fonts: Iterable<{ family: string; status: string }> } }).document.fonts]
        .filter(({ status }) => status === "loaded")
        .map(({ family }) => family.replaceAll('"', "")),
      pictures: each((s) => (s.backgroundImage?.includes("url(") ? s.backgroundImage : null)),
      outline: getComputedStyle(it).outlineStyle ?? "none",
    };
  });

const rgb = (hex: string): string => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
const but = (is: string, seen: boolean): string => (seen ? is : `${is}, and nothing there has it`);

/** On Overlay layouts the overlay itself draws them: how large its words are, beside the "Text size" of its settings. */
async function sizeOnLayout(screen: Screen, part: string): Promise<string> {
  const [type] = Object.entries(WIDGET_TYPES).find(([, { name }]) => name === part) ?? [];
  const widget = screen.page.locator(`.ol-canvas-wrap [data-type="${type}"] .ss-drawn`);
  if ((await widget.count()) !== 1) throw new Error(`The layout's preview has ${await widget.count()} of "${part}"`);
  const px = await widget.evaluate((el) => {
    const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => Record<string, string> };
    const all = [...(el as unknown as El).shadowRoot!.querySelectorAll("*")].filter((one) => one.childElementCount === 0 && one.textContent?.trim());
    return Math.max(...all.map((one) => parseFloat(getComputedStyle(one).fontSize!)));
  });
  return `${Math.round((px / parseFloat(await screen.setting("Text size"))) * 100)}%`;
}

/** What one thing about one part of the picture is, in the words of the settings beside it. `like`: how a scenario says it. */
export async function drawnOn(world: World, screen: Screen, part: string, what: string, like: string): Promise<string> {
  if (what === "Size" && (await screen.page.locator(".ol-canvas-wrap").count()) > 0) return sizeOnLayout(screen, part);
  const on = await stage(screen);
  if (part === "Behind it") return behind(on);
  const place = partIn(on, part);
  if (what === "Outline" && (await place.count()) === 0) return "none";
  if ((await place.count()) === 0) throw new Error(`The picture has no ${part}. It has: ${(await kindsIn(on)).join(" · ")}`);
  const now = await readPart(place);
  if (what === "Outline") return now.outline;
  const knob = OVERLAY_THEMES.find((theme) => theme.id === now.look)?.knobs.find(({ label }) => label === what);
  if (knob) {
    const colour = now.told[`x-${knob.key}`]!;
    return like === `${OVERLAY_THEMES.find((theme) => theme.id === now.look)!.name}'s` && colour === knob.value ? like : inWords(colour, now.look, like);
  }
  const id = partCalled(part);
  const setting = id && settingOf(`${OWN_THEME_PART_LABELS[id]}'s ${what.toLowerCase()}`.replace("s's ", "s' "));
  if (!setting) throw new Error(`Say what "${what}" of "${part}" is in a picture of a theme, in run/theme-screen.ts`);
  const [, theirs] = /^(.*)'s$/.exec(like) ?? [];
  const is = await said(world, now, setting.name, like);
  if (theirs === undefined) return is;
  // As ShowSteward's own theme has it.
  const theme = OVERLAY_THEMES.find((one) => one.name === theirs);
  if (!theme) throw new Error(`ShowSteward has no theme "${theirs}"`);
  const own = { ...drawnTheme({ look: theme.id, accent: null, font: "theme" }), parts: builtInThemeParts(theme.id) };
  const style = themeStyle(own, { part: id, size: null, align: "left" }, null) as Record<string, string>;
  const its: Drawn = { ...now, told: Object.fromEntries(Object.keys(now.told).map((name) => [name, style[`--ss-${name}`] ?? ""])) };
  return (await said(world, its, setting.name, like)) === is ? like : is;
}

async function said(world: World, { look, told, borders, colours, fonts, read, pictures }: Drawn, name: string, like: string): Promise<string> {
  const colour = (value: string): string => inWords(value, look, like);
  switch (name) {
    case "border": {
      const width = told["border-width"]!.replace("px", " px");
      const its = told["border-colour"]!;
      const is = like.includes(",") || like.endsWith("'s") ? `${width}, ${colour(its)}` : width;
      return but(is, width === "0 px" || borders.includes(`${told["border-width"]} ${rgb(its)}`));
    }
    case "accent":
      return colour(told.accent!);
    case "text":
      return but(colour(told["card-text"]!), colours.includes(rgb(told["card-text"]!)));
    case "font": {
      const mine = /"ss-font-[^"]*"|"([^"]*)"/.exec(told.font!)?.[0] ?? told.font!;
      const { themes } = await (await world.client()).request("overlayThemes.list", {});
      const own = themes.map(({ font }) => font).find((font) => font && told.font!.includes(ownFontAlias(font.asset)));
      const [alias] = /ss-font-[^"',]+/.exec(told.font!) ?? [];
      // One that is still only in a file is called what the question about that file calls it.
      if (alias && !own)
        return but(
          /A font: (.+)/.exec(await (await world.windows.front().front()).innerText())?.[1]?.trim() ?? "a font with no name",
          read.includes(alias) && fonts.some((one) => one.includes(alias)),
        );
      const ours = Object.entries(OWN_THEME_FONT_LABELS).find(([font]) => font !== "own" && told.font === ownFontStack(font as OwnThemeFont, null))?.[1];
      return but(
        own ? own.name.replace(/\.\w+$/, "") : (ours ?? told.font!),
        fonts.some((one) => one.includes(mine)),
      );
    }
    case "size":
      return `${Math.round(Number(told.size) * 100)}%`;
    case "fill":
      return /url\(/.test(told.card!) ? "a picture" : /gradient/.test(told.card!) ? "two colours" : told.card === "none" ? "nothing" : "a plain colour";
    case "picture": {
      const [, asset] = /url\("[^"]*\/assets\/([^"]+)"\)/.exec(told.card!) ?? [];
      if (asset === undefined) return /url\("data:/.test(told.card!) ? but("the one in the file", pictures.length > 0) : "none";
      const { name: file } = await (await world.client()).request("assets.get", { id: decodeURIComponent(asset) });
      return but(
        /\.\w+$/.test(like) ? file : file.replace(/\.\w+$/, ""),
        pictures.some((one) => one.includes(asset)),
      );
    }
    default:
      throw new Error(`Say how "${name}" is seen in a picture of a theme, in run/theme-screen.ts`);
  }
}

/** The scene behind it: as dark as night, as light as day, or a stand-in for the game. */
async function behind(on: Locator): Promise<string> {
  const colours = await on.evaluate((el) => {
    const { backgroundColor, backgroundImage } = (globalThis as unknown as { getComputedStyle(el: unknown): Record<string, string> }).getComputedStyle(el);
    return `${backgroundImage} ${backgroundColor}`;
  });
  const light = [...colours.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map(([, ...of]) => of.reduce((sum, one) => sum + Number(one), 0) / 3 / 255);
  if (light.length === 0) return colours;
  if (light.every((one) => one < 0.1)) return "dark";
  return light.every((one) => one > 0.75) ? "light" : "the game";
}

const kindsIn = (on: Locator): Promise<string[]> =>
  on.locator(".ovs-themed").evaluateAll((all) => (all as unknown as El[]).map((one) => one.dataset.kind ?? "?"));

/** Every colour that something in the picture is painted in: its words, its edges. */
export async function paintedOn(screen: Screen): Promise<string[]> {
  const parts = await (await stage(screen)).locator(".ovs-themed").all();
  const drawn = await Promise.all(parts.map(readPart));
  return [...new Set(drawn.flatMap(({ colours, borders }) => [...colours, ...borders.map((one) => one.replace(/^\S+ /, ""))]))];
}
export const rgbOf = rgb;
/** The parts of a theme that the picture has, by their names. */
export async function partsOn(screen: Screen): Promise<string[]> {
  const kinds = await kindsIn(await stage(screen));
  return Object.entries(DRAWN_AS)
    .filter(([, kind]) => kinds.includes(kind))
    .map(([part]) => OWN_THEME_PART_LABELS[part as OwnThemePart]);
}
/** What is pressed there is what it is drawn on. */
export async function pressPart(screen: Screen, part: string): Promise<void> {
  await partIn(await stage(screen), part)
    .first()
    .click();
  await screen.rest();
}

/** The cards of every theme, row by row: where each is, and whether everything I can press on it is inside it. */
export async function cardRows(screen: Screen): Promise<{ name: string; top: number; bottom: number; holds: boolean }[][]> {
  const all = await screen.page.getByRole("article").evaluateAll((cards) =>
    (cards as unknown as (El & { getBoundingClientRect(): DOMBox })[]).map((card) => {
      const box = card.getBoundingClientRect();
      const inside = [...card.querySelectorAll("button, a")].map((one) => (one as unknown as { getBoundingClientRect(): DOMBox }).getBoundingClientRect());
      return {
        name: (card.querySelector("h3") as unknown as { innerText: string }).innerText.trim(),
        left: box.left,
        top: Math.round(box.top),
        bottom: Math.round(box.bottom),
        holds: inside.length > 0 && inside.every((one) => one.left >= box.left && one.right <= box.right && one.top >= box.top && one.bottom <= box.bottom),
      };
    }),
  );
  const rows: (typeof all)[] = [];
  for (const card of all) {
    const row = rows.at(-1);
    // Each stands to the right of the one before it, until the next row begins.
    if (row && card.left > row.at(-1)!.left) row.push(card);
    else rows.push([card]);
  }
  return rows;
}
/** The picture of the stream, and the settings that change it. */
export async function previewAndSettings(screen: Screen): Promise<{ preview: { top: number; bottom: number }; settings: { top: number; bottom: number } }> {
  const [preview, settings] = await Promise.all([(await stage(screen)).boundingBox(), screen.page.locator(".th-set").boundingBox()]);
  const of = (box: typeof preview): { top: number; bottom: number } => ({ top: box!.y, bottom: box!.y + box!.height });
  return { preview: of(preview), settings: of(settings) };
}

/** For each card of a theme under a heading: its name, what is in its picture, and how its alert is drawn. */
export async function cardsUnder(
  screen: Screen,
  heading: string,
): Promise<{ name: string; words: string; kinds: string[]; look: string; onStream: boolean }[]> {
  const region = (await screen.front()).getByRole("region", { name: heading, exact: true });
  if ((await region.count()) !== 1) throw new Error(`The ${screen.name} has no "${heading}"`);
  const cards = await region.getByRole("article").all();
  return Promise.all(
    cards.map((card) =>
      card.evaluate((el) => {
        const it = el as unknown as El & { innerText: string };
        const things = [...it.querySelectorAll(".ovs-themed")];
        const alert = things.find((one) => one.dataset.kind === "alert")?.querySelector(".ss-drawn")?.shadowRoot as unknown as
          { adoptedStyleSheets: { cssRules: Iterable<{ cssText: string }> }[]; innerHTML: string } | undefined;
        const css = alert ? [...alert.adoptedStyleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)).join("\n") : "";
        return {
          name: (it.querySelector("h3") as unknown as { innerText: string }).innerText.trim(),
          words: it.innerText,
          kinds: things.filter((one) => one.querySelector(".ss-drawn")).map((one) => one.dataset.kind ?? "?"),
          look: alert ? css + alert.innerHTML : "",
          onStream: /On stream/.test(it.innerText),
        };
      }),
    ),
  );
}
/** What is between the head of a question and its buttons, which goes under them where the window is small. */
export async function middleScrolls(world: World, screen: Screen): Promise<void> {
  const middle = screen.page.locator("dialog:modal .tsh-body");
  const down = (): Promise<number> => middle.evaluate((el) => (el as unknown as { scrollTop: number }).scrollTop);
  const box = await screen.box(middle);
  await screen.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await screen.page.mouse.wheel(0, 120);
  await world.time.sees(async () => expectMore(await down(), 0, "the mouse wheel"));
  // Up again: the wheel may have been to the end of it, and there is nothing below that.
  await screen.page.mouse.wheel(0, -10_000);
  await world.time.sees(async () => {
    if ((await down()) !== 0) throw new Error("It doesn't go back to its top with the mouse wheel");
  });
  // By Tab, as somebody does who has no mouse: it is a stop of its own while there is more of it.
  for (let presses = 0; !(await middle.evaluate((el) => (el as unknown as { matches(selector: string): boolean }).matches(":focus"))); presses++) {
    if (presses > 40) throw new Error("Tab never gets to the middle of it");
    await screen.key("Tab");
  }
  const from = await down();
  await screen.key("Down");
  await world.time.sees(async () => expectMore(await down(), from, "the keyboard"));
}
function expectMore(now: number, was: number, how: string): void {
  if (now <= was) throw new Error(`It doesn't scroll with ${how}: it is ${now} px down, and was ${was}`);
}
