/**
 * What a ShowSteward holds that somebody made in it: put there by the words a story has for each part of it, seen again later, and
 * all of it at once, as "everything of mine is as it was" means it.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { coreAreasFor } from "../../../packages/core/src/app/areas.js";
import { interpret } from "../../../packages/core/src/settings/index.js";
import { isNeverInBackup } from "../../../packages/protocol/src/index.js";
import type { World } from "./world.js";

interface Part {
  words: RegExp;
  /** Puts it in the ShowSteward that runs now. `found`: what the brackets in the words hold. */
  put: (world: World, is: string, ...found: string[]) => Promise<unknown>;
  /** As the ShowSteward that runs now has it. */
  look: (world: World) => Promise<unknown>;
  more: More;
}
interface More {
  /** What this computer of mine has as well, or nothing that comes from a backup could do any harm here. */
  here?: (world: World) => Promise<unknown>;
  /** What is otherwise in the backup's file than it was on the computer it was made on. */
  inTheFile?: (parts: Map<string, Buffer>) => void;
}
const parts: Part[] = [];
export const inMySetUp = (words: string | RegExp, put: Part["put"], look: Part["look"], more: More = {}): void =>
  void parts.push({ words: typeof words === "string" ? new RegExp(`^${words}$`) : words, put, look, more });

interface Put {
  /** Looks at each again, by its words. */
  looks: Map<string, Part["look"]>;
  here: NonNullable<More["here"]>[];
  inTheFile: NonNullable<More["inTheFile"]>[];
}

/** Puts all of these there, in turn. */
export async function putsThere(world: World, rows: readonly { what: string; is: string }[]): Promise<Put> {
  const looks: Put["looks"] = new Map();
  const here: Put["here"] = [];
  const inTheFile: Put["inTheFile"] = [];
  for (const { what, is } of rows) {
    const part = parts.find(({ words }) => words.test(what));
    if (!part)
      throw new Error(`Say how "${what}" gets into a set-up, in steps/setup (inMySetUp). There are: ${parts.map(({ words }) => words.source).join(" · ")}`);
    await part.put(world, is, ...part.words.exec(what)!.slice(1));
    looks.set(what, part.look);
    if (part.more.here) here.push(part.more.here);
    if (part.more.inTheFile) inTheFile.push(part.more.inTheFile);
  }
  await world.time.settle();
  return { looks, here, inTheFile };
}

/** One part of the settings, as the ShowSteward that runs now has kept it: this computer's, or the other one's. */
export async function keptNow(world: World, area: string): Promise<unknown> {
  // What was done last is still being written.
  await world.time.advance(2_000);
  const data = world.options.dataRoot ?? path.join(await world.dir(), "data");
  return (JSON.parse(readFileSync(path.join(data, "settings", `${area}.json`), "utf8")) as { data: unknown }).data;
}

/** Everything a backup may hold, as it is kept on the computer now: each part of the settings, my animations and my files. */
export async function allOfMine(world: World): Promise<Record<string, unknown>> {
  await world.core();
  // What was done last is still being written.
  await world.time.advance(2_000);
  const data = path.join(await world.dir(), "data");
  const all: Record<string, unknown> = {};
  for (const area of coreAreasFor("0.0.0-test")) {
    if (isNeverInBackup(area.name)) continue;
    const file = path.join(data, "settings", `${area.name}.json`);
    const read = existsSync(file) ? interpret(area, readFileSync(file, "utf8")) : { kind: "ok", value: area.defaults };
    // Nothing kept yet is the same as what a new one has.
    all[area.name] = "value" in read ? read.value : read;
  }
  const animations = path.join(data, "animations");
  for (const name of existsSync(animations) ? readdirSync(animations) : [])
    if (name.endsWith(".json")) all[`animations/${name}`] = JSON.parse(readFileSync(path.join(animations, name), "utf8"));
  const { items } = all.assets as { items: { id: string; name: string }[] };
  all["my files that are there"] = items.filter(({ id }) => existsSync(path.join(data, "media", "assets", id))).map(({ name }) => name);
  return all;
}
