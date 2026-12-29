/**
 * The Sounds widget (O-31, S-O29; decision record 66): a sound's video, in the widget's box, while that sound
 * has its turn. Otherwise it is empty and see-through. A sound with no video leaves it empty.
 *
 * The page's sound player (sounds/sounds-player.ts) owns the video: it plays it, and its sound is the sound's,
 * through the Alert sounds volume. This widget only shows it (board.ts), with:
 *   - "Fit the video" (`fit`): inside the box, the space left see-through ("inside"), or filling it, cropped
 *     ("fill"). Never stretched. A tall phone video gets bars only where the theme's card has a background.
 *   - "Frame from your theme" (`frame`): the theme's card round it; off, the video sits on the game.
 *   - "Name under it" (`caption`): the sound's name and who played it.
 *   - how far through it is, which the theme's CSS carries on by itself from when it starts playing.
 * Changes apply at once, also to a video on show. The theme's HTML draws it all, or the streamer's own (decision 96),
 * with the video at its {video}.
 *
 * `sample` is for the Studio's previews only (S-O29): a made-up video's still, "BONK!" over a picture, with its name and who
 * played it, shown while no real sound plays. The Core never sends it.
 */
import { soundsWidgetSettings, type Result, type SoundsPlayPayload, type SoundsWidgetSettings } from "@showsteward/protocol";
import type { SoundOnScreen } from "../sounds/board.js";
import { SAMPLE_PICTURE } from "../looks/drawings.js";
import type { LookNow } from "../looks/look-now.js";
import { parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition, WidgetInstance } from "./types.js";

export interface SoundsSample {
  /** The sound's name with its #: "#bonk". */
  readonly name: string;
  readonly by: string;
}

export interface SoundsProps extends SoundsWidgetSettings {
  readonly look: OverlayLook;
  readonly sample: SoundsSample | null;
}

/** The made-up video's still in the previews, as the mock-ups draw it. */
export const SOUNDS_SAMPLE_WORDS = "BONK!";
/** How far through it is, and how long it would be. */
const SAMPLE_SHARE = 0.45;
const SAMPLE_MS = 4_000;

export function parseSoundsProps(raw: RawProps): Result<SoundsProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const settings = soundsWidgetSettings(raw);
  if (!settings) return { ok: false, error: 'fit must be "inside" or "fill", and frame and caption true or false' };
  let sample: SoundsSample | null = null;
  if (raw.sample !== undefined && raw.sample !== null) {
    const s = raw.sample as Partial<Record<keyof SoundsSample, unknown>>;
    if (typeof s !== "object" || typeof s.name !== "string" || typeof s.by !== "string" || s.name.length > 26 || s.by.length > 100)
      return { ok: false, error: "sample must be a sound's name and who played it" };
    sample = { name: s.name, by: s.by };
  }
  return { ok: true, value: { ...settings, look: look.value, sample } };
}

/** `play`: the sound whose video is on show; without one, the previews' made-up one. */
export function soundsNow(
  { fit, frame, caption, sample }: SoundsProps,
  play: SoundsPlayPayload | null = null,
  playing: LookNow["start"] | null = null,
): LookNow | null {
  const what = play ?? sample;
  if (!what) return null;
  return {
    texts: { name: what.name, by: what.by, still: play ? "" : SOUNDS_SAMPLE_WORDS },
    vars: { "--length": (play?.durationMs ?? SAMPLE_MS) / 1000, "--share": play ? Math.min(1, (play.startAtMs ?? 0) / play.durationMs) : SAMPLE_SHARE },
    classes: [
      ...(frame ? ["framed"] : []),
      ...(fit === "fill" ? ["fill"] : []),
      ...(caption ? [] : ["no-caption"]),
      ...(playing ? ["playing"] : []),
      ...(play ? [] : ["sample"]),
    ],
    newness: null,
    size: null,
    align: "center",
    ...(playing ? { start: playing } : {}),
  };
}

function mountSounds(ctx: WidgetContext, initial: SoundsProps): WidgetInstance<SoundsProps> {
  let props = initial;
  /** How many have played, so each one's bar starts at its own place. */
  let runs = 0;
  /** The real video on show, or null. `began`: when it was at its start, by the steady clock; null until it plays. */
  let showing: { readonly play: SoundsPlayPayload; readonly run: number; began: number | null } | null = null;

  /** A picture where the video goes, so HTML that places it can be seen to. */
  let still: HTMLImageElement | null = null;
  function drawSample(): void {
    if (showing) return;
    if (!props.sample) ctx.place("video", null);
    else {
      if (!still) {
        still = ctx.element.ownerDocument.createElement("img");
        // Where it can't be had, it is nothing at all.
        still.alt = "";
        still.src = SAMPLE_PICTURE;
      }
      ctx.place("video", still);
    }
  }

  ctx.sounds.addScreen({
    show(video, play): SoundOnScreen {
      // The player owns its sound: this element is only shown.
      video.setAttribute("aria-hidden", "true");
      const mine = { play, run: ++runs, began: null as number | null };
      showing = mine;
      ctx.place("video", video);
      ctx.listsChanged();
      return {
        playing(atMs) {
          if (showing !== mine) return;
          mine.began = ctx.steady() - Math.max(0, atMs);
          ctx.listsChanged();
        },
        remove() {
          if (showing !== mine) return;
          showing = null;
          drawSample();
          ctx.listsChanged();
        },
      };
    },
  });

  drawSample();
  return {
    update(next) {
      props = next;
      drawSample();
    },
    shows() {
      if (!showing) return soundsNow(props);
      const { play, run, began } = showing;
      return soundsNow(props, play, began === null ? null : { run, vars: { "--at": (ctx.steady() - began) / 1000 } });
    },
  };
}

/** The "sounds" widget type. */
export const sounds: WidgetDefinition<SoundsProps> = {
  type: "sounds",
  props: parseSoundsProps,
  mount: mountSounds,
};
