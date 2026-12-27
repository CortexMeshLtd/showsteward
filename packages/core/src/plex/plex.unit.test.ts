import { describe, expect, it } from "vitest";
import { readSections, readServers, usableAddress } from "./api.js";
import { plexArea, PLEX_DEFAULTS } from "./area.js";
import { plexFrom } from "./environment.js";
import { artworkPath, fileOf, loudnessGainOf, parseTrackId, readTrack } from "./tracks.js";

const SERVER = "0123456789ab";
const file = (container: string, audioCodec: string) => fileOf({ Media: [{ container, audioCodec, Part: [{ key: "/library/parts/1/2/file" }] }] });

describe("which files are played as they are", () => {
  it.each([
    ["mp3", "mp3", "audio/mpeg", "MP3"],
    ["flac", "flac", "audio/flac", "FLAC"],
    ["mp4", "aac", "audio/mp4", "AAC"],
    ["ogg", "vorbis", "audio/ogg", "OGG"],
    ["ogg", "opus", "audio/ogg", "OPUS"],
    ["wav", "pcm_s16le", "audio/wav", "WAV"],
    ["mp4", "alac", null, "ALAC"],
    ["asf", "wmav2", null, "WMA"],
    ["aiff", "pcm_s16be", null, "AIFF"],
    ["constructor", "name", null, "NAME"],
  ])("%s with %s", (container, codec, contentType, format) => {
    expect(file(container, codec)).toMatchObject({ contentType, format });
  });

  it("a track with no file, or one outside the library's parts, has none", () => {
    expect(fileOf({ Media: [] })).toBeNull();
    expect(fileOf({ Media: [{ container: "mp3", audioCodec: "mp3", Part: [{ key: "https://elsewhere.example/x.mp3" }] }] })).toBeNull();
  });
});

describe("reading a track", () => {
  const row = {
    ratingKey: "501",
    type: "track",
    title: "Tidewater",
    grandparentTitle: "Various Artists",
    originalTitle: "Saltgrass",
    parentTitle: "Harbour",
    parentYear: 2019,
    parentIndex: 1,
    index: 4,
    duration: 191_000,
    addedAt: 1_700_000_000,
    updatedAt: 1_700_000_500,
    thumb: "/library/metadata/500/thumb/1700000000",
  };

  it("takes the track's own artist, and keeps the album's beside it", () => {
    expect(readTrack(row, SERVER, "secret")).toMatchObject({
      changed: 1_700_000_500,
      track: {
        id: `${SERVER}/501`,
        title: "Tidewater",
        artist: "Saltgrass",
        albumArtist: "Various Artists",
        year: 2019,
        number: 4,
        addedAt: 1_700_000_000_000,
      },
    });
    expect(readTrack({ ...row, type: "episode" }, SERVER, "secret")).toBeNull();
    expect(readTrack({ ...row, ratingKey: "../1" }, SERVER, "secret")).toBeNull();
  });

  it("a picture's key leads back to it only as it was made here", () => {
    const key = readTrack(row, SERVER, "secret")?.track.artwork ?? "";
    expect(artworkPath(key, SERVER, "secret")).toBe(row.thumb);
    expect(artworkPath(key, SERVER, "other")).toBeNull();
    expect(artworkPath(key.replace("500", "501"), SERVER, "secret")).toBeNull();
    expect(readTrack({ ...row, thumb: "/photo/:/transcode?url=x" }, SERVER, "secret")?.track.artwork).toBeNull();
  });

  it("only its own ids are taken apart", () => {
    expect(parseTrackId(`${SERVER}/501`)).toEqual({ server: SERVER, ratingKey: "501" });
    for (const id of [`${SERVER}/501/..`, `${SERVER}/a`, "501", "C:/music/501"]) expect(parseTrackId(id)).toBeNull();
  });
});

