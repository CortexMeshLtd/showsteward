/**
 * OBS as a program on this computer: whether it is installed and open, being asked to close and being started, and its own
 * settings files. All of it is in here. ShowSteward gets it in place of the real one, so the OBS of whoever runs this is never
 * looked at, closed, started or written to. What is in OBS once it answers is obs-world.ts.
 */
import path from "node:path";
import type { CloseAnswer, ObsComputer, ObsFiles, ObsProgram as Running } from "../../../packages/core/src/obs-setup/computer.js";
import type { World } from "./world.js";

const HOME = "C:\\Users\\streamer";
const APP_DATA = `${HOME}\\AppData\\Roaming`;
const FOLDER = "C:\\Program Files\\obs-studio";
export const OBS_EXE = `${FOLDER}\\bin\\64bit\\obs64.exe`;
const CONFIG = `${APP_DATA}\\obs-studio\\plugin_config\\obs-websocket\\config.json`;

/** What OBS writes there itself, its WebSocket server on and with no password. */
export interface ServerSettings {
  alerts_enabled: boolean;
  auth_required: boolean;
  first_load: boolean;
  server_enabled: boolean;
  server_password: string;
  server_port: number;
}
const USUAL: ServerSettings = {
  alerts_enabled: false,
  auth_required: false,
  first_load: false,
  server_enabled: true,
  server_password: "",
  server_port: 4455,
};

/** What keeps it from closing when it is asked to. */
const ANSWERS = { usual: "asked", administrator: "not-allowed", tray: "no-window", "settings window": "busy", projector: "asked" } as const;
export type How = keyof typeof ANSWERS;

export class ObsProgram implements ObsComputer {
  readonly platform = "win32";
  readonly env = { ProgramFiles: "C:\\Program Files" };
  readonly locations = { platform: "win32", home: HOME, appData: APP_DATA, localAppData: `${HOME}\\AppData\\Local` } as const;
  /** Every file of OBS's, by where it is. */
  readonly disk = new Map<string, string>();
  isInstalled = true;
  how: How = "usual";
  /** Another one is open beside it. */
  areTwo = false;
  /** What it was started with: the profile it has open, say. */
  args: string[] = [];
  /** It is open, and its WebSocket server isn't: switched off, or it was open before that was switched on. */
  private isMute = false;
  /** Its files take nothing new. */
  cannotSave = false;
  /** What will come of ShowSteward starting it. */
  willBe: "open" | "not open" | "open and mute" = "open";
  /** It closes a moment after it is asked to, with nothing to ask me first. */
  closesWhenAsked = false;
  /** In the whole story. */
  asked = 0;
  readonly started: string[][] = [];

  constructor(private readonly world: World) {
    this.disk.set(`${FOLDER}\\data\\obs-studio\\locale.ini`, "");
    this.saves(USUAL);
  }

  // ------------------------------------------------------------ what I do

  get isOpen(): boolean {
    return this.world.obs.it.running || this.isMute;
  }
  /** I open it: it reads its settings as it starts, and never again. The profile is the one it had. */
  opens(args: string[] = []): void {
    const { it } = this.world.obs;
    this.args = args;
    const settings = this.settings();
    this.isMute = settings?.server_enabled === false;
    if (settings) it.password = settings.auth_required ? settings.server_password : null;
    if (!this.isMute) it.launch();
  }
  /** It is open already as a story begins, with its server as its settings have it, or not. */
  isOpenAndMute(): void {
    if (this.world.obs.it.running) this.world.obs.it.quit();
    this.isMute = true;
  }
  closes(): void {
    this.isMute = false;
    this.how = "usual";
    this.areTwo = false;
    if (this.world.obs.it.running) this.world.obs.it.quit();
  }

  /** Its WebSocket settings, as they are in its file; null when it has none, or they can't be read. */
  settings(): ServerSettings | null {
    try {
      return JSON.parse(this.disk.get(CONFIG) ?? "null") as ServerSettings | null;
    } catch {
      return null;
    }
  }
  saves(change: Partial<ServerSettings>): void {
    this.disk.set(CONFIG, JSON.stringify({ ...USUAL, ...this.settings(), ...change }, null, 4));
  }
  damagesSettings(): void {
    this.disk.set(CONFIG, '{ "server_enabled": fal');
  }
  forgetsSettings(): void {
    this.disk.delete(CONFIG);
  }

