/**
 * The mixer in a scenario: the program that mixes, which is a pretend one (packages/core/src/mixer/fake-engine.ts), the programs whose
 * sound it takes with Windows' slider of each, my microphones, and ShowSteward Mix as OBS's browser has it. No sound comes out.
 */
import type { FakeEngine, FakeEngines, FakePc } from "../../../packages/core/src/mixer/testing.js";
import type { MixerPageLink } from "../../../packages/protocol/src/index.js";
import type { FakeInput } from "../../../packages/core/src/obs/testing.js";
import type { Sound } from "./hearing.js";
import type { World } from "./world.js";

export const MIX = "ShowSteward Mix";

/** Programs a story speaks of. A game can be any of them. */
export const PROGRAMS: Record<string, string> = {
  Minecraft: "javaw.exe",
  "Hollow Knight": "hollow_knight.exe",
  "Google Chrome": "chrome.exe",
  Spotify: "spotify.exe",
  Discord: "discord.exe",
  "VLC media player": "vlc.exe",
  OBS: "obs64.exe",
  Firefox: "firefox.exe",
  Steam: "steam.exe",
  Slack: "slack.exe",
  TeamSpeak: "ts3client_win64.exe",
};
const GAMES = new Set(["Minecraft", "Hollow Knight"]);
export const isGame = (name: string): boolean => GAMES.has(name);
const programOf = (exe: string): string => Object.entries(PROGRAMS).find(([, its]) => its === exe)?.[0] ?? exe;
export function exeOf(name: string): string {
  const exe = PROGRAMS[name];
  if (!exe) throw new Error(`Say which program "${name}" is, in run/mixer-world.ts. There are: ${Object.keys(PROGRAMS).join(" · ")}`);
  return exe;
}

/** Words of 300 ms with 200 ms between, in a quiet room, as a meter has them. */
const speech = (now: number): number => (now % 500 < 300 ? 0.2 : 0.001);
/** How long a recording is, and its playing. */
const RECORDS = { mic: 5_000, mix: 10_000 };
/** OBS's browser tries again this often. */
const BROWSER_MS = 500;

type Spawn = FakeEngines["spawn"];

export class MixerWorld {
  private engines: FakeEngines | null = null;
  constructor(private readonly world: World) {}

  get isThere(): boolean {
    return this.engines !== null;
  }
  private get all(): FakeEngines {
    if (!this.engines) throw new Error("Say first whether the mixer is on");
    return this.engines;
  }
  /** The program that mixes, while one runs. */
  now(): FakeEngine | null {
    return this.engines?.now() ?? null;
  }
  /** What was changed just now has got to it. */
  isTold(): Promise<void> {
    return this.world.time.advance(100);
  }
  /** What it was last told; nothing while none runs. */
  told() {
    return this.now()?.set() ?? null;
  }

  // ------------------------------------------------------------ this computer

  /** Programs that are open and make no sound. */
  private readonly quiet = new Set<string>();
  /** Windows' slider of each program that was open, as Windows keeps it. */
  private readonly sliders = new Map<string, number>();
  private readonly mics = new Set(["Shure MV7+", "Elgato HD60 X", "Rode NT-USB"]);
  private readonly unplugged = new Set<string>();
  private speaks = false;

