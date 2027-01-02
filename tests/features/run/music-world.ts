/** The music in a scenario: made-up songs in folders of the streamer's, their playlists, and what viewers and I hear of it. */
import { expect } from "vitest";
import { startListenHost, type ListenHost } from "../../../apps/desktop/src/listen/host.js";
import { MUSIC_LIMITS, type MusicStateView, type MusicTrack, type MusicTrackKey } from "../../../packages/protocol/src/index.js";
import type { SongTags } from "../../../packages/core/src/music-folders/songs.js";
import { openMusicPage, type Change, type Heard, type MusicPageStandIn, type MusicPageSurroundings } from "../../../packages/core/src/music-audio/testing.js";
import type { FakeInput } from "../../../packages/core/src/obs/testing.js";
import { songPlayer } from "../../../packages/player/src/testing/song-player.js";
import { isMusic, MUSIC } from "./obs-world.js";
import { DEFAULT } from "./sound-devices.js";
import { songFile } from "./song-file.js";
import type { Client, World } from "./world.js";

/** Whoever listens, over every page they have had open. */
export class Ears {
  /** Songs that won't load here, and those whose file takes a while to come, in ms. */
  readonly trouble: MusicPageSurroundings = { refuses: new Set<string>(), slow: new Map<string, number>() };
  private readonly pages: MusicPageStandIn[] = [];
  private now: { page: MusicPageStandIn; address: string } | null = null;

  constructor(private readonly world: World) {}

  open(address: string): MusicPageStandIn {
    if (this.now?.address === address) return this.now.page;
    this.shut();
    const page = this.world.music.realSound
      ? this.world.sounds.openPage(address, this.trouble)
      : openMusicPage(
          address,
          () => this.world.time.now(),
          this.trouble,
          songPlayer,
          () => this.world.sites.hearsOwn(this),
        );
    this.pages.push(page);
    this.now = { page, address };
    this.world.after(() => page.close());
    return page;
  }
  shut(): void {
    this.now?.page.close();
    this.now = null;
  }
  /** The page they have open now, or null. */
  page(): MusicPageStandIn | null {
    return this.now?.page ?? null;
  }
  hears(at?: number): Heard {
    return this.now?.page.hears(at) ?? { at: at ?? this.world.time.now(), song: null, position: 0, volume: 0, loud: 0 };
  }
  /** Everything heard since the story began. */
  get heard(): Heard[] {
    return this.pages.flatMap(({ heard }) => heard);
  }
  get changes(): Change[] {
    return this.pages.flatMap(({ changes }) => changes);
  }
}

/** A song a scenario speaks of. What it doesn't say is what matters to nobody. */
export interface SongWanted {
  title: string;
  tags?: SongTags;
  /** Its folder, as a scenario says it. */
  folder?: string;
  /** Its file's name, when that is said. */
  file?: string;
  seconds?: number;
  /** What its file has in it instead of music. */
  content?: Buffer;
  /** How high its sound reaches, 0 to 1, where that is what the story is about. */
  level?: number;
}
export const MY_FOLDER = "My music";
/** Longer than a story that doesn't say how long a song is goes on for. Each second of it is a report of the page's, so no longer. */
export const LONG = 240;
/** The names that scenarios give a site: a story about one is never about a song. */
const SITES = new Set(["Moonlit Music", "Moss Radio", "Epidemic Sound"]);
/** One of many, by its number ("Song 12"): a story plays them by the dozen, and all of that time is walked through. */
export const ONE_OF_MANY = 40;
/** More than this are had all at once. */
export const A_FEW = 100;

export class MusicWorld {
  /** What viewers hear in OBS, and what I hear from ShowSteward's own player. */
  readonly viewers: Ears;
  readonly me: Ears;
  /** What is heard is made by the real music page, and measured (sound-page.ts). */
  realSound = false;
  /** OBS has this source and hasn't loaded its page, for as long as it isn't told to again. */
  private notLoaded: { source: FakeInput; told: number } | null = null;
  /** ShowSteward's own player can't open. */
  cantOpen = false;
  private readonly keys = new Map<string, MusicTrackKey>();
  private readonly folders = new Set<string>();
  /** Where each song's file is, as a scenario says it. */
  readonly files = new Map<string, string>();
  private host: ListenHost | null = null;
  private address: string | null = null;

