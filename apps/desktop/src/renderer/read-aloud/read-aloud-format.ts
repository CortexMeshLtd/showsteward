/**
 * Read aloud's words and small sums (decision record 40; mock-ups S-31, S-32, the Read aloud step in
 * S-10, S-13 and S-17, and the states X-18 and X-19). Pure, so it is tested alone.
 */
import {
  isDonorAlert,
  READ_ALOUD_LIMITS,
  VOICE_GROUP_LABELS,
  VOICE_GROUPS,
  type AnyAlertKey,
  type ReadAloudSettings,
  type ReadAloudState,
  type ReadAloudUse,
  type ReadAloudVoice,
  type TakeCheck,
  type VoiceGroup,
} from "@showsteward/protocol";
import { dateLocale } from "../language.js";

export const READ_ALOUD_ROUTE = "#read-aloud";
export const MAKE_VOICE_ROUTE = "#read-aloud/make";

/** S-31 Test and the voice Test in a step: what a voice says. */
export const VOICE_SAMPLE = "This is how I sound on your stream.";
/** S-31 Try it's sample, as the mock-up has it. */
export const TRY_IT_SAMPLE = "soooooo good!! PogChamp PogChamp PogChamp PogChamp PogChamp check www.example.com/free";
/** S-32 Make: the line to test the new voice with. */
export const MAKE_TEST_LINE = "Thanks for the follow, pixel_pete! Welcome in.";
/** S-32 Record: the passage everyone reads, about 20 seconds. */
export const PASSAGE =
  "Welcome in, everyone, and thanks for stopping by. Tonight we're building a lighthouse on the cliffs, so grab a drink and settle in. If you've got a question, pop it in chat and I'll get to it. Quick reminder: be kind, have fun, and keep an eye out for creepers. Right, let's get going!";
/** S-13's "What will be read" sample: the viewer, and what they typed after the command. */
export const COMMAND_SAMPLE = { user: "alexplays", input: "that creeper had a plan all along, see clips.example.com/xyz" } as const;

/** "1.0×", "1.25×". */
export function speedText(speed: number): string {
  const rounded = Math.round(speed * 100) / 100;
  return `${Number.isInteger(rounded * 10) ? rounded.toFixed(1) : String(rounded)}×`;
}

/** 0 to 1 as "80%". */
export const percentText = (volume: number): string => `${Math.round(volume * 100)}%`;

/** S-31 "Made 18 Dec"; "Made just now" for the first two minutes (the Saved card). */
export function madeText(madeAt: number | null, now: number): string {
  if (madeAt === null) return "";
  if (now - madeAt < 2 * 60_000) return "Made just now";
  return `Made ${new Date(madeAt).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" })}`;
}

/** "Stuart Bell · English (UK)"; a voice of your own is its name. */
export function voiceLabel(voice: Pick<ReadAloudVoice, "name" | "language" | "group">): string {
  return voice.group === "own" || !voice.language ? voice.name : `${voice.name} · ${voice.language}`;
}

/** The line beside each group's heading on S-31. */
export function groupNote(group: VoiceGroup, mac: boolean): string {
  if (group === "bundled") return "Installed with the app, the same on every computer";
  if (group === "system") return mac ? "The voices your Mac already has" : "The voices Windows already has";
  return "Made from your own recording";
}

export interface VoiceGroupView {
  group: VoiceGroup;
  label: string;
  voices: ReadAloudVoice[];
  /** Why this group's voices can't be used now, in the Core's words; null when they can. */
  reason: string | null;
}

/** S-31's three groups, in order, with their voices. */
export function voiceGroups(state: Pick<ReadAloudState, "voices" | "groups">): VoiceGroupView[] {
  return VOICE_GROUPS.map((group) => ({
    group,
    label: VOICE_GROUP_LABELS[group],
    voices: state.voices.filter((v) => v.group === group),
    reason: state.groups[group].available ? null : state.groups[group].reason,
  }));
}

