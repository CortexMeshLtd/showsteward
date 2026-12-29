/**
 * The mixer (decision 81; S-64, D-59, K-07): microphone, games, other apps, alerts and music mixed outside OBS.
 *
 * Two contracts are here. The first half is the app's: what the Core tells windows, decks and assistants (`mixer.state`,
 * `mixer.levels`) and what they may change. The second half is the engine's: the messages between the Core and
 * `showsteward-mixer` (apps/mixer-engine), a program of its own, so sound goes on when the Core stops.
 *
 * Volumes are 0 to 100 for people and 0 to 1 for the engine (`volume01`).
 */
import { z } from "zod";
import { GAME_LAYOUT_LIMITS, gameLayoutIdSchema } from "./overlay-player.js";

const text = (max: number) => z.string().max(max);
const percent = z.number().int().min(0).max(100);

export const MIXER_LIMITS = {
  channels: 12,
  name: 40,
  picks: 30,
  scenes: 200,
  sampleSeconds: 5,
  previewSeconds: 10,
  sampleKeptMinutes: 10,
  levelsPerSecond: 12,
  fadeMs: 400,
} as const;

/** In OBS: everything but the music while that is split off (the music's own source is MUSIC_SOURCE_NAME). */
export const MIX_SOURCE_NAME = "ShowSteward Mix";
/** Set on it in OBS: the mix comes about 134 ms after OBS's own capture would (measured in OBS 33, 2026-12-25, with feed.js holding 50 ms). */
export const MIX_SYNC_OFFSET_MS = -130;

export const MIXER_CHANNEL_KINDS = ["mic", "game", "app", "device", "rest", "alerts", "music"] as const;
export type MixerChannelKind = (typeof MIXER_CHANNEL_KINDS)[number];
/** There from the start and never taken out. Their ids are their kinds. */
export const MIXER_FIXED = ["mic", "game", "alerts", "music"] as const;

// ---------------------------------------------------------------- the microphone's sound

export const MIXER_VOICES = ["natural", "clear", "radio", "none"] as const;
export type MixerVoice = (typeof MIXER_VOICES)[number];

/** "Fine-tune…": the numbers a voice stands for. A change to any of them is kept with the voice it began from. */
export const mixerFineSchema = z.object({
  /** Everything under this many hertz is taken out; 0: nothing. */
  lowCutHz: z.number().int().min(0).max(300),
  bassDb: z.number().min(-12).max(12),
  midDb: z.number().min(-12).max(12),
  trebleDb: z.number().min(-12).max(12),
  /** Quieter than this is silence, in dB; -80: off. */
  gateDb: z.number().min(-80).max(-20),
  /** Warmth and body: soft overtones under the voice, 0 to 100. */
  richness: percent,
  /** How far harsh S sounds come down, 0 to 100. */
  softenS: percent,
  /** How hard "Keep my voice level" works, 0 to 100. */
  evenness: percent,
});
export type MixerFine = z.output<typeof mixerFineSchema>;

export const MIXER_VOICE_SOUNDS: Readonly<Record<MixerVoice, MixerFine>> = {
  natural: { lowCutHz: 70, bassDb: 0, midDb: 0, trebleDb: 0, gateDb: -80, richness: 0, softenS: 0, evenness: 35 },
  clear: { lowCutHz: 90, bassDb: -1.5, midDb: 1.5, trebleDb: 3, gateDb: -55, richness: 20, softenS: 40, evenness: 50 },
  radio: { lowCutHz: 60, bassDb: 4, midDb: -1.5, trebleDb: 2, gateDb: -50, richness: 60, softenS: 40, evenness: 75 },
  none: { lowCutHz: 0, bassDb: 0, midDb: 0, trebleDb: 0, gateDb: -80, richness: 0, softenS: 0, evenness: 50 },
};

// ---------------------------------------------------------------- what the streamer has set (settings area "mixer")