  constructor(private readonly world: World) {
    this.viewers = new Ears(world);
    this.me = new Ears(world);
    this.me.trouble.plugged = (device) => world.sound.names.has(device);
    // What the page plays moves the meter of its source in OBS's mixer.
    this.viewers.trouble.onTone = () => {
      const source = this.inObs();
      if (source) world.obs.it.sendMeters(source.name, 0.3);
    };
    world.obs.onChange(() => this.loadInObs());
  }

  // ------------------------------------------------------------ hearing it

  /** ShowSteward has started: its own player follows it, as the app's window program has it. */
  starts(client: Client): void {
    this.host = startListenHost({
      core: client,
      onHolding: () => undefined,
      open: (page, onGone) => {
        if (this.cantOpen) {
          queueMicrotask(() => onGone("It did not load"));
          return { close: () => undefined };
        }
        this.me.open(page);
        return { close: () => this.me.shut() };
      },
    });
    this.isServedBy(client);
  }
  /** OBS finds its page there. In a whole app that is all: it has its own player. */
  isServedBy(client: Client): void {
    client.subscribe("music.routing", (routing) => {
      this.address = routing.address ?? null;
      this.loadInObs();
    });
  }
  stops(): void {
    this.host?.stop();
    this.host = null;
    // Nothing answers there until it starts again, whatever OBS does meanwhile.
    this.address = null;
    // The real page in OBS is still open: what it does then is its own.
    if (!this.realSound) this.viewers.shut();
  }
  /** OBS has the page of its music source open for as long as it runs, whatever scene is on air. */
  private loadInObs(): void {
    const { it } = this.world.obs;
    const source = this.inObs();
    if (this.notLoaded && (this.notLoaded.source !== source || (source.pressed?.length ?? 0) > this.notLoaded.told)) this.notLoaded = null;
    if (!this.address && this.realSound) return;
    if (!it.running || !source || this.notLoaded || !this.address) this.viewers.shut();
    else this.viewers.open(String(source.settings!.url));
  }
  private inObs(): FakeInput | undefined {
    return this.world.obs.it.inputs.find(isMusic);
  }
  get isInObs(): boolean {
    return this.inObs() !== undefined;
  }
  /** OBS has the source, and never loaded its page. */
  async isNotLoaded(): Promise<void> {
    const source = this.inObs();
    if (!source) throw new Error(`OBS has no "${MUSIC}"`);
    this.notLoaded = { source, told: source.pressed?.length ?? 0 };
    this.loadInObs();
    await this.world.time.settle();
  }
  /** Where OBS finds the music, as "ShowSteward Music" has it. */
  async source(): Promise<string> {
    await this.world.client();
    await this.world.time.sees(() => expect(this.address).not.toBeNull());
    return this.address!;
  }
  /** "ShowSteward Music" is in every scene, and OBS is open: how it is for whoever has set it up, unless the story says otherwise. */
  async inEveryScene(): Promise<void> {
    await this.world.obs.opens();
    await this.isIn("all");
  }
  /** I have added it to these scenes with ShowSteward's own button, OBS has loaded it, and ShowSteward has seen that. */
  async isIn(scenes: string[] | "all"): Promise<void> {
    await this.source();
    const client = await this.world.client();
    expect(await this.world.time.during(client.request("music.repairSource", { scenes }), 50)).toMatchObject({ ok: true });
    await this.world.time.sees(async () => {
      expect(this.viewers.page()?.told.length).toBeGreaterThan(0);
      expect((await client.request("music.getRouting", {})).source).toBe("connected");
    }, 100);
  }
  /** Before anything plays: OBS is there for viewers to hear it, when nothing has said how OBS is. */
  async ready(): Promise<void> {
    if (!this.world.obs.spokenOf) await this.inEveryScene();
  }
  /**
   * What viewers hear now: what the page plays, as far as OBS has it on air and not muted. With the mixer on the page sends it there
   * instead, and it comes back out of its own source, or out of ShowSteward Mix.
   */
  viewersHear(): Heard {
    const { obs, mixer } = this.world;
    const heard = this.viewers.hears();
    const source = this.inObs();
    const left = mixer.leaves("music", this.viewers.page()?.mixer);
    const isOn = (left !== null && !mixer.givesMusicBack) || (source !== undefined && obs.onAir(source.name) && !source.muted);
    if (!source || !isOn) return { ...heard, song: null, position: 0, loud: 0 };
    // The mixer gives it its volume. What an alert takes off it is done on the page.
    return left === null ? heard : { ...heard, loud: left * (heard.volume > 0 ? heard.loud / heard.volume : 1) };
  }
  /** What I hear now, and from what: ShowSteward's own player, OBS's monitoring, or both. */
  iHear(): (Heard & { from: string })[] {
    const heard = [{ ...this.me.hears(), from: this.me.page()?.device ?? DEFAULT }];
    if ((this.inObs()?.monitorType ?? "OBS_MONITORING_TYPE_NONE") !== "OBS_MONITORING_TYPE_NONE")
      heard.push({ ...this.viewersHear(), from: "OBS's monitoring device" });
    return heard.filter(({ song, loud }) => song !== null && loud > 0);
  }

