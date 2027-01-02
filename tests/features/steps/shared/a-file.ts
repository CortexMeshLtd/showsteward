/** What is in a file ShowSteward has written, or one a scenario speaks of by name. */
import { readFile } from "node:fs/promises";
import { expect } from "vitest";
import { looksLikeZip, openZipFile } from "../../../../packages/core/src/zip/index.js";
import { PEOPLE } from "../../run/people.js";
import { Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** Words as another program on Windows reads them: its own old letters, unless the file says that it is UTF-8. */
export const asOpened = (content: Buffer, isUtf8: boolean): string => new TextDecoder(isUtf8 ? "utf-8" : "windows-1252").decode(content);
const UTF8_MARK = Buffer.from("\uFEFF");

/** A sheet as a spreadsheet opens it: commas between, and quotes round what has one in it. */
function sheet(text: string): Record<string, string>[] {
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const letter = text[i]!;
    const row = rows.at(-1)!;
    if (letter === '"') {
      if (quoted && text[i + 1] === '"') row[row.length - 1] += text[++i]!;
      else quoted = !quoted;
    } else if (letter === "," && !quoted) row.push("");
    else if (letter === "\n" && !quoted) rows.push([""]);
    else if (letter !== "\r" || quoted) row[row.length - 1] += letter;
  }
  const [heads = [], ...lines] = rows.filter((row) => row.length > 1 || row[0] !== "");
  return lines.map((line) => Object.fromEntries(heads.map((head, i) => [head, line[i] ?? ""])));
}

/** What a kind of file has in it, for a table of a part's own. By the ending of its name, or the whole of it. */
type Reads = (world: World, name: string, rows: Under["rows"]) => Promise<Under["rows"]>;
const kinds = new Map<string, Reads>();
/** Gives back the rows with what the file really has: they are compared. `heading`: only for a table with that column, where another part reads the same file. */
export function inAFile(kind: string, reads: Reads, heading = ""): void {
  const key = heading ? `${kind} | ${heading}` : kind;
  if (kinds.has(key)) throw new Error(`What is in a "${key}" has code twice`);
  kinds.set(key, reads);
}
inAFile(".csv", async (world, name, rows) => {
  const disk = await world.disk();
  const headings = Object.keys(rows[0] ?? {});
  const content = await readFile(await disk.find(name));
  return sheet(asOpened(content, content.subarray(0, 3).equals(UTF8_MARK))).map((row) =>
    Object.fromEntries(headings.map((heading) => [heading, row[heading] ?? "no such column"])),
  );
});
const reader = (name: string, headings: string[]): Reads => {
  const own = headings.map((heading) => kinds.get(`${name} | ${heading}`)).find(Boolean);
  if (own) return own;
  const found = [...kinds].find(([kind]) => name === kind || (kind.startsWith(".") && name.endsWith(kind)))?.[1];
  if (!found) throw new Error(`Say what is in "${name}", in steps/<part> (steps/shared/a-file.ts). There are: ${[...kinds.keys()].join(" · ")}`);
  return found;
};
/** "Kettle_Kat's", where an id is meant. */
const meant = (said: string): string => ((/^(\w+)'s$/.exec(said)?.[1] ?? "") in PEOPLE ? PEOPLE[said.slice(0, -2)]!.id : said);

/** All that can be read of it, whatever it is: the text of each file in one that holds others, and what those are called. */
export async function wordsIn(world: World, name: string): Promise<Map<string, string>> {
  const file = await (await world.disk()).find(name);
  const whole = await readFile(file);
  if (!looksLikeZip(whole.subarray(0, 4))) return new Map([[name, whole.toString("utf8")]]);
  const zip = await openZipFile(file, { maxFileBytes: 1e9, maxEntryBytes: () => 1e9 });
  try {
    const texts = new Map<string, string>();
    for (const entry of zip.entries.keys()) texts.set(entry, (await zip.read(entry)).toString("utf8"));
    return texts;
  } finally {
    await zip.close();
  }
}
/** What a name stands for in a file: "my Twitch sign-in" is the keys Twitch gave. Words a story says nothing of are looked for as they are. */
const stands = new Map<string, (world: World) => string[] | Promise<string[]>>();
export const standsFor = (words: string, finds: (world: World) => string[] | Promise<string[]>): void => void stands.set(words, finds);
export async function whatItStandsFor(world: World, words: string): Promise<string[]> {
  const found = await (stands.get(words)?.(world) ?? [words]);
  if (found.length === 0 || found.includes("")) throw new Error(`There is no "${words}" to look for`);
  return found;
}
Then("the file {string} has none of these:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  const texts = await wordsIn(world, name);
  for (const { words = "" } of rows)
    for (const one of await whatItStandsFor(world, words))
      for (const [entry, text] of texts) if (`${entry}\n${text}`.includes(one)) throw new Error(`"${name}" has ${words}: "${one}" is in ${entry}`);
});

Then("the file {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  const wanted = rows.map((row) => Object.fromEntries(Object.entries(row).map(([heading, said]) => [heading, meant(said)])));
  expect(await reader(name, Object.keys(rows[0] ?? {}))(world, name, wanted)).toEqual(wanted);
});
