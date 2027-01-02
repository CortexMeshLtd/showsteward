/**
 * What a deck, a hotkey, a rule, an assistant or a mod is told once it asked for music: that it plays only when it does
 * (MUSIC-SAID-PLAYING). All of it may be labelled "Do not stream" while live, or its files may be gone.
 */
import type { MusicState } from "./types.js";

export const NOTHING_PLAYED = "There was nothing to play";

/** Whether the music plays, or will in a moment: a song that is still being fetched, or a site in the web player, which starts once it has heard. */
export const playsNow = (status: string, playingFrom?: MusicState["playingFrom"]): boolean =>
  status === "playing" || status === "loading" || playingFrom === "web";
