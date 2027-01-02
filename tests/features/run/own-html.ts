/**
 * HTML of the streamer's own, by the words a scenario has for it: what "a red bar" is, which place of a theme "Goal bar" is, and the
 * editor they change it in (the app's own, apps/desktop place-draft.ts) with no page round it.
 */
import { createPlaceDraft, type PlaceDraft } from "../../../apps/desktop/src/renderer/overlays/place-draft.js";
import { themeRouteOf } from "../../../apps/desktop/src/renderer/overlays/look-routes.js";
import { font, png } from "../../../packages/core/src/assets/fixtures.js";
import { STARTER_ALERT_IDS } from "../../../packages/core/src/starter-rules/index.js";
import type { LookMeasured } from "../../../packages/player/src/looks/looks.js";
import { builtInLook, emptyLook } from "../../../packages/core/src/widget-looks/built-in.js";
import {
  ALERT_TYPES,
  isLookWidgetType,
  LOOK_TYPES,
  LOOKS_ON_STAGES,
  lookPlaceKey,
  lookPlaceOf,
  lookPlaceType,
  type LookContent,
  type LookDetail,
  type LookFile,
  type LookFrom,
  type LookPlace,
  type LookType,
  type OverlayThemeId,
  type OwnTheme,
  type OwnThemeSaveResult,
} from "../../../packages/protocol/src/index.js";
import { aPngOf } from "./theme-files.js";
import { kindNames, namesOf } from "./overlay-page.js";
import { sourceOf } from "./own-looks.js";
import type { Client, World } from "./world.js";

export const BUILT_IN = "the built-in HTML";

// ------------------------------------------------------------ which place

const typeCalled = (name: string): LookType | undefined =>
  name === "Alert card" || name === "Alerts"
    ? "alert"
    : LOOK_TYPES.find((type) => (isLookWidgetType(type) ? kindNames(type).includes(name) : LOOKS_ON_STAGES[type] === name));
/** By its name, so that the story can still speak of a widget that is gone. */
const once = new WeakMap<World, Map<string, LookPlace>>();
/** "Goal bar" is every goal bar, "New roof" the one of that name, "Cheer" an alert, and "Cheer, 1,000 or more" a size of it. */
export async function placeCalled(world: World, name: string): Promise<LookPlace> {
  const type = typeCalled(name);
  if (type) return { kind: "type", type };
  const client = await world.client();
  const [, alert = name, size] = /^([^,]+), (.*)$/.exec(name) ?? [];
  const key = ALERT_TYPES.find(({ label }) => label === alert)?.key;
  if (key) {
    const id = STARTER_ALERT_IDS[key];
    if (size === undefined) return { kind: "alert", alert: id, variation: null };
    const { variations } = await client.request("alerts.get", { id });
    const words = ({ min, max }: { min: number; max: number | null }): string =>
      max === null ? `${min.toLocaleString("en-GB")} or more` : `${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}`;
    const one = variations.find((it) => words(it) === size);
    if (!one) throw new Error(`${alert} has no size "${size}". It has: ${variations.map(words).join(" · ") || "none"}`);
    return { kind: "alert", alert: id, variation: one.number! };
  }
  const { layouts } = await client.request("overlayLayouts.get", {});
  for (const { id } of layouts) {
    const { widgets } = await client.request("overlayWidgets.list", { layout: id });
    const it = widgets.find((widget) => isLookWidgetType(widget.type) && namesOf(widget).includes(name));
    if (!it || !isLookWidgetType(it.type)) continue;
    const place: LookPlace = { kind: "widget", type: it.type, widget: it.id };
    once.set(world, (once.get(world) ?? new Map<string, LookPlace>()).set(name, place));
    return place;
  }
  const gone = once.get(world)?.get(name);
  if (gone) return gone;
  throw new Error(`Nothing with HTML is called "${name}"`);
}
/** The widget of this kind on my overlay, as a place of its own. */
async function onlyOneOf(world: World, name: string): Promise<LookPlace> {
  const type = typeCalled(name);
  const client = await world.client();
  const { defaultLayout } = await client.request("overlayLayouts.get", {});
  const { widgets } = await client.request("overlayWidgets.list", { layout: defaultLayout });
  const [it, ...more] = widgets.filter((widget) => widget.type === type);
  if (!it || !type || !isLookWidgetType(type) || more.length > 0) throw new Error(`There are ${more.length + (it ? 1 : 0)} of "${name}" on my overlay`);
  return { kind: "widget", type, widget: it.id };
}
/** Every place a sentence means: one, or each kind of widget. */
export async function placesCalled(world: World, name: string): Promise<LookPlace[]> {
  const every = (types: readonly LookType[]): LookPlace[] => types.map((type) => ({ kind: "type", type }));
  if (name === "every widget and alerts") return every(LOOK_TYPES);
  if (name === "every widget") return every(LOOK_TYPES.filter((type) => type !== "alert"));
  return [await placeCalled(world, name)];
}

