/**
 * The Sounds widget (O-31, S-O29; decision record 66): a sound's video, in the widget's box, while that sound
 * has its turn. Otherwise it is empty and see-through. A sound with no video leaves it empty.
 *
 * The page's sound player (sounds/sounds-player.ts) owns the video: it plays it, and its sound is the sound's,
 * through the Alert sounds volume. This widget only shows it (board.ts), with:
 *   - "Fit the video" (`fit`): inside the box, the space left see-through ("inside"), or filling it, cropped
 *     ("fill"). Never stretched. A tall phone video gets bars only where the look's card has a background.
 *   - "Frame from your theme" (`frame`): the look's card round it; off, the video sits on the game.
 *   - "Name under it" (`caption`): the sound's name and who played it.
 *   - a small bar along the bottom of the video, for how far through it is (CSS, from when it starts playing).
 * Changes apply at once, also to a video on show. Its look is the theme's Widgets part (`look`, and the stage's
 * own theme).
 *
 * `sample` is for the Studio's previews only (S-O29): a made-up video's still, "BONK!", with its name and who
 * played it, shown while no real sound plays. The Core never sends it.
 */
import { soundsWidgetSettings, type Result, type SoundsPlayPayload, type SoundsWidgetSettings } from "@showsteward/protocol";
import type { SoundOnScreen } from "../sounds/board.js";
import { applyLook, parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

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

function child(doc: Document, tag: string, className: string, text?: string): HTMLElement {
  const e = doc.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The card: the picture box, its bar, and the line under it. `picture` goes in the box. */
function buildCard(doc: Document, name: string, by: string, picture: HTMLElement): { card: HTMLElement; bar: HTMLElement } {
  const card = child(doc, "div", "ss-card ss-sounds__card");
  const box = child(doc, "div", "ss-sounds__picture");
  const bar = child(doc, "div", "ss-sounds__bar");
  box.append(picture, bar);
  const cap = child(doc, "div", "ss-sounds__cap");
  cap.append(child(doc, "em", "ss-sounds__name", name), child(doc, "span", "ss-sounds__by", by));
  card.append(box, cap);
  return { card, bar };
}

function mountSounds(ctx: WidgetContext, initial: SoundsProps) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-sounds", "ss-card-widget");
  let props = initial;
  /** The real video on show, or null. */
  let showing: { play: SoundsPlayPayload; card: HTMLElement } | null = null;
  /** The preview's still, while no real video shows. */
  let still: HTMLElement | null = null;

  const drawStill = (): void => {
    still?.remove();
    still = null;
    if (!props.sample || showing) return;
    const picture = child(doc, "div", "ss-sounds__sample", SOUNDS_SAMPLE_WORDS);
    const { card, bar } = buildCard(doc, props.sample.name, props.sample.by, picture);
    card.dataset.sample = "true";
    bar.style.setProperty("width", "45%");
    root.append(card);
    still = card;
  };

  const apply = (): void => {
    applyLook(root, props.look);
    root.dataset.fit = props.fit;
    root.dataset.frame = props.frame ? "on" : "off";
    root.dataset.caption = props.caption ? "on" : "off";
  };
  apply();
  drawStill();

  ctx.sounds.addScreen({
    show(video, play): SoundOnScreen {
      showing?.card.remove();
      video.classList.add("ss-sounds__video");
      // The player owns its sound: this element is only shown.
      video.setAttribute("aria-hidden", "true");
      const { card, bar } = buildCard(doc, play.name, play.by, video);
      card.dataset.play = play.id;
      if (play.test) card.dataset.test = "true";
      const startAt = play.startAtMs ?? 0;
      bar.style.setProperty("width", `${Math.min(100, (startAt / play.durationMs) * 100)}%`);
      const mine = { play, card };
      showing = mine;
      still?.remove();
      still = null;
      root.append(card);
      return {
        playing(atMs) {
          if (showing !== mine) return;
          // From where it is to the end, in the time left (player.css, ss-sounds-bar).
          bar.style.setProperty("animation-duration", `${play.durationMs}ms`);
          bar.style.setProperty("animation-delay", `-${Math.max(0, atMs)}ms`);
          bar.classList.add("is-playing");
        },
        remove() {
          card.remove();
          if (showing !== mine) return;
          showing = null;
          drawStill();
        },
      };
    },
  });

  return {
    update(next: SoundsProps) {
      props = next;
      apply();
      if (!showing) drawStill();
    },
    unmount() {
      showing?.card.remove();
      showing = null;
      still?.remove();
      still = null;
    },
  };
}

/** The "sounds" widget type. */
export const sounds: WidgetDefinition<SoundsProps> = {
  type: "sounds",
  props: parseSoundsProps,
  mount: mountSounds,
};
