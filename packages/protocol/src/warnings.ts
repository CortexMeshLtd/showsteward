/**
 * Private warnings and the scene for ad breaks (mock-ups D-45, S-42 and S-48; decision record 58).
 *
 * - What the streamer is told about while live: OBS's own warnings (obs.ts, health-rules.ts) and two the
 *   Core works out itself, a microphone gone silent and a waiting scene up too long.
 * - How: the dashboard's strip and compact mode always; a Windows message with a sound, a voice on the
 *   Listen sound device, and a deck button that lights up, as S-42 chooses.
 * - Viewers never see or hear any of it. The voice plays in a ShowSteward window, never in OBS, and only on a Listen
 *   sound device the streamer chose: never on the computer's default device, which OBS's Desktop Audio records.
 *
 * The Core words and decides every line; windows draw them (packages/core/src/warnings).
 */
import { z } from "zod";
import { obsWarningCodeSchema, type ObsWarning } from "./obs.js";

export const WARNING_LIMITS = {
  /** S-42's minutes boxes. */
  silentMinutes: { min: 1, max: 60 },
  waitingMinutes: { min: 1, max: 240 },
  /** Waiting scenes, and the scenes an ad break may switch from. */
  scenes: 20,
  sceneName: 256,
} as const;

/** "I'm being quiet": no more about the microphone for this long. */
export const WARNING_QUIET_MS = 30 * 60_000;
/** "5 more minutes" on a waiting scene. */
export const WARNING_MORE_MS = 5 * 60_000;
/** A problem that comes back within this long of going isn't said again, in the same stream. */
export const WARNING_AGAIN_MS = 5 * 60_000;
/** Rehearsal's "Mic silent" (D-47) stays this long, whatever the microphone hears, unless "I'm being quiet" is pressed. */
export const WARNING_PRETEND_MS = 60_000;
/** Nothing is said in the first minutes of a stream. */
export const WARNING_FIRST_MS = 2 * 60_000;
/** "We can hear you again" goes after this long. */
export const WARNING_CLEARED_MS = 5_000;

/** S-48's "Tell you before", in seconds: D-18's line about the next ad. */
export const AD_TELL_BEFORE = [60, 30, 120] as const;
export type AdTellBefore = (typeof AD_TELL_BEFORE)[number];

const sceneName = z.string().min(1).max(WARNING_LIMITS.sceneName);
const minutes = (limit: { min: number; max: number }) => z.number().int().min(limit.min).max(limit.max);
const on = z.object({ on: z.boolean() });

/** Settings area "warnings". Missing fields take the defaults, so an older file still reads. */
export const warningsSettingsSchema = z.object({
  micSilent: z.object({ on: z.boolean(), minutes: minutes(WARNING_LIMITS.silentMinutes) }).default({ on: true, minutes: 2 }),
  micMuted: on.default({ on: true }),
  waitingScene: z
    .object({
      on: z.boolean(),
      minutes: minutes(WARNING_LIMITS.waitingMinutes),
      /** Null: the scenes in OBS whose names say they are for waiting (`found` in the state). */
      scenes: z.array(sceneName).max(WARNING_LIMITS.scenes).nullable(),
    })
    .default({ on: true, minutes: 10, scenes: null }),
  frames: on.default({ on: true }),
  cuttingOut: on.default({ on: true }),
  /** The PC can't keep up (CPU, drawing, encoding), or the disk is filling. */
  pc: on.default({ on: true }),
  /** A Windows (or macOS) message with a sound. */
  windows: z.boolean().default(true),
  /** A voice on the Listen sound device. */
  voice: z.boolean().default(false),
  /** S-48. Off to start. */
  ads: z
    .object({
      switchScene: z.boolean(),
      scene: sceneName.nullable(),
      /** Only switch away from these; empty: from any scene but the waiting and ending ones (`adLeavesAlone`). */
      onlyFrom: z.array(sceneName).max(WARNING_LIMITS.scenes),
      tellBefore: z.union([z.literal(60), z.literal(30), z.literal(120)]),
    })
    .default({ switchScene: false, scene: null, onlyFrom: [], tellBefore: 60 }),
});
export type WarningsSettings = z.output<typeof warningsSettingsSchema>;

export const WARNINGS_STARTING_SETTINGS: WarningsSettings = warningsSettingsSchema.parse({});

/** Every warning there is: OBS's and the Core's own. */
export const WARNING_CODES = [...obsWarningCodeSchema.options, "mic-silent", "waiting-scene", "mixer-stopped"] as const;
export const warningCodeSchema = z.enum(WARNING_CODES);
export type WarningCode = z.output<typeof warningCodeSchema>;