// ------------------------------------------------------------ what it is called

const COLOURS = ["red", "blue", "green", "gold", "plain"];
const NUMBER = /^[\d,]+$/;
/** The least there can be of a kind, with these words in its CSS: two of another name are never the same. */
function plain(type: LookType, name: string): LookContent {
  const { html, css } = emptyLook(type);
  const colour = COLOURS.find((one) => name.includes(` ${one} `));
  return { html, css: `/* ${name.replaceAll("*/", "")} */\n${css}${colour && colour !== "plain" ? `body {\n  background: ${colour};\n}\n` : ""}`, files: [] };
}
const nested = (deep: number): string => "<b>".repeat(deep) + "x" + "</b>".repeat(deep);
/** What stands on line 4, after three lines there is nothing wrong with. */
const ON_LINE_4: Readonly<Record<string, string>> = {
  "a script": '<script>document.title = "mine"</script>',
  "something that runs when it is clicked": '<p onclick="go()">Press me</p>',
  "something that runs when a picture is missing": '<img alt="" onerror="go()">',
  "a link that runs a script": '<a href="javascript:go()">Press me</a>',
  "a picture from the internet": '<img src="https://example.com/wood.png" alt="">',
  "styles from the internet": '<link rel="stylesheet" href="https://example.com/mine.css">',
  "another web page": '<iframe src="https://example.com"></iframe>',
  "a form": '<form action="https://example.com"></form>',
  "a video or a sound from a file": '<video src="wood.mp4"></video>',
  "a picture that isn't one of its own": '<img src="wood.png" alt="">',
  "parts inside each other 65 deep": nested(65),
};
const three = (type: LookType): string => [...emptyLook(type).html.split("\n"), "<p>One</p>", "<p>Two</p>", "<p>Three</p>"].slice(0, 3).join("\n");
const partsIn = (html: string): number => html.split(/<[a-z]/).length - 1;

const added = new WeakMap<World, Map<string, string>>();
/** A browser finds no picture in one that is no more than a header, so the real overlay has one it can draw. */
const contentOf = (world: World, name: string, nth: number): Buffer =>
  !name.endsWith(".png") ? font("ttf") : world.realOverlay.isUsed ? aPngOf(name) : png(8, 8, { seed: nth });
/** A picture or a font of mine that the HTML has, by its name in it. */
async function fileOf(world: World, name: string): Promise<LookFile> {
  const all = added.get(world) ?? new Map<string, string>();
  added.set(world, all);
  let asset = all.get(name);
  if (asset === undefined) {
    const nth = all.size + 1;
    const file = await (await world.disk()).write(`D:\\My HTML\\${name}`, contentOf(world, name, nth));
    const answer = await world.time.during((await world.client()).request("assets.import", { path: file, name: name.replace(/\.\w+$/, "") }));
    if (!answer.added) throw new Error(`The file "${name}" can't be added: ${JSON.stringify(answer)}`);
    asset = answer.asset.id;
    all.set(name, asset);
  }
  return { name, asset };
}
const showsPicture = (name: string): string => `<img src="${name}" alt="">`;
const usesFont = (name: string): string => `@font-face {\n  font-family: Mine;\n  src: url(${name});\n}\np {\n  font-family: Mine;\n}\n`;

