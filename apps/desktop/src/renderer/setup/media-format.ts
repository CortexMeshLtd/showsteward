/** The words and choices of the wizard's music and donations pages (W-11 to W-13, W-15). Pure, so they are tested alone. */
import { SETUP_MUSIC_CHOICES, type MusicSource, type OtherAppsState, type PlexState, type SetupMusicChoice } from "@showsteward/protocol";
import { cardAbout, moneyWords, type CharityService } from "../donations/donations-format.js";
import { countWords, numberWords } from "../music/music-format.js";
import { pageAfter, stepOf, type SetupPage } from "./routes.js";

// ---------------------------------------------------------------- W-11

export interface MusicPicks {
  music: ReadonlySet<SetupMusicChoice>;
  /** "No music for now". */
  none: boolean;
}

/**
 * What is ticked when W-11 opens: what was ticked before, and what is set up already, here or in the
 * Studio. Showing another app's track is ticked exactly when it is on. Null is "not known yet".
 */
export function picksNow(
  saved: readonly SetupMusicChoice[],
  skipped: boolean,
  now: { sources: readonly MusicSource[] | null; plex: PlexState | null; otherApps: OtherAppsState | null },
): MusicPicks {
  const music = new Set(saved);
  if (now.sources?.some((s) => s.provider === "local")) music.add("folders");
  if (now.plex?.account.status === "signed-in" || now.plex?.account.status === "needs-sign-in") music.add("plex");
  if (now.otherApps) {
    if (now.otherApps.available && now.otherApps.on) music.add("other-app");
    else music.delete("other-app");
  }
  return { music, none: music.size === 0 && skipped };
}

/** One card pressed. "No music for now" unticks the others, and any of them unticks it. */
export function pressed(picks: MusicPicks, card: SetupMusicChoice | "none"): MusicPicks {
  if (card === "none") return { music: new Set(), none: !picks.none };
  const music = new Set(picks.music);
  if (!music.delete(card)) music.add(card);
  return { music, none: false };
}

/** As `setup.setMusic` keeps them, always in the same order. */
export const choicesOf = (picks: MusicPicks): SetupMusicChoice[] => SETUP_MUSIC_CHOICES.filter((c) => picks.music.has(c));

/**
 * Where a music page leads: the step's next page for the music ticked, or its end. The step is done when
 * some music is ready to use, and skipped when none is: "done" is never said of nothing.
 */
export function afterMusicPage(page: SetupPage, music: readonly SetupMusicChoice[], setUp: boolean): SetupPage | "done" | "skipped" {
  const after = pageAfter(page, music);
  if (after && stepOf(after) === "music") return after;
  return setUp || music.includes("websites") || music.includes("other-app") ? "done" : "skipped";
}

// ---------------------------------------------------------------- W-12

/** The line under a folder: "412 tracks · 38 albums", "Reading 148 of 310 files…". */
export function folderLine(source: MusicSource): string {
  const { status } = source;
  switch (status.state) {
    case "scanning":
      return status.total === null
        ? `Reading, ${countWords(status.done, "file")} so far…`
        : `Reading ${numberWords(status.done)} of ${countWords(status.total, "file")}…`;
    case "unreachable":
      return status.why;
    case "ready":
      return source.tracks === 0 && source.unplayable === 0
        ? "No music in this folder"
        : [countWords(source.tracks, "track"), ...(source.albums ? [countWords(source.albums, "album")] : [])].join(" · ");
  }
}

/** "ALAC", "ALAC and WMA", "ALAC, WMA and AIFF". */
export function listWords(words: readonly string[], join: "and" | "or" = "and"): string {
  return words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} ${join} ${words.at(-1)}`;
}

/** What the Core calls a file it could not read at all, so not a format. */
const NOT_A_FORMAT = ["Can't be read", "Unknown"];

/** The files that can't be played: the tile's small print, and the note about them. Null when there are none. */
export function cantPlay(folders: readonly MusicSource[]): { count: number; small: string; title: string; text: string } | null {
  const count = folders.reduce((n, f) => n + f.unplayable, 0);
  if (count === 0) return null;
  const all = [...new Set(folders.flatMap((f) => f.unplayableFormats ?? []))];
  const formats = all.filter((f) => !NOT_A_FORMAT.includes(f));
  const broken = formats.length < all.length;
  const one = count === 1;
  const rest = folders.some((f) => f.status.state === "scanning") ? "" : " Everything else is ready.";
  const text =
    formats.length === 0
      ? `ShowSteward could not read ${one ? "it, so it" : "them, so they"} may be damaged.${rest}`
      : `${one ? "It is" : "They are"} in ${listWords(formats)} format${broken ? ", or could not be read" : ""}. Convert ${one ? "it" : "them"} to FLAC or MP3 and ${one ? "it appears by itself" : "they appear by themselves"}.${rest}`;
  return {
    count,
    small: formats.length === 0 ? "Could not be read" : `${listWords(formats)} files`,
    title: `${countWords(count, "file")} can't be played yet`,
    text,
  };
}

// ---------------------------------------------------------------- W-15

/** Under a connected charity service's name: "Build for SpecialEffect · £340.00 raised of £500.00". */
export function campaignSoFar(service: CharityService): string {
  const { campaign } = service;
  const about = cardAbout(service);
  return campaign ? `${about} · ${moneyWords(campaign.raised)} raised${campaign.goal ? ` of ${moneyWords(campaign.goal)}` : ""}` : about;
}