  // ------------------------------------------------------------ what ShowSteward sees of it, and does

  readonly files: ObsFiles = {
    readText: (file) => Promise.resolve(this.disk.get(file) ?? null),
    read: (file) => Promise.resolve(this.disk.get(file) ?? null),
    listDir: (folder) =>
      Promise.resolve([
        ...new Set([...this.disk.keys()].flatMap((file) => (file.startsWith(`${folder}\\`) ? [file.slice(folder.length + 1).split("\\")[0]!] : []))),
      ]),
    write: (file, text) => Promise.resolve(void this.disk.set(file, text)),
    rename: (from, to) => {
      const text = this.disk.get(from);
      if (text === undefined || this.cannotSave) return Promise.reject(new Error("EPERM: operation not permitted, rename"));
      this.disk.set(to, text);
      this.disk.delete(from);
      return Promise.resolve();
    },
    remove: (file) => Promise.resolve(void this.disk.delete(file)),
    makeFolder: () => Promise.resolve(),
    follow: (file) => Promise.resolve(file),
  };
  readonly probe = (): Promise<{ running: boolean; programs: { exe: string; args: string[] }[] }> =>
    Promise.resolve({ running: this.isOpen, programs: this.all().flatMap(({ exe, args }) => (exe === null ? [] : [{ exe, args }])) });
  private all(): Running[] {
    const exe = this.how === "administrator" ? null : OBS_EXE;
    return this.isOpen ? [{ pid: 1, exe, args: this.args }, ...(this.areTwo ? [{ pid: 2, exe, args: [] }] : [])] : [];
  }
  // Each is its own: ShowSteward takes them off this one by one.
  readonly running = (): Promise<boolean> => Promise.resolve(this.isOpen);
  readonly programs = (): Promise<Running[]> => Promise.resolve(this.all());
  readonly places = (): Promise<string[]> => Promise.resolve([]);
  readonly exists = (file: string): Promise<boolean> => Promise.resolve(this.isInstalled && path.win32.normalize(file) === OBS_EXE);
  readonly version = (): Promise<string> => Promise.resolve(this.world.obs.it.obsVersion);
  readonly askToClose = (): Promise<CloseAnswer> => {
    this.asked++;
    if (this.closesWhenAsked) this.world.time.schedule(() => this.closes(), 1_000);
    return Promise.resolve(ANSWERS[this.how]);
  };
  readonly start = (file: string, args: readonly string[]): Promise<void> => {
    if (this.isOpen || path.win32.normalize(file) !== OBS_EXE) throw new Error(`ShowSteward started ${file} ${this.isOpen ? "with OBS open" : ""}`);
    this.started.push([...args]);
    if (this.willBe === "not open") return Promise.resolve();
    // It takes a moment to come up.
    this.world.time.schedule(() => {
      if (this.isOpen) return;
      // Told of no profile, it opens its first.
      this.world.obs.it.profile = args[args.indexOf("--profile") + 1 || args.length] ?? "Untitled";
      if (this.willBe === "open") this.opens([...args]);
      else this.isMute = true;
    }, 1_000);
    return Promise.resolve();
  };

  // ------------------------------------------------------------ its settings, as they were

  /** All that is in its files and its profile. */
  private looks(): Record<string, string> {
    return { ...Object.fromEntries(this.disk), profile: JSON.stringify(this.world.obs.it.profileParameters) };
  }
  /** By OBS's profile. */
  private readonly before = new Map<string, Record<string, string>>();
  /** I begin to do something. What I change there myself is how it was too. */
  marks(anew = false): void {
    const { profile } = this.world.obs.it;
    if (anew || !this.before.has(profile)) this.before.set(profile, this.looks());
  }
  /** What is not as it was; of its WebSocket settings, which. */
  changed(): string[] {
    const now = this.looks();
    const before = this.before.get(this.world.obs.it.profile) ?? now;
    return [...new Set([...Object.keys(before), ...Object.keys(now)])]
      .filter((file) => before[file] !== now[file])
      .flatMap((file) => {
        if (file !== CONFIG || before[file] === undefined || now[file] === undefined) return [file];
        const [was, is] = [before[file], now[file]].map((text) => JSON.parse(text) as Record<string, unknown>) as [
          Record<string, unknown>,
          Record<string, unknown>,
        ];
        return [...new Set([...Object.keys(was), ...Object.keys(is)])].filter((key) => was[key] !== is[key]);
      });
  }
}
