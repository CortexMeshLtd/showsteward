/** What is in a backup's file, read with ShowSteward's own reader: by the words a story has for each thing. */
import { readFile } from "node:fs/promises";
import { backupsOf } from "./backups-world.js";
import type { World } from "./world.js";

export interface Inside {
  /** Each part of it, by its name there and its size. */
  holds: Map<string, number>;
  /** What is written in those that are text: the settings, the animations and what goes with them. */
  text: string;
  textOf: (part: string) => string;
  /** The file itself, as anybody can read it who has it. */
  bytes: Buffer;
}
type IsIn = (world: World, inside: Inside, found: string) => boolean | Promise<boolean>;
const things: { words: RegExp; is: IsIn }[] = [];
export const inABackup = (words: string | RegExp, is: IsIn): void =>
  void things.push({ words: typeof words === "string" ? new RegExp(`^${words}$`) : words, is });

export async function whatIsIn(world: World, file: string, password: string | null, said: readonly string[]): Promise<{ what: string; "is in it": boolean }[]> {
  const bytes = await readFile(file);
  const inside = await backupsOf(world).open(file, password, async (opened) => {
    const texts = new Map<string, string>();
    for (const { name } of opened.entries) if (/\.json$/.test(name)) texts.set(name, await opened.readText(name));
    return {
      holds: new Map(opened.entries.map(({ name, bytes: size }) => [name, size])),
      text: [...texts.values()].join("\n"),
      textOf: (part: string) => texts.get(part) ?? "",
      bytes,
    };
  });
  const has = [];
  for (const what of said) {
    const one = things.find(({ words }) => words.test(what));
    if (!one) throw new Error(`Say where "${what}" is in a backup, in steps/setup (inABackup)`);
    has.push({ what, "is in it": await one.is(world, inside, one.words.exec(what)![1] ?? "") });
  }
  return has;
}