  private computer(): FakePc {
    const { world, quiet, mics, unplugged } = this;
    const named = (names: Iterable<string>): { id: string; name: string }[] => [...names].map((name) => ({ id: `{${name}}`, name }));
    const open = new Map<string, number>();
    // It says nothing until I do, in a story that has me speak.
    const waitsForMe = world.story.includes("I speak");
    return {
      open,
      choices: {
        get devices() {
          return named(mics);
        },
        get outputs() {
          return named(world.sound.names);
        },
        get apps() {
          return [...open.keys()].map((exe) => ({ exe, name: programOf(exe), playing: !quiet.has(exe) }));
        },
      },
      loudness: (of) => (of !== "mic" ? Number(!quiet.has(of)) : this.speaks ? speech(world.time.now()) : waitsForMe ? 0 : 1),
      talking: () => this.speaks,
      unplugged,
    };
  }
  /** I talk from now on. */
  iSpeak(): void {
    this.speaks = true;
  }
  /** Open, and heard unless it is said to be silent. `slider`: where Windows has it, 0 to 1. */
  opens(name: string, { slider, silent = false }: { slider?: number; silent?: boolean } = {}): void {
    const exe = exeOf(name);
    const { open } = this.all.pc;
    open.set(exe, slider ?? open.get(exe) ?? this.sliders.get(exe) ?? 1);
    if (silent) this.quiet.add(exe);
    else this.quiet.delete(exe);
    this.now()?.tell();
  }
  closes(name: string): void {
    const exe = exeOf(name);
    const { open } = this.all.pc;
    this.sliders.set(exe, open.get(exe) ?? this.sliders.get(exe) ?? 1);
    open.delete(exe);
    this.now()?.tell();
  }
  isOpen(name: string): boolean {
    return this.all.pc.open.has(exeOf(name));
  }
  /** Windows' own slider of a program, 0 to 1. One that is closed keeps its place. */
  slider(name: string): number {
    const exe = exeOf(name);
    return this.all.pc.open.get(exe) ?? this.sliders.get(exe) ?? 1;
  }
  /** I move it in Windows. A mute there is told as nothing. */
  moves(name: string, to: number): void {
    if (!this.isOpen(name)) throw new Error(`"${name}" isn't open, so Windows has no slider for it`);
    const engine = this.now();
    if (engine) engine.moveSlider(exeOf(name), to);
    else this.all.pc.open.set(exeOf(name), to);
  }
  hasMic(name: string): boolean {
    return this.mics.has(name);
  }
  plugsIn(name: string): void {
    this.mics.add(name);
    this.unplugged.delete(name);
    this.now()?.tell();
  }
  unplugs(name: string): void {
    this.mics.delete(name);
    this.unplugged.add(name);
    this.now()?.tell();
  }

  // ------------------------------------------------------------ the program that mixes

  /** ShowSteward has one to start. `platform`: the kind of computer. */
  async comes(platform: NodeJS.Platform = "win32"): Promise<void> {
    const { world } = this;
    if (this.engines) return;
    const { fakeEngines } = await import("../../../packages/core/src/mixer/testing.js");
    const engines = fakeEngines(this.computer(), { sampleMs: (what) => RECORDS[what] });
    this.engines = engines;
    engines.onEngine = (engine) => this.listensTo(engine);
    // OBS's browser loads the mixer's page while its source is in a scene, and tries again by itself.
    const browser = setInterval(() => this.looks(), BROWSER_MS);
    world.obs.onChange(() => this.looks());
    world.after(() => (clearInterval(browser), engines.end()));
    world.options.mixerForTests = { platform, spawn: this.spawn, spawnRestore: engines.spawnRestore };
    world.crashes.push(() => this.goesOnAlone());
    await this.has({ command: "the program that mixes" });
  }
  /** ShowSteward starts again with this program for its mixer, or with none, and I am back on the page I was on. */
  async has(engine: { command: string } | undefined): Promise<void> {
    const { world } = this;
    const hash = world.windows.isOpen() ? new URL(world.windows.front().page.url()).hash : null;
    if (engine) world.options.mixerEngine = engine;
    else delete world.options.mixerEngine;
    // Never the port of a mixer that this computer really has.
    const { freePort } = await import("../../../packages/core/src/ports/testing.js");
    const port = await freePort();
    await world.keepInstead("mixer-here", (kept) => ({ ...kept, port }));
    if (hash !== null) await world.windows.show("studio", hash);
  }