/** X-18 "No voices to read with": nothing to read with in any group (and not still looking). */
export function noVoices(state: Pick<ReadAloudState, "voices" | "looking">): boolean {
  return !state.looking && !state.voices.some((v) => v.available);
}

/** The voice "Your usual voice" reads with, by name, for X-18 and the delete dialog; "" with none. */
export const usualName = (state: Pick<ReadAloudState, "usualVoice">): string => state.usualVoice?.name ?? "";

/** The S-31 radio that is on: the saved usual voice, or the voice the Core reads with now. */
export function usualId(state: Pick<ReadAloudState, "settings" | "usualVoice">): string | null {
  return state.settings.usualVoice ?? state.usualVoice?.id ?? null;
}

/** "Command", "Alert", "Rule" (S-31 Used by). */
export const USE_KIND_LABELS: Readonly<Record<ReadAloudUse["kind"], string>> = { command: "Command", alert: "Alert", rule: "Rule" };

/** Where a use opens: the command editor (S-13), the alert editor (S-10) or the rule editor (S-17). */
export function readAloudUseRoute(use: Pick<ReadAloudUse, "kind" | "ruleId">): string {
  const id = encodeURIComponent(use.ruleId);
  if (use.kind === "command") return `#commands/${id}`;
  if (use.kind === "alert") return `#alerts/${id}`;
  return `#automation/rule/${id}`;
}