/** A program chosen once and known by its file from then on: "javaw.exe", lower case, with no folder. */
export const mixerAppSchema = z.object({
  exe: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[^\\/:*?"<>|]+$/)
    .refine((name) => name === name.toLowerCase(), "is written in small letters"),
  name: text(120).min(1),
});
export type MixerApp = z.output<typeof mixerAppSchema>;
/** A microphone or capture card. `name` finds it again when Windows gives it another id. null as a whole: the computer's default. */
export const mixerDeviceSchema = z.object({ id: text(300).min(1), name: text(200) });
export type MixerDevice = z.output<typeof mixerDeviceSchema>;

/** A sound that is, or can have, a microphone or a capture card in it: never made to be heard without the streamer knowing. */
export const mixerIsInput = ({ kind, device }: { kind: string; device: MixerDevice | null }): boolean => kind === "mic" || kind === "device" || device !== null;

/** Whether a sound is heard in the scene on air. With no scene known (OBS away), it counts as heard. */
export const mixerHeardIn = ({ silentIn }: { readonly silentIn: readonly string[] }, onAir: string | null): boolean =>
  onAir === null || !silentIn.includes(onAir);

export const mixerChannelIdSchema = z.string().regex(/^[a-z0-9-]{1,40}$/);
export const mixerChannelSchema = z.object({
  id: mixerChannelIdSchema,
  kind: z.enum(MIXER_CHANNEL_KINDS),
  name: text(MIXER_LIMITS.name).min(1),
  volume: percent,
  muted: z.boolean(),
  /** "Lower it while I talk", by this much; 0: it stays. Never on the microphone. */
  duck: percent,
  /** "Keep it level" ("Keep my voice level" on the microphone). */
  even: z.boolean(),
  /**
   * "Your headphones": how loud it is for the streamer, apart from the stream. game, app, rest and the music's programs: Windows'
   * own slider for each, so it is also moved there, and the engine takes it back out for the stream. ShowSteward's own music: its
   * Listen volume. mic, device and alerts: played by the engine to `headphones`.
   */
  ears: z.object({ volume: percent, muted: z.boolean() }),
  /** The scenes it isn't heard in, by OBS UUID, so a scene made later has it. */
  silentIn: z.array(text(64)).max(MIXER_LIMITS.scenes),
  /**
   * game: the streamer's own picks, and nothing else is ever heard here (owner: chosen, never guessed). Any of them that is open
   * is heard. music: programs whose sound counts as music (Spotify), as well as ShowSteward's own, so what is done to the music (its
   * own source in OBS, kept out of VODs) is done to them. app: the one program. Empty for the other kinds.
   */
  apps: z.array(mixerAppSchema).max(MIXER_LIMITS.picks),
  /** mic and device: where it comes from; null: the computer's default microphone. A game can come from a capture card. */
  device: mixerDeviceSchema.nullable(),
  /** The microphone only. `noise`: "Remove background noise". `breaths`: "Take out breaths", those between words. */
  voice: z.object({ preset: z.enum(MIXER_VOICES), noise: z.boolean(), breaths: z.boolean(), fine: mixerFineSchema.nullable() }).nullable(),
});
export type MixerChannel = z.output<typeof mixerChannelSchema>;

/**
 * What each game has of its own (decision 82), by channel id: its stream volume, mute, "Lower it while I talk" and scenes. The alerts' has
 * the Effect sounds volume too (decision 100); absent in a mix kept before that.
 */
export const mixerMixSchema = z.record(
  mixerChannelIdSchema,
  mixerChannelSchema.pick({ volume: true, muted: true, duck: true, silentIn: true }).extend({ effects: percent.optional() }),
);
export type MixerMix = z.output<typeof mixerMixSchema>;

export const mixerSettingsSchema = z.object({
  on: z.boolean(),
  /** The first set-up has been gone through. */
  setUp: z.boolean(),
  channels: z.array(mixerChannelSchema).max(MIXER_LIMITS.channels),
  /** "Split music channel": the music has a source of its own in OBS. */
  splitMusic: z.boolean(),
  /** Where the streamer listens; null: the computer's default output. ShowSteward's own music goes there too. */
  headphones: mixerDeviceSchema.nullable(),
  /** Windows' slider (0 to 1) for each program the mixer has moved, by `exe`, as it was before: put back when the mixer goes off. */
  earsBefore: z.record(text(120), z.number().min(0).max(1)),
  /** The OBS sources the mixer muted, to unmute: only those that weren't muted before. */
  mutedInObs: z.array(z.object({ uuid: text(64).min(1), name: text(256) })).max(50),
  /** The game layout whose mix `channels` is; null: Default. */
  game: gameLayoutIdSchema.nullable().default(null),
  /** The mix of each game that has been in use, by its id, and of "default". That of `game` is as it was when it was last left. */
  mixes: z.record(z.string().max(32), mixerMixSchema).default({}),
});
export type MixerSettings = z.output<typeof mixerSettingsSchema>;

const channel = (kind: "mic" | "game" | "alerts" | "music", name: string, volume: number, over: Partial<MixerChannel> = {}): MixerChannel => ({
  id: kind,
  kind,
  name,
  volume,
  muted: false,
  duck: 0,
  even: false,
  ears: { volume: 100, muted: false },
  silentIn: [],
  apps: [],
  device: null,
  voice: null,
  ...over,
});
export const MIXER_DEFAULTS: MixerSettings = {
  on: false,
  setUp: false,
  channels: [
    channel("mic", "Microphone", 80, { even: true, ears: { volume: 60, muted: true }, voice: { preset: "clear", noise: true, breaths: true, fine: null } }),
    channel("game", "Game", 65, { duck: 35 }),
    channel("alerts", "Alerts", 75, { ears: { volume: 60, muted: false } }),
    channel("music", "Music", 45, { duck: 60 }),
  ],
  splitMusic: true,
  headphones: null,
  earsBefore: {},
  mutedInObs: [],
  game: null,
  mixes: {},
};

// ---------------------------------------------------------------- mixer.state and mixer.levels

/**
 * "ok": sound can come through. "waiting": nothing to hear yet (no pick is open, or none is chosen). "missing": its microphone or
 * capture card isn't plugged in. "failed": Windows refused it; `why` says so.
 */
export const mixerChannelStatusSchema = z.object({
  state: z.enum(["ok", "waiting", "missing", "failed"]),
  /** The line under its name: "Minecraft", "Shure MV7+", "Choose your game". */
  from: text(200),
  why: text(300).nullable(),
  /** game, music and app: those of `apps` that are open now, by `exe`. */
  open: z.array(text(120)).max(MIXER_LIMITS.picks),
  /** music: the apps followed on S-M10, heard here beside `apps` and taken out there (decision 84). Absent when there are none. */
  followed: z.array(mixerAppSchema).max(MIXER_LIMITS.picks).optional(),
});
export const mixerStateSchema = z.object({
  /** False where the engine can't run (a Mac, for now): `why` says so, and nothing can be switched on. */
  supported: z.boolean(),
  on: z.boolean(),
  setUp: z.boolean(),
  /** "stopped": it was on and has stopped, so OBS uses the streamer's own sources again (the drawing's amber banner). */
  running: z.enum(["off", "starting", "running", "stopped"]),
  /** For the streamer, or null: why it stopped, isn't supported, or isn't heard in OBS. */
  why: text(300).nullable(),
  channels: z.array(mixerChannelSchema.extend({ status: mixerChannelStatusSchema })).max(MIXER_LIMITS.channels),
  splitMusic: z.boolean(),
  headphones: mixerDeviceSchema.nullable(),
  /** `headphones` isn't plugged in, so the default output is used until it is. */
  headphonesMissing: z.boolean(),
  /** The game layout whose volumes and scenes these are, Default's id being null. Null as a whole while there are no games. */
  game: z.object({ id: gameLayoutIdSchema.nullable(), name: text(GAME_LAYOUT_LIMITS.name) }).nullable(),
  /** OBS's scenes in its order, and the one on air. Empty and null while OBS isn't connected. */
  scenes: z.array(z.object({ uuid: text(64), name: text(256) })).max(MIXER_LIMITS.scenes),
  onAir: text(64).nullable(),
  /** Off: the OBS sources that switching on mutes, by name, so the button says what it does. On: those it has muted. */
  replaces: z.array(text(256)).max(50),
  /** Scenes that don't have "ShowSteward Mix", by name: the microphone isn't heard in them. */
  missingScenes: z.array(text(256)).max(MIXER_LIMITS.scenes),
  obs: z.boolean(),
  /** "Record 5 seconds and listen" and "Preview mix". `doing`: what is going on now; `kept`: the microphone can be played again. */
  sample: z.object({ doing: z.enum(["recording-mic", "recording-mix", "playing-mic", "playing-mix"]).nullable(), kept: z.boolean() }),
});
export type MixerState = z.output<typeof mixerStateSchema>;

/** `mixer.levels`, only while somebody follows it. By channel id, 0 to 1 as viewers get it. */
export const mixerLevelsSchema = z.object({ levels: z.record(mixerChannelIdSchema, z.number().min(0).max(1)), talking: z.boolean() });
export type MixerLevels = z.output<typeof mixerLevelsSchema>;

// ---------------------------------------------------------------- the app's methods

export const mixerSwitchParamsSchema = z.object({ on: z.boolean() });
export const mixerOutcomeSchema = z.object({ ok: z.boolean(), message: text(300).nullable() });
export type MixerOutcome = z.output<typeof mixerOutcomeSchema>;
/** Only what changes. Refused (bad_request) for what the channel's kind doesn't have, such as `voice` on the music. */
export const mixerUpdateParamsSchema = z.object({
  id: mixerChannelIdSchema,
  change: mixerChannelSchema
    .pick({ name: true, volume: true, muted: true, duck: true, even: true, ears: true, apps: true, device: true, voice: true })
    .partial(),
});
export type MixerUpdateParams = z.output<typeof mixerUpdateParamsSchema>;
/** "Add a sound": one program, one capture card or second microphone, or everything on this PC that no other channel has. */
export const mixerAddParamsSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("app"), app: mixerAppSchema }),
  z.object({ kind: z.literal("device"), device: mixerDeviceSchema }),
  z.object({ kind: z.literal("rest") }),
]);
export const mixerAddResultSchema = z.object({ id: mixerChannelIdSchema });
export type MixerAddParams = z.output<typeof mixerAddParamsSchema>;
export type MixerAddResult = z.output<typeof mixerAddResultSchema>;
export const mixerTargetSchema = z.object({ id: mixerChannelIdSchema });
/** What Undo needs. */
export const mixerRemovedSchema = z.object({ channel: mixerChannelSchema, at: z.number().int().min(0).max(MIXER_LIMITS.channels) });
export type MixerRemoved = z.output<typeof mixerRemovedSchema>;
export const mixerSceneParamsSchema = z.object({ id: mixerChannelIdSchema, scene: text(64).min(1), heard: z.boolean() });
/**
 * mic: records the microphone for five seconds and plays it in the headphones. again: plays the same words with the voice as it is
 * set now, and a change made while it plays is heard at once. mix: records ten seconds of all that viewers hear, then plays that.
 * stop: ends either. Never on stream, and in the engine's memory only: a new recording, the mixer off, or ten minutes forget it.
 */
