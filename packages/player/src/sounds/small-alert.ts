/**
 * The small alert for a sound (O-30): "tin_can_tom played #airhorn", a line in the corner of the Alerts element
 * the sounds' settings choose, in the overlay's look (the name tag's card, O-05). Not a full alert card, so a busy
 * chat with sounds doesn't cover the game.
 *
 * The Core sends the words filled in (`alert.text`, viewer's names and swear words already covered) with the
 * viewer's name (`alert.user`) and the sound's name with its # (`name`). Where those two are in the words they are
 * drawn as on the mock-up: the name in bold, the sound in the accent colour. A long name ends in "…" before the
 * sound's name is cut (player.css). Everything goes in as text.
 *
 * A theme can have HTML of its own for it (decision 72, alert-spot.ts), which is told the same: `soundAlertNow`.
 */
import { SOUND_ALERT_PLACES, type SoundsPlayPayload } from "@showsteward/protocol";
import { ICON_STROKE, ICON_VIEWBOX } from "../animation/icons.js";
import { lookItem, type LookNow } from "../looks/look-now.js";
import { applyLook, type OverlayLook } from "../widgets/look.js";

/** The mock-ups' "volume" icon (docs/v2/mockups/assets/ds.js), as packages/ui draws it. */
export const VOLUME_ICON = "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12";

/** One piece of the line: plain words, the viewer's name or the sound's name. */
export interface SoundAlertPiece {
  readonly kind: "text" | "user" | "sound";
  readonly text: string;
}

/**
 * The line in pieces: the first place the viewer's name is, and the first place the sound's name is that does
 * not overlap it, marked; the rest plain. Words with neither are one plain piece. Empty words read
 * "{user} played {sound}", as S-58 starts.
 */
export function soundAlertPieces(text: string, user: string, sound: string): SoundAlertPiece[] {
  if (text.trim() === "") return soundAlertPieces(`${user} played ${sound}`, user, sound);
  const marks: { kind: "user" | "sound"; at: number; length: number }[] = [];
  const userAt = user === "" ? -1 : text.indexOf(user);
  if (userAt >= 0) marks.push({ kind: "user", at: userAt, length: user.length });
  let soundAt = sound === "" ? -1 : text.indexOf(sound);
  // Not inside the name: a sound called #tom in "tin_can_tom played #tom" is the second one.
  while (soundAt >= 0 && userAt >= 0 && soundAt < userAt + user.length && soundAt + sound.length > userAt) soundAt = text.indexOf(sound, soundAt + 1);
  if (soundAt >= 0) marks.push({ kind: "sound", at: soundAt, length: sound.length });
  marks.sort((a, b) => a.at - b.at);
  const pieces: SoundAlertPiece[] = [];
  let from = 0;
  for (const mark of marks) {
    if (mark.at > from) pieces.push({ kind: "text", text: text.slice(from, mark.at) });
    pieces.push({ kind: mark.kind, text: text.slice(mark.at, mark.at + mark.length) });
    from = mark.at + mark.length;
  }
  if (from < text.length) pieces.push({ kind: "text", text: text.slice(from) });
  return pieces;
}

const PIECE_TAGS: Readonly<Record<SoundAlertPiece["kind"], { tag: string; className: string }>> = {
  text: { tag: "span", className: "ss-sound-alert__text" },
  user: { tag: "b", className: "ss-sound-alert__user" },
  sound: { tag: "em", className: "ss-sound-alert__sound" },
};

/** What the small alert shows: a play's, or the Studio previews' made-up one (`soundSample` on an alerts stage). */
export interface SoundAlertShown {
  readonly id: string;
  /** The sound's name with its #. */
  readonly name: string;
  readonly test: boolean;
  readonly alert: Pick<NonNullable<SoundsPlayPayload["alert"]>, "user" | "text" | "place">;
}

/** The previews' made-up small alert (S-O29): an alerts stage's `soundSample` prop. The Core never sends it. */
export function parseSoundAlertSample(raw: unknown): SoundAlertShown | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, user, text, name, place } = raw as Record<string, unknown>;
  if (typeof user !== "string" || typeof text !== "string" || typeof name !== "string" || typeof place !== "string") return null;
  if (!(SOUND_ALERT_PLACES as readonly string[]).includes(place) || user.length > 100 || text.length > 300 || name.length > 26) return null;
  return {
    id: typeof id === "string" ? id.slice(0, 64) : "sample",
    name,
    test: false,
    alert: { user, text, place: place as SoundAlertShown["alert"]["place"] },
  };
}

/** What HTML of its own is told of it: the same words, and the line in the pieces the built-in one draws. */
export function soundAlertNow({ name, test, alert: { user, text, place } }: SoundAlertShown): LookNow {
  const pieces = soundAlertPieces(text, user, name);
  return {
    texts: { name: user, sound: name, line: pieces.map((p) => p.text).join("") },
    vars: {},
    classes: [...(place.startsWith("bottom") ? ["at-bottom"] : []), ...(test ? ["test"] : [])],
    lists: { piece: pieces.map(({ kind, text: words }, i) => lookItem(String(i), { words }, kind === "text" ? [] : [kind === "user" ? "name" : "sound"])) },
    newness: null,
    size: null,
    align: place.endsWith("left") ? "left" : place.endsWith("right") ? "right" : "center",
    part: "alerts",
  };
}

/** The small alert's element. Its place is `data-place`; player.css puts it there. */
export function buildSoundAlert(doc: Document, play: SoundAlertShown, look: OverlayLook): HTMLElement {
  const root = doc.createElement("div");
  root.className = "ss-anim-tag ss-sound-alert";
  root.dataset.place = play.alert.place;
  root.dataset.play = play.id;
  if (play.test) root.dataset.test = "true";
  applyLook(root, look);
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "ss-anim-tag__icon ss-sound-alert__icon");
  svg.setAttribute("viewBox", ICON_VIEWBOX);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("stroke-width", String(ICON_STROKE));
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", VOLUME_ICON);
  svg.append(path);
  const words = doc.createElement("span");
  words.className = "ss-sound-alert__words";
  for (const piece of soundAlertPieces(play.alert.text, play.alert.user, play.name)) {
    const { tag, className } = PIECE_TAGS[piece.kind];
    const element = doc.createElement(tag);
    element.className = className;
    element.textContent = piece.text;
    words.append(element);
  }
  root.append(svg, words);
  return root;
}
