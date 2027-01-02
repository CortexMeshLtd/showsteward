/**
 * What the stories of setup and of my assistant have in place of everything a step or a backup can reach outside ShowSteward: folders of mine that a cloud app
 * keeps, programs of mine, and sites. Nothing here is this computer's own.
 */
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { CoreDeps } from "../../../packages/core/src/app/core-deps.js";
import type { World } from "./world.js";

interface Request {
  site: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}
class Outside {
  /** Each program that was started, in turn. */
  readonly programs: string[] = [];
  readonly requests: Request[] = [];
  private readonly sites = new Map<string, Promise<string>>();
  constructor(private readonly world: World) {}

  /** Where the site of this name really is: on this computer, and it notes whatever it is sent. */
  site(name: string): Promise<string> {
    const has = this.sites.get(name) ?? this.opens(name);
    this.sites.set(name, has);
    return has;
  }
  private async opens(site: string): Promise<string> {
    const server = createServer((request, response) => {
      const parts: Buffer[] = [];
      request.on("data", (part: Buffer) => parts.push(part));
      request.on("end", () => {
        this.requests.push({ site, headers: request.headers, body: Buffer.concat(parts).toString("utf8") });
        response.end("ok");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    this.world.after(() => new Promise((resolve) => server.close(resolve)));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  }
  /** It is noted, and over at once. */
  readonly starts = ((file: string) => {
    this.programs.push(file);
    const program = Object.assign(new EventEmitter(), { pid: 1, stdout: null, stderr: null, stdin: null, unref: () => undefined, kill: () => true });
    setImmediate(() => {
      program.emit("spawn");
      program.emit("exit", 0, null);
      program.emit("close", 0, null);
    });
    return program;
  }) as unknown as NonNullable<CoreDeps["programs"]>;
}
const all = new WeakMap<World, Outside>();
/** Of this story. */
export function outsideOf(world: World): Outside {
  const has = all.get(world) ?? new Outside(world);
  all.set(world, has);
  return has;
}

/** My folders, where a story puts one in Documents or in OneDrive: beside my music, on a disk of the story's. */
const HOME = "D:\\Music";
export const standInsOfSetup = (world: World): Partial<CoreDeps> => ({
  webRequests: "loopback",
  programs: outsideOf(world).starts,
  backupPlaces: { env: {}, home: path.join(world.folderNow!, "disk", "D", "Music"), systemDrives: false },
});
/** Where a folder can be. What the system would say of its drive is said for it: nothing asks this computer. */
const IS_ON: Record<string, (world: World, folder: string) => Promise<void>> = {
  "the same disk as ShowSteward": () => Promise.resolve(),
  "my OneDrive": async (world, folder) => {
    const disk = await world.disk();
    world.options.backupPlaces = { env: { OneDrive: path.dirname(disk.real(folder)) }, home: disk.real(HOME), systemDrives: false };
  },
  // Its own program says where it is.
  "my Dropbox": async (world, folder) => {
    const disk = await world.disk();
    await disk.write("C:\\Settings\\Dropbox\\info.json", JSON.stringify({ personal: { path: path.dirname(disk.real(folder)) } }));
    world.options.backupPlaces = { env: { APPDATA: disk.real("C:\\Settings") }, home: disk.real(HOME), systemDrives: false };
  },
  "a USB drive": async (world, folder) => {
    const disk = await world.disk();
    disk.under.otherDisks.add(disk.real(folder));
    disk.named.set(`${path.parse(disk.real(folder)).root.slice(0, 2)} is a removable`, `${folder.slice(0, 2)} is a removable`);
    world.options.backupPlaces = { env: {}, home: disk.real(HOME), systemDrives: false, drive: () => Promise.resolve("removable") };
  },
  "another computer on my network": () => Promise.resolve(),
};
export async function isOn(world: World, folder: string, where: string): Promise<void> {
  const is = IS_ON[where];
  if (!is) throw new Error(`A folder is on one of these: ${Object.keys(IS_ON).join(" · ")}`);
  await is(world, folder);
  await (await world.disk()).folder(folder);
}
/** What I call a folder of mine, and what Windows does. */
export async function hasFoldersOfMine(world: World): Promise<void> {
  const disk = await world.disk();
  world.options.backupPlaces = { env: { OneDrive: disk.real("OneDrive") }, home: disk.real(HOME), systemDrives: false };
  for (const folder of ["Documents", "OneDrive"]) disk.named.set(`${HOME}\\${folder}`, folder);
}
