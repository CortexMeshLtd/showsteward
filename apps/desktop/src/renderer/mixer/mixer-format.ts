/**
 * The words and choices of the mixer's screens (decision 81: S-64 the Studio's Mixer page, D-59 the Dashboard's panel), from `mixer.state`
 * and `mixer.choices`. Pure, so they are tested alone.
 */
import {
  MIX_SOURCE_NAME,
  mixerChannelIcon,
  mixerHeardIn,
  MIXER_LIMITS,
  MIXER_VOICE_SOUNDS,
  type MixerApp,
  type MixerChannel,
  type MixerChoices,
  type MixerDevice,
  type MixerFine,
  type MixerState,
  type MixerVoice,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { dbWords, sceneList } from "../states/music-source-format.js";

/** A channel with how it is doing, as `mixer.state` has it. */
export type ChannelView = MixerState["channels"][number];

// ---------------------------------------------------------------- the rows

export const heardNow: (channel: MixerChannel, onAir: string | null) => boolean = mixerHeardIn;

/** The channel is lowered while the streamer talks, and is there to be lowered. */
export const dips = (channel: MixerChannel, onAir: string | null): boolean => channel.duck > 0 && !channel.muted && heardNow(channel, onAir);

export interface RowLine {
  text: string;
  /** "low": lowered for the voice. "warn": something is wrong with it. */
  tone: "quiet" | "low" | "warn";
}

/** The line under a sound's name. */
export function rowLine(channel: ChannelView, onAir: string | null, talking: boolean): RowLine {
  const wrong = channel.status.state === "missing" || channel.status.state === "failed";
  if (channel.muted) return { text: "Muted", tone: "quiet" };
  if (!heardNow(channel, onAir)) return { text: "Not in this scene", tone: "quiet" };
  if (wrong) return { text: channel.status.why ?? channel.status.from, tone: "warn" };
  if (talking && dips(channel, onAir)) return { text: "Lower while you talk", tone: "low" };
  return { text: channel.status.from, tone: "quiet" };
}

/** D-59's narrow names; the whole name is the row's tip. A name of the streamer's own is left as it is. */
export function shortName(channel: MixerChannel): string {
  if (channel.kind === "mic" && channel.name === "Microphone") return "Mic";
  return channel.name === "Voice chat" ? "Voice" : channel.name;
}

/** The same as on a deck (K-07). */
export const channelIcon = (channel: Pick<MixerChannel, "kind" | "apps">): IconName => mixerChannelIcon(channel) as IconName;

/** On the mute button: a microphone, or a loudspeaker for the rest, crossed out while muted. */
export const muteIcon = ({ kind, muted }: Pick<MixerChannel, "kind" | "muted">): IconName =>
  kind === "mic" ? (muted ? "micoff" : "mic") : muted ? "volumeoff" : "volume";

/** A sound the streamer added: it can be renamed and taken out. */
export const isAdded = ({ kind }: Pick<MixerChannel, "kind">): boolean => kind === "app" || kind === "device" || kind === "rest";

/** Its headphone volume is the program's slider in Windows' own volume mixer. The music's is too, for the apps picked into it. */
export const isWindowsSlider = ({ kind, apps }: Pick<MixerChannel, "kind" | "apps">): boolean =>
  kind === "app" || kind === "rest" || ((kind === "game" || kind === "music") && apps.length > 0);

/** What follows "On air:"; null while no scene is known. */
export const onAirName = (state: Pick<MixerState, "scenes" | "onAir">): string | null => state.scenes.find((s) => s.uuid === state.onAir)?.name ?? null;
/** The line beside Sounds and Scenes, and at the panel's foot. */
export const onAirWords = (state: Pick<MixerState, "scenes" | "onAir" | "obs">): string => {
  const name = onAirName(state);
  return name !== null ? `On air: ${name}` : state.obs ? "On air: not known yet" : "OBS isn't connected";
};

/** Whose volumes and scenes these are (decision 82); null while there are no games. */
export const gameWords = ({ game }: Pick<MixerState, "game">): string | null => (game ? `Mix for ${game.name}` : null);

const listed = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`);

/** D-59's foot while the streamer talks: what is lower for it. Null when nothing is. */
export function talkingWords(state: MixerState): string | null {
  const low = state.channels.filter((c) => dips(c, state.onAir));
  if (low.length === 0) return null;
  // ShowSteward's own names are plain words in a sentence; the streamer's are theirs.
  const names = low.map((c) => (isAdded(c) ? c.name : c.name.toLowerCase()));
  return `You're talking: ${listed(names)} ${names.length === 1 ? "is" : "are"} lower`;
}

// ---------------------------------------------------------------- the page's banners and the set-up

export interface BannerWords {
  title: string;
  text: string;
}

