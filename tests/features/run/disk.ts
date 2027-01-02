/**
 * The streamer's own files. A scenario says where they are as it is on Windows ("D:\Music\Stream music"), and they are really
 * in the scenario's folder. What ShowSteward says of them is put back into the scenario's words, whatever the computer is.
 * Whoever watches a folder is told of all that happens to them at once, and drives and other computers come and go
 * (file-system.ts).
 */
import { mkdir, readdir, readFile, rename, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { lost, under, useFileSystem, type Away, type FileSystem } from "./file-system.js";

/** Where a folder is that a scenario only gives a name. */
const HOME = "D:\\Music";
/** Where the bytes are, for a place on another computer too. */
const bytesOf = (place: string): string => String(under(place));

export class Disk {
  /** What is in each file, as the story has it, by where its bytes are now. */
  private readonly written = new Map<string, Buffer>();
  /** What was deleted, by where it was: it is in the bin, as a person deletes things. */
  private readonly bin = new Map<string, string>();
  readonly under: FileSystem;
  constructor(private readonly root: string) {
    this.under = useFileSystem(root);
  }

  /** Where it really is. A name alone ("My music") is a folder of `D:\Music`; one on another computer is where it says. */
  real(said: string): string {
    if (said.startsWith("\\\\")) return said;
    const whole = /^[A-Z]:/.test(said) ? said : `${HOME}\\${said}`;
    if (/^[A-Z]:\\$/.test(whole)) return process.platform === "win32" ? whole : "/";
    return path.join(this.root, whole[0]!, ...whole.slice(2).split("\\").filter(Boolean));
  }
  /** What a story calls something that ShowSteward gave a name of its own: a backup, say. */
  readonly named = new Map<string, string>();
  /** What ShowSteward says, with every place on this disk as the scenario calls it. */
  said(text: string): string {
    let words = text;
    for (const slash of [path.sep, "/"]) {
      const root = this.root.split(path.sep).join(slash) + slash;
      for (let at = words.indexOf(root); at >= 0; at = words.indexOf(root)) {
        // Up to the end of the path: whatever a file can't be called, or the end of what is quoted.
        const rest = /^[^"<>|?*\n]*/.exec(words.slice(at + root.length))![0];
        words = `${words.slice(0, at)}${rest[0]}:${rest.slice(1).split(slash).join("\\") || "\\"}${words.slice(at + root.length + rest.length)}`;
      }
    }
    for (const [name, inTheStory] of this.named) words = words.replaceAll(name, inTheStory);
    return words;
  }
  async folder(said: string): Promise<string> {
    const dir = this.real(said);
    await mkdir(dir, { recursive: true });
    return dir;
  }
  async write(said: string, content: Buffer | string): Promise<string> {
    const file = this.real(said);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
    // By the pretend clock, as everything else: one saved half an hour ago is no longer being copied.
    await utimes(file, new Date(), new Date());
    this.written.set(bytesOf(file), Buffer.from(content));
    return file;
  }
  read(said: string): Promise<string> {
    return readFile(this.real(said), "utf8");
  }
  /** What a story calls a file that ShowSteward gave another ending: "set-up file". */
  readonly called = new Map<string, string>();
  /** Where the only file or folder of this name is, wherever that is by now. */
  async find(name: string): Promise<string> {
    const saved = this.called.get(name);
    if (saved) return saved;
    if (name.includes("\\")) return this.real(name);
    const all = await this.every(name);
    if (all.length !== 1) throw new Error(`There ${all.length === 0 ? "is no" : `are ${all.length}`} "${name}" on the disk`);
    return all[0]!;
  }
  /** Where each file or folder of this name is. */
  async every(name: string): Promise<string[]> {
    // Nothing is on it until a story puts something there.
    await mkdir(this.root, { recursive: true });
    return (await readdir(this.root, { recursive: true, withFileTypes: true }))
      .filter((one) => one.name === name)
      .map(({ parentPath }) => path.join(parentPath, name));
  }
  /** The one of this name, or where a new one of that name goes. */
  async at(name: string): Promise<string> {
    return this.find(name).catch(() => this.real(name));
  }
  /** Moves or renames a file, or a folder with all that is in it. */
  async move(from: string, to: string): Promise<void> {
    await mkdir(path.dirname(to), { recursive: true });
    await rename(from, to);
    const [was, is] = [bytesOf(from), bytesOf(to)];
    for (const [file, content] of [...this.written])
      if (file === was || file.startsWith(was + path.sep)) {
        this.written.delete(file);
        this.written.set(is + file.slice(was.length), content);
      }
  }
  async delete(place: string): Promise<void> {
    // Beside the disks, where nobody looks for anything.
    const to = path.join(this.root, "..", "bin", String(this.bin.size), path.basename(place));
    await this.move(place, to);
    for (const file of [...this.written.keys()]) if (file.startsWith(to)) this.written.delete(file);
    this.bin.set(place, to);
    lost(place);
  }
  /** A place goes, and what is in it with it: its drive, or the computer it is on. */
  goes(place: string, why: Away): void {
    this.under.away.set(place, why);
    if (why === "unplugged") lost(place);
  }
  isAway(said: string): boolean {
    return this.under.away.has(this.real(said));
  }
  /** Where something was that has gone. */
  whereItWas(name: string): string {
    return [...this.bin.keys()].find((place) => path.basename(place) === name) ?? this.real(name);
  }
  /** It is where it was, after its drive went, or it was deleted. */
  async comesBack(place: string): Promise<void> {
    if (this.under.away.delete(place)) return;
    const from = this.bin.get(place);
    if (!from) throw new Error(`"${this.said(place)}" hasn't gone`);
    this.bin.delete(place);
    await rename(from, place);
    for (const [file, content] of await contentOf(bytesOf(place))) this.written.set(file, content);
  }
  /** The drive has gone to sleep: a file on it is found only once it is awake. */
  isAsleep(said: string, ms: number): void {
    this.under.asleep.set(this.real(said), ms);
  }
  /** Lets what waits for the disk go on. */
  goesOn: () => void = () => undefined;
  /** The next file to be moved to a name like this waits there until `goesOn`. The answer: it has come to that. */
  waitsAt(name: RegExp): { is: Promise<void> } {
    return {
      is: new Promise((asked) => {
        this.under.waits = { name, asked, goesOn: new Promise((resolve) => (this.goesOn = () => ((this.under.waits = null), resolve()))) };
      }),
    };
  }
  /** It is there, and nobody can open it: a folder of that name can't be read either. */
  async spoil(name: string): Promise<void> {
    const place = await this.find(name);
    await rm(place, { force: true });
    await mkdir(place);
  }
  /** Every file in a folder now, and as the story left it. */
  inside(said: string): Promise<Map<string, Buffer>> {
    return contentOf(bytesOf(this.real(said)));
  }
  asWritten(said: string): Map<string, Buffer> {
    const dir = bytesOf(this.real(said)) + path.sep;
    return new Map([...this.written].filter(([file]) => file.startsWith(dir)));
  }
  /** Every file on every disk, now and as the story left it. */
  async everything(): Promise<{ now: Map<string, Buffer>; before: Map<string, Buffer> }> {
    return { now: await contentOf(this.root), before: this.written };
  }
}

async function contentOf(place: string): Promise<Map<string, Buffer>> {
  const files = (await readdir(place, { recursive: true, withFileTypes: true })).filter((one) => one.isFile());
  return new Map(
    await Promise.all(files.map(async ({ parentPath, name }) => [path.join(parentPath, name), await readFile(path.join(parentPath, name))] as const)),
  );
}
