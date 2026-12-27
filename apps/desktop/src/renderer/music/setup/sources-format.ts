/** The words on S-M10 Sources. Pure, so they are tested alone. */
import {
  STARTER_MUSIC_TRACKS,
  type MixerState,
  type MusicSource,
  type MusicStarter,
  type OtherAppsState,
  type WebPlayerSite,
  type WebPlayerState,
} from "@showsteward/protocol";
import { countWords, tracksWords } from "./plex-format.js";

/** The tracks column of a source's row (UX-092): "412 tracks"; "" while it is read, as the line under its name says how far. */
export const sourceCount = (source: MusicSource): string => (source.status.state === "scanning" ? "" : tracksWords(source.tracks));

/** The line under a source's name, without the count: how it is, and the streamer's own note. */
export function sourceDetail(source: MusicSource): string {
  const parts: string[] = [];
  switch (source.status.state) {
    case "ready":
      break;
    case "scanning":
      parts.push(
        source.status.total === null
          ? `Reading · ${tracksWords(source.status.done)} so far`
          : `Reading · ${source.status.done.toLocaleString("en-GB")} of ${tracksWords(source.status.total)}`,
      );
      break;
    case "unreachable":
      parts.push(source.held ? "not opened yet: check it in Folders" : `can't be reached: ${source.status.why}`);
  }
  if (source.unplayable > 0) parts.push(`${countWords(source.unplayable, "file")} can't be played`);
  if (source.network) parts.push("network folder");
  if (source.note) parts.push(`your note: "${source.note}"`);
  else if (source.label === "listen-only") parts.push("skipped while you're live");
  return parts.join(" · ");
}

/** A source's line: how many tracks, how it is, and the streamer's own note. */
export const sourceWords = (source: MusicSource): string => [sourceCount(source), sourceDetail(source)].filter(Boolean).join(" · ");

export interface PanelLook {
  tone: "good" | "warn" | "info" | null;
  text: string;
}

/** What the starter music is, beside its name on S-M10: "61 lo-fi tracks · about 3 hours". */
export function starterWords(): string {
  const hours = STARTER_MUSIC_TRACKS.reduce((sum, t) => sum + t.durationMs, 0) / 3_600_000;
  return `${STARTER_MUSIC_TRACKS.length} lo-fi tracks · about ${countWords(Math.round(hours), "hour")}`;
}

/** The tracks column of the starter music's row: how many are in the library now; "" while they are first read. */
export const starterCount = (starter: MusicStarter): string => (!starter.on ? "Off" : starter.tracks === 0 ? "" : tracksWords(starter.tracks));

/** The chip on Local folders. */
export function foldersLook(folders: readonly MusicSource[]): PanelLook {
  if (folders.length === 0) return { tone: null, text: "No folders yet" };
  const lost = folders.filter((f) => f.status.state === "unreachable").length;
  if (lost > 0) return { tone: "warn", text: lost === folders.length ? "Can't be reached" : `${lost} can't be reached` };
  return folders.some((f) => f.status.state === "scanning") ? { tone: "info", text: "Reading" } : { tone: "good", text: "Connected" };
}

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
export const siteWords = (site: WebPlayerSite): string => site.withdrawn ?? [hostOf(site.url), site.hint].filter(Boolean).join(" · ");

/** What the web player is doing, beside its name; "" when nothing is open. */
export function webNow(state: WebPlayerState): string {
  const site = state.sites.find((s) => s.id === state.open);
  if (!state.on || !site) return "";
  if (!state.playing) return `${site.name} · open`;
  return state.title ? `${site.name} · playing ${state.title}` : `${site.name} · playing`;
}

/** A site's address as typed, with "https://" put in front when it has none. */
export function siteAddress(typed: string): string {
  const text = typed.trim();
  return text === "" || /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
}

/** "Right now" under What another app is playing. */
export function otherNow(state: OtherAppsState): { live: boolean; text: string } {
  if (!state.on) return { live: false, text: "This is off. The widget shows ShowSteward's own track." };
  if (state.follow.length === 0) return { live: false, text: "No apps to follow yet. Add one to show what it plays." };
  if (!state.now?.playing) return { live: false, text: "Nothing is playing in those apps. The widget is showing ShowSteward's own track." };
  const { title, artist, app } = state.now;
  return { live: true, text: `${artist ? `${title} by ${artist}` : title} · ${app}` };
}

/** Where the followed apps' sound goes (decision 84), with the words of a link to the mixer. Null when there is nothing to say. */
export function otherSound(state: OtherAppsState, mixer: MixerState | null): { text: string; link: string | null } | null {
  if (!state.on || state.follow.length === 0 || !mixer) return null;
  if (!mixer.supported) return { text: "Only the song's name is shown: the mixer, which sends the sound, doesn't run on this computer.", link: null };
  if (!mixer.on) return { text: "The mixer is off, so only the song's name is shown. Switch it on to send the sound too.", link: "Open the mixer" };
  const unknown = state.follow.filter((app) => !app.exe).map((app) => app.name);
  if (unknown.length > 0) {
    const names = unknown.length === 1 ? unknown[0]! : `${unknown.slice(0, -1).join(", ")} and ${unknown.at(-1)!}`;
    return { text: `To send the sound of ${names} too, play something there once, or choose it under Music in the mixer.`, link: "Open the mixer" };
  }
  // One picked as a sound of its own, or as a game, stays there.
  const elsewhere = mixer.channels.some((c) => c.kind !== "music" && c.apps.some((a) => state.follow.some((app) => app.exe === a.exe)));
  return { text: elsewhere ? "The sound goes to the mixer." : "The sound goes to Music in the mixer.", link: "Open the mixer" };
}
