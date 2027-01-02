/**
 * Plex in a scenario: a made-up plex.tv and the streamer's own servers, in this process (packages/core/src/plex/fake-plex.ts).
 * ShowSteward is signed out until a sentence needs it. What the streamer does in Plex itself goes through here.
 */
import { expect } from "vitest";
import { createFakePlex, type FakePlex, type FakePlexServer, type FakePlexTrack } from "../../../packages/core/src/plex/testing.js";
import type { MusicLabel, PlexState } from "../../../packages/protocol/src/index.js";
import { LONG } from "./music-world.js";
import type { World } from "./world.js";

/** My server, where a story doesn't say which. */
const ATTIC = "Attic";
/** What is on a server a story says nothing of: its libraries, and no songs. */
const USUAL = ["Music", "Picks for stream", "Audiobooks"];
/** Songs a library that only has a number of them has among them, so that a story can speak of one. */
export const AMONG_THEM = ["Tidewater", "Amber"];
/** A library's songs with the other label, as a label is a library's. */
const ONLY_FOR_ME = "Only for me";
const SECOND = 1_000;
export const RUNS_OUT = "the code from Plex runs out";

export interface LibraryWanted {
  name: string;
  /** How many songs it has. */
  songs?: number;
  /** Or their names. */
  named?: string[];
  artists?: number;
  albums?: number;
  /** Without one it isn't in use. */
  label?: MusicLabel;
}
export interface PlexSongWanted {
  title: string;
  artist?: string;
  album?: string;
  seconds?: number;
  label?: MusicLabel;
  /** My server's name, when that is said. */
  server?: string;
  /** Its file is one no browser plays (WMA). */
  converted?: boolean;
}

export class PlexWorld {
  private made: Promise<FakePlex> | null = null;
  /** The libraries in use, by name. */
  private readonly used = new Map<string, MusicLabel>();

  constructor(private readonly world: World) {}

  /** The one all of it is about. Begun with ShowSteward, which is only told of it: it asks nothing until I connect Plex. */
  fake(): Promise<FakePlex> {
    return (this.made ??= createFakePlex({ now: () => this.world.time.now() }).then((fake) => {
      this.world.after(() => fake.stop());
      return fake;
    }));
  }
  async state(): Promise<PlexState> {
    return (await this.world.client()).request("plex.get", {});
  }
  async isConnected(): Promise<boolean> {
    return (await this.state()).account.status === "signed-in";
  }

  // ------------------------------------------------------------ my servers

  async known(name: string): Promise<FakePlexServer | undefined> {
    return (await this.fake()).servers.find((server) => server.name === name);
  }
  /** One I have there, with what is usually on it when it is new. */
  async server(name = ATTIC): Promise<FakePlexServer> {
    const known = await this.known(name);
    if (known) return known;
    const server = await (await this.fake()).addServer({ name });
    put(
      server,
      USUAL.map((library) => ({ name: library })),
    );
    return server;
  }
  /** The one ShowSteward uses. */
  async mine(): Promise<FakePlexServer> {
    const name = (await this.state()).server?.name;
    if (name === undefined) throw new Error("ShowSteward uses no Plex server");
    return (await this.known(name))!;
  }

  // ------------------------------------------------------------ connecting