/** The amber banner when the mixer has stopped by itself. The microphone is back in OBS only if OBS is there. */
export function stoppedWords({ obs, why }: Pick<MixerState, "obs" | "why">): BannerWords {
  const because = why ? ` ${why}` : "";
  return obs
    ? {
        title: "The mixer stopped, so OBS is using your microphone directly",
        text: `Viewers can hear you. Game sound and alerts are back on their own sources too.${because}`,
      }
    : { title: "The mixer stopped", text: why ?? "OBS isn't connected, so nothing could be checked there." };
}

/** Scenes without "ShowSteward Mix": nothing the mixer has is heard there. Null when every scene has it. */
export function missingWords(scenes: readonly string[]): (BannerWords & { fix: string }) | null {
  if (scenes.length === 0) return null;
  const one = scenes.length === 1;
  return {
    title: one ? `${sceneList(scenes)} doesn't have ${MIX_SOURCE_NAME}` : `${scenes.length} scenes don't have ${MIX_SOURCE_NAME}`,
    text: one
      ? "Your microphone and the rest of the mixer aren't heard in it."
      : `Your microphone and the rest of the mixer aren't heard in ${sceneList(scenes)}.`,
    fix: one ? "Put it in" : "Put it in them",
  };
}

/** The set-up's line about what goes quiet in OBS, by name. Null while there is nothing, or it isn't known. */
export const replacesWords = (replaces: readonly string[]): string | null =>
  replaces.length === 0 ? null : `Muted in OBS while the mixer is on: ${sceneList(replaces)}.`;

// ---------------------------------------------------------------- the microphone

export const VOICES: readonly { id: MixerVoice; name: string; text: string }[] = [
  { id: "natural", name: "Natural", text: "Almost untouched" },
  { id: "clear", name: "Clear", text: "Brighter, easy to follow" },
  { id: "radio", name: "Radio", text: "Deep and close" },
  { id: "none", name: "No change", text: "As the microphone hears it" },
];
export const voiceName = (voice: MixerVoice): string => VOICES.find((v) => v.id === voice)!.name;

type Voice = NonNullable<MixerChannel["voice"]>;
/** The numbers a voice has now: the streamer's own, or its ready-made ones. */
export const fineOf = ({ preset, fine }: Pick<Voice, "preset" | "fine">): MixerFine => fine ?? MIXER_VOICE_SOUNDS[preset];
/** One number changed, kept with the voice it began from. The ready-made numbers again are no change. */
export function withFine(voice: Voice, change: Partial<MixerFine>): Voice {
  const fine = { ...fineOf(voice), ...change };
  const own = MIXER_VOICE_SOUNDS[voice.preset];
  const same = (Object.keys(own) as (keyof MixerFine)[]).every((key) => own[key] === fine[key]);
  return { ...voice, fine: same ? null : fine };
}
export const richnessWords = (richness: number): string => (richness > 0 ? "Warmer and fuller" : "As it is");

export interface FineRow {
  key: keyof MixerFine;
  title: string;
  text: string;
  min: number;
  max: number;
  step: number;
  words: (value: number) => string;
}
const percentWords = (value: number): string => `${value}%`;
const signed = (db: number): string => (db > 0 ? `+${dbWords(db)}` : dbWords(db));
/** "Fine-tune…", in its order. The limits are mixerFineSchema's (mixer-format.unit.test.ts holds them to it). */
export const FINE_ROWS: readonly FineRow[] = [
  {
    key: "lowCutHz",
    title: "Low cut",
    text: "Takes out rumble and thumps below this",
    min: 0,
    max: 300,
    step: 5,
    words: (hz) => (hz === 0 ? "Off" : `${hz} Hz`),
  },
  { key: "bassDb", title: "Bass", text: "The deep part of your voice", min: -12, max: 12, step: 0.5, words: signed },
  { key: "midDb", title: "Middle", text: "Where most of your words are", min: -12, max: 12, step: 0.5, words: signed },
  { key: "trebleDb", title: "Treble", text: "How bright and crisp it is", min: -12, max: 12, step: 0.5, words: signed },
  {
    key: "gateDb",
    title: "Silence under",
    text: "Anything quieter than this isn't heard",
    min: -80,
    max: -20,
    step: 1,
    words: (db) => (db <= -80 ? "Off" : dbWords(db)),
  },
  { key: "richness", title: "Richness", text: "Warmth and body under your voice", min: 0, max: 100, step: 1, words: percentWords },
  { key: "softenS", title: "Soften S sounds", text: "Brings down a sharp S", min: 0, max: 100, step: 1, words: percentWords },
  { key: "evenness", title: "Evenness", text: "How hard Keep my voice level works", min: 0, max: 100, step: 1, words: percentWords },
];

/** "Lower it while I talk". */
export const duckWords = (duck: number): string => (duck > 0 ? `By ${duck}%, back when you stop` : "Stays as it is");
/** What the switch starts it at. */
export const DUCK_START = 50;
export const DUCK_LEAST = 10;

// ---------------------------------------------------------------- hearing it first

