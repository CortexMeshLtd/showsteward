/**
 * What one scenario has: the whole Core in this process, with a pretend clock, a pretend Twitch and, where a sentence needs it, a
 * pretend OBS and the music as it is heard. A @screen one has the app's windows too. Each starts at the first sentence that
 * asks for it.
 */
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { threadId } from "node:worker_threads";
import { expect } from "vitest";
import { createCore, type Core } from "../../../packages/core/src/app/core.js";
import type { CoreDeps } from "../../../packages/core/src/app/core-deps.js";
import { installFakeChat } from "../../../packages/core/src/chat/fake-chat.js";
import { createIpcClient, type IpcClient } from "../../../packages/core/src/ipc/index.js";
import { silentLogger, systemClock, systemSchedule } from "../../../packages/core/src/ports/index.js";
import { patient, pretendTime, type Alongside, type PretendTime } from "../../../packages/core/src/ports/testing.js";

import { createMemoryKeyringBackend, createSecretStore } from "../../../packages/core/src/secrets/index.js";
import {
  createFakeEventSub,
  createFakeRewards,
  createFakeStreamStats,
  createFakeTime,
  createFakeTwitch,
} from "../../../packages/core/src/twitch-fake/index.js";
import { appContract, type AppContract } from "../../../packages/protocol/src/index.js";
import { AssistantWorld } from "./assistant-world.js";
import { BackgroundService } from "./background-service.js";
import { Chance } from "./chance.js";
import { Converter } from "./converter.js";
import { CommandsWorld, CountersWorld, TimersWorld } from "./commands-world.js";
import { connectionDirIn, Decks } from "./decks.js";
import { DeckPage } from "./deck-page.js";
import { DiscordWorld } from "./discord-world.js";
import { ProgramsWorld } from "./programs-world.js";
import { FirebotWorld } from "./firebot-world.js";
import { HomeNetwork } from "./home-network.js";
import { v1Of } from "./v1-world.js";
import { LightsWorld } from "./lights-world.js";
import { Disk } from "./disk.js";
import { KeptFiles } from "./kept-files.js";
import { DonationsWorld, SERVICES } from "./donations-world.js";
import { ModsWorld } from "./mods-world.js";
import { install } from "./installed.js";
import { NoticesWorld } from "./notices-world.js";
import { RaidsWorld } from "./raids-world.js";
import { RecapsWorld } from "./recaps-world.js";
import { ScheduleWorld } from "./schedule-world.js";
import { MusicWorld } from "./music-world.js";
import { Computer, useComputer } from "./electron.js";
import { ObsWorld } from "./obs-world.js";
import { OverlayWorld } from "./overlay-world.js";
import { ME, PEOPLE, type Person } from "./people.js";
import { builtPage } from "./theme-files.js";
import { PollsWorld } from "./polls-world.js";
import { PlexWorld } from "./plex-world.js";
import { RulesWorld } from "./rules-world.js";
import { SitesWorld } from "./sites-world.js";
import { Desk } from "./desk.js";
import { SoundDevices } from "./sound-devices.js";
import { SoundPages } from "./sound-page.js";
import type { Question } from "./telling.js";
import { TrayIcon } from "./tray.js";
import { MixerWorld } from "./mixer-world.js";
import { TwitchWorld } from "./twitch-world.js";
import { beginsSetup, isAboutSetup } from "./setup-pages.js";
import { standInsOfSetup } from "./outside.js";
import { RealOverlay } from "./overlay-browser.js";
import { PAGES } from "./pages.mjs";
import { Updates } from "./updates-world.js";
import { VoicesWorld } from "./voices-world.js";
import { WindowProgram } from "./window-program.js";
import { OpenedTwice } from "./opened-twice.js";
import { Windows } from "./windows.js";

/** Written out: left to TypeScript, the whole contract would be spelled out here, and the check takes 20 minutes. */
export type Client = IpcClient<AppContract>;
const connect = (core: Core): Client => createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
/**
 * Where the pages for OBS are: the same after a restart, as OBS keeps the address. Never one the system hands out by itself
 * (those are higher), and another in each process and thread, so that no other run takes it in between.
 */