  /** The story has me connect it, so that it isn't yet when it begins. */
  get isConnectedLater(): boolean {
    return (
      this.world.next === "I connect Plex" || this.world.story.some((said) => /^I press "Connect Plex"$|^I choose the Plex server .* in setup$/.test(said))
    );
  }
  /** Plex's page shows this code for the next sign-in. A story that waits until it runs out has one that doesn't take half an hour. */
  async nextCode(code: string): Promise<void> {
    const fake = await this.fake();
    fake.nextCode = code;
    if (this.world.story.includes(RUNS_OUT)) fake.codeLasts = 60;
  }
  async codeRunsOut(): Promise<void> {
    await this.world.time.advance(((await this.fake()).codeLasts + 1) * SECOND);
  }
  /** I approve ShowSteward on Plex's page. It looks every two seconds whether I have. */
  async approve(): Promise<void> {
    const fake = await this.fake();
    if (fake.servers.length === 0) await this.server();
    fake.approve();
    await this.world.time.advance(5 * SECOND);
  }
  /** I press "Connect Plex", and approve it there. */
  async signIn(): Promise<void> {
    await (await this.world.client()).request("plex.signIn", {});
    await this.approve();
    await this.world.time.sees(async () => expect((await this.state()).account.status).toBe("signed-in"));
  }
  /** From the button to the server and its libraries, as they were used last: the first of them when none was yet. */
  async connect(name?: string): Promise<void> {
    const server = await this.server(name ?? (await this.fake()).servers[0]?.name);
    if (!(await this.isConnected())) await this.signIn();
    if ((await this.state()).server?.name !== server.name) {
      expect(await this.world.time.during(this.use(server.name), 50)).toMatchObject({ ok: true });
      if (this.used.size === 0) this.used.set(server.sections[0]!.title, "stream");
      await this.include();
    }
    await this.inSync();
  }
  /** What "Use Attic" does, with the servers as Plex lists them now. */
  async use(name: string): Promise<{ ok: boolean; message: string | null }> {
    const client = await this.world.client();
    const { servers } = await client.request("plex.findServers", {});
    const id = servers?.find((server) => server.name === name)?.id;
    if (id === undefined) throw new Error(`Plex has no server "${name}". It has: ${servers?.map((server) => server.name).join(" · ") || "none"}`);
    return client.request("plex.useServer", { id });
  }
  /** Puts the libraries in use as the story has them. */
  private async include(): Promise<void> {
    const { libraries } = await this.state();
    const wanted = [...this.used].map(([name, label]) => {
      const library = libraries.find((one) => one.name === name);
      if (!library) throw new Error(`The Plex server has no library "${name}". It has: ${libraries.map((one) => one.name).join(" · ") || "none"}`);
      return { key: library.key, label };
    });
    await (await this.world.client()).request("plex.setLibraries", { libraries: wanted });
  }
  /** Switches one on, or off. */
  async turn(library: string, on: boolean, label: MusicLabel = "stream"): Promise<void> {
    if (this.used.has(library) === on) throw new Error(`The Plex library "${library}" is ${on ? "on" : "off"} already`);
    if (on) this.used.set(library, label);
    else this.used.delete(library);
    await this.include();
    await this.world.time.settle();
  }
  /** Its first read of this library stops here, with as many songs as it has by then: the server doesn't answer for the next ones. */
  async readsOnly(library: string, songs: number, label?: MusicLabel): Promise<void> {
    const server = await this.mine();
    server.mostAtOnce = server.holdsPagesFrom = songs;
    if (this.used.has(library)) {
      // From the beginning: it is chosen afresh.
      await (await this.world.client()).request("plex.removeServer", {});
      expect(await this.world.time.during(this.use(server.name), 50)).toMatchObject({ ok: true });
      await this.include();
    } else await this.turn(library, true, label);
    await this.world.time.sees(async () =>
      expect((await this.state()).libraries.find(({ name }) => name === library)?.sync).toMatchObject({ state: "syncing", done: songs }),
    );
  }
  /** ShowSteward has read all it uses, and nothing is being read. */
  async inSync(): Promise<void> {
    await this.world.time.sees(async () => {
      const { server, libraries } = await this.state();
      expect(server?.connection).toBe("connected");
      expect(libraries.filter(({ included, sync }) => included && sync.state !== "synced").map(({ name, sync }) => ({ name, sync }))).toEqual([]);
    });
    // The library gathers what changes in it, and tells the player within 0.4 seconds.
    await this.world.moment();
  }
  private async sync(): Promise<void> {
    // It says when it was done to the millisecond, so that a new one shows.
    const before = this.world.time.now();
    await this.world.time.advance(1);
    await (await this.world.client()).request("plex.sync", {});
    await this.world.time.sees(async () => {
      const { libraries } = await this.state();
      for (const { included, sync } of libraries) if (included) expect(sync.state === "synced" && sync.at > before).toBe(true);
    });
    await this.world.moment();
  }

  // ------------------------------------------------------------ what is on it