export const mixerSampleParamsSchema = z.object({ what: z.enum(["mic", "again", "mix", "stop"]) });
export type MixerSampleWhat = z.output<typeof mixerSampleParamsSchema>["what"];
export const mixerHeadphonesParamsSchema = z.object({ device: mixerDeviceSchema.nullable() });
export const mixerSplitParamsSchema = z.object({ on: z.boolean() });
/** What can be chosen now. `playing`: it is making sound. */
export const mixerChoicesSchema = z.object({
  devices: z.array(mixerDeviceSchema).max(100),
  /** Headphones and speakers. */
  outputs: z.array(mixerDeviceSchema).max(100),
  apps: z.array(mixerAppSchema.extend({ playing: z.boolean() })).max(200),
});
export type MixerChoices = z.output<typeof mixerChoicesSchema>;

// ================================================================ the engine

/**
 * How the Core and the engine talk. The engine listens on 127.0.0.1 only, on one port kept from run to run, and serves:
 *
 *   GET  /mix?key=<mix key>            the page of "ShowSteward Mix" in OBS
 *   WS   /sound/mix?key=<mix key>      that page: stereo 48 kHz 32-bit float frames, interleaved, as they are mixed. Only while
 *        `set.mixing` is true: with the mixer off nobody gets the mix, and a page that had it is cut off
 *   WS   /sound/in/<alerts|music>?key=<input key>   the overlay's and the music's pages: the same frames, from the page. The music's
 *        page gets its own sound back the same way while `splitMusic` is on (volume, scene and ducking done), and nothing while it is off
 *   WS   /control                      the Core: JSON. First each proves to the other that it has the control key (below), then the
 *        messages further down, `hello` first
 *
 * The mix and input keys may also come as the WebSocket's subprotocol, which the pages do: a browser writes the address of a connection
 * that fails to its console, and OBS writes that to its log, which people share.
 *
 * Three keys, new for each engine that is started and kept in the secret store, so a Core that starts can take a running one over: a
 * page that may only send can't listen to the microphone, and neither can change anything. An address with an older key gets nothing. Any request with a wrong Host is refused, and any with an Origin that isn't the engine's own (/mix, /sound/mix)
 * or the overlay server's (/sound/in): a website can't connect. /control refuses every Origin.
 *
 * The engine goes on without the Core: it stops by itself only when neither the Core nor a page in OBS has been there for a minute,
 * or when it is told to. A Core that starts finds it on its port and takes it over.
 */