describe("servers", () => {
  it("uses only addresses with Plex's own certificate", () => {
    expect(usableAddress("https://10-0-0-5.abc.plex.direct:32400", false)).toBe("https://10-0-0-5.abc.plex.direct:32400");
    for (const uri of ["http://10.0.0.5:32400", "https://plex.direct.evil.example", "https://u:p@a.plex.direct", "http://127.0.0.1:1", "nonsense"]) {
      expect(usableAddress(uri, false)).toBeNull();
    }
  });

  it("someone else's server without a token of its own gets none, never the account's", () => {
    const row = (owned: boolean, more = {}) => ({ name: "S", provides: "server", clientIdentifier: `m-${owned}`, owned, connections: [], ...more });
    const servers = readServers([row(true), row(false), { ...row(true), provides: "player" }], "ACCOUNT", false);
    expect(servers.map((s) => s.token)).toEqual(["ACCOUNT", null]);
    const [insecure] = readServers([row(true, { connections: [{ uri: "http://10.0.0.5:32400", local: true }] })], "ACCOUNT", false);
    expect(insecure).toMatchObject({ insecure: true, connections: [] });
  });

  it("lists music libraries only", () => {
    const Directory = [
      { key: "1", type: "artist", title: "Music" },
      { key: "2", type: "movie", title: "Films" },
      { key: "../3", type: "artist", title: "Odd" },
    ];
    expect(readSections({ MediaContainer: { Directory } })).toEqual([{ key: "1", name: "Music" }]);
  });
});

describe("Plex's own loudness", () => {
  const gain = (stream: Record<string, unknown>) => loudnessGainOf({ Media: [{ Part: [{ Stream: [{ streamType: 4 }, { streamType: 2, ...stream }] }] }] });

  it("is the track's own against -18 LUFS, or the gain Plex gives where that is all there is", () => {
    // A real track: Plex measured -27.30 where another program's ReplayGain 2 tag said +9.3 dB.
    expect(gain({ loudness: "-27.30", gain: "6.15", albumGain: "6.15" })).toBe(9.3);
    expect(gain({ loudness: -6.23 })).toBe(-11.77);
    expect(gain({ gain: "-7.5", albumGain: "-9" })).toBe(-7.5);
    expect(gain({ albumGain: -9 })).toBe(-9);
  });

  it("is none when the track was not analysed or the value is broken, so the page measures it", () => {
    for (const stream of [
      {},
      { loudness: "" },
      { loudness: "54.41", gain: "-51.00" },
      { loudness: "-70.00" },
      { gain: "-51.00", albumGain: "-51.00" },
      { gain: "loud" },
    ])
      expect(gain(stream)).toBeNull();
    expect(loudnessGainOf({ Media: [{ Part: [{}] }] })).toBeNull();
    expect(loudnessGainOf({})).toBeNull();
  });
});

describe("settings", () => {
  it("keeps what is sound and drops the rest", () => {
    const parsed = plexArea.parse({
      account: { id: "a", name: "me" },
      server: "x",
      libraries: [{ key: "1", included: true, done: -4 }, { key: "../2" }],
      tellPlex: false,
    });
    expect(parsed).toMatchObject({ account: { id: "a", lapsed: null }, server: null, tellPlex: false, showPlaylists: true });
    expect(parsed.libraries).toMatchObject([{ key: "1", name: "Music", included: true, done: 0 }]);
    expect(plexArea.parse({})).toEqual(PLEX_DEFAULTS);
  });
});

describe("SHOWSTEWARD_PLEX", () => {
  it("takes a fake only with a data folder of its own and its secrets in memory, and only on this computer", () => {
    const own = { SHOWSTEWARD_DATA_DIR: "C:/temp/x", SHOWSTEWARD_SECRET_STORE: "memory" };
    const fake = { SHOWSTEWARD_PLEX: "http://127.0.0.1:5000" };
    expect(plexFrom({ ...own, ...fake })).toEqual({ fake: "http://127.0.0.1:5000" });
    expect(plexFrom(fake)).toBe("on");
    expect(plexFrom({ ...fake, SHOWSTEWARD_DATA_DIR: "C:/temp/x" })).toBe("on");
    expect(plexFrom({ ...own, SHOWSTEWARD_PLEX: "http://evil.example" })).toBe("off");
    expect(plexFrom({ SHOWSTEWARD_PLEX: "off" })).toBe("off");
    expect(plexFrom({})).toBe("on");
  });
});