  /** My server has these libraries and no others. Those with a label are in use, if ShowSteward is connected or `connecting`. */
  async has(name: string, libraries: LibraryWanted[], { connecting = true } = {}): Promise<FakePlexServer> {
    const server = await this.server(name);
    put(server, libraries);
    this.used.clear();
    for (const { name: library, label } of libraries) if (label) this.used.set(library, label);
    // Connected before the story said what is there: it is chosen afresh.
    if ((await this.state()).server) await (await this.world.client()).request("plex.removeServer", {});
    if (connecting) await this.connect(name);
    return server;
  }
  /** Puts these songs on my server, and ShowSteward has them. */
  async have(songs: PlexSongWanted[]): Promise<void> {
    const { world } = this;
    const connected = await this.isConnected();
    const name = songs.find(({ server }) => server)?.server ?? (connected ? (await this.state()).server?.name : undefined) ?? ATTIC;
    const server = await this.server(name);
    let fresh = false;
    for (const { title, artist, album, seconds = LONG, label = "stream", converted } of songs) {
      const library = [...this.used].find(([, has]) => has === label)?.[0] ?? (label === "stream" ? server.sections[0]!.title : ONLY_FOR_ME);
      if (!server.sections.some((one) => one.title === library))
        server.sections.push({ key: String(server.sections.length + 1), type: "artist", title: library, tracks: [] });
      fresh ||= !this.used.has(library);
      this.used.set(library, label);
      add(server, library, title, {
        durationMs: seconds * SECOND,
        ...(artist ? { artist } : {}),
        ...(album ? { album } : {}),
        ...(converted ? { container: "asf", codec: "wmav2" } : {}),
      });
    }
    if (!connected || (await this.state()).server?.name !== name) await this.connect(name);
    else {
      if (fresh) {
        await (await world.client()).request("plex.removeServer", {});
        await this.connect(name);
      }
      await this.sync();
    }
    for (const { title } of songs) {
      const found = await world.music.track(title);
      expect(found, `"${title}" in the library`).toBeDefined();
      world.music.knows(title, found!);
    }
  }
  /** What Plex calls this song of mine. */
  async song(title: string): Promise<FakePlexTrack> {
    const all = (await this.fake()).servers.flatMap(({ sections }) => sections.flatMap(({ tracks }) => tracks));
    const found = all.find((track) => track.title === title);
    if (!found) throw new Error(`No Plex server of mine has "${title}"`);
    return found;
  }
  async library(server: string, name: string): Promise<FakePlexServer["sections"][number]> {
    const it = await this.known(server);
    const found = it?.sections.find(({ title }) => title === name);
    if (!found) throw new Error(`"${server}" has no library "${name}". It has: ${it?.sections.map(({ title }) => title).join(" · ") || "none"}`);
    return found;
  }

  async adds(server: string, library: string, title: string): Promise<void> {
    await this.library(server, library);
    add((await this.known(server))!, library, title);
  }
  /** Whoever has this server shares this library of it with me, or doesn't. */
  async shares(name: string, library: string, on: boolean): Promise<void> {
    const server = (await this.known(name))!;
    if (on) server.sections.push(this.unshared.get(library)!);
    else {
      const it = await this.library(name, library);
      this.unshared.set(library, it);
      server.sections = server.sections.filter((one) => one !== it);
    }
  }
  private readonly unshared = new Map<string, FakePlexServer["sections"][number]>();
  /** My server converts this much of a song, in ms, and stops there; null: it goes on to the end. */
  async converts(most: number | null): Promise<void> {
    const server = await this.mine();
    server.convertsFirstMs = most;
    this.goesOn();
    server.convertsRest = most === null ? null : new Promise((resolve) => (this.goesOn = resolve));
  }
  private goesOn: () => void = () => undefined;

  // ------------------------------------------------------------ playlists on it

  /** What was in each when the story made it. */
  readonly left = new Map<string, string[]>();
  async playlist(name: string, songs: string[]): Promise<void> {
    const world = this.world;
    this.left.set(name, songs);
    if (!(await this.isConnected())) await this.connect();
    const server = await this.mine();
    const items = [];
    for (const song of songs) items.push({ playlistItemID: 100 + items.length, ratingKey: (await this.song(song)).ratingKey });
    server.playlists.push({ ratingKey: String(700 + server.playlists.length), title: name, smart: false, items });
    await this.readPlaylists();
    await world.time.sees(async () => void (await world.music.playlistCalled(name)));
  }
  /** What is in it on my server. */
  async inPlaylist(name: string): Promise<string[]> {
    const { playlists, sections } = await this.mine();
    const tracks = sections.flatMap((section) => section.tracks);
    return playlists.find(({ title }) => title === name)!.items.map(({ ratingKey }) => tracks.find((track) => track.ratingKey === ratingKey)!.title);
  }
  /** Deleted in Plex itself, and ShowSteward has read the list again. */
  async deletes(name: string): Promise<void> {
    const server = await this.mine();
    server.playlists = server.playlists.filter(({ title }) => title !== name);
    await this.readPlaylists();
  }
  /** ShowSteward asks for them again, as when "Show Plex playlists" is switched on. */
  async readPlaylists(): Promise<void> {
    await (await this.world.client()).request("plex.setOptions", { showPlaylists: true });
    await this.world.time.settle();
  }