  /** Every song viewers have heard on stream, in order. */
  songsHeard(): string[] {
    // However faint, and for however short a moment.
    if (this.realSound) return [...new Set(this.world.sounds.of(this.viewers).slices.flatMap(({ sounds }) => sounds.map(({ title }) => title)))];
    return this.viewers.heard.flatMap(({ song, loud }, i, all) => (song !== null && loud > 0 && song !== all[i - 1]?.song ? [song] : []));
  }

  // ------------------------------------------------------------ having it

  async state(): Promise<MusicStateView> {
    return (await this.world.client()).request("music.get", {});
  }
  /** What the library has of this name now, or undefined. */
  async track(title: string): Promise<MusicTrack | undefined> {
    const { tracks } = await (await this.world.client()).request("musicLibrary.search", { query: title });
    return tracks.find((track) => track.title === title);
  }
  /** What the Core calls this song. One the story hasn't spoken of yet is put in my folder first. */
  async key(title: string): Promise<MusicTrackKey> {
    const known = (await this.track(title)) ?? this.keys.get(title);
    if (known) return { provider: known.provider, id: known.id };
    return (await this.add(title))[0]!;
  }
  /** Puts these songs in the streamer's folders, which ShowSteward watches, and waits until it has them. */
  async have(songs: SongWanted[]): Promise<MusicTrackKey[]> {
    if (songs.length > A_FEW) return this.haveMany(songs);
    const client = await this.world.client();
    const disk = await this.world.disk();
    for (const { title, tags, folder = MY_FOLDER, file = `${title}.mp3`, seconds = / \d+$/.test(title) ? ONE_OF_MANY : LONG, content, level } of songs) {
      if (this.realSound) this.world.sounds.sounds(title, seconds, level);
      this.files.set(title, `${folder}\\${file}`);
      await disk.write(`${folder}\\${file}`, content ?? songFile(seconds, tags && { title, ...tags }));
    }
    for (const folder of new Set(songs.map(({ folder = MY_FOLDER }) => folder))) await this.watch(folder);
    await this.world.time.sees(async () => {
      for (const { title } of songs) {
        const found = await this.track(title);
        expect(found, `"${title}" in the library`).toBeDefined();
        this.keys.set(title, { provider: found!.provider, id: found!.id });
      }
      // The whole of what was found is in, and nothing is read any more.
      expect((await client.request("musicLibrary.sources", {})).sources.filter(({ status }) => status.state === "scanning")).toEqual([]);
    });
    return songs.map(({ title }) => this.keys.get(title)!);
  }
  /** The same for hundreds or thousands: written side by side, and all looked up at once. */
  private async haveMany(songs: SongWanted[]): Promise<MusicTrackKey[]> {
    const client = await this.world.client();
    const disk = await this.world.disk();
    const { total: before } = await client.request("musicLibrary.songs", { limit: 1 });
    for (let i = 0; i < songs.length; i += A_FEW)
      await Promise.all(
        songs.slice(i, i + A_FEW).map(async ({ title, tags, folder = MY_FOLDER }) => {
          this.files.set(title, `${folder}\\${title}.mp3`);
          await disk.write(`${folder}\\${title}.mp3`, songFile(ONE_OF_MANY, tags && { title, ...tags }));
        }),
      );
    for (const folder of new Set(songs.map(({ folder = MY_FOLDER }) => folder))) await this.watch(folder);
    await this.world.time.sees(async () => {
      expect((await client.request("musicLibrary.songs", { limit: 1 })).total).toBe(before + songs.length);
      expect((await client.request("musicLibrary.sources", {})).sources.filter(({ status }) => status.state === "scanning")).toEqual([]);
    }, 1_000);
    for (let offset = 0; offset < before + songs.length; offset += MUSIC_LIMITS.page)
      for (const { title, provider, id } of (await client.request("musicLibrary.songs", { offset, limit: MUSIC_LIMITS.page })).tracks)
        this.keys.set(title, { provider, id });
    return songs.map(({ title }) => this.keys.get(title)!);
  }
  /** One that is in none of my folders (Plex's): the story can speak of it by its title too. */
  knows(title: string, { provider, id }: MusicTrackKey): void {
    this.keys.set(title, { provider, id });
  }
  /** How long a song that loads slowly takes, in ms. */
  readonly slowly = 5_000;
  loadsSlowly(title: string, ms = this.slowly): void {
    for (const { trouble } of [this.viewers, this.me]) trouble.slow.set(title, ms);
  }
  /** Its file has a name, a length and tags, and nothing in it that plays anywhere. */
  damage(title: string): void {
    for (const { trouble } of [this.viewers, this.me]) trouble.refuses.add(title);
  }
  /** Each song as it was once I had it and all that was said of it was so. */
  readonly asLeft = new Map<string, MusicTrack | undefined>();
  /** What I look for in my music, where there is no page: "Then I find". */
  searchedFor = "";
  /** ShowSteward doesn't watch this one any more. */
  forget(folder: string): void {
    this.folders.delete(folder);
  }
  async deleteFile(title: string): Promise<void> {
    const disk = await this.world.disk();
    await disk.delete(disk.real(this.files.get(title)!));
  }
  /** ShowSteward watches this folder, or looks at it again now. */
  async watch(folder: string): Promise<void> {
    const client = await this.world.client();
    const place = await (await this.world.disk()).folder(folder);
    if ([...this.folders].some((one) => place.startsWith(one))) await client.request("musicLibrary.scan", {});
    else {
      expect(await client.request("musicLibrary.addFolder", { path: place })).toMatchObject({ ok: true });
      this.watched(place);
    }
  }
  /** It does: I have added it. */
  watched(place: string): void {
    this.folders.add(place);
  }
  /** Songs of these names in my folder: those the story has spoken of already are there. */
  async add(...titles: string[]): Promise<MusicTrackKey[]> {
    const fresh = [...new Set(titles)].filter((title) => !this.keys.has(title));
    const site = fresh.find((title) => SITES.has(title));
    if (site) throw new Error(`"${site}" is a site in the web player, and no song in a folder of mine`);
    if (fresh.length > 0) await this.have(fresh.map((title) => ({ title })));
    return titles.map((title) => this.keys.get(title)!);
  }

  /** A playlist of these songs. Gives back its id. */
  async playlist(name: string, songs: string[]): Promise<string> {
    const client = await this.world.client();
    const { id } = await client.request("music.playlistCreate", { name });
    const tracks: MusicTrackKey[] = [];
    for (const song of songs) tracks.push((songs.length > A_FEW ? this.keys.get(song) : undefined) ?? (await this.key(song)));
    for (let i = 0; i < tracks.length; i += MUSIC_LIMITS.selection)
      await client.request("music.playlistAdd", { id, selection: { kind: "tracks", tracks: tracks.slice(i, i + MUSIC_LIMITS.selection) } });
    return id;
  }
  /** The id of the playlist of that name. */
  async playlistCalled(name: string): Promise<string> {
    const { playlists } = await (await this.world.client()).request("music.getPlaylists", {});
    const found = playlists.find((one) => one.name === name);
    if (!found) throw new Error(`There is no playlist "${name}". There are: ${playlists.map((one) => one.name).join(" · ") || "none"}`);
    return found.id;
  }
  /** What is up next, first to last. */
  async upNext(): Promise<string[]> {
    return (await (await this.world.client()).request("music.getQueue", {})).items.map(({ track }) => track.title);
  }
}