/** S-42's row each warning is switched with. */
export function warningIsOn(settings: WarningsSettings, code: WarningCode): boolean {
  switch (code) {
    case "mic-silent":
      return settings.micSilent.on;
    case "mic-muted":
      return settings.micMuted.on;
    case "waiting-scene":
      return settings.waitingScene.on;
    // Decision 81: viewers hear something else than the streamer set up. It has no switch.
    case "mixer-stopped":
      return true;
    case "network-drops":
      return settings.frames.on;
    case "reconnecting":
      return settings.cuttingOut.on;
    case "render-lag":
    case "encoder-lag":
    case "cpu-high":
    case "disk-low":
      return settings.pc.on;
  }
}

/** The OBS warnings S-42 has switched off: the strip leaves them out. */
export const obsWarningsOff = (settings: WarningsSettings): ObsWarning["code"][] => obsWarningCodeSchema.options.filter((code) => !warningIsOn(settings, code));

const time = z.number().int().nonnegative();

/** One of the Core's own warnings, worded. */
export const warningItemSchema = z.discriminatedUnion("code", [
  z.object({
    code: z.literal("mic-silent"),
    title: z.string().max(200),
    text: z.string().max(400),
    since: time,
    /** The microphone's name in OBS. */
    mic: z.string().max(WARNING_LIMITS.sceneName),
  }),
  z.object({
    code: z.literal("waiting-scene"),
    title: z.string().max(400),
    text: z.string().max(400),
    since: time,
    scene: z.string().max(WARNING_LIMITS.sceneName),
    /** "Switch to …": the scene before it; null when not known. */
    back: z.string().max(WARNING_LIMITS.sceneName).nullable(),
  }),
  // Decision 81: the mixer was on and has stopped, so OBS uses the streamer's own sources again.
  z.object({ code: z.literal("mixer-stopped"), title: z.string().max(200), text: z.string().max(400), since: time }),
]);
export type WarningItem = z.output<typeof warningItemSchema>;

export const warningsStateSchema = z.object({
  settings: warningsSettingsSchema,
  /** The Core's own warnings on now (OBS's are in `obs.state`). */
  items: z.array(warningItemSchema).max(4),
  /** OBS's warnings switched off on S-42. */
  off: z.array(obsWarningCodeSchema).max(16),
  /** "It puts itself right": what to say, until when. */
  cleared: z.object({ code: warningCodeSchema, title: z.string().max(200), until: time }).nullable(),
  /** "I'm being quiet": no microphone warning until then. */
  quietUntil: time.nullable(),
  /** Every warning on now that S-42 has switched on, in D-18's order: a Windows message about one is taken back when it goes. */
  on: z.array(warningCodeSchema).max(16),
  /** Scenes in OBS whose names say they are for waiting ("Be right back", "Starting soon"). */
  found: z.array(z.string().max(WARNING_LIMITS.sceneName)).max(WARNING_LIMITS.scenes),
  /**
   * S-42's voice line: Read aloud's usual voice, and the Listen sound device ShowSteward plays to (S-M13); null names
   * when there is none. With no device chosen, or with "Listen through OBS monitoring", the voice says nothing.
   */
  voice: z.object({ name: z.string().max(200).nullable(), device: z.string().max(200).nullable() }),
  /** How many problems are on now, OBS's switched-on ones included: the deck button. Warnings that share a key (`warningKey`) count once. */
  count: z.number().int().nonnegative(),
  /** S-48's two dashboard lines. */
  ads: z.object({
    /** ShowSteward switched scene for the ads playing now. */
    playing: z.object({ endsAt: time, scene: z.string().max(WARNING_LIMITS.sceneName), back: z.string().max(WARNING_LIMITS.sceneName) }).nullable(),
    /** The scene didn't change for the ads playing now, and why. */
    problem: z.object({ title: z.string().max(200), text: z.string().max(400) }).nullable(),
    /** The ads are over and OBS is still on their scene: why it hasn't gone back. "Go back now" tries again. */
    stuck: z.object({ title: z.string().max(400), text: z.string().max(400) }).nullable(),
  }),
});
export type WarningsState = z.output<typeof warningsStateSchema>;

/** The voice, for the window that plays it: a reading on this PC (`/assets/<asset>`), to the Listen sound device. */
export const warningVoiceSchema = z.object({
  id: z.string().max(64),
  asset: z.string().max(200),
  /** The window that plays it, so it is heard once. */
  window: z.enum(["dashboard", "studio"]),
  /** The Listen sound device's name, to find it by. Never the computer's default: not found, the voice isn't played. */
  device: z.string().max(200),
  at: time,
});
export type WarningVoice = z.output<typeof warningVoiceSchema>;