export const MIXER_ENGINE_PORT = 8319;
/** 2: /control by proof, and `set.mixing`. */
export const MIXER_ENGINE_VERSION = 2;
/** The environment the engine is started with; never on its command line, which any program can read. */
export const MIXER_ENGINE_ENV = {
  port: "SHOWSTEWARD_MIXER_PORT",
  mixKey: "SHOWSTEWARD_MIXER_MIX_KEY",
  inputKey: "SHOWSTEWARD_MIXER_INPUT_KEY",
  controlKey: "SHOWSTEWARD_MIXER_CONTROL_KEY",
  /**
   * Instead of all the others: `earsBefore` as JSON. It puts Windows' sliders back, and waits for the programs that aren't open, as
   * Windows remembers a closed program's slider. It writes each `exe` it has put back on a line, and ends when all are, or when its
   * input closes. For whenever the mixer is off and `earsBefore` isn't empty.
   */
  restore: "SHOWSTEWARD_MIXER_RESTORE",
  /** The log's folder. */
  logs: "SHOWSTEWARD_MIXER_LOGS",
} as const;

/**
 * How /control begins. Any program can take the port while no engine runs, so the Core never says the key there: it sends a random
 * number, the engine answers with its own and its proof, and only when that is right does the Core send its proof. A proof is an HMAC
 * (SHA-256, with the control key) of `engineProofText`, in small hexadecimal.
 */
