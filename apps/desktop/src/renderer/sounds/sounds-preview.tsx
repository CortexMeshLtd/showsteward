/**
 * The small alert and a sound's video as S-57's preview and S-58's "On stream" draw them, on the design system's
 * 16:9 stage. Drawn in ShowSteward's own look, at the corner chosen in Settings; the overlay's own drawings are
 * O-30 and O-31. While the theme in use has HTML of its own for the small alert (decision 72), that is drawn in its place
 * by the overlay's own page, and "How it looks" (S-O77) opens it in the theme on stream.
 */
import type { ReactElement, ReactNode } from "react";
import { NEW_LOOK_WIDGETS, type SoundAlertPlace } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { useTopic } from "../bridge.js";
import { HowItLooks, HtmlOff } from "../overlays/how-it-looks.js";
import { LookStage } from "../overlays/look-preview.js";
import { htmlDrawn, htmlOf, widgetHtmlWords, type WidgetHtml } from "../overlays/widget-html.js";
import { alertParts } from "./sounds-format.js";

const PLACE_CLASS: Readonly<Record<SoundAlertPlace, string>> = {
  "top-left": "tl",
  top: "t",
  "top-right": "tr",
  "bottom-left": "bl",
  "bottom-right": "br",
};

/** The HTML the theme in use has for the small alert; null until it is known. */
export function useSoundAlertHtml(): WidgetHtml | null {
  const looks = useTopic("widgetLooks.state");
  return looks && htmlOf({ id: "", type: "sound-alert" }, looks);
}

/** Who the made-up plays of its own HTML are by: the first, or the second (protocol's look-made-up/sound-alert.ts). */
const PLAYED_BY = { tin_can_tom: undefined, mossy_owl: [{ n: 1, id: "more" as const }] } as const;

/** The small alert at its corner as the theme in use has it. */
export function SmallAlertNow({
  html,
  place,
  text,
  user,
  sound,
}: {
  html: WidgetHtml | null;
  place: SoundAlertPlace;
  text: string;
  user: keyof typeof PLAYED_BY;
  /** With its #. */
  sound: string;
}): ReactElement {
  const drawn = htmlDrawn(html);
  if (drawn === "built-in") return <SmallAlert {...{ place, text, user, sound }} />;
  const steps = PLAYED_BY[user];
  return (
    <LookStage
      widget={SOUND_ALERT}
      look={drawn}
      label="The small alert, with your theme's HTML"
      test={{ sound: { name: sound, text }, ...(steps ? { steps: [...steps] } : {}) }}
      fit={1}
      className={`sn-look ${PLACE_CLASS[place]}`}
    />
  );
}
const SOUND_ALERT = { type: "sound-alert", ...NEW_LOOK_WIDGETS["sound-alert"] };

/** How the small alert looks, and the way to change it: one for every sound, in the theme. */
export function SoundAlertLook({ html, disabled }: { html: WidgetHtml | null; disabled: boolean }): ReactElement | null {
  if (!html) return null;
  return (
    <div className="sn-how">
      <HtmlOff look={html.look} />
      <HowItLooks theme={html.theme} at={html.place} text={widgetHtmlWords(html, "sound-alert")} disabled={disabled} />
    </div>
  );
}

/** The small alert, "mossy_owl played #bonk", at its corner. */
export function SmallAlert({
  place,
  text,
  user,
  sound,
  count = 12,
}: {
  place: SoundAlertPlace;
  text: string;
  user: string;
  sound: string;
  count?: number;
}): ReactElement {
  return (
    <div className={`sn-sal ${PLACE_CLASS[place]}`}>
      <Icon name="volume" />
      <span>
        {alertParts(text, { user, sound, count }).map((p, i) =>
          p.kind === "user" ? (
            <b key={i}>{p.text}</b>
          ) : p.kind === "sound" ? (
            <span key={i} className="s">
              {p.text}
            </span>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </span>
    </div>
  );
}

/** A sound's video in the layout's Sounds widget: the picture, then its name and who played it. */
export function VideoBox({ children, name, by, empty }: { children?: ReactNode; name?: string; by?: string; empty?: string }): ReactElement {
  return (
    <div className={empty ? "sn-vid empty" : "sn-vid"}>
      <div className="v">{empty ?? children}</div>
      {!empty && (
        <div className="cap">
          <span>{name}</span>
          {by}
        </div>
      )}
    </div>
  );
}
