/**
 * The Sounds widget (O-31, S-O29; decision record 66): where a sound's video shows on stream while it plays.
 * A layout has at most one. With none in the layout on air, a sound with a video plays only its sound.
 *
 * Its own settings (S-O29), in its props; every one is optional there, and a missing one is its default:
 * - `fit`: "Fit the video": "inside" shows all of it with the space left see-through, "fill" fills the box and
 *   crops the edges. Neither stretches it.
 * - `frame`: "Frame from your theme": the video sits on the theme's card; off, on the game with no card.
 * - `caption`: "Name under it": the sound's name and who played it.
 *
 * The Core reads where each layout's widget is (`soundsWidgetOf`, `widgetPlaceWords`) for Sounds' own pages
 * (S-57 "Where the video shows", S-58 "Videos"), which say "bottom right".
 */
import { z } from "zod";
import type { PlayerWidget } from "./overlay-player.js";

export const SOUNDS_WIDGET = "sounds";

/** S-O29 "Fit the video". */
export const SOUNDS_WIDGET_FITS = ["inside", "fill"] as const;
export type SoundsWidgetFit = (typeof SOUNDS_WIDGET_FITS)[number];

export const soundsWidgetSettingsSchema = z.strictObject({
  fit: z.enum(SOUNDS_WIDGET_FITS),
  frame: z.boolean(),
  caption: z.boolean(),
});
export type SoundsWidgetSettings = z.output<typeof soundsWidgetSettingsSchema>;

/** As drawn in S-O29: inside the box, on the theme's frame, with the name under it. */
export const SOUNDS_WIDGET_DEFAULTS: SoundsWidgetSettings = { fit: "inside", frame: true, caption: true };

/** The settings a widget's props hold, with the defaults for any it leaves out; null when one is not a setting it could hold. */
export function soundsWidgetSettings(props: Readonly<Record<string, unknown>>): SoundsWidgetSettings | null {
  const picked = Object.fromEntries(Object.keys(SOUNDS_WIDGET_DEFAULTS).map((k) => [k, props[k] ?? SOUNDS_WIDGET_DEFAULTS[k as keyof SoundsWidgetSettings]]));
  const parsed = soundsWidgetSettingsSchema.safeParse(picked);
  return parsed.success ? parsed.data : null;
}

/** A layout's Sounds widget (there is at most one), or null when it has none. A hidden one still counts: it is the streamer's to show. */
export function soundsWidgetOf<W extends Pick<PlayerWidget, "type">>(widgets: readonly W[]): W | null {
  return widgets.find((w) => w.type === SOUNDS_WIDGET) ?? null;
}

/**
 * Where a widget sits on the canvas, in words, by the third its middle is in: "bottom right", "top left",
 * "at the top", "on the left", "in the middle". For "In Gameplay, bottom right." (S-O29) and Sounds' pages.
 */
export function widgetPlaceWords(
  widget: Pick<PlayerWidget, "x" | "y" | "width" | "height">,
  canvas: { readonly width: number; readonly height: number },
): string {
  const third = (middle: number, size: number): 0 | 1 | 2 => (middle < size / 3 ? 0 : middle > (size * 2) / 3 ? 2 : 1);
  const across = third(widget.x + widget.width / 2, canvas.width);
  const down = third(widget.y + widget.height / 2, canvas.height);
  const WORDS = [
    ["top left", "at the top", "top right"],
    ["on the left", "in the middle", "on the right"],
    ["bottom left", "at the bottom", "bottom right"],
  ] as const;
  return WORDS[down][across];
}
