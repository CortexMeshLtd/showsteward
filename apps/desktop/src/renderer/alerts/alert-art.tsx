/**
 * The small picture of an animation: in the Alerts list, a theme's alerts, an alert's variations, commands, channel rewards
 * and setup. A theme's own is that alert as viewers would see it; one of Base, or of the streamer's own, is a still of it
 * (animations/animation-picture.tsx). Until there is one to draw, it is an icon on a coloured square (ArtThumb).
 */
import { useRef, type ReactElement } from "react";
import { ALERT_SETS, alertThemeOf, type AnyAlertKey, type PlayerTheme } from "@showsteward/protocol";
import { ArtThumb, type ArtThumbProps } from "@showsteward/ui";
import { ALERT_WIDGET } from "../alert-looks/alert-stage.js";
import { STILL } from "../alert-looks/alert-view.js";
import { AnimationPicture } from "../animations/animation-picture.js";
import { useAnimations } from "../animations/animations-data.js";
import { useSeen } from "../animations/library-stage.js";
import { LookStage, type PreviewedLook } from "../overlays/look-preview.js";
import { AlertPicture } from "../overlays/overlay-preview.js";
import { useThemeInUse } from "../overlays/theme-in-use.js";
import { TYPE_TONES } from "./alerts-format.js";

/** From this wide, px, it is a whole stream with the alert at its size and in its place. Narrower, it is the card alone. */
const WHOLE_FROM = 200;

export interface AlertArtProps extends Omit<ArtThumbProps, "tone"> {
  animation: { id: string; set: string | null; forAlert: AnyAlertKey | null } | null | undefined;
  /** The alert it is a picture for: the colour of the square, and what HTML of the streamer's own is tried as. */
  alert: AnyAlertKey;
  /** HTML of the streamer's own that this alert has. */
  look?: PreviewedLook;
  /** The theme it is in. Left out: the one on stream. */
  theme?: PlayerTheme | undefined;
}

export function AlertArt({ animation, ...art }: AlertArtProps): ReactElement {
  if (animation) return <DrawnArt animation={animation} {...art} />;
  const { alert, look: _look, theme: _theme, ...thumb } = art;
  return <ArtThumb {...thumb} tone={TYPE_TONES[alert]} />;
}

/** Apart, so it looks for its place on the page only once it has one: the animation is often known after the row is there. */
function DrawnArt({
  animation,
  alert,
  look = "built-in",
  theme: given,
  width = 72,
  faded,
  className,
}: AlertArtProps & { animation: NonNullable<AlertArtProps["animation"]> }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  const inUse = useThemeInUse();
  const theme = given ?? inUse;
  const set = ALERT_SETS.find((s) => s.id === animation.set);
  const close = width !== "wide" && width < WHOLE_FROM;
  const whole = !close || (!set && typeof look !== "object");
  return (
    <div
      ref={box}
      className={["thumb an alert-art", whole && "is-whole", width === "wide" && "wide", faded && "faded", className].filter(Boolean).join(" ")}
      style={typeof width === "number" ? { width } : undefined}
      aria-hidden="true"
    >
      {!seen ? null : typeof look === "object" ? (
        <LookStage
          widget={ALERT_WIDGET}
          look={look}
          alert={{ ...STILL, kind: alert, animation: animation.id }}
          theme={theme ?? undefined}
          label=""
          small
          view={close ? "close" : "whole"}
          className="wl-fill"
        />
      ) : set ? (
        theme && <AlertPicture look={{ theme: alertThemeOf(theme, set.id) }} animation={animation.id} close={close} />
      ) : (
        <OtherPicture id={animation.id} theme={theme} />
      )}
    </div>
  );
}

/** One that is no theme's own. */
function OtherPicture({ id, theme }: { id: string; theme: PlayerTheme | null }): ReactElement | null {
  const entry = useAnimations().entries?.find((e) => e.id === id);
  return entry ? <AnimationPicture entry={entry} theme={theme} small /> : null;
}
