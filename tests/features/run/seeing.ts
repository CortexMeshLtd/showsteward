/**
 * What viewers see of the overlay (run/overlay-world.ts), in the ways a scenario says it. What isn't the overlay's, and is on stream
 * all the same, a part adds with `alsoSeen`: a scene of OBS, a page of its own.
 */
import type { Line, OnShow } from "./overlay-page.js";
import type { World } from "./world.js";

export type Seen = Pick<OnShow, "names" | "words" | "lines"> & Partial<OnShow>;
type Source = (world: World) => Seen[] | Promise<Seen[]>;
const sources: Source[] = [(world) => world.overlay.shows()];
export const alsoSeen = (source: Source): void => void sources.push(source);

export const seenNow = async (world: World): Promise<Seen[]> => (await Promise.all(sources.map(async (source) => source(world)))).flat();

/** A scenario puts ", " or " · " between words that stand apart on stream: nothing between them is as good. */
export const plain = (words: string): string => words.replace(/\s*[,·]?\s+/g, " ").trim();
export const says = (seen: string, words: string): boolean => plain(seen).includes(plain(words));

/** The rows a table has in it, for what isn't a list of lines: "what | is", each by its name. */
type Part = (seen: Seen, world: World) => string | undefined | Promise<string | undefined>;
const parts = new Map<string, Part>();
/** What "Title" is, under `on stream, "Now playing" has:`. `of`: its kind, where another has a different one of that name. */
export const aPart = (what: string, read: Part, of = ""): void => void parts.set(`${of}/${what}`, read);
export async function partOf(world: World, seen: Seen, what: string): Promise<string> {
  const read = parts.get(`${seen.type}/${what}`) ?? parts.get(`/${what}`);
  if (read) return (await read(seen, world)) ?? "";
  // By the theme's own name for it.
  const key = Object.keys(seen.now?.texts ?? {}).find((name) => name.replace(/[-_]/g, " ") === what.toLowerCase());
  if (key === undefined)
    throw new Error(`Say what "${what}" is with aPart (run/seeing.ts). "${seen.names[0]}" is told: ${JSON.stringify(seen.now?.texts ?? {})}`);
  return String(seen.now!.texts[key]);
}

/** What a column of a list says of one line, where the words of the line don't: a badge, a picture. */
type Column = (line: Line, seen: Seen, world: World) => string | Promise<string>;
const columns = new Map<string, Column>();
export const aColumn = (name: string, read: Column, of = ""): void => void columns.set(`${of}/${name}`, read);
export const columnOf = (seen: Seen, name: string): Column | undefined => columns.get(`${seen.type}/${name}`) ?? columns.get(`/${name}`);
