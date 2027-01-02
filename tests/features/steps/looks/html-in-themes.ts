/** "HTML for Goal bar" of a theme of mine, and of a theme in a file: what a scenario's tables call it, and what it is. */
import { lookPlaceType, type LookContent, type LookPlace, type LookType, type OwnTheme } from "../../../../packages/protocol/src/index.js";
import { emptyLook } from "../../../../packages/core/src/widget-looks/built-in.js";
import { changeHtml, htmlCalled, lookIn, meetsHtml, nameOf, placeCalled, savedIn, savesIt, versionsOf } from "../../run/own-html.js";
import { ME } from "../../run/people.js";
import { alsoInItsFile } from "../../run/theme-files.js";
import type { World } from "../../run/world.js";
import { alsoInATheme } from "../shared/my-themes.js";
import { widgetsAreThere } from "../shared/own-html.js";
import { alsoInAThemesFile } from "../shared/theme-files.js";
import { came } from "./html-from-a-file.js";
import { slowFor } from "./html-trouble.js";
// What it calls somebody's HTML in a file comes before the names any HTML can have here.
import "./theme-page-in-a-browser.js";

const FOR = /^HTML for (.+?)(, version before)?$/;
/** Nothing of its own there. */
const NONE = ["none", "the built-in"];
const FOR_ONE = ", for that one goal";
const SLOWED = "off, as it slowed my stream";
const WAITS = "waiting for me to look at it";
/** Longer than a widget may be slow on stream. */
const TOO_LONG = 17_000;

const lines = (count: number, last: string): string => [...Array.from({ length: count - 1 }, (_, i) => `<p>${i + 1}</p>`), last].join("\n");
/** As it is written there, or by what a scenario calls it: "mine", "red", "with a button that runs code, on line 12". */
async function contentCalled(world: World, is: string, type: LookType): Promise<LookContent> {
  const line = Number(/ on line (\d+)$/.exec(is)?.[1] ?? 4);
  const own = is.replace(FOR_ONE, "");
  const html = is.includes("<")
    ? is
    : is.startsWith("mine, with my channel")
      ? lines(line, `<p>${ME.name}</p>`)
      : is.startsWith("with a button that runs code")
        ? lines(line, '<button onclick="go()">Press me</button>')
        : null;
  if (html === null) return htmlCalled(world, own === "mine" ? "my own HTML" : own, type);
  const content = { html, css: is.includes("<") ? "" : emptyLook(type).css, files: [] };
  meetsHtml(world, is, type, content);
  return content;
}
const plain = (text: string): string => text.replaceAll("\r\n", "\n").trim();
/** Where the HTML itself is written in the scenario, that says nothing of its CSS. */
async function isIt(world: World, found: Pick<LookContent, "html" | "css">, is: string, type: LookType): Promise<boolean> {
  const { html, css } = await contentCalled(world, is, type);
  return plain(found.html) === plain(html) && (is.includes("<") || plain(found.css) === plain(css));
}

// ------------------------------------------------------------ in a theme of mine

/** "Nether fund" is a goal bar on my overlay, whose HTML is for that one and no other. */
async function goalCalled(world: World, label: string): Promise<LookPlace> {
  await world.overlay.hasWidget("goal");
  const client = await world.client();
  const { defaultLayout: layout } = await client.request("overlayLayouts.get", {});
  const { widgets } = await client.request("overlayWidgets.list", { layout });
  const { id } = widgets.find((widget) => widget.type === "goal")!;
  await world.puts(() => client.request("overlayWidgets.setProps", { layout, id, props: { label }, merge: true }));
  return placeCalled(world, label);
}
/** It went on stream, and was too much for it: then the theme that was there before came back. */
async function slowsMyStream(world: World, theme: OwnTheme, name: string): Promise<void> {
  const { theme: was } = await (await world.client()).request("overlayTheme.get", {});
  await world.puts((client) => client.request("overlayTheme.use", { theme: theme.id }));
  await world.overlay.ready();
  await slowFor(world, name, TOO_LONG);
  const look = await lookIn(world, theme.id, await placeCalled(world, name));
  if (look?.fault?.kind !== "slow") throw new Error(`The HTML of "${name}" didn't slow my stream: is there anything of it on show?`);
  await world.puts((client) => client.request("overlayTheme.use", { theme: was }));
}
alsoInATheme({
  async set(world, theme, what, is) {
    // In a table of themes: every one of these has mine.
    if (what === "HTML for") {
      for (const one of is.split(", ")) await this.set(world, theme, `HTML for ${one}`, "mine");
      return true;
    }
    const [, name, before] = FOR.exec(what) ?? [];
    if (name === undefined || before) return false;
    if (NONE.includes(is)) return true;
    await widgetsAreThere(world);
    const place = is.endsWith(FOR_ONE) ? await goalCalled(world, name) : await placeCalled(world, name);
    const type = lookPlaceType(place);
    if (is === WAITS) {
      await came(world, theme.name, name, await htmlCalled(world, "somebody's bar", type));
      return true;
    }
    const kept = await changeHtml(world, theme.id, place, await contentCalled(world, is === SLOWED ? "mine" : is, type));
    if (kept !== true) throw new Error(`"${is}" can't be kept for "${name}": ${kept}`);
    await savesIt(world, theme.id);
    if (is === SLOWED) await slowsMyStream(world, theme, name);
    return true;
  },
  async get(world, theme, what, is) {
    const [, name, before] = FOR.exec(what) ?? [];
    if (name === undefined) return undefined;
    if (before) return (await versionsOf(world, theme.id, name))[1]?.HTML ?? "none";
    const { own, html } = await savedIn(world, theme.id, name);
    if (!own) return NONE.includes(is) ? is : "none";
    if (NONE.includes(is)) return html;
    const place = await placeCalled(world, name);
    const { current } = (await lookIn(world, theme.id, place))!;
    return (await isIt(world, current, is, lookPlaceType(place))) ? is : html;
  },
});

// ------------------------------------------------------------ in a theme's file

const typeOf = async (world: World, name: string): Promise<LookType> => lookPlaceType(await placeCalled(world, name));
alsoInItsFile(async (what, is, now, world) => {
  const [, name] = FOR.exec(what) ?? [];
  if (name === undefined) return null;
  if (NONE.includes(is)) return now;
  const type = await typeOf(world, name);
  const { html, css } = await contentCalled(world, is, type);
  // A file has one for each kind: written again, it has the newer.
  const others = (now.looks ?? []).filter((look) => look.type !== type);
  return { ...now, looks: [...others, { type, name, html, css, files: [] }] };
});
alsoInAThemesFile(async ({ looks }, what, is, _text, world) => {
  const [, name] = FOR.exec(what) ?? [];
  if (name === undefined) return undefined;
  const type = await typeOf(world, name);
  const found = looks.find((look) => look.type === type);
  if (!found) return NONE.includes(is) ? is : "none";
  if (NONE.includes(is)) return nameOf(world, type, found);
  return (await isIt(world, found, is, type)) ? is : nameOf(world, type, found);
});
