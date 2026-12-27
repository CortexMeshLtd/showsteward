import { NOW_PLAYING_SAMPLE, requestWords, type NowPlayingOnStream } from "../now-playing.js";
import { lastStep, oneOf, type LookMadeUp } from "../look-steps.js";

/** The overlay server has a picture for this (core: music-library/sample-cover.ts). */
export const SAMPLE_COVER_KEY = "sample-cover";
const COVER = `/music-art/${SAMPLE_COVER_KEY}`;

const TRACKS = [
  // One without a cover, and nobody asked for it.
  { title: "Tidewater", artist: "Northern Arcade", by: null, cover: false },
  { title: "Paper Lanterns", artist: "The Tea Towels", by: "mossy_owl", cover: true },
] as const;
const LONG = {
  title: "The Night We Lost the Map and Found the Better Way Home",
  artist: "Hold Music Heroes with the Northern Arcade Brass Band",
  by: "the_one_who_builds_in_the_rain_99",
  cover: true,
} as const;

export const NOW_PLAYING_MADE_UP: LookMadeUp = {
  viewers: true,
  live({ steps, since, card }) {
    const step = lastStep(steps, "more", "long");
    const { title, artist, by, cover } = !step
      ? { title: NOW_PLAYING_SAMPLE.title, artist: NOW_PLAYING_SAMPLE.artist, by: NOW_PLAYING_SAMPLE.requestedBy, cover: true }
      : step.id === "long"
        ? LONG
        : oneOf(TRACKS, step.n);
    const playing: NowPlayingOnStream = {
      id: `made-up-${step?.n ?? 0}`,
      title,
      artist: card.artist ? artist : "",
      art: card.artwork,
      artwork: card.artwork && cover ? COVER : null,
      requested: requestWords(card.requestText, by),
      until: steps.at(-1)?.id === "away" ? since : null,
    };
    return { playing };
  },
};
