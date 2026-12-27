/**
 * Starting points for a new animation (mock-up S-A02 "Start from"), as plain data the windows read.
 * Each template's document is built by packages/player (animation-packs/templates.ts) from shapes,
 * text and ShowSteward's own particle presets only, plus the streamer's own picture or video where a
 * template needs one; its unit test checks every document against what is said here.
 *
 * `gets` is S-A02's "You get" list; `{user}` in its text is a variable. A line marked `later` is
 * something the template will bring once ShowSteward can do it, and is shown dimmed (none now).
 * Text pop's "Soft chime" is the built-in sound of that name, found in the media library by the
 * window (`assets.list`); the Lower third is `untilHidden`: it stays until it is hidden.
 */

export const ANIMATION_TEMPLATE_KEYS = ["text-pop", "image-drop-in", "video-with-sound", "full-screen-celebration", "lower-third", "blank"] as const;
export type AnimationTemplateKey = (typeof ANIMATION_TEMPLATE_KEYS)[number];

/** The pictures S-A02's "You get" lines start with (icon names in the design system). */
export type AnimationTemplateIcon = "type" | "wand" | "volume" | "clock" | "image" | "video" | "sparkle" | "layers";

export interface AnimationTemplateLine {
  readonly icon: AnimationTemplateIcon;
  readonly text: string;
  /** What it waits for, when it comes in a later version ("ShowSteward's own sounds"). */
  readonly later?: string;
}

export interface AnimationTemplate {
  readonly key: AnimationTemplateKey;
  /** The card's title: "Text pop". */
  readonly name: string;
  /** The card's line under it. */
  readonly description: string;
  /** The name a new animation starts with: "My text pop". */
  readonly defaultName: string;
  /** A file of the streamer's own the template is built round, chosen before it is made. */
  readonly needs: "image" | "video" | null;
  /** Its length; null: as long as the chosen video (at least 1 s, at most 60 s). */
  readonly durationMs: number | null;
  readonly gets: readonly AnimationTemplateLine[];
  /** "blank" opens in the editor's timeline view; the others in its simple view. */
  readonly opensIn: "simple" | "timeline";
}

/** The stage sizes S-A02 offers. */
export const TEMPLATE_STAGES = [
  { width: 1920, height: 1080 },
  { width: 1080, height: 1920 },
] as const;

/** S-A02's six cards, in its order. */
export const ANIMATION_TEMPLATES: readonly AnimationTemplate[] = [
  {
    key: "text-pop",
    name: "Text pop",
    description: "A name that pops in, holds, and fades. Good for follows and commands.",
    defaultName: "My text pop",
    needs: null,
    durationMs: 4000,
    gets: [
      { icon: "type", text: "A text layer showing {user}" },
      { icon: "wand", text: "Pop entrance, fade exit" },
      { icon: "volume", text: '"Soft chime" sound' },
      { icon: "clock", text: "4 seconds long" },
    ],
    opensIn: "simple",
  },
  {
    key: "image-drop-in",
    name: "Image drop-in",
    description: "Your picture drops in with a line of text under it.",
    defaultName: "My image drop-in",
    needs: "image",
    durationMs: 5000,
    gets: [
      { icon: "image", text: "Your picture, dropping in from the top" },
      { icon: "type", text: "A line of text under it showing {user}" },
      { icon: "wand", text: "Bounce entrance, fade exit" },
      { icon: "clock", text: "5 seconds long" },
    ],
    opensIn: "simple",
  },
  {
    key: "video-with-sound",
    name: "Video with sound",
    description: "One video, with its sound on a separate row so you can set the volume.",
    defaultName: "My video with sound",
    needs: "video",
    durationMs: null,
    gets: [
      { icon: "video", text: "Your video in the middle of the stage" },
      { icon: "volume", text: "Its sound on a separate row, with its own volume" },
      { icon: "wand", text: "Fades in and out" },
      { icon: "clock", text: "As long as the video, up to 60 seconds" },
    ],
    opensIn: "simple",
  },
  {
    key: "full-screen-celebration",
    name: "Full-screen celebration",
    description: "Confetti across the whole screen with a big name in the middle.",
    defaultName: "My celebration",
    needs: null,
    durationMs: 5000,
    gets: [
      { icon: "sparkle", text: "Confetti across the whole stage" },
      { icon: "type", text: "A big name in the middle showing {user}" },
      { icon: "wand", text: "Pop entrance, fade exit" },
      { icon: "clock", text: "5 seconds long" },
    ],
    opensIn: "simple",
  },
  {
    key: "lower-third",
    name: "Lower third",
    description: "A name bar that slides in at the bottom left and stays until you hide it.",
    defaultName: "My lower third",
    needs: null,
    durationMs: 6000,
    gets: [
      { icon: "type", text: "A name bar showing {user} and a second line" },
      { icon: "wand", text: "Slides in from the left, fades out" },
      { icon: "clock", text: "6 seconds long" },
      { icon: "layers", text: "Stays on screen until you hide it" },
    ],
    opensIn: "simple",
  },
  {
    key: "blank",
    name: "Blank",
    description: "An empty 1920 × 1080 stage. Opens straight in the timeline view.",
    defaultName: "My animation",
    needs: null,
    durationMs: 5000,
    gets: [
      { icon: "layers", text: "An empty stage with no layers" },
      { icon: "clock", text: "5 seconds long" },
    ],
    opensIn: "timeline",
  },
];

export function animationTemplate(key: string): AnimationTemplate | undefined {
  return ANIMATION_TEMPLATES.find((t) => t.key === key);
}
