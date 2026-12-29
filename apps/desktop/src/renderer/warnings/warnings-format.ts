/**
 * Private warnings (D-45, S-42, S-48; decision record 58) as the windows draw them. The Core words every
 * line (packages/core/src/warnings); this only puts them in the strip's shape. Pure.
 */
import {
  AD_TELL_BEFORE,
  NOTICE_EVENTS,
  WARNING_VOICE_FRESH_MS,
  type AdTellBefore,
  type NoticeRoute,
  type NotificationPrefs,
  type WarningsSettings,
  type WarningsState,
  type WarningVoice,
} from "@showsteward/protocol";
import type { WarningLook } from "../status/stream-warnings.js";

/** The Core's own warnings, as banners in the strip. */
export function ownWarningLooks(state: WarningsState | null): WarningLook[] {
  if (!state) return [];
  return state.items.map((item): WarningLook => {
    const { title, text } = item;
    switch (item.code) {
      case "mic-silent":
        return { code: item.code, tone: "bad", icon: "micoff", title, text, action: "quiet", mics: [] };
      case "waiting-scene":
        return { code: item.code, tone: "warn", icon: "clock", title, text, action: "waiting", mics: [], back: item.back };
      case "mixer-stopped":
        return { code: item.code, tone: "warn", icon: "alert", title, text, action: "mixer", mics: [] };
    }
  });
}

/** The top bar's pill while there are warnings (D-45): "1 problem" with anything red, else "1 to look at". */
export function pillCount(tones: readonly ("bad" | "warn")[]): { label: string; tone: "bad" | "warn" } | null {
  const bad = tones.filter((t) => t === "bad").length;
  if (bad > 0) return { label: `${bad} ${bad === 1 ? "problem" : "problems"}`, tone: "bad" };
  return tones.length > 0 ? { label: `${tones.length} to look at`, tone: "warn" } : null;
}

/** "1:12": minutes and seconds left. */
export function minutesLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** S-48's line while ads play and ShowSteward switched scene for them. */
export function adsPlayingLook(ads: WarningsState["ads"]["playing"], now: number): { title: string; text: string } | null {
  if (!ads || ads.endsAt <= now) return null;
  return {
    title: `Ads are playing, ${minutesLeft(ads.endsAt - now)} left`,
    text: `Viewers see "${ads.scene}". You go back to ${ads.back} by yourself.`,
  };
}

/** S-48's "Tell you before" choices, in the drawing's order. */
export const TELL_BEFORE_WORDS: Readonly<Record<AdTellBefore, string>> = {
  60: "1 minute before",
  30: "30 seconds before",
  120: "2 minutes before",
};
export const TELL_BEFORE_CHOICES = AD_TELL_BEFORE.map((value) => ({ value, label: TELL_BEFORE_WORDS[value] }));

/** The voice to play in this window: fresh, for this window, and not played already. */
export function voiceToPlay(voice: WarningVoice | null, window: "dashboard" | "studio", played: ReadonlySet<string>, now: number): WarningVoice | null {
  if (!voice || voice.window !== window || played.has(voice.id)) return null;
  return now - voice.at <= WARNING_VOICE_FRESH_MS ? voice : null;
}

/** Adds or takes off one waiting scene. The first change keeps the ones that were found, as chosen now. */
export function withWaitingScene(settings: WarningsSettings, found: readonly string[], scene: string, add: boolean): WarningsSettings {
  const now = settings.waitingScene.scenes ?? [...found];
  const scenes = add ? (now.includes(scene) ? now : [...now, scene]) : now.filter((s) => s !== scene);
  return { ...settings, waitingScene: { ...settings.waitingScene, scenes } };
}

export const READ_ALOUD_LINK = "#read-aloud";
export const LISTEN_DEVICE_LINK = "#music/routing";