export type SampleOf = "mic" | "mix";
export interface SampleWords {
  /** "other": the other one is going on. */
  stage: "ready" | "recording" | "playing" | "other";
  /** On the button. */
  label: string;
  /** To a screen reader, as it changes. */
  said: string;
}
/** What the button of "Record 5 seconds and listen" or "Preview mix" says, from `mixer.state`. */
export function sampleWords(doing: MixerState["sample"]["doing"], of: SampleOf): SampleWords {
  if (doing === `recording-${of}`)
    return of === "mic"
      ? { stage: "recording", label: "Recording… say something", said: "Recording your microphone." }
      : { stage: "recording", label: "Recording what viewers hear…", said: "Recording what viewers hear." };
  if (doing === `playing-${of}`) return { stage: "playing", label: "Stop", said: "Playing it in your headphones." };
  return {
    stage: doing === null ? "ready" : "other",
    label: of === "mic" ? `Record ${MIXER_LIMITS.sampleSeconds} seconds and listen` : "Preview mix",
    said: "",
  };
}

// ---------------------------------------------------------------- choosing where a sound comes from

/** A program's file name, for telling two with one name apart. */
export const appWords = (app: MixerApp): string => (app.name.toLowerCase() === app.exe ? app.name : `${app.name} (${app.exe})`);

/**
 * Windows lists a capture card among the microphones and doesn't say which is which, so one is called a capture card only when its
 * name says so. Anything else can be chosen all the same.
 */
const CAPTURE = /capture|hdmi|elgato|cam link|avermedia|live gamer|magewell|hd60|4k60|4k x|4k pro|ripsaw|shadowcast|video/i;
export const isCaptureCard = (device: MixerDevice): boolean => CAPTURE.test(device.name);
export const inputWords = (device: MixerDevice): string => `${isCaptureCard(device) ? "A capture card" : "Another input"}: ${device.name}`;

/** Every program some channel has already, those followed on Music's Sources page too. */
const usedApps = (state: MixerState): Set<string> => new Set(state.channels.flatMap((c) => [...c.apps, ...(c.status.followed ?? [])].map((a) => a.exe)));
const usedDevices = (state: MixerState): Set<string> => new Set(state.channels.flatMap((c) => (c.device ? [c.device.id] : [])));

/**
 * What was just read, in the order it is offered: programs making sound first, then by name; capture cards before microphones.
 * `held`: the list on screen while somebody may be choosing from it. What is in it keeps its place and what is new goes at the end,
 * so nothing moves from under the pointer (lesson 104).
 */
export function inOrder(read: MixerChoices, held: MixerChoices | null): MixerChoices {
  const place = <T>(now: readonly T[], before: readonly T[] | undefined, key: (item: T) => string): ((item: T) => number) => {
    const places = new Map(before?.map((item, i) => [key(item), i]));
    return (item) => places.get(key(item)) ?? now.length + places.size;
  };
  const app = place(read.apps, held?.apps, (a) => a.exe);
  const device = place(read.devices, held?.devices, (d) => d.id);
  return {
    ...read,
    apps: [...read.apps].sort((a, b) => app(a) - app(b) || Number(b.playing) - Number(a.playing) || a.name.localeCompare(b.name)),
    devices: [...read.devices].sort((a, b) => device(a) - device(b) || Number(isCaptureCard(b)) - Number(isCaptureCard(a))),
  };
}

export interface Offer {
  /** Open programs. */
  apps: MixerChoices["apps"];
  devices: MixerDevice[];
}
/** What a game, a music app or a new sound can be, in the order of `choices`: nothing another channel has, or it would be heard twice. */
export function offer(state: MixerState, choices: MixerChoices | null): Offer {
  const apps = usedApps(state);
  const devices = usedDevices(state);
  return {
    apps: (choices?.apps ?? []).filter((a) => !apps.has(a.exe)),
    devices: (choices?.devices ?? []).filter((d) => !devices.has(d.id)),
  };
}

export const mayAdd = (state: MixerState): boolean => state.channels.length < MIXER_LIMITS.channels;
export const hasRest = (state: MixerState): boolean => state.channels.some((c) => c.kind === "rest");

/** A program chosen in the file dialog, by its file's name alone. Null when it isn't a program. */
export function appFromFile(fileName: string): MixerApp | null {
  const exe = fileName.toLowerCase();
  if (!/^[^\\/:*?"<>|]+\.exe$/.test(exe) || exe.length > 120) return null;
  return { exe, name: fileName.slice(0, -4) };
}

/** A program picked once more goes to the front with its newest name; the list keeps to its limit. */
export const withApp = (apps: readonly MixerApp[], app: MixerApp): MixerApp[] =>
  [{ exe: app.exe, name: app.name }, ...apps.filter((a) => a.exe !== app.exe)].slice(0, MIXER_LIMITS.picks);

export function nameProblem(name: string): string | null {
  return name.trim() === "" ? "Give it a name." : null;
}
