/** Themes that come and go in files: one that somebody sent me, and one of mine for somebody else. */
import { existsSync } from "node:fs";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { expect } from "vitest";
import { readThemeFile } from "../../../../packages/core/src/overlay/theme-file.js";
import { readThemePage } from "../../../../packages/core/src/overlay/theme-page.js";
import { addedToast } from "../../../../apps/desktop/src/renderer/overlays/theme-share-format.js";
import { leftOutText, withoutWords } from "../../../../apps/desktop/src/renderer/widget-looks/arriving-format.js";
import { themeFileName, themePageFileName, type ThemeExportKind } from "../../../../packages/protocol/src/index.js";
import { Then, When } from "../../run/steps.js";
import type { ThemeLook } from "../../run/theme-looks.js";
import { saysOf, settingOf } from "../../run/theme-looks.js";
import { isPage, themeInAFile } from "../../run/theme-files.js";
import type { Client, World } from "../../run/world.js";
import { inAFile } from "./a-file.js";
import { myTheme } from "./my-themes.js";

// ------------------------------------------------------------ adding one

type Clash = "keep-both" | "replace";
const ANSWERS: Readonly<Record<string, Clash>> = { "Keep both": "keep-both", "Replace mine with this one": "replace" };
/** As the page adds it: the words of what it says then, and "Undo" beside them. */
async function adds(world: World, client: Client, file: string, clash: Clash, looks: readonly string[]): Promise<{ message: string; reason?: string }> {
  const { theme: inUse } = await client.request("overlayTheme.get", {});
  const before = await client.request("overlayThemes.inspect", { path: file });
  const { theme, replaced, leftOut } = await client.request("overlayThemes.import", { path: file, clash, looks: [...looks] });
  world.undo = (it) => it.request("overlayThemes.undoImport", { id: theme.id });
  const without = leftOutText(leftOut);
  const all = before.ok ? (before.looks ?? []).length : 0;
  return {
    message: addedToast({ name: theme.name, replaced }, before.ok && before.clash !== null, theme.id === inUse, withoutWords(leftOut.length, all)),
    ...(without === undefined ? {} : { reason: without }),
  };
}
/** The HTML in a file that I have looked at and kept, as it was then: by the file, and what each is for. */
const kept = new WeakMap<World, Map<string, string[]>>();
/** Kept one after another, each on its own page. What the dialog has then is asked for next. */
async function keeps(world: World, name: string, names: readonly string[]): Promise<void> {
  const file = await (await world.disk()).find(name);
  await world.does(async (client) => {
    const is = await client.request("overlayThemes.inspect", { path: file });
    if (!is.ok) throw new Error(`"${name}" can't be added: ${is.refusal.text}`);
    const all = is.looks ?? [];
    const hashes = names.map((one) => {
      const look = all.find((it) => it.name === one);
      if (!look?.hash || look.state !== "ready")
        throw new Error(`There is no "${one}" in "${name}" to keep. There is: ${all.map((it) => `${it.name} (${it.state})`).join(" · ")}`);
      return look.hash;
    });
    kept.set(world, new Map(kept.get(world)).set(file, hashes));
    return choosesTheme(world, client, file);
  });
}
When("I keep the HTML in {string} for {string}", (world: World, name: string, one: string) => keeps(world, name, [one]));
When("I keep the HTML in {string} for {string} and {string}", (world: World, name: string, one: string, other: string) => keeps(world, name, [one, other]));
/** Chosen on the Themes page: it is looked at first, and what it says of one it can't use is told; or else I am asked. */
export async function choosesTheme(world: World, client: Client, file: string): Promise<{ message?: string; reason?: string }> {
  world.question = null;
  const is = await client.request("overlayThemes.inspect", { path: file });
  if (!is.ok) return { message: is.refusal.title, reason: is.refusal.text };
  const all = is.looks ?? [];
  const mine = kept.get(world)?.get(file);
  /** Its HTML goes with it, unless a scenario says that it doesn't. */
  const looks = mine ?? all.flatMap((look) => ("hash" in look && look.hash ? [look.hash] : []));
  const add =
    (clash: Clash, those = looks) =>
    () =>
      adds(world, client, file, clash, those);
  /** Where some of it can't be used, the button says that it stays out. */
  const unfit = mine ? all.filter(({ state }) => state !== "ready").length : 0;
  const added = unfit === 0 ? "Add theme" : unfit === 1 ? "Add without it" : "Add without them";
  world.question = {
    asks: is.clash === null ? "Import a theme" : `You already have a theme called ${is.clash}`,
    answers: {
      Cancel: () => Promise.resolve(),
      ...(all.length > 0 ? { "Add without the HTML": add("keep-both", []) } : {}),
      ...(is.clash === null ? { [added]: add("keep-both") } : Object.fromEntries(Object.entries(ANSWERS).map(([words, clash]) => [words, add(clash)]))),
    },
  };
  return {};
}
/** The one of that name, or one that the story says nothing more of. */
export async function addsFrom(world: World, name: string, answer?: string): Promise<void> {
  const disk = await world.disk();
  if (!existsSync(await disk.at(name))) await themeInAFile(world, name, []);
  const file = await disk.find(name);
  let refused = false;
  await world.does(async (client) => {
    const said = await choosesTheme(world, client, file);
    refused = world.question === null;
    return said;
  });
  if (refused) return;
  const { answers } = world.question!;
  world.question = null;
  const chosen = answer ?? ("Add theme" in answers ? "Add theme" : "Keep both");
  if (!(chosen in answers)) throw new Error(`I am not asked that. I can answer: ${Object.keys(answers).join(" · ")}`);
  await world.does(() => answers[chosen]!());
}
When("I add/added the theme in {string}", (world: World, name: string) => addsFrom(world, name));
When("I add/added the theme in {string}, and answer {string}", addsFrom);