  // ------------------------------------------------------------ going away

  /** My server stops, and ShowSteward has noticed, unless the story says how long after that is. */
  async goesOffline(name = ATTIC): Promise<void> {
    const used = (await this.state()).server?.name;
    const known = await this.known(name);
    if (!known && used === undefined && !this.isConnectedLater) await this.connect(name);
    const server = await this.server(name);
    await server.goAway();
    // One I have had all along: ShowSteward has it in its list.
    if (!known && used !== undefined) await this.world.time.during((await this.world.client()).request("plex.findServers", {}), 50);
    if ((await this.state()).server?.name !== name) return;
    if (/ pass(es)?$/.test(this.world.next)) return;
    // It asks the server every minute whether it is there.
    await this.world.time.sees(async () => expect((await this.state()).server?.connection).toBe("offline"), 1 * SECOND, 60 * SECOND);
  }
  /** Puts something in place on a server that the story has offline already: it was there before that. */
  async beforeItWent(put: () => Promise<unknown>): Promise<void> {
    const { server } = this.world.isRunning ? await this.state() : { server: null };
    const name = server?.connection === "offline" ? server.name : null;
    if (name !== null) await this.comesBack(name);
    await put();
    if (name !== null) await this.goesOffline(name);
  }
  async comesBack(name = ATTIC): Promise<void> {
    const server = await this.server(name);
    server.mostAtOnce = Infinity;
    server.holdsPagesFrom = null;
    await server.comeBack();
    if ((await this.state()).server?.name !== name || / pass(es)?$/.test(this.world.next)) return;
    // Tried every 30 seconds.
    await this.world.time.sees(async () => expect((await this.state()).server?.connection).toBe("connected"), 1 * SECOND, 30 * SECOND);
    await this.inSync();
  }
  /** I removed ShowSteward from my account there. It hears of it when it next asks Plex's website for anything: here, for my servers. */
  async endsSignIn(): Promise<void> {
    (await this.fake()).endSignIns();
    const client = await this.world.client();
    await this.world.time.during(
      client.request("plex.findServers", {}).catch(() => undefined),
      50,
    );
    await this.world.time.sees(async () => expect((await this.state()).account.status).toBe("needs-sign-in"));
  }
  /** What ShowSteward has changed on my servers: everything it sent there but questions, and what is playing. */
  async changes(): Promise<string[]> {
    return (await this.fake()).servers.flatMap(({ requests }) =>
      requests.filter((one) => !one.startsWith("GET ") || /^GET \/:\/(scrobble|unscrobble|rate)/.test(one)),
    );
  }
}

/** Puts these libraries on it, in place of what it had. */
function put(server: FakePlexServer, libraries: LibraryWanted[]): void {
  server.sections = libraries.map(({ name }, i) => ({ key: String(i + 1), type: "artist", title: name, tracks: [] }));
  let named = [...AMONG_THEM];
  for (const { name, named: titles, songs = titles?.length ?? 0, artists = Math.min(songs, 7), albums = artists } of libraries) {
    const { key } = server.sections.find(({ title }) => title === name)!;
    for (let i = 0; i < songs; i++)
      server.addTracks(key, 1, {
        title: titles?.[i] ?? named.shift() ?? `${name} ${i + 1}`,
        durationMs: LONG * SECOND,
        artist: `Artist ${(i % artists) + 1}`,
        album: `Album ${(i % albums) + 1}`,
      });
    if (songs > 0) named = [];
  }
}
export function add(server: FakePlexServer, library: string, title: string, from: Partial<FakePlexTrack> = {}): void {
  const { key, tracks } = server.sections.find((one) => one.title === library)!;
  if (tracks.some((track) => track.title === title)) throw new Error(`"${title}" is in "${library}" already`);
  server.addTracks(key, 1, { title, durationMs: LONG * SECOND, ...from });
}