  /** Those that are to start and wait for the story to say that they do. */
  private readonly waiting: (() => void)[] = [];
  private holdsStarts = false;
  /** ShowSteward is gone from one moment to the next, and can stop nothing. */
  private isAlone = false;
  private readonly spawn: Spawn = (command, env) => {
    const listeners: ((code: number | null) => void)[] = [];
    let one: ReturnType<Spawn> | null = null;
    let killed = false;
    const starts = (): void => {
      if (killed) return;
      one = this.all.spawn(command, env);
      for (const listener of listeners) one.onExit(listener);
    };
    if (this.holdsStarts) this.waiting.push(starts);
    else starts();
    return {
      onExit: (listener) => (one ? one.onExit(listener) : void listeners.push(listener)),
      kill: () => {
        if (this.isAlone) return;
        killed = true;
        if (one) one.kill();
        else for (const listener of listeners) listener(null);
      },
    };
  };
  /** It ends as if it was killed. What ShowSteward starts then takes until `startsAgain`; or it never works. */
  ends({ forGood = false } = {}): void {
    const engine = this.now();
    if (!engine) throw new Error("The mixer's own program isn't running");
    this.holdsStarts = !forGood;
    this.all.fail = forGood ? 1 : null;
    engine.kill();
  }
  startsAgain(): void {
    this.holdsStarts = false;
    this.all.fail = null;
    for (const start of this.waiting.splice(0)) start();
  }
  /** Windows ends it with everything else. */
  endsWithWindows(): void {
    const engine = this.now();
    if (!engine) return;
    this.notesStop();
    engine.kill();
  }
  /** ShowSteward crashes: the one that mixes goes on by itself, and lets the next ShowSteward in. */
  private goesOnAlone(): () => void {
    const engine = this.now();
    this.isAlone = true;
    engine?.dropControl(true);
    return () => {
      this.isAlone = false;
      engine?.takeControl();
    };
  }

  /** Which of OBS's sources were muted as it was first heard, and as it was told to stop: since ShowSteward started it, or since I turned it on. */
  mutedAsHeard: ReadonlySet<string> | null = null;
  mutedAsStopped: ReadonlySet<string> | null = null;
  private readonly mutedNow = (): Set<string> => new Set(this.world.obs.it.inputs.filter(({ muted }) => muted).map(({ name }) => name));
  private notesStop(): void {
    this.mutedAsStopped = this.mutedNow();
  }
  private listensTo(engine: FakeEngine): void {
    this.mutedAsHeard = this.mutedAsStopped = null;
    engine.onCommand = (command) => {
      if (command.kind === "stop") this.notesStop();
      if (command.kind === "set") this.notesHeard(command);
    };
  }
  /** Its page is open and a sound of mine goes there: from now on it is heard. */
  private notesHeard(told = this.told()): void {
    if (told?.mixing && this.now()!.pages() > 0 && told.channels.some(({ heard }) => heard)) this.mutedAsHeard ??= this.mutedNow();
  }

  // ------------------------------------------------------------ ShowSteward Mix in OBS

  /** The mix's own source. */
  source(): FakeInput | null {
    return this.world.obs.it.inputs.find(({ settings }) => typeof settings?.url === "string" && settings.url.includes("/mix?")) ?? null;
  }
  /** The story says when OBS loads it. */
  get waitsForMe(): boolean {
    return this.world.story.includes("OBS loads ShowSteward Mix");
  }
  /** OBS has loaded its page; null: it does so as soon as it can. */
  private loaded: boolean | null = null;
  neverLoads(): void {
    this.loaded = false;
  }
  loads(): void {
    this.loaded = true;
    this.looks();
  }
  unloads(): void {
    this.loaded = false;
    this.now()?.closePages();
  }
  private hadIt = false;
  private opening = false;
  private looks(): void {
    const engine = this.now();
    const source = this.source();
    if (!this.world.obs.it.running || !source) {
      // The next time it begins with nothing.
      if (this.hadIt && this.waitsForMe) this.loaded = false;
      this.hadIt = false;
      return engine?.closePages();
    }
    this.hadIt = true;
    if (!(this.loaded ?? !this.waitsForMe) || !engine || this.opening || engine.pages() > 0) return;
    this.opening = true;
    void engine.openPage(source.settings!.url as string).finally(() => {
      this.opening = false;
      if (this.now()) this.notesHeard();
    });
  }

  // ------------------------------------------------------------ what comes of it

