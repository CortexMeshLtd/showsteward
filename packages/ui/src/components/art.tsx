/**
 * Pictures that stand for media: the art thumbnail (mock-ups `.thumb.an`, a coloured tile with an
 * icon, for an animation, a set or a pack) and the preview stage (`.stage`, the 16:9 box a preview
 * plays in, over a game picture or a see-through checkerboard).
 */
import type { CSSProperties, ReactElement, ReactNode, Ref } from "react";
import { Icon, type IconName, type IconSize } from "../icons/icons.js";

/**
 * The mock-ups' art colours: a (plum), b (teal), c (amber), d (green), e (indigo), f (rose), cosy (peach), checker
 * (see-through) and clean (see-through, over the preview's game backdrop, so it never reads as a missing picture;
 * decision 62, UX-127).
 */
export const ART_TONES = ["a", "b", "c", "d", "e", "f", "cosy", "checker", "clean"] as const;
export type ArtTone = (typeof ART_TONES)[number];

export interface ArtThumbProps {
  icon: IconName;
  tone?: ArtTone;
  /** Width in px (default 72, as in the lists); "wide" fills its box (picker cards). */
  width?: number | "wide";
  iconSize?: IconSize;
  /** Faded, for something that stands in for another (S-11's "Anything else"). */
  faded?: boolean;
  className?: string;
}

/** A 16:9 art tile. Decorative: the name beside it says what it is. */
export function ArtThumb({ icon, tone = "a", width = 72, iconSize, faded, className }: ArtThumbProps): ReactElement {
  const classes = ["thumb", "an", tone === "a" ? "" : tone, width === "wide" ? "wide" : "", faded ? "faded" : "", className ?? ""].filter(Boolean).join(" ");
  const style: CSSProperties | undefined = typeof width === "number" && width !== 72 ? { width: `${width}px` } : undefined;
  return (
    <div className={classes} style={style} aria-hidden="true">
      <Icon name={icon} size={iconSize} />
    </div>
  );
}

export interface StageProps {
  /** "game": a game picture behind (default); "plain": see-through, a checkerboard. */
  backdrop?: "game" | "plain";
  className?: string;
  /** Names the stage for screen readers when what plays in it says something. */
  label?: string;
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/** The 16:9 preview stage. */
export function Stage({ backdrop = "game", className, label, children, ref }: StageProps): ReactElement {
  return (
    <div
      ref={ref}
      className={["stage", backdrop === "game" ? "game" : "checker", className ?? ""].filter(Boolean).join(" ")}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      {children}
    </div>
  );
}