const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
export const engineKnockSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("prove"), nonce: hex64 }),
  z.object({ kind: z.literal("proof"), proof: hex64 }),
]);
export type EngineKnock = z.output<typeof engineKnockSchema>;
export const engineAnswerSchema = z.object({ kind: z.literal("proof"), nonce: hex64, proof: hex64 });
export type EngineAnswer = z.output<typeof engineAnswerSchema>;
/** `core` and `engine`: their random numbers. With the end and the port in it, no proof is worth anything sent back or somewhere else. */
export const engineProofText = (end: "core" | "engine", port: number, core: string, engine: string): string =>
  `showsteward-mixer ${end} ${port} ${core} ${engine}`;

const volume01 = z.number().min(0).max(1);
export const engineChannelSchema = z.object({
  id: mixerChannelIdSchema,
  kind: z.enum(MIXER_CHANNEL_KINDS),
  volume01,
  /** Not muted, and heard in the scene on air. A change fades over `fadeMs`. */
  heard: z.boolean(),
  /** How much is taken off while the streamer talks: 0.35 leaves 0.65. */
  duck01: volume01,
  /** 0: off. */
  even01: volume01,
  /** "Your headphones": 0 is silent there, never on the stream. Programs: moved in Windows when it differs from the one sent before. */
  ears01: volume01,
  /** By file name, small letters. rest: those of every other channel, which it leaves out. */
  apps: z.array(text(120)).max(MIXER_LIMITS.picks * MIXER_LIMITS.channels),
  device: mixerDeviceSchema.nullable(),
  voice: mixerFineSchema.omit({ evenness: true }).extend({ noise: z.boolean(), breaths: z.boolean() }).nullable(),
});
export type EngineChannel = z.output<typeof engineChannelSchema>;