  /** What leaves the mixer comes out of OBS now: its page is open, and its source is on air, unmuted and not turned right down. */
  reachesViewers(): boolean {
    const source = this.source();
    return (this.now()?.pages() ?? 0) > 0 && source !== null && this.world.obs.onAir(source.name) && !source.muted && (source.volumeMul ?? 1) > 0.001;
  }
  /** The music goes back out of the mixer by its own source in OBS ("Split music channel"). */
  get givesMusicBack(): boolean {
    return this.told()?.splitMusic === true;
  }
  /** How much is left, 0 to 1, of what a page of ours sends the mixer; null: it sends it nothing, and plays its sound itself. */
  leaves(page: "alerts" | "music", link: MixerPageLink | undefined): number | null {
    const channel = this.told()?.channels.find(({ kind }) => kind === page);
    if (!link || !channel) return null;
    if (!channel.heard) return 0;
    if (page === "alerts") return Number(this.reachesViewers());
    return this.givesMusicBack || this.reachesViewers() ? channel.volume01 ** 2 : 0;
  }
  /** The programs whose sound a sound of the mixer's has, among those that make any. */
  private sounding(exes: readonly string[], others = false): string[] {
    const { open } = this.all.pc;
    return [...open.keys()].filter((exe) => exes.includes(exe) !== others && !this.quiet.has(exe));
  }
  /**
   * All that viewers hear of my microphone and my programs: from the mixer, and from OBS's own sources that aren't muted, so what is in
   * both is there twice. `named`: what my sounds are called. Each program goes by its own name too.
   */
  viewersHear(named: ReadonlyMap<string, string>): Sound[] {
    if (!this.engines) return [];
    const { it } = this.world.obs;
    const all: Sound[] = [];
    if (it.running)
      for (const { name, kind, muted, active, volumeMul = 1 } of it.inputs) {
        if (muted || !active) continue;
        const loud = Math.round(volumeMul * 100);
        if (kind === "wasapi_input_capture") all.push({ name: name === "Mic/Aux" ? "Microphone" : name, loud });
        if (kind === "wasapi_output_capture") for (const exe of this.sounding([], true)) all.push({ name: programOf(exe), loud });
      }
    const reaches = this.reachesViewers();
    const music = it.inputs.find(({ settings }) => String(settings?.url).includes("/music/"));
    const musicIsOn = music !== undefined && !music.muted && this.world.obs.onAir(music.name);
    for (const { id, kind, heard, volume01, apps, device } of this.told()?.channels ?? []) {
      if (!heard || kind === "alerts" || !(kind === "music" && this.givesMusicBack ? musicIsOn : reaches)) continue;
      const loud = Math.round((kind === "music" ? volume01 ** 2 : volume01) * 100);
      const programs = this.sounding(apps, kind === "rest").map(programOf);
      const from = kind === "mic" ? ["Microphone"] : device ? [device.name] : programs;
      const name = named.get(id) ?? id;
      const called = kind !== "music" && from.length > 0 && !from.includes(name) ? [...from, name] : from;
      all.push(...called.map((one) => ({ name: one, loud })));
    }
    return all;
  }
  /** What I hear of them: my programs as Windows plays them, and what the mixer plays in my headphones. */
  iHear(named: ReadonlyMap<string, string>): Sound[] {
    if (!this.engines) return [];
    const { open } = this.engines.pc;
    const programs = this.sounding([], true).map((exe) => ({ name: programOf(exe), loud: Math.round(open.get(exe)! * 100) }));
    const played = (this.told()?.channels ?? []).filter(({ kind, device }) => kind === "mic" || device !== null);
    return [...programs, ...played.map(({ id, ears01 }) => ({ name: named.get(id) ?? id, loud: Math.round(ears01 * 100) }))];
  }
  /** Which output it plays to me on; null: the computer's own. */
  playsOn(): string | null {
    const name = this.told()?.headphones?.name;
    return name !== undefined && this.world.sound.names.has(name) ? name : null;
  }
  outputsChanged(): void {
    this.now()?.tell();
  }
}