/** Nothing of ShowSteward's is called this, so a card that is was drawn by HTML of mine. */
export const MY_CARD = "my-card";

type Makes = (world: World, base: LookContent, type: LookType) => LookContent | Promise<LookContent>;
const SPECIAL: Readonly<Record<string, Makes>> = {
  "a gold edge on .mod": (_world, { html, css }) => ({ html, css: `${css}.mod {\n  border-left: 6px solid gold;\n}\n`, files: [] }),
  "a font from the internet on line 4 of its CSS": (_world, { html }) => ({
    html,
    css: "p {\n  margin: 0;\n}\n@font-face { font-family: Far; src: url(https://example.com/far.woff2); }\n",
    files: [],
  }),
  "a card in the theme's own colours": (_world, { css }) => ({
    html: `<div class="${MY_CARD}">\n  <p>{main}</p>\n  <p>{title}</p>\n</div>`,
    css: `${css}.${MY_CARD} {\n  width: 600px;\n  background: var(--ss-card);\n  border: var(--ss-border);\n  border-width: 40px;\n}\n`,
    files: [],
  }),
  "a movement that never stops": (_world, { html, css }) => ({
    html,
    css: `${css}@keyframes there-and-back {\n  50% {\n    transform: translateX(20px);\n  }\n}\np {\n  animation: there-and-back 2s infinite;\n}\n`,
    files: [],
  }),
  "only the goal bar's values, with no styling": () => emptyLook("goal"),
  "a blur and a shadow": (_world, { html, css }) => ({ html, css: `${css}p {\n  filter: blur(1px);\n  box-shadow: 0 0 20px red;\n}\n`, files: [] }),
  "a video tilted and rounded": (_world, { html, css }) => ({
    html,
    css: `${css}.ss-video {\n  border-radius: 24px;\n  transform: rotate(-4deg);\n}\n`,
    files: [],
  }),
  // Each line is as high as that, and the newest is at the bottom.
  "lines 30 px taller than the box": () => ({
    html: '<p each="message"><b>{name}</b> {message}</p>',
    css: "body {\n  display: flex;\n  flex-direction: column;\n  justify-content: flex-end;\n  height: 100vh;\n}\np {\n  flex: none;\n  margin: 0;\n  height: calc(100vh + 30px);\n  background: #222;\n  color: white;\n}\n",
    files: [],
  }),
  // The newest message stays whole at the end that is chosen for it, and the others leave at the other.
  "the newest message where I want it": () => ({
    html: '<p each="message"><b>{name}</b> {message}</p>',
    css: 'body {\n  display: flex;\n  flex-direction: column;\n  justify-content: flex-end;\n  height: 100vh;\n  margin: 0;\n  overflow: hidden;\n}\nbody[data-newest="top"] {\n  justify-content: flex-start;\n}\np {\n  flex: none;\n  margin: 0;\n  color: white;\n  font: 32px serif;\n}\n',
    files: [],
  }),
  "a cover, and a way out": (_world, { html, css }) => ({
    html: `{cover}\n${html}`,
    css: `${css}.ss-cover {\n  width: 64px;\n  height: 64px;\n}\n@keyframes away {\n  to {\n    opacity: 0;\n  }\n}\n.leaving p {\n  animation: away 400ms forwards;\n}\n`,
    files: [],
  }),
  "emotes that rise": () => ({
    html: '<div class="rises" each="emote">{emote}</div>',
    css: ".ss-picture {\n  height: calc(var(--size) * 1px);\n}\n@keyframes rises {\n  from {\n    transform: translateY(80vh);\n  }\n}\n.rises {\n  animation: rises calc(var(--seconds) * 1s) linear both;\n}\n",
    files: [],
  }),
  "words of 40 px": () => ({ html: "<p>{text}</p>", css: "p {\n  margin: 0;\n  font-size: 40px;\n}\n", files: [] }),
  "bars instead of slices": (_world, { css }) => ({
    html: '<p class="bar" each="slice">{choice}</p>\n<p>{result}</p>',
    css: `${css}.bar {\n  transform: translateX(calc(var(--turn) * 10px));\n}\n.bar.won {\n  color: gold;\n}\n`,
    files: [],
  }),
  "hearts after 1 second and the sound Fanfare after half a second": (_world, { html, css }) => ({
    html: `${html}\n<ss-effect kind="hearts" from="top" count="60" at="1s"></ss-effect>\n<ss-sound name="fanfare" at="0.5s"></ss-sound>`,
    css,
    files: [],
  }),
  "a drawing made of shapes": (_world, { html, css }) => ({
    html: `${html}\n<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="red"></circle><path d="M0 0L10 10" stroke="blue"></path></svg>`,
    css,
    files: [],
  }),
  "a picture I added to it": async (world, { html, css }) => ({ html: `${html}\n${showsPicture("wood.png")}`, css, files: [await fileOf(world, "wood.png")] }),
  "a font I added to it": async (world, { html, css }) => ({ html, css: css + usesFont("mine.ttf"), files: [await fileOf(world, "mine.ttf")] }),
  "20 pictures and fonts": async (world, { html, css }) => {
    const files = [await fileOf(world, "mine.ttf")];
    for (let nth = 1; nth < 20; nth++) files.push(await fileOf(world, `picture-${nth}.png`));
    const pictures = files.slice(1).map(({ name }) => showsPicture(name));
    return { html: [html, ...pictures].join("\n"), css: css + usesFont("mine.ttf"), files };
  },
  "exactly 64 KB": (_world, base) => long(base, 64 * 1024),
  "just over 64 KB": (_world, base) => long(base, 64 * 1024 + 1),
  "2,000 parts": (_world, base) => many(base, 2_000),
  "2,001 parts": (_world, base) => many(base, 2_001),
  "parts inside each other 64 deep": (_world, { css }, type) => ({ html: `${three(type)}\n${nested(64)}`, css, files: [] }),
};
/** What the preview finds out about HTML of this name. Nothing here is drawn, so the story says it. */
const COSTS: readonly { called: RegExp; cost: (found: string) => LookMeasured }[] = [
  { called: /^one that takes ([\d.]+) ms to draw$/, cost: (ms) => ({ ms: Number(ms), cut: 0, blank: false }) },
  {
    called: /^a big blur on (\S+) that drops frames as it moves$/,
    cost: (on) => ({ ms: 1, cut: 0, blank: false, moves: { fps: 31, still: 60, cause: { what: "blur", on } } }),
  },
  { called: /^a bar (\d+) px taller than its box$/, cost: (px) => ({ ms: 1, cut: Number(px), blank: false }) },
];
/** All of it plain letters, so as many bytes as letters. */
const long = ({ html, css }: LookContent, bytes: number): LookContent => ({
  html: `${html}<!--${"x".repeat(bytes - html.length - css.length - 7)}-->`,
  css,
  files: [],
});
const many = ({ html, css }: LookContent, parts: number): LookContent => ({ html: html + "<b></b>".repeat(parts - partsIn(html)), css, files: [] });

