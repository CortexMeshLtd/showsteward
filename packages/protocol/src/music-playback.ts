/**
 * What the Core's music player and its two playback clients say to each other: the ShowSteward Music
 * page in OBS ("stream") and the app's own Listen player ("listen"). The Core decides what plays; a
 * client only plays it and reports back.
 *
 * - `seq` names one playing session of one track. A client puts it in every report, and the Core
 *   ignores reports whose `seq` is not the current one.
 * - `load` is the whole picture: a client that connects mid-track gets one at the right position.
 * - Crossfade: with `sound.crossfadeSec` above 0, the next `load` comes that long before the track
 *   ends. The client fades the old track out while the new one fades in.
 * - Only a page that says the page key (overlay.ts) has this channel, as it takes the player's place and what it plays viewers hear.
 *   The address in `mixer` has a key of the engine's own: it lets a page add sound to the stream and hear the music, and nothing else.
 */
import { z } from "zod";
import { mixerPageLinkSchema } from "./mixer.js";
import { webSoundAnswerSchema, webSoundEndSchema, webSoundOfferSchema, webSoundStateSchema } from "./web-player.js";

const text = (max: number) => z.string().max(max);
const seconds = z.number().nonnegative();
const volume = z.number().min(0).max(1);
const seq = z.number().int().nonnegative();

/** stream: the ShowSteward Music source in OBS. listen: the app's own player, for the streamer only. */
export const playbackClientKindSchema = z.enum(["stream", "listen"]);
export type PlaybackClientKind = z.output<typeof playbackClientKindSchema>;

/** When a music page shows its own now-playing card: always, for a while on each new track, or never. */
export const cardModeSchema = z.enum(["always", "change", "never"]);
export type CardMode = z.output<typeof cardModeSchema>;

/** Why a client has nothing to play. "listen-only": the track playing is not for the stream, or "Send music to stream" is off. */
export const idleReasonSchema = z.enum(["nothing", "loading", "stopped", "listen-only"]);
export type IdleReason = z.output<typeof idleReasonSchema>;

/** What a page shows on its now-playing card. */
export const playbackTrackInfoSchema = z.object({
  title: text(300),
  artist: text(300),
  album: text(300).nullable(),
  artwork: text(2000).nullable(),
  durationSec: seconds,
});
export type PlaybackTrackInfo = z.output<typeof playbackTrackInfoSchema>;

/** S-M12's "Sound" and "During alerts", for the client to act on. */
export const playbackSoundSchema = z.object({
  /** 0: no crossfade. */
  crossfadeSec: z.number().min(0).max(12),
  /** Loudness levelling is on. */
  levelling: z.boolean(),
  /** How much quieter while `ducked`: 0.6 leaves 40% of the volume. */
  duckBy: z.number().min(0.1).max(1),
  duckFadeSec: z.number().min(0).max(3),
});
export type PlaybackSound = z.output<typeof playbackSoundSchema>;

/** Core to client. */
export const playbackCommandSchema = z.discriminatedUnion("type", [
  /** Whether this client's reports count. Only one client leads, so a track is never ended twice. */
  z.object({ type: z.literal("role"), leader: z.boolean() }),
  z.object({
    type: z.literal("load"),
    seq,
    /** A path on the overlay server, or an https address. */
    url: text(4000),
    track: playbackTrackInfoSchema,
    positionSec: seconds,
    /** false: load and stay paused at positionSec. */
    playing: z.boolean(),
    volume,
    ducked: z.boolean(),
    cardMode: cardModeSchema,
    sound: playbackSoundSchema,
    /** How far the track is from -18 LUFS (ReplayGain 2), for levelling, when already known. null or absent: not known. */
    gainDb: z.number().min(-60).max(60).nullable().optional(),
    /**
     * With no crossfade: sent a moment before the track playing ends. Load it now, and start it the moment that one
     * ends, not before and with nothing between. Absent: as soon as it can, fading from what plays now.
     */
    follows: z.boolean().optional(),
  }),
  /** Play from positionSec (seek first if more than a second out). */
  z.object({ type: z.literal("play"), seq, positionSec: seconds }),
  z.object({ type: z.literal("pause"), seq, positionSec: seconds }),
  z.object({ type: z.literal("seek"), seq, positionSec: seconds }),
  z.object({ type: z.literal("volume"), volume }),
  /** Dip under an alert (true) or come back up (false). The client fades, over `sound.duckFadeSec`. */
  z.object({ type: z.literal("duck"), ducked: z.boolean() }),
  z.object({ type: z.literal("card"), cardMode: cardModeSchema }),
  /** The sound settings changed. */
  z.object({ type: z.literal("sound"), sound: playbackSoundSchema }),
  /** Play nothing (fade out and unload). */
  z.object({ type: z.literal("idle"), reason: idleReasonSchema, volume, ducked: z.boolean(), cardMode: cardModeSchema, sound: playbackSoundSchema }),
]);
export type PlaybackCommand = z.output<typeof playbackCommandSchema>;