/** S-42's line under "A voice in your headphones", and whether the switch may be turned on. */
export interface VoiceLook {
  text: string;
  /** The line says what is missing: drawn in the warning colour. */
  missing: boolean;
  link: { href: string; label: string } | null;
  /** With no Read aloud voice there is nothing to say anything with: the switch is greyed out (it can still be turned off). */
  canTurnOn: boolean;
}

/**
 * S-42's voice line. The drawing's "Stuart Bell, on your Listen sound device. Never in OBS", with the device's name,
 * and what stops the voice from being heard instead (WARN4-1, WARN4-10): no Read aloud voice, no Listen sound device
 * chosen (it is then quiet, never on the default device that OBS records), or that device unplugged.
 * `present`: the output devices' names this window can see; null while not known.
 */
export function voiceLook(voice: WarningsState["voice"], on: boolean, present: readonly string[] | null): VoiceLook {
  if (voice.name === null)
    return { text: "No Read aloud voice yet", missing: true, link: { href: READ_ALOUD_LINK, label: "Choose a voice" }, canTurnOn: false };
  if (voice.device === null)
    return {
      text: on ? "Quiet until you choose a Listen sound device, so it is never on stream" : "Needs a Listen sound device, so it is never on stream",
      missing: on,
      link: { href: LISTEN_DEVICE_LINK, label: "Choose one" },
      canTurnOn: true,
    };
  if (present !== null && !present.includes(voice.device))
    return {
      text: `"${voice.device}" isn't plugged in, so the voice is quiet`,
      missing: true,
      link: { href: LISTEN_DEVICE_LINK, label: "Audio routing" },
      canTurnOn: true,
    };
  return { text: `${voice.name}, on "${voice.device}", while a ShowSteward window is open. Never in OBS`, missing: false, link: null, canTurnOn: true };
}

/** A minutes box: whole minutes within its limits, or null while what is typed isn't one. */
export function minutesFrom(text: string, limit: { min: number; max: number }): number | null {
  if (!/^\d{1,4}$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return value >= limit.min && value <= limit.max ? value : null;
}

/** UX-130: which microphone S-42's microphone rows listen to, from the pre-show check (S-39): the chosen one, else the one found. */
export function micWords(chosen: string | null, found: string | null): string {
  const name = chosen ?? found;
  if (name === null) return "No microphone found in OBS yet. Choose one in the pre-show check.";
  return chosen === null ? `Listens to ${name}, found by the pre-show check.` : `Listens to ${name}, chosen in the pre-show check.`;
}

/** The line of S-42's folded Ad breaks row: what it is set to do, without opening it. `scenes`: OBS's; null while they aren't known. */
export function adBreaksWords(ads: WarningsSettings["ads"], scenes: readonly string[] | null = null): string {
  const tell = `Tells you ${TELL_BEFORE_WORDS[ads.tellBefore]}.`;
  if (!ads.switchScene) return `${tell} Doesn't switch scene.`;
  if (ads.scene === null) return `${tell} Switches scene once one is chosen.`;
  return scenes === null || scenes.includes(ads.scene) ? `${tell} Switches to ${ads.scene}.` : `${tell} Can't switch: there is no "${ads.scene}" in OBS now.`;
}

/** The rows of Other messages. Stream problems are told as the rest of the page says, so they have none (decision record 58). */
export const SHOWN_NOTICES = NOTICE_EVENTS.filter((event) => event !== "stream-problems");

/** Other messages' folded line: "4 shown in the app, 1 by Windows, 2 with a sound". */
export function noticesWords(prefs: NotificationPrefs, system: string): string {
  const n = (key: keyof NoticeRoute): number => SHOWN_NOTICES.filter((event) => prefs.events[event][key]).length;
  return `${n("app")} shown in the app, ${n("system")} by ${system}, ${n("sound")} with a sound`;
}

/** What a link to this page asks to be open: #warnings/ad-breaks, #warnings/notifications. */
export type WarningsPart = "ad-breaks" | "notifications";
export function warningsPartOf(hash: string): WarningsPart | null {
  const part = hash.split("/")[1];
  return part === "ad-breaks" || part === "notifications" ? part : null;
}