/** HTML a story has met that isn't made here: what an assistant suggested, what came in a file. By its name and kind. */
const met = new WeakMap<World, Map<string, LookContent>>();
const metBy = (world: World): Map<string, LookContent> => {
  const all = met.get(world) ?? new Map<string, LookContent>();
  met.set(world, all);
  return all;
};
export const meetsHtml = (world: World, name: string, type: LookType, content: LookContent): void => void metBy(world).set(`${type}/${name}`, content);

/** What this is: "a red bar". Never `the built-in HTML`, which is a theme's. */
export async function htmlCalled(world: World, name: string, type: LookType): Promise<LookContent> {
  const known = metBy(world).get(`${type}/${name}`);
  if (known) return known;
  const made = await makes(world, name, type);
  meetsHtml(world, name, type, made);
  for (const { called, cost } of COSTS) {
    const [, found] = called.exec(name) ?? [];
    if (found !== undefined) world.overlay.troubles.costs.set(sourceOf(made), cost(found));
  }
  return made;
}
async function makes(world: World, name: string, type: LookType): Promise<LookContent> {
  const special = SPECIAL[name];
  if (special) return special(world, plain(type, name), type);
  const [, bad = ""] = /^(.*) on line 4$/.exec(name) ?? [];
  if (bad) {
    const line = ON_LINE_4[bad];
    if (line === undefined) throw new Error(`Say what "${bad}" is in HTML, in run/own-html.ts`);
    return { html: `${three(type)}\n${line}`, css: emptyLook(type).css, files: [] };
  }
  if (NUMBER.test(name) || (name.startsWith("the ") && !/^the (?:newer )?suggested HTML$/.test(name)))
    throw new Error(`Nothing in the story before this is "${name}"`);
  return plain(type, name);
}
const isSame = (one: Pick<LookContent, "html" | "css">, other: Pick<LookContent, "html" | "css">): boolean => one.html === other.html && one.css === other.css;
/** What a scenario would call it. */
export function nameOf(world: World, type: LookType, it: Pick<LookContent, "html" | "css">, look?: OverlayThemeId): string {
  if (look && isSame(it, builtInLook(type, look))) return BUILT_IN;
  // What it was called last: a file's own HTML is "the file's HTML" from then on.
  const [found] = [...metBy(world)].findLast(([key, content]) => key.startsWith(`${type}/`) && isSame(content, it)) ?? [];
  return found?.slice(type.length + 1) ?? `HTML nobody has named: ${JSON.stringify(it).slice(0, 200)}`;
}

