/**
 * Whole copies of ShowSteward in a folder of mine: made through the Core as its page does, held half way, and found again by the
 * names a story gives them ("Monday"). ShowSteward gives each a name of its own, with the time in it.
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { openBackup, type OpenedBackup } from "../../../packages/core/src/backups/format.js";
import { createMemorySecretStore } from "../../../packages/core/src/secrets/index.js";
import { zipToBuffer } from "../../../packages/core/src/zip/index.js";
import type { BackupsState } from "../../../packages/protocol/src/index.js";
import type { Disk } from "./disk.js";
import { putsThere } from "./my-set-up.js";
import { unzip } from "./unzip.js";
import type { Client, World } from "./world.js";

export const MY_BACKUPS = "D:\\My backups";
export const ENDING = ".showsteward-backup";
/** What a story calls one that it gives no name. */
const NEW = "a new backup";

export class BackupsWorld {
  /** What the story calls each, by where it is. */
  private readonly names = new Map<string, string>();
  /** Each that has a name, as it was made. */
  private readonly asMade = new Map<string, Buffer>();
  /** Everything in a folder of theirs, as the story first saw it there. */
  private readonly atFirst = new Map<string, Buffer>();
  /** Those the story has spoken of already. */
  private readonly seen = new Set<string>();

  constructor(private readonly world: World) {}

  private disk(): Promise<Disk> {
    return this.world.disk();
  }
  async state(): Promise<BackupsState> {
    return (await this.world.client()).request("backups.get", {});
  }
  /** I choose the folder they go to. */
  async goTo(folder: string): Promise<void> {
    const disk = await this.disk();
    const place = await disk.folder(folder);
    // Activity says only the last two parts of a place, which is all of this one on a computer of my own.
    disk.named.set(place.split(path.sep).slice(-2).join(path.sep), folder);
    await this.world.puts((client) => client.request("backups.setFolder", { path: place }));
  }
  /** There is a folder for them: mine, unless the story has chosen one. */
  async haveAFolder(): Promise<void> {
    if ((await this.state()).schedule.folder === null) await this.goTo(MY_BACKUPS);
  }

  /** Every whole one there is on any disk, the oldest first. */
  async all(): Promise<string[]> {
    const files = [...(await (await this.disk()).everything()).now.keys()].filter((file) => file.endsWith(ENDING));
    // Of two in one minute, the later has a "(2)".
    const turn = (file: string): [string, number] => {
      const [, name = file, which = "1"] = /^(.*?)(?: \((\d+)\))?\.[^.]+$/.exec(file) ?? [];
      return [name, Number(which)];
    };
    return files.sort((a, b) => turn(a)[0].localeCompare(turn(b)[0]) || turn(a)[1] - turn(b)[1]);
  }
  /** Those made since the story last spoke of any. */
  async fresh(): Promise<string[]> {
    const found = (await this.all()).filter((file) => !this.seen.has(file));
    for (const file of found) this.seen.add(file);
    return found;
  }
  /** It writes by now, or is done: what it does before that is another thread's. */
  async hasBegun(): Promise<void> {
    await this.world.time.sees(async () => expect((await this.state()).running?.phase).not.toBe("preparing"), 0, Infinity);
  }
  async isDone(): Promise<void> {
    await this.hasBegun();
    await this.world.time.sees(async () => expect((await this.state()).running).toBeNull());
  }
  /** Another computer's, with all of this in it, and whatever else is done there before it is made. */
  async haveFromElsewhere(name: string, rows: readonly { what: string; is: string }[], also: () => Promise<unknown> = () => Promise.resolve()): Promise<void> {
    const { looks, here, inTheFile } = await this.elsewhere(async () => {
      const { looks, ...rest } = await putsThere(this.world, rows);
      await also();
      if ((await this.state()).schedule.folder === null) await this.goTo("D:\\Old PC");
      await this.have(name);
      for (const [what, look] of looks) this.held.set(`${name}: ${what}`, { look, was: await look(this.world) });
      return { looks, ...rest };
    });
    if (inTheFile.length > 0) await this.rewrites(name, (parts) => inTheFile.forEach((change) => change(parts)));
    for (const comes of here) await comes(this.world);
    // What the file now has otherwise than the computer it was made on isn't compared with that.
    if (inTheFile.length > 0) for (const what of looks.keys()) if (what === "My files" || what === "Alerts") this.held.delete(`${name}: ${what}`);
  }
  /** Somebody has made this one anew, with something in it changed. */
  async rewrites(name: string, change: (parts: Map<string, Buffer>) => void): Promise<void> {
    const file = this.placeOf(name);
    const parts = unzip(file);
    change(parts);
    await writeFile(
      file,
      await zipToBuffer(
        [...parts].map(([part, data]) => ({ name: part, data, deflate: true })),
        new Date(),
      ),
    );
    await this.call(file, name);
  }
  /** What each part in one was like where it was made, and how it is looked at. */
  private readonly held = new Map<string, { look: (world: World) => Promise<unknown>; was: unknown }>();
  /** All that was put in this one is in the ShowSteward that runs now. */
  async isHere(name: string): Promise<void> {
    const its = [...this.held].filter(([what]) => what.startsWith(`${name}: `));
    if (its.length === 0) throw new Error(`The story puts nothing in "${name}"`);
    const is: Record<string, unknown> = {};
    for (const [what, { look }] of its) is[what] = await look(this.world);
    expect(is).toEqual(Object.fromEntries(its.map(([what, { was }]) => [what, was])));
  }

