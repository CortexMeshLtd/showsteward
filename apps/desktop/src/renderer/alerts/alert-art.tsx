/**
 * The small picture of an alert's animation: in the Alerts list, an alert's page and its variations, the animation picker,
 * commands, channel rewards and setup's alert sets. One of a theme's set is that alert as viewers would see it, in the theme
 * on stream; any other is an icon on a coloured square (ArtThumb).
 */
import { useRef, type ReactElement } from "react";
import { ALERT_SETS, alertThemeOf, type AnyAlertKey } from "@showsteward/protocol";
import { ArtThumb, type ArtThumbProps } from "@showsteward/ui";
import { ALERT_WIDGET } from "../alert-looks/alert-stage.js";
import { STILL } from "../alert-looks/alert-view.js";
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
  /** HTML of the streamer's own that this alert has in the theme on stream. */
  look?: PreviewedLook;
}

export function AlertArt({ animation, alert, look = "built-in", ...thumb }: AlertArtProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box);
  const theme = useThemeInUse();
  const set = ALERT_SETS.find((s) => s.id === animation?.set);
  if (!animation || (!set && typeof look !== "object")) return <ArtThumb {...thumb} tone={TYPE_TONES[animation?.forAlert ?? alert]} />;
  const { width = 72, faded, className } = thumb;
  const close = width !== "wide" && width < WHOLE_FROM;
  return (
    <div
      ref={box}
      className={["thumb an alert-art", !close && "is-whole", width === "wide" && "wide", faded && "faded", className].filter(Boolean).join(" ")}
      style={typeof width === "number" ? { width } : undefined}
      aria-hidden="true"
    >
      {seen && typeof look === "object" ? (
        <LookStage widget={ALERT_WIDGET} look={look} alert={{ ...STILL, kind: alert }} label="" small view={close ? "close" : "whole"} className="wl-fill" />
      ) : (
        seen && set && theme && <AlertPicture look={{ theme: alertThemeOf(theme, set.id) }} animation={animation.id} close={close} />
      )}
    </div>
  );
}