/** Client to Core. Autoplay being blocked by the browser is not an error: the client handles it and sends nothing. */
export const playbackReportSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("started"), seq, positionSec: seconds }),
  /** About once a second while playing. */
  z.strictObject({ type: z.literal("position"), seq, positionSec: seconds, durationSec: seconds.optional() }),
  z.strictObject({ type: z.literal("ended"), seq }),
  /** The track would not load or play. `detail` is for the log only. */
  z.strictObject({ type: z.literal("error"), seq, detail: text(500).optional() }),
]);
export type PlaybackReport = z.output<typeof playbackReportSchema>;

// ---------------------------------------------------------------- the music channel

/** The overlay server's path for it, and the folder its page is served under. */
export const MUSIC_FEED_PATH = "music-feed";
export const MUSIC_PAGE_MOUNT = "music";
/** Files on this computer, by the library's id (`/music-files/<id>`). */
export const MUSIC_FILES_MOUNT = "music-files";
/** The address parameter that makes the page the Listen player; its value is this run's listen key. */
export const MUSIC_LISTEN_PARAM = "listen";
/** The largest message a music page may send. */
export const MUSIC_PAGE_MAX_INBOUND_BYTES = 2048;

/** The sound output the Listen player plays to. The id differs between pages, so the name is what finds it again. */
export const musicOutputDeviceSchema = z.object({ id: text(300), name: text(200) });
export type MusicOutputDevice = z.output<typeof musicOutputDeviceSchema>;

/**
 * What Windows calls a device. A page is told more: "Speakers (Creative BT-W5) (041e:3130)", or "… (Bluetooth)". The mixer's engine
 * and Windows' own settings leave that off.
 */
export const plainDeviceName = (name: string): string => name.replace(/ \((?:[0-9a-f]{4}:[0-9a-f]{4}|Bluetooth)\)$/i, "");
/** A chosen device among those there are now: by its id, else its name, else what Windows calls it (lesson 304). */
export function findSoundDevice<D extends MusicOutputDevice>(devices: readonly D[], wanted: MusicOutputDevice): D | undefined {
  const plain = plainDeviceName(wanted.name);
  return (
    devices.find((d) => d.id === wanted.id) ??
    (plain === "" ? undefined : (devices.find((d) => d.name === wanted.name) ?? devices.find((d) => plainDeviceName(d.name) === plain)))
  );
}

/** What the Core sends a music page. */
export const musicServerMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("hello"), protocolVersion: z.number().int(), pageBuild: text(64).nullable() }),
  z.object({ kind: z.literal("command"), command: playbackCommandSchema }),
  /** S-M13 "Play a test tone": a soft tone for `ms`, at its own level. Answered with "tone". */
  z.object({ kind: z.literal("tone"), id: text(64), ms: z.number().int().min(100).max(10_000) }),
  /** Listen only: play to this device; null for the computer's default. */
  z.object({ kind: z.literal("output"), device: musicOutputDeviceSchema.nullable() }),
  // The web player's sound (S-M17): take it, or let go of it.
  webSoundOfferSchema,
  webSoundEndSchema,
  /** Only to the page playing in OBS: where its sound goes (decision 81); null: it plays it itself. */
  z.object({ kind: z.literal("mixer"), link: mixerPageLinkSchema }),
]);
export type MusicServerMessage = z.output<typeof musicServerMessageSchema>;

/**
 * All a music page may send. Anything else closes its connection: the page is a browser source, so it is
 * kept this small. A report can at worst skip a track.
 */
export const musicPageMessageSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("ready"),
    protocolVersion: z.number().int(),
    client: playbackClientKindSchema,
    /** Made up once for each time the page loads, so a page that reconnects is known to be the same one. */
    page: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
    /** Listen only: the key from its address. */
    key: text(64).optional(),
    /** Another page took its place earlier: it only wants it back when it is free. */
    standBy: z.boolean().optional(),
  }),
  z.strictObject({ kind: z.literal("report"), report: playbackReportSchema }),
  /** The test tone has played. `ok` false: the page could not make a sound. */
  z.strictObject({ kind: z.literal("tone"), id: text(64), ok: z.boolean() }),
  /** Listen only: what it plays to now. `fallback`: the chosen device is not there, so it uses the computer's default. */
  z.strictObject({ kind: z.literal("output"), name: text(200).nullable(), fallback: z.boolean() }),
  webSoundAnswerSchema,
  webSoundStateSchema,
]);
export type MusicPageMessage = z.output<typeof musicPageMessageSchema>;

/** Close codes the music channel uses, apart from the standard ones. */
export const MUSIC_CLOSE = {
  /** Another page took this place: be silent, and ask now and then (`standBy`) whether it is free. */
  replaced: 4001,
  /** Another page holds this place: the same. */
  taken: 4002,
} as const;
