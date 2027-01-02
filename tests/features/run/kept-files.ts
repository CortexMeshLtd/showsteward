/** What ShowSteward has written on the computer since the last thing I did: "nothing is saved". */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { World } from "./world.js";

/** What it writes down of what has happened, and of where it is: nobody saves those. */
const BY_ITSELF = /^(logs|activity|caches?|databases?|temp|tmp)[\\/]|\.(db|sqlite)(-\w+)?$|\.(log|lock|tmp)$|^(connection|core)\b|^assistants-activity\.json$/;

/** When an assistant last asked for something is written down with what it may do. */
const LAST_USED = /"lastUsedAt":\s*(\d+|null)/g;

const contents = (file: string): string | Buffer =>
  path.basename(file) === "assistants.json" ? readFileSync(file, "utf8").replace(LAST_USED, "") : readFileSync(file);

const look = (folder: string): Map<string, string> => {
  if (!existsSync(folder)) return new Map();
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile());
  const all = files.map((one) => path.join(one.parentPath, one.name)).filter((file) => !BY_ITSELF.test(path.relative(folder, file)));
  return new Map(all.map((file) => [path.relative(folder, file), createHash("sha1").update(contents(file)).digest("hex")]));
};

export class KeptFiles {
  private before: Map<string, string> | null = null;

  constructor(private readonly world: World) {}

  private folder(): string | null {
    return this.world.folderNow === null ? null : path.join(this.world.folderNow, "data");
  }
  /** Before what I do next. Only a scenario that asks for it pays for the look. */
  async marks(): Promise<void> {
    if (!this.world.toCome.includes("nothing is saved")) return;
    await this.world.core();
    // What was done before is still being written.
    await this.world.time.advance(2_000);
    this.before = look(this.folder()!);
  }
  /** The files that are new, changed or gone since. */
  changed(): string[] {
    const folder = this.folder();
    if (!this.before || !folder) throw new Error("Nothing was done before this that could be saved");
    const now = look(folder);
    return [...new Set([...this.before.keys(), ...now.keys()])].filter((file) => this.before!.get(file) !== now.get(file));
  }
}