/** All the HTML the story has a name for that is in these words, as an assistant is told it. */
export const htmlIn = (world: World, type: LookType, words: string): string[] =>
  [...metBy(world)].flatMap(([key, { css }]) =>
    key.startsWith(`${type}/`) && words.includes(JSON.stringify(css).slice(1, -1)) ? [key.slice(type.length + 1)] : [],
  );

/** A picture of mine, as the Image widget has one. */
export const pictureOfMine = async (world: World): Promise<string> => (await fileOf(world, "Village.png")).asset;

// ------------------------------------------------------------ in a theme of mine

export async function myTheme(world: World, id: string): Promise<OwnTheme> {
  const { themes } = await (await world.client()).request("overlayThemes.list", {});
  const theme = themes.find((one) => one.id === id);
  if (!theme) throw new Error(`The theme ${id} isn't one of mine, so it has no HTML of its own`);
  return theme;
}
const drawnBy = (theme: OwnTheme, type: LookType): OverlayThemeId => (type === "alert" ? theme.alertSet : theme.look);

/** What is there, saved or not. Null: none of its own. */
export async function lookIn(world: World, theme: string, place: LookPlace): Promise<LookDetail | null> {
  return (await (await world.client()).request("widgetLooks.open", { theme, place })).look;
}
/** What the theme draws this with, as it is saved. A place with none of its own has that of its kind. */
export async function savedIn(world: World, id: string, name: string): Promise<{ own: boolean; html: string }> {
  const theme = await myTheme(world, id);
  const place = await placeCalled(world, name);
  const type = lookPlaceType(place);
  const own = await lookIn(world, id, place);
  if (own?.named) return { own: true, html: nameOf(world, type, own.current, drawnBy(theme, type)) };
  const { builtIn } = await (await world.client()).request("widgetLooks.open", { theme: id, place });
  return { own: false, html: nameOf(world, type, builtIn, drawnBy(theme, type)) };
}
/** Newest first. */
export async function versionsOf(world: World, id: string, name: string): Promise<{ version: string; HTML: string; from: string }[]> {
  const theme = await myTheme(world, id);
  const place = await placeCalled(world, name);
  const type = lookPlaceType(place);
  const look = await lookIn(world, id, place);
  if (!look?.named) return [];
  const client = await world.client();
  const all = [];
  for (const { number, from } of look.versions) {
    const { version } = await client.request("widgetLooks.version", { id: look.id, number });
    const start = /^From (version \d+)$/.exec(from ?? "")?.[1] ?? "";
    all.push({ version: String(number), HTML: nameOf(world, type, version, drawnBy(theme, type)), from: start });
  }
  return all;
}