// ------------------------------------------------------------ giving one away

const KINDS: Readonly<Record<string, ThemeExportKind>> = { "Theme page": "page", "Theme file": "file" };
/** What I have switched off in the dialog, by the name of what it is for: that HTML stays at home. */
const without = new WeakMap<World, Set<string>>();
export const isLeftOut = (world: World, name: string): boolean => without.get(world)?.has(name) ?? false;
export const leavesOut = (world: World, name: string, out: boolean): void => {
  const all = without.get(world) ?? new Set<string>();
  if (out) all.add(name);
  else all.delete(name);
  without.set(world, all);
};
async function exportsTheme(world: World, name: string, as: string, to = "C:\\Users\\me\\Downloads"): Promise<void> {
  const kind = KINDS[as];
  if (!kind) throw new Error(`A theme is exported as a: ${Object.keys(KINDS).join(" · ")}`);
  const { id } = await myTheme(world, name);
  const disk = await world.disk();
  // One on a drive that has gone can't be made.
  const folder = disk.isAway(to) ? disk.real(to) : await disk.folder(to);
  const file = path.join(folder, kind === "page" ? themePageFileName(name) : themeFileName(name));
  const out = without.get(world) ?? new Set<string>();
  await world.does(async (client) => {
    const { looks } = await client.request("overlayThemes.exportCheck", { id });
    const goes = (looks ?? []).filter((look) => !out.has(look.name));
    return client.request("overlayThemes.export", { id, path: file, kind, looks: goes.map((look) => look.id), replace: true });
  });
  without.delete(world);
}
When("I export the theme {string} as a {string}", (world: World, name: string, as: string) => exportsTheme(world, name, as));
When("I export the theme {string} as a {string}, to a drive that was unplugged", async (world: World, name: string, as: string) => {
  const disk = await world.disk();
  // Its folder, as a drive itself is no place of a scenario's.
  const folder = "F:\\Themes";
  disk.goes(await disk.folder(folder), "unplugged");
  await exportsTheme(world, name, as, folder);
});
Then("no theme file is made", async (world: World) => {
  await world.time.settle();
  const { now } = await (await world.disk()).everything();
  expect([...now.keys()].filter((file) => /\.showsteward(\.html|-theme)$/.test(file))).toEqual([]);
});

// ------------------------------------------------------------ what is in a file of one

type Content = Extract<Awaited<ReturnType<typeof readThemeFile>>, { ok: true }>;
/** What else is in it, which another file of sentences knows. */
type AlsoIn = (content: Content, what: string, is: string, text: string, world: World) => Promise<string | undefined> | string | undefined;
const also: AlsoIn[] = [];
export const alsoInAThemesFile = (reads: AlsoIn): void => void also.push(reads);

async function whatIsIn(world: World, name: string, rows: readonly Record<string, string>[]): Promise<Record<string, string>[]> {
  const file = await (await world.disk()).find(name);
  const read = isPage(name) ? await readThemePage(file) : await readThemeFile(file);
  if (!read.ok) return rows.map(({ what = "" }) => ({ what, is: read.reason }));
  const { settings } = read.content;
  const look: ThemeLook = {
    from: settings.look,
    parts: settings.parts,
    picture: settings.picture?.name ?? null,
    font: settings.font?.name.replace(/\.\w+$/, "") ?? null,
  };
  const text = await readFile(file, "utf8");
  return Promise.all(
    rows.map(async ({ what = "", is = "" }) => {
      const setting = settingOf(what);
      const [, smaller] = /^a smaller copy of (.+)$/.exec(is) ?? [];
      if (setting && smaller) return { what, is: smallerThan(world, read, smaller) ? is : `${look.picture}, ${read.content.picture?.length ?? 0} bytes` };
      if (setting) return { what, is: saysOf(look, setting.part, setting.name, is) };
      for (const reads of also) {
        const found = await reads(read, what, is, text, world);
        if (found !== undefined) return { what, is: found };
      }
      throw new Error(`Say what "${what}" of a theme's file is, in steps/shared/theme-files.ts`);
    }),
  );
}
const TEN_MB = 10 * 1024 * 1024;
/** The same picture by its name, whatever kind of file the copy is. */
function smallerThan(_world: World, { content }: Content, name: string): boolean {
  const plain = (one: string): string => one.replace(/\.\w+$/, "");
  return content.picture !== null && content.picture.length <= TEN_MB && plain(content.settings.picture?.name ?? "") === plain(name);
}
inAFile(".showsteward.html", whatIsIn);
inAFile(".showsteward-theme", whatIsIn);