  /** I have one of this name. It is made now, by the ShowSteward that runs. */
  async have(name: string): Promise<string> {
    await this.haveAFolder();
    await this.fresh();
    // Two in one minute would differ by a number only.
    await this.world.time.advance(60_000);
    await this.world.puts((client) => client.request("backups.runNow", {}));
    await this.isDone();
    const [file, ...more] = await this.fresh();
    if (!file || more.length > 0) throw new Error(`The backup "${name}" wasn't made: ${(await this.state()).last?.reason ?? "nothing says why"}`);
    await this.call(file, name);
    return file;
  }
  async call(file: string, name: string): Promise<void> {
    this.names.set(file, name);
    this.seen.add(file);
    this.asMade.set(file, await readFile(file));
    const disk = await this.disk();
    disk.named.set(path.basename(file), name);
    disk.called.set(name, file);
  }
  /** I move the file, or it is another now. */
  async isAt(name: string, folder: string): Promise<void> {
    const disk = await this.disk();
    const from = this.placeOf(name);
    const to = path.join(await disk.folder(folder), path.basename(from));
    await rename(from, to);
    this.names.delete(from);
    await this.call(to, name);
  }
  /** The one that was made then. */
  async madeAt(time: string): Promise<string | undefined> {
    for (const [file, name] of this.names) if ((await this.open(file, null, (opened) => Promise.resolve(opened.manifest.madeAt))) === time) return name;
    return undefined;
  }
  /** Where the one of this name is. */
  placeOf(name: string): string {
    const [file, ...more] = [...this.names].filter(([, its]) => its === name).map(([place]) => place);
    if (!file || more.length > 0) throw new Error(`I have ${file ? "more than one backup" : "no backup"} "${name}"`);
    return file;
  }
  has(name: string): boolean {
    return [...this.names.values()].includes(name);
  }
  async isAsMade(name: string): Promise<void> {
    const file = this.placeOf(name);
    expect({ [name]: (await readFile(file)).equals(this.asMade.get(file)!) }).toEqual({ [name]: true });
  }
  /** One a story calls by the name ShowSteward gave it: as it was when the story first saw it in its folder. */
  async isUntouched(name: string): Promise<void> {
    const file = (await this.all()).find((one) => path.basename(one) === name);
    const was = file && this.atFirst.get(file);
    if (!was) throw new Error(`The story has never seen "${name}"`);
    expect({ [name]: (await readFile(file)).equals(was) }).toEqual({ [name]: true });
  }
  /** Every file in it is as it was when the story last looked there. */
  async folderIsUntouched(folder: string): Promise<void> {
    const before = this.lastSeen.get(folder);
    if (!before) throw new Error(`The story has never looked in "${folder}"`);
    const now = await (await this.disk()).inside(folder);
    expect([...now.keys()].sort()).toEqual([...before.keys()].sort());
    for (const [file, was] of before) expect({ file, same: now.get(file)!.equals(was) }).toEqual({ file, same: true });
  }
  private readonly lastSeen = new Map<string, Map<string, Buffer>>();
  /** What is in a folder, by the names of the story; a file's own name where the story says that. */
  async inFolder(folder: string, said: string[]): Promise<string[]> {
    await this.fresh();
    const files = await (await this.disk()).inside(folder);
    this.lastSeen.set(folder, files);
    for (const [file, content] of files) if (!this.atFirst.has(file)) this.atFirst.set(file, content);
    return [...files.keys()].map((file) => {
      const its = path.basename(file);
      return this.names.get(file) ?? (its.endsWith(ENDING) && !said.includes(its) ? NEW : its);
    });
  }

  /** Reads one with ShowSteward's own reader, and with this password. */
  async open<T>(file: string, password: string | null, look: (opened: OpenedBackup) => T | Promise<T>): Promise<T> {
    const opened = await openBackup(file, { password, tempDir: path.join(await this.world.dir(), "looks") });
    if ("problem" in opened) throw new Error(`The backup doesn't open: ${opened.message}`);
    try {
      return await look(opened);
    } finally {
      await opened.close();
    }
  }

  // ------------------------------------------------------------ one that is being made

  /** Its first byte isn't written yet: it goes on once the story lets it. */
  async isBeingMade(): Promise<void> {
    await this.haveAFolder();
    await this.fresh();
    const { is } = (await this.disk()).waitsAt(/\.showsteward-backup\.partial$/);
    await this.world.puts((client) => client.request("backups.runNow", {}));
    await this.world.time.during(is);
  }
  async goesOn(): Promise<void> {
    (await this.disk()).goesOn();
    await this.world.time.settle();
  }

  // ------------------------------------------------------------ another computer's

  /** Another copy of ShowSteward does this, on a computer of its own, and closes again. Mine is as it was after it. */
  async elsewhere<T>(work: (client: Client) => Promise<T>): Promise<T> {
    const { world } = this;
    const ran = world.isRunning;
    if (ran) await world.closeShowSteward();
    const own = { ...world.options };
    const { isNew } = world;
    const { me, isIn } = world.onTwitch;
    for (const key of Object.keys(world.options)) delete world.options[key as keyof typeof world.options];
    Object.assign(world.options, { dataRoot: path.join(await world.dir(), "elsewhere"), secrets: createMemorySecretStore() });
    world.isNew = false;
    try {
      return await work(await world.client());
    } finally {
      await world.closeShowSteward();
      for (const key of ["dataRoot", "secrets"] as const) delete world.options[key];
      Object.assign(world.options, own);
      world.isNew = isNew;
      Object.assign(world.onTwitch, { me, isIn });
      if (ran) await world.startShowSteward();
      else world.wasClosed = false;
    }
  }
}

const all = new WeakMap<World, BackupsWorld>();
/** Of this story. */
export function backupsOf(world: World): BackupsWorld {
  const has = all.get(world) ?? new BackupsWorld(world);
  all.set(world, has);
  return has;
}