/** The uses of a rule listed once, for "Used by" (a rule with steps in two voices is listed twice by the Core). */
export function distinctUses(uses: readonly ReadAloudUse[]): ReadAloudUse[] {
  const seen = new Set<string>();
  return uses.filter((u) => {
    const key = `${u.kind}:${u.ruleId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** One use in a sentence: "!tts", "the Cheer alert", the rule "Say it out loud". */
export function useWords(use: Pick<ReadAloudUse, "kind" | "name">): string {
  if (use.kind === "command") return use.name.startsWith("!") ? use.name : `!${use.name}`;
  if (use.kind === "alert") return /\balert$/i.test(use.name) ? `the ${use.name}` : `the ${use.name} alert`;
  return `the rule "${use.name}"`;
}

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const countWord = (n: number): string => NUMBER_WORDS[n] ?? String(n);

/** "a, b and c". */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1] ?? ""}`;
}

/** X-18 "A voice that has gone": "Two steps used Microsoft Hazel: !tts and the Cheer alert. They read with your usual voice, Stuart Bell, until you choose another." */
export function goneText(voice: string, uses: readonly ReadAloudUse[], usual: string): string {
  const named = distinctUses(uses).map(useWords);
  const steps = uses.length === 1 ? "One step used" : `${countWord(uses.length)} steps used`;
  const they = uses.length === 1 ? "It reads" : "They read";
  const withUsual = usual ? `with your usual voice, ${usual},` : "with your usual voice";
  return `${steps} ${voice}: ${listWords(named)}. ${they} ${withUsual} until you choose another.`;
}

/** X-18's primary button: "Keep Stuart Bell for both", "Keep Stuart Bell for all 3", "Keep Stuart Bell for it". */
export function keepUsualLabel(usual: string, uses: number): string {
  const who = usual || "your usual voice";
  if (uses <= 1) return `Keep ${who} for it`;
  return uses === 2 ? `Keep ${who} for both` : `Keep ${who} for all ${uses}`;
}

/**
 * S-31's Delete dialog: "It is taken off this PC and can't be brought back. The rule "Say it out
 * loud" uses it, so that step will read with your usual voice, Stuart Bell, instead."
 * `usual`: the voice that reads instead (when the usual voice itself goes, the one that takes over).
 */
export function deleteBody(uses: readonly ReadAloudUse[], usual: string): string {
  const first = "It is taken off this PC and can't be brought back.";
  if (uses.length === 0) return `${first} No Read aloud step uses it.`;
  const named = distinctUses(uses).map(useWords);
  const who = named.length === 1 ? (named[0] ?? "") : listWords(named);
  const subject = who.charAt(0).toUpperCase() + who.slice(1);
  const verb = named.length === 1 ? "uses" : "use";
  const step = uses.length === 1 ? "that step" : "those steps";
  const voice = usual ? `your usual voice, ${usual},` : "your usual voice";
  return `${first} ${subject} ${verb} it, so ${step} will read with ${voice} instead.`;
}

/** Who reads after `voice` is deleted: the usual voice, or (deleting the usual one) the first other voice there is. */
export function usualAfterDelete(state: Pick<ReadAloudState, "voices" | "usualVoice">, voice: string): string {
  if (state.usualVoice && state.usualVoice.id !== voice) return state.usualVoice.name;
  return state.voices.find((v) => v.id !== voice && v.available)?.name ?? "";
}

const VALUE_HELP: Readonly<Record<string, string>> = {
  "{user}": "Their name",
  "{input}": "What they typed after the command",
  "{message}": "Their message",
  "{amount}": "How much they gave",
  "{bits}": "How many bits",
  "{months}": "How many months",
  "{viewers}": "How many viewers",
  "{reward}": "The reward's name",
};

/** What a value in the step's words becomes, said on its "Click to insert" chip; one that can't be used yet says why. */
export function valueHelp(token: string, usable: boolean): string {
  if (!usable) return 'Choose "Words of my own" to mix in values.';
  return VALUE_HELP[token] ?? "Filled in when it is read";
}

/** The steps' clean-up line: "Cleaned up first, the same everywhere: links left out, cut at 200 characters, blocked words never read, repeats shortened." */
export function cleanUpLine(settings: Pick<ReadAloudSettings, "leaveOutLinks" | "cutAt" | "shortenRepeats">): string {
  const parts = [
    settings.leaveOutLinks ? "links left out" : "",
    `cut at ${settings.cutAt} characters`,
    "blocked words never read",
    settings.shortenRepeats ? "repeats shortened" : "",
  ].filter(Boolean);
  return `Cleaned up first, the same everywhere: ${parts.join(", ")}.`;
}

const URL_LIKE = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|tv|gg|io|co|uk|ly|me)(?:\/\S*)?/i;

/** S-31 Try it's note under "Read as": what the clean-up did to the sample, in plain words. */
export function tryItNote(text: string, settings: Pick<ReadAloudSettings, "leaveOutLinks" | "cutAt" | "shortenRepeats">): string {
  const parts: string[] = [];
  if (settings.leaveOutLinks && URL_LIKE.test(text)) parts.push("the link is left out");
  if (settings.shortenRepeats) {
    const held = /([a-z])\1{2,}/i.exec(text.replace(URL_LIKE, ""));
    if (held) parts.push(`the long "${(held[1] ?? "").toLowerCase()}" is read twice`);
    if (/(\b\S+\b)(?:\s+\1\b){3,}/.test(text)) parts.push("the emote three times");
  }
  if (text.length > settings.cutAt) parts.push(`it is cut at ${settings.cutAt} characters`);
  if (parts.length === 0) return "Nothing here needs cleaning up.";
  const sentence = listWords(parts);
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

/** "0:21". */
export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** "21 seconds", "1 second". */
export const secondsWords = (seconds: number): string => {
  const n = Math.max(0, Math.round(seconds));
  return n === 1 ? "1 second" : `${n} seconds`;
};

/** S-32 "Long enough: 21 seconds". */
export function checkLines(check: TakeCheck): { ok: boolean; text: string }[] {
  return [
    { ok: check.loudEnough, text: check.loudEnough ? "Loud enough" : "Too quiet" },
    { ok: check.longEnough, text: `${check.longEnough ? "Long enough" : "Too short"}: ${secondsWords(check.speechSeconds)}` },
    { ok: check.quietBehind, text: check.quietBehind ? "Not much noise behind you" : "A lot of noise behind you" },
  ];
}

/** S-32's problem cards, in its words. */
export function problemCard(
  problem: NonNullable<TakeCheck["problem"]>,
  check: Pick<TakeCheck, "speechSeconds">,
  mac: boolean,
): { title: string; text: string; icon: "volume" | "clock" | "alert" } {
  if (problem === "quiet")
    return {
      title: "That was too quiet",
      text: `Move closer to the microphone, or turn its level up in ${mac ? "your Mac's sound settings" : "Windows"}, then record again.`,
      icon: "volume",
    };
  if (problem === "short")
    return {
      title: "That was a bit short",
      text: `ShowSteward heard ${secondsWords(check.speechSeconds)} of talking and needs at least ${READ_ALOUD_LIMITS.minSpeechSeconds}. Read the whole passage, then press Stop.`,
      icon: "clock",
    };
  return {
    title: "There's a lot of noise behind you",
    text: "Music, the game or a fan came through with your voice, and the new voice would copy it. Turn them down and record again.",
    icon: "alert",
  };
}

/** S-32 "Microphone not allowed", for Windows or a Mac. */
export function micBlockedText(mac: boolean): string {
  return mac
    ? "Your Mac is set to keep ShowSteward away from the microphone. Turn on ShowSteward in System Settings › Privacy and Security › Microphone, then try again."
    : 'Windows is set to keep apps away from the microphone. Turn on "Let desktop apps access your microphone" in its microphone settings, then try again.';
}

/** What went wrong opening the microphone: not allowed, none found, or something else. */
export function micProblem(err: unknown): "blocked" | "none" | "other" {
  const name = typeof err === "object" && err !== null && "name" in err ? String(err.name) : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "blocked";
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") return "none";
  return "other";
}

/** S-32 Name: why a name can't be used, or null. */
export function nameProblem(name: string, own: readonly Pick<ReadAloudVoice, "name">[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Give your voice a name.";
  if (trimmed.length > READ_ALOUD_LIMITS.maxVoiceName) return `Keep the name to ${READ_ALOUD_LIMITS.maxVoiceName} characters.`;
  if (own.some((v) => v.name.trim().toLowerCase() === trimmed.toLowerCase())) return `You already have a voice called "${trimmed}". Choose another name.`;
  return null;
}

/** The meter's fill, 0 to 1, from a block of samples: -60 dBFS is empty and 0 dBFS full, so speech sits between the lines (45% to 75%). */
export function levelOf(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    sum += s * s;
  }
  const rms = samples.length ? Math.sqrt(sum / samples.length) : 0;
  if (rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.min(1, Math.max(0, (db + 60) / 60));
}

/** A level under the meter's lower line (45%). */
export const tooLow = (level: number): boolean => level < 0.45;

/** Float samples (-1 to 1) as 16-bit little-endian PCM, base64, in pieces no longer than `maxBase64`. */
export function pcmChunks(samples: Float32Array, maxBase64: number = READ_ALOUD_LIMITS.maxChunkBase64): string[] {
  // 3 bytes are 4 base64 characters; each sample is 2 bytes, so a piece holds a multiple of 6 bytes.
  const bytesPerPiece = Math.max(6, Math.floor(maxBase64 / 4) * 3 - ((Math.floor(maxBase64 / 4) * 3) % 6));
  const samplesPerPiece = bytesPerPiece / 2;
  const pieces: string[] = [];
  for (let start = 0; start < samples.length; start += samplesPerPiece) {
    const part = samples.subarray(start, Math.min(samples.length, start + samplesPerPiece));
    const bytes = new Uint8Array(part.length * 2);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < part.length; i++) {
      const s = Math.max(-1, Math.min(1, part[i] ?? 0));
      view.setInt16(i * 2, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
    }
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    pieces.push(btoa(binary));
  }
  return pieces;
}

/** The recording's sample rate: the microphone's own when the Core takes it, else 48 kHz. */
export function takeRate(rate: number): number {
  return READ_ALOUD_LIMITS.sampleRates.includes(rate) ? rate : 48000;
}

/** S-10: an alert's "Only for at least N" unit, for the alerts with an amount; null for the others. */
export function amountUnit(type: AnyAlertKey, currency: string | null): string | null {
  if (type === "cheer" || type === "power-up") return "bits";
  if (type === "gift") return "gifted subs";
  if (isDonorAlert(type)) return currency ?? "GBP";
  return null;
}

/** S-10: alerts with a viewer's own message start with "Their message"; the others with words of your own. */
export const alertHasMessage = (variables: readonly string[]): boolean => variables.includes("message");

/** X-19: which card S-31 shows about the overlay, if any. */
export function overlayCard(overlay: ReadAloudState["overlay"]): "away" | "muted" | "not-in-scene" | "hidden" | null {
  if (!overlay.connected) return "away";
  if (overlay.muted === true && !overlay.mutedWarningOff) return "muted";
  if (overlay.onAir && !overlay.onAir.hasOverlay && !overlay.sceneWarningOff) return "not-in-scene";
  if (overlay.onAir?.hidden && !overlay.sceneWarningOff) return "hidden";
  return null;
}

/** S-31's chip by "Where viewers hear it". `perLayout`: each layout has its own source in OBS (decision 61). */
export function overlayChip(overlay: ReadAloudState["overlay"], perLayout = false): { tone: "good" | "warn" | "bad"; text: string } {
  const card = overlayCard(overlay);
  if (card === "away") return { tone: "bad", text: perLayout ? "The overlay on air isn't connected" : "ShowSteward Overlay isn't connected" };
  if (card === "muted" || overlay.muted === true)
    return { tone: "warn", text: perLayout ? "The overlay on air is muted in OBS" : "ShowSteward Overlay is muted in OBS" };
  if (card === "not-in-scene") return { tone: "warn", text: perLayout ? "No overlay in the scene on stream" : "Not in the scene on stream" };
  if (card === "hidden") return { tone: "warn", text: "Hidden in the scene on stream" };
  return { tone: "good", text: perLayout ? "Your overlay is in OBS" : "ShowSteward Overlay is in OBS" };
}

/**
 * S-31 and X-19's words about where Read aloud is heard. `source`: the overlay source of the scene on
 * air ("ShowSteward Overlay: Just Chatting"), or the one shared source before the swap.
 */
export function hearWords(perLayout: boolean, source: string) {
  return {
    lead: perLayout
      ? "Read aloud plays through your overlay, like alert sounds, so it is in your stream and recordings. It plays in the scene on air, through that layout's source; in OBS's mixer, each layout's source has its own slider."
      : "Read aloud plays through your overlay, like alert sounds, so it is in your stream and recordings. OBS's mixer controls it with the overlay.",
    away: perLayout
      ? `The overlay in the scene on air, "${source}", isn't connected: OBS is closed, or the source has been removed.`
      : "The ShowSteward Overlay isn't connected: OBS is closed, or the overlay's browser source has been removed.",
    muted: perLayout
      ? `"${source}" is muted in OBS's audio mixer, so viewers hear no Read aloud and no alert sounds while a scene with that layout is on air.`
      : `"${source}" is muted in OBS's audio mixer, so viewers hear no Read aloud and no alert sounds.`,
    notInScene: (scene: string): { title: string; text: string } =>
      perLayout
        ? {
            title: `No overlay in "${scene}"`,
            text: "The scene on stream now has no layout's source, so Read aloud and alerts aren't seen or heard while it shows.",
          }
        : {
            title: `Not in "${scene}"`,
            text: "The scene on stream now doesn't have the ShowSteward Overlay, so Read aloud and alerts aren't seen or heard while it shows.",
          },
    hidden: (scene: string): { title: string; text: string } => ({
      title: `Hidden in "${scene}"`,
      text: perLayout
        ? `"${source}" is in the scene on stream now, but it's hidden, so Read aloud and alerts aren't seen or heard. Click the eye beside it in OBS to show it.`
        : "The ShowSteward Overlay is in the scene on stream now, but it's hidden, so Read aloud and alerts aren't seen or heard. Click the eye beside it in OBS to show it.",
    }),
  };
}

/** "{user} says: {input}" with the sample's values; a value it does not have stays as typed. */
export function fillWords(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, key: string) => (Object.hasOwn(values, key) ? (values[key] ?? "") : whole));
}