/** The Core to the engine. `set` is everything, each time: the newest one wins, and one sent twice changes nothing. */
export const engineCommandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("set"),
    channels: z.array(engineChannelSchema).max(MIXER_LIMITS.channels),
    /** The mixer is on, or being switched on. Without it no page gets the mix, whatever its key; meters and recordings go on. */
    mixing: z.boolean().default(false),
    splitMusic: z.boolean(),
    /** How much is taken off the music's programs while an alert sounds. ShowSteward's own music dips by itself. */
    dipMusic01: volume01,
    headphones: mixerDeviceSchema.nullable(),
    /** From the settings, so an engine that is started again knows what to put back. */
    earsBefore: mixerSettingsSchema.shape.earsBefore,
    fadeMs: z.number().int().min(0).max(5_000),
    /** Whose pages may send alerts and music. */
    overlayPort: z.number().int().min(1).max(65_535),
    /** Programs that are never heard, whatever is chosen: OBS (its own monitoring) and ShowSteward. */
    never: z.array(text(120)).max(20),
    /** Off while no window shows meters. */
    levels: z.boolean(),
  }),
  z.object({ kind: z.literal("choices") }),
  /** mixerSampleParamsSchema. */
  z.object({ kind: z.literal("sample"), what: mixerSampleParamsSchema.shape.what }),
  z.object({ kind: z.literal("stop") }),
]);
export type EngineCommand = z.output<typeof engineCommandSchema>;

/** The engine to the Core. */
export const engineMessageSchema = z.discriminatedUnion("kind", [
  /**
   * `build`: its program file's size and when that was made, read as it started. An update puts another file in its place while it goes
   * on mixing, and the Core knows by this to start the new one.
   */
  z.object({ kind: z.literal("hello"), version: z.number().int(), pid: z.number().int(), build: text(60).default("") }),
  /**
   * `levels`: as viewers get them, on a meter's scale. `inputs`: the loudest sample (0 to 1) of each before its volume, mute, scene
   * and ducking, so it can be tested whatever scene is on.
   */
  z.object({ kind: z.literal("levels"), levels: z.record(text(40), z.number()), inputs: z.record(text(40), z.number()).default({}), talking: z.boolean() }),
  /** After every change, and once after `hello`. `pages`: how many are connected. */
  z.object({
    kind: z.literal("status"),
    channels: z.record(
      text(40),
      z.object({
        state: z.enum(["ok", "waiting", "missing", "failed"]),
        why: text(300).nullable(),
        open: z.array(text(120)).max(MIXER_LIMITS.picks),
        /** Where Windows' slider is, on the scale of `ears01`; null: none of its programs has one, or they differ. Moved there: it is not what was sent. */
        ears01: volume01.nullable(),
      }),
    ),
    headphonesMissing: z.boolean(),
    earsBefore: mixerSettingsSchema.shape.earsBefore,
    pages: z.object({ mix: z.number().int(), alerts: z.number().int(), music: z.number().int() }),
  }),
  z.object({
    kind: z.literal("choices"),
    devices: mixerChoicesSchema.shape.devices,
    outputs: mixerChoicesSchema.shape.outputs,
    apps: mixerChoicesSchema.shape.apps,
  }),
  /** `done`: it ended by itself or was stopped. `failed`: there was no sound to record, or nowhere to play it. */
  z.object({ kind: z.literal("sample"), what: z.enum(["mic", "mix"]), state: z.enum(["recording", "playing", "done", "failed"]), kept: z.boolean() }),
]);
export type EngineMessage = z.output<typeof engineMessageSchema>;

/** What the overlay's and the music's pages are told in their feed: where to send their sound; null: play it themselves. */
export const mixerPageLinkSchema = z.object({ url: text(300) }).nullable();
export type MixerPageLink = z.output<typeof mixerPageLinkSchema>;