/** The last voice said; null when none has been yet. A window plays one only once, and only while it is fresh. */
export const warningVoiceStateSchema = z.object({ voice: warningVoiceSchema.nullable() });
export type WarningVoiceState = z.output<typeof warningVoiceStateSchema>;
/** A voice older than this is never played: it was about then. */
export const WARNING_VOICE_FRESH_MS = 15_000;

export const warningsSaveParamsSchema = z.object({ settings: warningsSettingsSchema });
export const warningsSwitchParamsSchema = z.object({ scene: sceneName });
/** "Hear it" and "Show me one". */
export const warningsSampleResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), asset: z.string().max(200).nullable(), device: z.string().max(200).nullable() }),
  z.object({ ok: z.literal(false), reason: z.string().max(300) }),
]);
export type WarningsSampleResult = z.output<typeof warningsSampleResultSchema>;
/** A press that may not do what it says, and why. */
export const warningsPressResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), state: warningsStateSchema }),
  z.object({ ok: z.literal(false), reason: z.string().max(300), state: warningsStateSchema }),
]);
export type WarningsPressResult = z.output<typeof warningsPressResultSchema>;

/** Words for scenes that are for waiting: "Be right back", "Starting soon", "Intermission". Matched as whole words. */
const WAITING_WORDS = ["be right back", "brb", "back soon", "break", "intermission", "starting soon", "starting", "waiting", "away", "pause", "paused"];
/** Words for the scenes a stream ends on: "Ending", "Stream ending", "Outro", "Thanks for watching". */
const ENDING_WORDS = ["ending", "end", "outro", "thanks for watching", "goodbye", "offline"];

const plain = (name: string): string =>
  ` ${name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

/** The scenes whose names say they are for waiting, in OBS's order. A suggestion only: S-42 shows them and the streamer can change them. */
export function waitingScenesIn(scenes: readonly string[]): string[] {
  return scenes.filter((scene) => WAITING_WORDS.some((word) => plain(scene).includes(` ${word} `))).slice(0, WARNING_LIMITS.scenes);
}

/**
 * S-48 with nothing under "Only when you are on": the scenes an ad break never switches away from, so "your Starting
 * and Ending scenes are left alone" holds as it starts. The waiting scenes (S-42's, or those found), and any scene
 * whose name says the stream starts, waits or ends there.
 */
export function adLeavesAlone(scene: string, waiting: readonly string[]): boolean {
  if (waiting.includes(scene)) return true;
  const name = plain(scene);
  return [...WAITING_WORDS, ...ENDING_WORDS].some((word) => name.includes(` ${word} `));
}

/** D-45's deck button: each warning's short name, and the icon a deck draws for it. */
export const WARNING_DECK: Readonly<Record<WarningCode, { short: string; icon: "micoff" | "clock" | "alert" }>> = {
  "mic-silent": { short: "Mic silent", icon: "micoff" },
  "mic-muted": { short: "Mic muted", icon: "micoff" },
  "waiting-scene": { short: "Scene up long", icon: "clock" },
  "mixer-stopped": { short: "Mixer stopped", icon: "alert" },
  "network-drops": { short: "Frames dropped", icon: "alert" },
  reconnecting: { short: "Cutting out", icon: "alert" },
  "render-lag": { short: "PC behind", icon: "alert" },
  "encoder-lag": { short: "PC behind", icon: "alert" },
  "cpu-high": { short: "PC behind", icon: "alert" },
  "disk-low": { short: "Disk filling", icon: "alert" },
};

/** Warnings that say the same to the streamer (the PC's three "Your PC can't keep up") share one key: told once, counted once. */
export const warningKey = (code: WarningCode): string => WARNING_DECK[code].short;

/** The order warnings are shown and counted in (D-18's): what viewers notice first, then what may get worse. */
export const WARNING_ORDER: readonly WarningCode[] = [
  "mic-silent",
  "mic-muted",
  "mixer-stopped",
  "reconnecting",
  "network-drops",
  "waiting-scene",
  "encoder-lag",
  "render-lag",
  "cpu-high",
  "disk-low",
];

/** The scene ShowSteward switched to for the ads, and the one to go back to when they end (S-48). */
export const adSwitchSchema = z.object({
  scene: sceneName,
  back: sceneName,
  /** The running order's part on when it switched: a show that moved on meanwhile wins. */
  part: z.string().max(200).nullable(),
  endsAt: time,
});
export type AdSwitch = z.output<typeof adSwitchSchema>;

/**
 * Settings area "warnings-now", on this PC and about this stream, kept over a restart: "I'm being quiet", and the
 * scene to go back to after the ads, so a restart during an ad break, or a switch back that failed, still goes back.
 */
export const warningsNowSchema = z.object({
  quietUntil: z.number().int().nonnegative().nullable(),
  adSwitch: adSwitchSchema.nullable().default(null),
});
export type WarningsNow = z.output<typeof warningsNowSchema>;