// ------------------------------------------------------------ my window: the editor

/** What has been changed in it and isn't saved, by its place. Gone with the window. */
interface Desk {
  readonly drafts: Map<string, PlaceDraft>;
  readonly changed: Map<string, LookContent | null>;
}
const desks = new WeakMap<Client, Map<string, Desk>>();
async function deskOf(world: World, theme: string): Promise<Desk> {
  const client = await world.client();
  const all = desks.get(client) ?? new Map<string, Desk>();
  desks.set(client, all);
  const desk = all.get(theme) ?? { drafts: new Map<string, PlaceDraft>(), changed: new Map<string, LookContent | null>() };
  all.set(theme, desk);
  return desk;
}
async function draftOf(world: World, theme: string, place: LookPlace): Promise<PlaceDraft> {
  const { drafts } = await deskOf(world, theme);
  const key = lookPlaceKey(place);
  const open = drafts.get(key);
  if (open) return open;
  const client = await world.client();
  const { look } = await client.request("widgetLooks.open", { theme, place });
  const made = createPlaceDraft(look, {
    start: (content, from) => client.request("widgetLooks.start", { theme, place, content, ...(from ? { from } : {}) }),
    saveDraft: (change) => client.request("widgetLooks.saveDraft", change),
    dropDraft: (it) => client.request("widgetLooks.dropDraft", it),
    read: (id) => client.request("widgetLooks.get", { id }).catch(() => null),
    words: (err) => (err as Error).message,
    arrived: () => undefined,
  });
  world.after(() => made.stop(false));
  drafts.set(key, made);
  return made;
}
/**
 * Changed, and not saved yet: what can't be kept says why. Null: back to what it has without any of its own. `now`: just this moment, so
 * ShowSteward hasn't been told yet.
 */