const PORT = 20_000 + ((process.pid * 7 + threadId * 101) % 20_000);

/** The app's windows, its music pages and its overlay: each in the browser, with a clock of its own. */
const all = (them: readonly Alongside[]): Alongside => ({
  rest: async (still) => {
    for (const one of them) if (!(await one.rest(still))) return false;
    return true;
  },
  move: async (ms, leap) => void (await Promise.all(them.map((one) => one.move(ms, leap)))),
  step: () => Math.min(...them.map((one) => one.step())),
  due: (longer) => Math.min(...them.map((one) => one.due?.(longer) ?? Infinity)),
});

export class World {
  /** `onPages`: what I do is done on the pages, wherever there is one for it. */
  constructor(readonly onPages = false) {
    // It tells of it a moment after it has answered whoever changed it.
    this.stats.changed = () => void this.time.schedule(() => this.tellChannel(), 500);
  }
  readonly windows = this.makesWindows();
  protected makesWindows(): Windows {
    return new Windows(this);
  }
  readonly overlayPort = PORT;
  /** The real music pages, for a scenario about the sound itself. */
  readonly sounds = new SoundPages(this);
  /** The real overlay page, for a scenario about how it looks. */
  readonly realOverlay = new RealOverlay(this);
  readonly time: PretendTime = pretendTime(undefined, {
    threads: true,
    alongside: all([this.windows, this.sounds, this.realOverlay]),
    apart: () => this.isApart,
  });
  /** ShowSteward runs in programs of its own (app/app-world.ts). */
  get isApart(): boolean {
    return false;
  }
  readonly obs = new ObsWorld(this);
  readonly music = new MusicWorld(this);
  readonly voices = new VoicesWorld();
  readonly overlay = new OverlayWorld(this);
  /** What the pages ask, which can be away. */
  readonly service = new BackgroundService(this);
  readonly rules = new RulesWorld(this);
  /** What wheels, games and giveaways pick, where a scenario says so. */
  readonly chance = new Chance();
  readonly keptFiles = new KeptFiles(this);
  readonly commands = new CommandsWorld(this);
  readonly counters = new CountersWorld(this);
  readonly timers = new TimersWorld(this);
  readonly sound = new SoundDevices(this);
  readonly mixer = new MixerWorld(this);
  readonly plex = new PlexWorld(this);
  readonly donations = new DonationsWorld(this);
  /** My moderators' mod view: the relay's half of it, and their browsers. */
  readonly mods = new ModsWorld(this);
  readonly tray = new TrayIcon(this);
  readonly program = new WindowProgram(this);
  readonly openedTwice = new OpenedTwice(this);
  readonly desk = new Desk(this);
  readonly updates = new Updates(this);
  readonly sites = new SitesWorld(this);
  /** Mine, outside ShowSteward: the same one after a restart. */
  computer!: Computer;
  readonly homeNetwork = new HomeNetwork(this);
  readonly decks = new Decks(this);
  readonly deckPage = new DeckPage(this);
  readonly discord = new DiscordWorld(this);
  readonly programs = new ProgramsWorld();
  readonly lights = new LightsWorld(this);
  readonly firebot = new FirebotWorld(this);
  /** What makes files ready for OBS: no program is started for it. */
  readonly converter = new Converter();
  readonly assistant = new AssistantWorld(this);
  private readonly tidying: (() => unknown)[] = [];
  protected started: Promise<{ core: Core; client: Client }> | null = null;
  private folder: Promise<string> | null = null;
  /** This computer's password store, and how ShowSteward gets to it. */
  readonly passwords = createMemoryKeyringBackend();
  readonly secrets = createSecretStore({ service: "memory", logger: silentLogger, backend: this.passwords });
  readonly twitch = createFakeTwitch(systemClock);
  readonly events = createFakeEventSub(this.twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  /** For the chat drawn in the picture of a layout: it asks for its emotes. */
  readonly stats = createFakeStreamStats(this.twitch, systemClock);
  readonly rewards = createFakeRewards(this.twitch);
  readonly chat = installFakeChat(this.twitch, systemClock);
  readonly onTwitch = new TwitchWorld(this);
  /** The polls and predictions on Twitch. */
  readonly polls = new PollsWorld(this);
  readonly schedule = new ScheduleWorld(this);
  readonly raids = new RaidsWorld(this);
  readonly recaps = new RecapsWorld(this);
  readonly notices = new NoticesWorld(this);
  /** How this ShowSteward differs from the usual one ("Starter music" that is there): before the sentence that starts it. */
  readonly options: Partial<CoreDeps> = {};
  /** This ShowSteward starts for the first time on this computer: nothing is signed in, and nothing has been read or set. */
  isNew = false;
  justInstalled(): void {
    if (this.isRunning) throw new Error("ShowSteward has started already: say this first");
    this.isNew = true;
    void this.onTwitch.isSignedOut();
    this.options.setup = true;
    this.windows.tipsSeen = false;
    install(this);
  }
  /** What the last thing I did was answered with, in words: "I am told" at @core. */
  answered: string[] = [];
  /** Where there is no page: what comes of the file I choose, in the dialog that what I did just now has opened. */
  asksForFile: ((client: Client, file: string) => Promise<unknown>) | null = null;
  /** Where there is no page: what the button I pressed just now asks first. */
  question: Question | null = null;
  /** All it says, tables included: some things have to be there for it before anything happens. */
  story: readonly string[] = [];
  /** The part it is about: its folder. */
  part = "";
  /** The sentence after this one: some things can only be made ready before they happen ("… before it is heard"). */
  next = "";
  /** All of them that come after it. */
  toCome: readonly string[] = [];
  /** The next thing that happens in it. */
  nextWhen = "";
  /** What "Undo" does now: whatever offers one says so. */
  undo: ((client: Client) => Promise<unknown>) | null = null;
  /** What "Cancel" stops now, while something goes on that can be. */
  underWay: (() => Promise<unknown>) | null = null;

  /** Scenes have been added in OBS by a story that has the overlay or the music in every one. */
  async isInEveryScene(): Promise<void> {
    if (this.overlay.isSetUp) await this.overlay.inEveryScene();
    if (this.overlay.isSetUp && this.music.isInObs) await this.music.inEveryScene();
  }

  /** How many things have been done. */
  things = 0;
  /** One thing after another is done: this is the next. */
  nextThing(): void {
    this.things++;
    this.lately = this.chat.posted.length;
  }
  /** I begin to do something: "nothing changes" and the like are about what comes of it. */
  async acts(): Promise<void> {
    await this.keptFiles.marks();
    this.obs.marks();
    this.overlay.marks();
    this.rules.marks();
    this.tray.messages = [];
    this.decks.marks();
    this.notices.now = [];
    await this.windows.chimedNothing();
    this.program.marks();
    this.windows.asked.length = 0;
    this.windows.asks.length = 0;
    // What was said before I had done anything is how the story began.
    this.looked = Math.max(this.looked, this.hasActed ? this.counted : this.chat.posted.length);
    this.hasActed = true;
    this.before = this.chat.posted.length;
    this.onTwitch.marks();
  }

  /**
   * What a person takes over anything they do, at the least. A page may use it: a question takes no answer in its first half
   * second, and a part that has to be fetched is shown a third of a second after its place.
   */
  moment(): Promise<void> {
    return this.time.advance(500);
  }

  /** Done when the scenario ends, the last first. */
  after(undo: () => unknown): void {
    this.tidying.push(undo);
  }

  /** A folder of the scenario's own, gone when it ends. */
  dir(): Promise<string> {
    return (this.folder ??= mkdtemp(path.join(tmpdir(), "showsteward-feature-")).then((dir) => {
      this.folderNow = dir;
      this.tidying.unshift(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
      return dir;
    }));
  }
  /** The same, or null when nothing has been put in one yet. */
  folderNow: string | null = null;
  /** Where ShowSteward says where it is, for the plugins of my Stream Deck and Loupedeck. */
  async connectionDir(): Promise<string> {
    return connectionDirIn(await this.dir());
  }
  /** The streamer's own files, by the names a scenario gives them. */
  disk(): Promise<Disk> {
    return (this.files ??= this.dir().then((dir) => {
      const disk = new Disk(path.join(dir, "disk"));
      // The next scenario may never speak of its disk, and has this one's under it then.
      this.after(() => (disk.under.refuses = null));
      return disk;
    }));
  }
  private files: Promise<Disk> | null = null;

  core(): Promise<{ core: Core; client: Client }> {
    return (this.started ??= this.start().then(async (started) => {
      await this.onTwitch.starts(started.client);
      await beginsSetup(this, started.client);
      return started;
    }));
  }
  /** My PC is asleep, and for how long it has been: what happens elsewhere meanwhile, ShowSteward hears when it wakes. */
  asleep: { ms: number } | null = null;
  /** Whether it has started: what it starts with (options) is said before that. */
  get isRunning(): boolean {
    return this.started !== null;
  }
  /** What a window would ask the Core. */
  async client(): Promise<Client> {
    return (await this.core()).client;
  }
  /** Asks the Core for what a button does, for as long as that takes, and keeps the answer's words. */
  async does(action: (client: Client) => Promise<unknown>): Promise<void> {
    const client = await this.client();
    this.answered = [];
    try {
      const answer = await this.time.during(action(client), 50);
      // What was done, or a "no" that is no error, says so.
      const { message, title, done, saved, reason } = (answer ?? {}) as Partial<Record<"message" | "title" | "done" | "saved" | "reason", unknown>>;
      this.answered = [message, saved === false ? title : null, done, reason].filter((one) => typeof one === "string");
    } catch (err) {
      if ((err as Error).name !== "IpcRequestError") throw err;
      this.answered = [(err as Error).message];
    }
    await this.time.settle();
  }
  /** Puts something in place through the Core, before the story: a "no" is an error. */
  async puts<T>(action: (client: Client) => Promise<T>): Promise<T> {
    const client = await this.client();
    const answer = await this.time.during(action(client), 50);
    const { ok, reason, message, error } = (answer ?? {}) as Partial<Record<"ok" | "reason" | "message" | "error", unknown>>;
    if (ok === false) throw new Error(`ShowSteward doesn't take that: ${String(reason ?? message ?? error)}`);
    await this.time.settle();
    return answer;
  }

  /** What this ShowSteward is made with: everything outside it is a stand-in. */
  protected async parts(): Promise<Omit<CoreDeps, "onQuitRequested">> {
    const dir = await this.dir();
    const musicPageDir = path.join(dir, "music-page");
    const ownPageDir = path.join(dir, "overlay-page");
    const made = path.join(dir, "deck-page");
    const deckPageDir = this.onPages ? path.join(PAGES, "deck") : made;
    for (const page of [musicPageDir, ownPageDir, made]) await mkdir(page, { recursive: true });
    // It came with ShowSteward, before any disk was full.
    let themePageFile = "";
    await this.whileThereIsRoom(async () => {
      await writeFile(path.join(made, "index.html"), "the web deck's page");
      themePageFile = await builtPage(dir);
      if (this.story.some((text) => text.startsWith("the overlay in OBS is from the ShowSteward before"))) await this.realOverlay.hasItsOwn(ownPageDir);
    });
    const overlayPageDir = this.realOverlay.isUsed && !this.realOverlay.folder ? path.join(PAGES, "overlay-page") : ownPageDir;
    this.computer ??= new Computer(path.join(dir, "computer"));
    useComputer(this.computer);
    return {
      dataRoot: path.join(dir, "data"),
      app: { version: "0.0.0-test" },
      secrets: this.secrets,
      twitchClientId: this.twitch.clientId,
      http: this.onTwitch.http,
      ...(this.part === "overlays" ||
      this.story.some((s) =>
        /^(my chat has the pictures:|the picture of the emote .*|I open the settings of the widget "Chat"|I open the Overlay layouts page)$/.test(s),
      )
        ? { fetchPicture: this.onTwitch.pictures.fetch }
        : {}),
      connectWebSocket: this.events.connect,
      overlayPort: PORT,
      remote: { port: 0, lanPort: 0, lanBind: "127.0.0.1", connectionDir: await this.connectionDir() },
      obs: true,
      obsSocketForTests: this.obs.socket,
      obsComputer: this.obs.program,
      musicPageDir,
      themePageFile,
      overlayPageDir,
      deckPageDir,
      rulesForTests: (activity) => this.rules.hears(activity),
      chanceForTests: this.chance.deps,
      pairingCheckForTests: () => this.decks.check,
      plex: { fake: (await this.plex.fake()).url },
      ...(await this.donations.begins()),
      trayHelper: { command: "the program that draws the icon" },
      spawnTrayHelper: this.tray.spawn,
      programs: this.programs.starts,
      ...this.program.begins(),
      ...this.discord.instead,
      ...(await this.lights.instead()),
      settingsImport: { ...(await this.firebot.instead()), ...(await v1Of(this).instead()) },
      converterForTests: this.converter.instead,
      // Only for a story that says something of it, or "I have just installed ShowSteward".
      setup: isAboutSetup(this),
      tts: this.voices.engines,
      // Left out, these are the real settings files of the apps on this computer.
      assistants: {
        port: 0,
        claudeDesktopConfig: path.join(dir, "claude-desktop.json"),
        appConfigs: { vscode: path.join(dir, "vscode.json"), devin: path.join(dir, "devin.json") },
      },
      ...(this.part === "setup" || this.part === "assistants" ? standInsOfSetup(this) : {}),
      ...this.options,
    };
  }
  protected async start(): Promise<{ core: Core; client: Client }> {
    // Its own files came with it: a disk that is full had room for them.
    const parts = await this.whileThereIsRoom(() => this.parts());
    const core = createCore({ onQuitRequested: () => (this.onQuit ? this.onQuit() : void core.stop()), ...parts });
    this.after(() => core.stop());
    this.overlay.starts();
    expect(await this.time.during(core.start())).toBe("started");
    const client = connect(core);
    this.after(() => client.close());
    await this.sites.starts(client);
    this.after(() => this.sites.stops());
    // Or they would go on asking for it, on the port that the next story's ShowSteward has, until there is no room for its own.
    this.after(() => this.overlay.stops());
    this.music.starts(client);
    this.notices.starts(client);
    this.overlay.looksOutOfSight(client);
    return { core, client };
  }

  /** ShowSteward closes by itself, to start again with a backup in its place: whoever tells of that sees to it. */
  onQuit: (() => void) | null = null;

  /** I have closed it, and it hasn't started again: what goes on meanwhile doesn't start it. */
  wasClosed = false;
  /** ShowSteward closes, every window of it, the way it does when I quit it. */
  async closeShowSteward(): Promise<void> {
    const { core, client } = await this.core();
    await this.windows.closeAll();
    await this.program.closes();
    await this.updates.closes();
    await this.desk.closes();
    this.sites.stops();
    this.music.stops();
    this.overlay.stops();
    client.close();
    const stopped = core.stop();
    if (this.files) {
      // What waits for the disk is told to stop first, and then finds it answering again.
      await this.time.settle();
      (await this.files).goesOn();
    }
    await this.time.during(stopped);
    this.started = null;
    this.wasClosed = true;
  }
  /** What goes on by itself when it crashes: told just before, and again (what each gives back) once it is gone. */
  readonly crashes: (() => () => void)[] = [];
  /** It is gone from one moment to the next: it says nothing more to anybody, and keeps nothing more than it had. */
  async crash(): Promise<void> {
    await this.core();
    await this.time.settle();
    const data = path.join(await this.dir(), "data");
    const asItWas = `${data}-as-it-was`;
    await cp(data, asItWas, { recursive: true });
    const goOn = this.crashes.map((begins) => begins());
    // The one here can only be closed in good order, so nobody hears it, and what it writes meanwhile is thrown away.
    (await this.disk()).goesOn();
    this.sounds.cut();
    await this.obs.unheard(async () => {
      const { offline } = this.twitch;
      this.twitch.offline = true;
      await this.decks.leavesItsFile(() => this.lights.unheard(() => this.discord.unheard(() => this.closeShowSteward())));
      this.twitch.offline = offline;
    });
    for (const then of goOn) then();
    await rm(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    await rename(asItWas, data);
  }
  /** For the first time in this story, or again. */
  async beginsRunning(): Promise<void> {
    if (this.started || this.wasClosed || this.olderHad.length > 0) return this.startShowSteward();
    await this.core();
  }
  /** It starts again on the same computer: what it had kept is all there is. */
  async startShowSteward(): Promise<void> {
    if (this.olderHad.length > 0) await this.asAnOlderOneLeftIt();
    if (this.started) throw new Error("ShowSteward is running already");
    this.started = this.start();
    this.wasClosed = false;
    await this.started;
    await this.onTwitch.listens();
    await this.donations.starts();
    await this.overlay.isBack();
  }
  /** The computer goes off while it starts: it never gets there, and nothing of it goes on. */
  async goesOffAsItStarts(): Promise<void> {
    await expect(this.start()).rejects.toThrow();
    this.started = null;
    this.wasClosed = true;
  }

  private async keptFile(area: string): Promise<string> {
    return path.join(await this.dir(), "data", "settings", `${area}.json`);
  }
  /** What ShowSteward has kept on the computer of this part: only for what nothing shows until later. */
  async kept(area: string): Promise<unknown> {
    return (JSON.parse(await readFile(await this.keptFile(area), "utf8")) as { data: unknown }).data;
  }
  /** What is on the computer of this part is spoiled, as when the power goes while it is written. */
  async damageKept(file: string): Promise<void> {
    await writeFile(await this.keptFile(file.replace(/\.json$/, "")), '{ "schemaVersion": 1, "da');
  }
  /** ShowSteward finds a file of its own like this when it starts, before the story. */
  async finds(file: string, how: "in use" | "from a newer one"): Promise<void> {
    await this.core();
    await this.closeShowSteward();
    // A folder of that name can't be read either.
    if (how === "in use") {
      const it = await this.keptFile(file.replace(/\.json$/, ""));
      await rm(it, { force: true });
      await mkdir(it, { recursive: true });
    } else {
      await this.rewrite(file.replace(/\.json$/, ""), (data) => data, { schemaVersion: 99 });
      this.made.set(file, await readFile(await this.keptFile(file.replace(/\.json$/, "")), "utf8"));
    }
    await this.startShowSteward();
  }
  /** It is there, and nobody can open it: ShowSteward finds it so as it starts. */
  async cannotRead(file: string): Promise<void> {
    await this.core();
    await this.closeShowSteward();
    const it = await this.keptFile(file.replace(/\.json$/, ""));
    this.heldBack = await readFile(it, "utf8");
    // A folder of that name can't be read either.
    await rm(it, { force: true });
    await mkdir(it, { recursive: true });
    await this.startShowSteward();
  }
  private heldBack: string | null = null;
  /** ShowSteward has tried again by itself since. */
  async canReadAgain(file: string): Promise<void> {
    if (this.heldBack === null) throw new Error(`"${file}" could be read`);
    const it = await this.keptFile(file.replace(/\.json$/, ""));
    await rm(it, { recursive: true, force: true });
    await writeFile(it, this.heldBack);
    this.heldBack = null;
    await this.time.advance(60_000);
  }
  /** What the story made of the file by itself, if it did: "is as it was". */
  private readonly made = new Map<string, string>();
  async isAsItWas(file: string): Promise<boolean> {
    const was = this.made.get(file);
    if (was === undefined) throw new Error(`Nothing was done to "${file}"`);
    return (await readFile(await this.keptFile(file.replace(/\.json$/, "")), "utf8")) === was;
  }
  /** Something only an earlier version could set. Before the story: ShowSteward starts again with it. */
  async keepInstead(area: string, change: (data: Record<string, unknown>) => Record<string, unknown>, form = 1): Promise<void> {
    await this.core();
    await this.closeShowSteward();
    // The form counts only where nothing is kept yet: read as an older one, it would lose what is new since.
    await this.rewrite(area, change, existsSync(await this.keptFile(area)) ? {} : { schemaVersion: form });
    await this.startShowSteward();
  }
  /** What is in one of its files: all of it once ShowSteward has closed. */
  async keeps<T>(area: string): Promise<T> {
    return (JSON.parse(await readFile(await this.keptFile(area), "utf8")) as { data: T }).data;
  }
  /** What is in one of its files is put otherwise. Only while it is closed. */
  async rewrite(area: string, change: (data: Record<string, unknown>) => Record<string, unknown>, version = {}): Promise<void> {
    const file = await this.keptFile(area);
    await mkdir(path.dirname(file), { recursive: true });
    const kept = (existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : { schemaVersion: 1 }) as { data?: Record<string, unknown> };
    await writeFile(file, JSON.stringify({ ...kept, ...version, data: change(kept.data ?? {}) }));
  }
  /**
   * The one that runs until "I start ShowSteward" is an older one, which kept these in the form of that time. What it did until then is
   * done by this one, and its files are put so before the new one reads them.
   */
  older(area: string, schemaVersion: number, had: Record<string, unknown>): void {
    this.olderHad.push({ area, schemaVersion, had });
  }
  private readonly olderHad: { area: string; schemaVersion: number; had: Record<string, unknown> }[] = [];
  private async asAnOlderOneLeftIt(): Promise<void> {
    if (this.started) await this.closeShowSteward();
    for (const { area, schemaVersion, had } of this.olderHad.splice(0)) await this.rewrite(area, (data) => ({ ...data, ...had }), { schemaVersion });
  }

  /** Nothing can be written where it keeps its settings, as when a disk is full or a folder is locked. */
  async cannotKeep(): Promise<void> {
    await this.core();
    const folder = path.join(await this.dir(), "data", "settings");
    await rename(folder, `${folder}-away`);
    await writeFile(folder, "");
  }
  async canKeepAgain(): Promise<void> {
    const folder = path.join(await this.dir(), "data", "settings");
    await rm(folder);
    await rename(`${folder}-away`, folder);
  }

  /** The disks have no room for anything more, or have it again. */
  async diskIsFull(full: boolean): Promise<void> {
    if (!this.wasClosed) await this.core();
    // What is on stream before the story begins was put there while there was room.
    if (full) await this.overlay.isThereForIt();
    const { under } = await this.disk();
    under.full = full;
    if (full) this.after(() => (under.full = false));
  }
  /** What was so before the story: a disk that is full in it had room then. */
  async whileThereIsRoom<T>(work: () => Promise<T>): Promise<T> {
    const { under } = await this.disk();
    const { full } = under;
    under.full = false;
    const made = await work();
    under.full = full;
    return made;
  }
  /** Nothing outside this computer can be reached. What people do on Twitch meanwhile, ShowSteward never hears of. */
  async internetGoesOff(): Promise<void> {
    await this.core();
    this.twitch.offline = this.events.offline = true;
    this.sites.internet.online = false;
    this.discord.it.away = true;
    this.events.drop();
    await this.donations.goesAway(...SERVICES);
  }
  /** All of it answers again, and ShowSteward has found that out. */
  async internetComesBack(): Promise<void> {
    this.twitch.offline = this.events.offline = false;
    this.sites.internet.online = true;
    this.discord.it.away = false;
    if (this.isRunning) await this.onTwitch.listens();
    await this.donations.comesBack(...SERVICES);
  }

  // ------------------------------------------------------------ Twitch

  /** What happens on Twitch, ShowSteward is told of: where I have only just installed it, I have signed in by then. */
  private async signedIn(): Promise<Client> {
    const client = await this.client();
    if (this.isNew && (await this.onTwitch.signedInAs()) === null) await this.onTwitch.signIn(ME.name);
    return client;
  }
  /** Twitch says the stream is on, and ShowSteward has heard it. `since`: it has been for this long, in ms. */
  async goLive(since = 0, elsewhere?: "from another PC"): Promise<void> {
    if (this.wasClosed) return this.streamIs(true, since);
    const client = await this.signedIn();
    if (elsewhere === undefined && !this.obs.it.stream.outputActive && (this.obs.it.running || !this.obs.spokenOf))
      await this.obs.does((obs) => obs.setStreaming(true));
    this.streamIs(true, since);
    await this.time.sees(async () => expect((await client.request("recaps.get", {})).live).toBe(true));
  }
  /** How many watch, while I am live. */
  watching = 12;
  /** When my stream was last over. */
  offlineSince = 0;
  /** Twitch says it is over. No time passes. */
  async goOffline(): Promise<void> {
    this.offlineSince = this.time.now();
    if (this.wasClosed) return this.streamIs(false);
    await this.signedIn();
    if (this.obs.it.stream.outputActive) await this.obs.does((obs) => obs.setStreaming(false));
    this.streamIs(false);
    await this.time.settle();
  }
  /** The connection goes, and Twitch says it is over. OBS goes on trying. */
  async dropsOut(): Promise<void> {
    await this.signedIn();
    this.offlineSince = this.time.now();
    this.streamIs(false);
    await this.time.settle();
  }
  /** On Twitch, which tells of it. */
  streamIs(on: boolean, since = 0): void {
    if (on === (this.stats.state.stream !== null)) return;
    const startedAt = new Date(this.time.now() - since).toISOString();
    this.stats.state.stream = on ? { viewers: this.watching, startedAt } : null;
    if (on) this.recaps.streamBegan(Date.parse(startedAt));
    // Closed, nobody listens: it is asked for as ShowSteward starts.
    if (this.wasClosed) return;
    if (on) this.events.notify("stream.online", { ...this.onTwitch.channel, type: "live", started_at: startedAt });
    else this.events.notify("stream.offline", this.onTwitch.channel);
  }
  async isLive(): Promise<boolean> {
    return (await (await this.client()).request("recaps.get", {})).live;
  }
  /** It asks for some things a moment after the rest. Signed out, not allowed or cut off, it is never told. */
  private async isToldOf(type: string): Promise<boolean> {
    const isAsked = (): boolean => this.events.subscriptions().some((one) => one.type === type);
    if (this.onTwitch.isIn && !this.events.offline) for (let i = 0; i < 20 && !isAsked(); i++) await this.time.advance(250);
    return isAsked();
  }
  /** Twitch tells ShowSteward of something, and it has done all it does at once. */
  async happens(type: string, event: Record<string, unknown>): Promise<void> {
    await this.signedIn();
    await this.overlay.isThereForIt();
    if (await this.isToldOf(type)) this.events.notify(type, { ...this.onTwitch.channel, ...event });
    await this.time.settle();
  }
  /** What Twitch has of my channel now, told of as it is after any change to it. */
  private tellChannel(): void {
    const { title, category } = this.stats.state;
    this.events.notify("channel.update", {
      ...this.onTwitch.channel,
      title,
      language: "en",
      category_id: this.stats.categoryId(category),
      category_name: category,
      content_classification_labels: [],
    });
  }
  /** I change my title or category on Twitch's own site. */
  async changeChannel(to: { title?: string; category?: string }): Promise<void> {
    Object.assign(this.stats.state, to);
    // Before the story: it is read as ShowSteward starts.
    if (!this.isRunning) return;
    if (await this.isToldOf("channel.update")) this.tellChannel();
    await this.time.settle();
  }
  /** Somebody says this in my chat. */
  says(who: Person, text: string): Promise<void> {
    return this.onTwitch.says(who, text);
  }
  /** What ShowSteward has said in chat by itself, but for what was looked at before I last did something. */
  saidInChat(): string[] {
    this.counted = this.chat.posted.length;
    return this.onTwitch.saidFrom(this.looked);
  }
  /** Of that, what it has said since the last thing that was done. */
  saidLately(): string[] {
    return this.onTwitch.saidFrom(Math.max(this.looked, this.lately));
  }
  private lately = 0;
  private looked = 0;
  private hasActed = false;
  /** How much had been said before what I did last, and how much of it has been counted since. */
  private before = 0;
  private counted = 0;
  /** What ShowSteward has said in chat since I did something, and whom each was an answer to: by the line it is under, or by the name in it. */
  answersInChat(): { text: string; to: string[] }[] {
    this.counted = this.chat.posted.length;
    return this.chat.posted.slice(this.before).map(({ text, replyTo }) => {
      const under = replyTo === null ? undefined : this.onTwitch.line(replyTo)?.who;
      return { text, to: under ? [under.name] : Object.keys(PEOPLE).filter((name) => text.includes(name)) };
    });
  }

  /** What ShowSteward said of itself while a scenario failed, where it isn't in this process. */
  said(): string[] {
    return [];
  }
  async close(): Promise<void> {
    this.time.restore();
    for (const undo of this.tidying.splice(0).reverse()) await undo();
  }
}