export async function changeHtml(
  world: World,
  theme: string,
  place: LookPlace,
  content: LookContent | null,
  from?: LookFrom,
  now = false,
): Promise<true | string> {
  const draft = await draftOf(world, theme, place);
  draft.set(content, from);
  (await deskOf(world, theme)).changed.set(lookPlaceKey(place), content);
  return now ? true : world.time.during(draft.flush());
}
/** My window is told that this was changed somewhere else, as every window is. */
export async function hearsOf(world: World, theme: string, place: LookPlace): Promise<void> {
  (await deskOf(world, theme)).drafts.get(lookPlaceKey(place))?.heard(await lookIn(world, theme, place));
}
/** What I am in the middle of changing in it: in the page I have open, or with no page round it. */
export async function changingNow(world: World, theme: string): Promise<LookPlace | null> {
  const studio = world.windows.at("studio");
  const open = studio && themeRouteOf(new URL(studio.page.url()).hash);
  const [key] = (await deskOf(world, theme)).changed.keys();
  return open?.at ?? (key === undefined ? null : lookPlaceOf(key));
}
/** What `I change the HTML of …` changes it to. */
export async function toHtml(world: World, theme: string, place: LookPlace, name: string): Promise<{ content: LookContent | null; from?: LookFrom }> {
  const [, number] = /^version (\d+)$/.exec(name) ?? [];
  if (name === "the same as the others" || (name === BUILT_IN && place.kind === "type")) return { content: null };
  if (number === undefined) return { content: await htmlCalled(world, name, lookPlaceType(place)) };
  const look = await lookIn(world, theme, place);
  const { version } = await (await world.client()).request("widgetLooks.version", { id: look!.id, number: Number(number) });
  return { content: { html: version.html, css: version.css, files: version.files }, from: { kind: "version", number: Number(number) } };
}
/** Everything that isn't saved in it, in one go: what I changed here, and what was waiting from before. */
export async function saveTheme(world: World, id: string): Promise<OwnThemeSaveResult> {
  const client = await world.client();
  const theme = await myTheme(world, id);
  const desk = await deskOf(world, id);
  const { looks } = await client.request("widgetLooks.list", {});
  for (const { home, named, draftAt } of looks)
    if (home.theme === id && (!named || draftAt !== null) && !desk.changed.has(lookPlaceKey(home.place))) {
      const draft = await draftOf(world, id, home.place);
      desk.changed.set(lookPlaceKey(home.place), draft.state().look?.draft ?? null);
    }
  const { name, parts, picture, font: own, knobs } = theme;
  const html = [...desk.changed].map(([key, content]) => {
    const { look } = desk.drafts.get(key)!.state();
    const place = lookPlaceOf(key)!;
    return look && content ? { place, look: look.id, revision: look.revision, hash: look.check.hash } : { place, look: null, revision: look?.revision ?? null };
  });
  const answer = await client.request("overlayThemes.save", { id, name, parts, picture, font: own, knobs, keepFiles: true, html, readAt: theme.updated });
  // As the editor does: what it has now is read again, and what wasn't saved is still on the page.
  await Promise.all([...desk.changed.keys()].map((key) => desk.drafts.get(key)!.reread()));
  if (answer.ok) desk.changed.clear();
  return answer;
}
export async function throwAway(world: World, theme: string): Promise<unknown> {
  const client = await world.client();
  for (const draft of (await deskOf(world, theme)).drafts.values()) draft.stop(false);
  desks.get(client)!.delete(theme);
  return client.request("overlayThemes.discard", { id: theme });
}
/** By its place: what ShowSteward keeps for me, or what only my window has since somebody else changed it too. */
export async function unsavedIn(world: World, id: string): Promise<Map<string, LookContent>> {
  const client = await world.client();
  const { looks } = await client.request("widgetLooks.list", {});
  const all = new Map<string, LookContent>();
  for (const one of looks.filter(({ home, draftAt }) => home.theme === id && draftAt !== null)) {
    const { draft } = await client.request("widgetLooks.get", { id: one.id });
    all.set(lookPlaceKey(one.home.place), draft!);
  }
  const desk = await deskOf(world, id);
  for (const [key, draft] of desk.drafts) {
    const mine = desk.changed.get(key);
    if (draft.state().clash && mine) all.set(key, mine);
  }
  return all;
}
/** Saved in the theme before the story. */
export async function hasHtml(world: World, theme: string, name: string, html: string): Promise<void> {
  // "HTML for just this goal bar": the one on my overlay, and none of the others of its kind.
  const isForOne = /^HTML for just this /.test(html);
  for (const place of isForOne ? [await onlyOneOf(world, name)] : await placesCalled(world, name)) {
    const { content, from } = await toHtml(world, theme, place, isForOne ? "my own HTML" : html);
    if (content === null && !(await lookIn(world, theme, place))) continue;
    const kept = await changeHtml(world, theme, place, content, from);
    if (kept !== true) throw new Error(`"${html}" can't be kept for "${name}": ${kept}`);
  }
  await savesIt(world, theme);
}
/** Saved, and it is an error when it isn't. */
export async function savesIt(world: World, theme: string): Promise<void> {
  const answer = await world.time.during(saveTheme(world, theme));
  if (!answer.ok) throw new Error(`The theme can't be saved: ${answer.reason}`);
  await world.time.settle();
}
