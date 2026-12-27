/**
 * The alert card every themed set is built on (mock-up O-01): a small line with the event's icon,
 * a big name, and an optional message of up to three lines, in a group that is as wide as its words
 * (at most 74% of the canvas; a longer name shrinks) and as tall as its lines, closing up when
 * there is no message. Shapes attached to the group (a card, bulbs, a rule, a stitched edge) follow
 * its size. The card comes in and goes out exactly as O-01's alert does (0.48 s in: fades up, drops
 * 1.6cqw and grows from 94%; 0.56 s out: fades, rises 1cqw, shrinks to 98%).
 *
 * A theme (CardLook) says how the card looks at 1080p; a placement says how big it is and where it
 * sits: an ordinary alert at the top middle, a big one in the middle of the screen (Big cheer), a
 * small one in a corner (Small cheer). Sizes scale with the placement's `k`.
 */
import { ALERT_CARD_LAYERS, type AnimationLayerInput, type Colour, type FontFaceRef, type PresetUseInput, type TextIcon } from "@showsteward/protocol";
import { CQW, kf, r2, withPresets, type LeafInput } from "./kit.js";

type Vec = [number, number];
type Frames<V> = { t: number; value: V; easing: "linear" | "ease-out" | "ease-in-out" | "bounce" | "elastic" | "hold" }[];

export interface LineLook {
  /** This line's font, when it is not the card's. */
  readonly font?: FontFaceRef;
  readonly size: number;
  readonly weight: number;
  readonly lineHeight: number;
  readonly letterSpacing?: number;
  readonly colour?: Colour;
  readonly upper?: boolean;
  readonly italic?: boolean;
  /** Leans the letters, degrees (a real skew, for a font with no italic such as Bungee). */
  readonly slant?: number;
  readonly opacity?: number;
  readonly shadow?: { colour: Colour; blur: number; offsetX?: number; offsetY?: number };
}

/** What the decorations are given: the card's starting box, the scale and the timeline. */
export interface CardContext {
  readonly k: number;
  /** The editor's starting size of the group; on the page it fits its words. */
  readonly startW: number;
  readonly startH: number;
  readonly durationMs: number;
  readonly arriveAt: number;
  readonly exitAt: number;
  /** An attached shape's starting box for an inset (negative reaches outside the group). */
  attached(inset: number): { x: number; y: number; width: number; height: number; attach: { to: "group"; inset: number } };
}

export interface CardLook {
  readonly font: FontFaceRef;
  /** Where an ordinary alert's card top sits at 1080p. */
  readonly top: number;
  readonly padX: number;
  readonly padY: number;
  /** Border width inside the padding (O-01's card border). */
  readonly border: number;
  readonly label: LineLook & { readonly iconSize: number; readonly iconGap: number; readonly iconColour?: Colour };
  readonly name: LineLook & { readonly spaceAbove?: number };
  readonly message: LineLook & { readonly gap: number; readonly lines: number };
  /** Clean: the message sits in its own group under the card, so the rule stays the name's width. */
  readonly messageApart?: boolean;
  readonly groupName: string;
  /** The group's starting width at k = 1 (O-01's "alexplays" card). */
  readonly startWidth: number;
  /** Attached shapes behind the words, front to back. */
  decorations(c: CardContext): LeafInput[];
  /** Entrances for the three lines, at the card's own pace (times from its arrival, ms). */
  readonly entrances: { readonly label: readonly PresetUseInput[]; readonly name: readonly PresetUseInput[]; readonly message: readonly PresetUseInput[] };
  /** Extra opacity keyframes for the name between arrival and exit (Neon's flicker). */
  nameFlicker?(arriveAt: number, exitAt: number): Frames<number>;
  /** A gentle up-and-down while shown (Cosy's bob): how far and how long each way. */
  readonly bob?: { readonly distance: number; readonly eachWayMs: number };
}

export interface Placement {
  readonly k: number;
  /** Where the group's anchor sits. */
  readonly x: number;
  readonly y: number;
  /** [0.5, 0]: by its top middle (O-01); [1, 0]: by its top-right corner. */
  readonly anchor: Vec;
  readonly maxWidth: number;
  readonly arriveAt?: number;
  readonly inMs?: number;
  readonly outMs?: number;
  /** Line entrances run this much faster (< 1) or slower. */
  readonly pace?: number;
  readonly align?: "centre" | "right";
}

export interface CardWords {
  readonly label: string;
  readonly title: string;
  readonly message: string;
  readonly icon: TextIcon;
  readonly labelHideWhenBlank?: boolean;
}

export interface BuiltCard {
  readonly layers: AnimationLayerInput[];
  readonly exitAt: number;
  /** About the middle of a card of two lines, for the layers behind it. */
  readonly centre: Vec;
  /** The card's top and its height without a message, at its resting place. */
  readonly top: number;
  readonly height: number;
}

/** The ordinary alert placement: the top middle, O-01's 74% limit. */
export function ordinary(look: CardLook): Placement {
  return { k: 1, x: 960, y: look.top, anchor: [0.5, 0], maxWidth: r2(1920 * 0.74) };
}

export function buildCard(look: CardLook, place: Placement, words: CardWords, durationMs: number): BuiltCard {
  const k = place.k;
  const s = (v: number) => r2(v * k);
  const D = durationMs;
  const arriveAt = place.arriveAt ?? 0;
  const inMs = place.inMs ?? 480;
  const outMs = place.outMs ?? 560;
  const exitAt = D - outMs;
  const pace = place.pace ?? 1;
  const padX = s(look.padX);
  const padY = s(look.padY);
  const border = s(look.border);
  const size = (l: LineLook) => s(l.size);
  const LABEL_H = Math.ceil(size(look.label) * look.label.lineHeight);
  const NAME_H = Math.ceil(size(look.name) * look.name.lineHeight);
  const MESSAGE_H = Math.ceil(size(look.message) * look.message.lineHeight);
  const nameAbove = s(look.name.spaceAbove ?? 0);
  const gap = s(look.message.gap);
  const hasMessage = words.message !== "";
  const inside = !look.messageApart;
  const startW = Math.round(look.startWidth * k);
  const rowTop = r2(border + padY);
  const twoLines = r2(padY * 2 + border * 2 + LABEL_H + nameAbove + NAME_H);
  const startH = Math.round(twoLines + (hasMessage && inside ? gap + MESSAGE_H : 0));
  const row = (y: number, height: number, width = startW) => ({ x: width / 2, y: r2(y + height / 2), width: width - 2 * (padX + border), height });
  const align = place.align ?? "centre";
  const shift = (uses: readonly PresetUseInput[]) =>
    uses.map((u) => ({ ...u, at: Math.round(arriveAt + u.at * pace), durationMs: Math.max(50, Math.round(u.durationMs * pace)) }));

  const font = (l: LineLook) => ({
    face: l.font ?? look.font,
    size: size(l),
    weight: l.weight,
    lineHeight: l.lineHeight,
    ...(l.letterSpacing !== undefined ? { letterSpacing: l.letterSpacing } : {}),
    ...(l.italic ? { italic: true } : {}),
    ...(l.slant ? { slant: l.slant } : {}),
  });
  const extras = (l: LineLook) => ({
    ...(l.colour !== undefined ? { colour: l.colour } : {}),
    ...(l.upper ? { case: "upper" as const } : {}),
    ...(l.opacity !== undefined ? { opacity: l.opacity } : {}),
    ...(l.shadow ? { shadow: { colour: l.shadow.colour, blur: s(l.shadow.blur), offsetX: s(l.shadow.offsetX ?? 0), offsetY: s(l.shadow.offsetY ?? 0) } } : {}),
    ...(align === "right" ? { align: "right" as const } : {}),
  });

  const label = withPresets(
    {
      type: "text",
      id: ALERT_CARD_LAYERS.main,
      name: "Small line",
      ...row(rowTop, LABEL_H),
      flow: true,
      text: words.label,
      font: font(look.label),
      ...extras(look.label),
      icon: { name: words.icon, size: s(look.label.iconSize), gap: s(look.label.iconGap), ...(look.label.iconColour ? { colour: look.label.iconColour } : {}) },
      hideWhenBlank: words.labelHideWhenBlank ?? false,
    },
    shift(look.entrances.label),
  );
  const nameFlicker = look.nameFlicker?.(arriveAt, exitAt);
  const title = withPresets(
    {
      type: "text",
      id: ALERT_CARD_LAYERS.title,
      name: "Name",
      ...row(rowTop + LABEL_H + nameAbove, NAME_H),
      flow: true,
      ...(nameAbove > 0 ? { spaceAbove: nameAbove } : {}),
      text: words.title,
      font: font(look.name),
      ...extras(look.name),
      ...(nameFlicker ? { tracks: { opacity: nameFlicker } } : {}),
    },
    shift(look.entrances.name),
  );
  // Every card has the message line, so an alert's second line (S-10) always has somewhere to go.
  const messageInput = (y: number, width: number) =>
    ({
      type: "text",
      id: ALERT_CARD_LAYERS.second,
      name: "Message",
      ...row(y, MESSAGE_H, width),
      flow: true,
      spaceAbove: gap,
      ...extras(look.message),
      opacity: look.message.opacity ?? 1,
      text: words.message,
      font: font(look.message),
      overflow: "wrap",
      maxLines: look.message.lines,
      hideWhenBlank: true,
    }) as const;
  const message = withPresets(messageInput(rowTop + LABEL_H + nameAbove + NAME_H + gap, startW), shift(look.entrances.message));

  // O-01 `ov-in`: in over 0.48 s, out over the last 0.56 s; a theme may bob while it is shown.
  const drop = s(1.6 * CQW);
  const rise = s(1 * CQW);
  const at = (dy: number): Vec => [place.x, r2(place.y + dy)];
  const position: Frames<Vec> = [kf(0, at(-drop))];
  if (arriveAt > 0) position.push(kf(arriveAt, at(-drop)));
  position.push(kf(arriveAt + inMs, at(0), "ease-in-out"));
  const bob = look.bob;
  let restAtExit = at(0);
  if (bob) {
    const d = s(bob.distance);
    let down = true;
    for (let t = arriveAt + inMs + bob.eachWayMs; t < exitAt; t += bob.eachWayMs, down = !down) position.push(kf(t, at(down ? d : 0), "ease-in-out"));
    const last = position[position.length - 1]!;
    // Where the bob has got to when the card starts to go.
    const into = (exitAt - last.t) / bob.eachWayMs;
    const from = last.value[1] - place.y;
    const to = down ? d : 0;
    const p = into < 0.5 ? 2 * into * into : 1 - Math.pow(-2 * into + 2, 2) / 2;
    restAtExit = at(r2(from + (to - from) * p));
  }
  position.push(kf(exitAt, restAtExit), kf(D, [restAtExit[0], r2(restAtExit[1] - rise)], "ease-in-out"));
  const fade: Frames<number> = [kf(0, 0)];
  if (arriveAt > 0) fade.push(kf(arriveAt, 0));
  fade.push(kf(arriveAt + inMs, 1, "ease-in-out"), kf(exitAt, 1), kf(D, 0, "ease-in-out"));
  const grow: Frames<Vec> = [kf(0, [0.94, 0.94])];
  if (arriveAt > 0) grow.push(kf(arriveAt, [0.94, 0.94]));
  grow.push(kf(arriveAt + inMs, [1, 1], "ease-in-out"), kf(exitAt, [1, 1]), kf(D, [0.98, 0.98], "ease-in-out"));
  const tracks = { opacity: fade, position, scale: grow };

  const context = (w: number, h: number): CardContext => ({
    k,
    startW: w,
    startH: h,
    durationMs: D,
    arriveAt,
    exitAt,
    attached: (inset: number) => ({ x: w / 2, y: r2(h / 2), width: r2(w - 2 * inset), height: r2(h - 2 * inset), attach: { to: "group" as const, inset } }),
  });
  const fit = (maxWidth: number) => ({
    padding: { top: rowTop, bottom: rowTop, left: r2(padX + border), right: r2(padX + border) },
    maxWidth,
  });

  const card: AnimationLayerInput = {
    type: "group",
    id: "card",
    name: look.groupName,
    x: place.x,
    y: place.y,
    anchor: place.anchor,
    width: startW,
    height: startH,
    fit: fit(place.maxWidth),
    tracks,
    children: [label, title, ...(inside ? [message] : []), ...look.decorations(context(startW, startH))],
  };
  const layers: AnimationLayerInput[] = [card];
  if (!inside) {
    // Its own group under the card, as wide as its words, the same distance below as in O-01.
    const apartW = startW;
    const apartH = Math.round(MESSAGE_H + gap);
    // From the card's anchor to the end of its words (its padding below is not part of the card's look here).
    const below = r2(twoLines - padY - place.anchor[1] * twoLines);
    const moved = (frames: Frames<Vec>): Frames<Vec> => frames.map((f) => ({ ...f, value: [f.value[0], r2(f.value[1] + below)] as Vec }));
    const apart = withPresets(messageInput(0, apartW), shift(look.entrances.message));
    layers.push({
      type: "group",
      id: "message-card",
      name: "Message",
      x: place.x,
      y: r2(place.y + below),
      anchor: [place.anchor[0], 0],
      width: apartW,
      height: apartH,
      fit: { padding: { top: 0, bottom: 0, left: r2(padX + border), right: r2(padX + border) }, maxWidth: place.maxWidth },
      tracks: { opacity: fade, position: moved(position), scale: grow },
      children: [apart],
    });
  }
  return {
    layers,
    exitAt,
    centre: [place.anchor[0] === 0.5 ? place.x : r2(place.x - (place.anchor[0] - 0.5) * startW), r2(place.y - place.anchor[1] * twoLines + twoLines / 2)],
    top: r2(place.y - place.anchor[1] * twoLines),
    height: twoLines,
  };
}

/** O-01's bulbs: `bulbs 1s steps(1)`, full for half a second, then 55%. */
export function bulbBlink(durationMs: number) {
  const frames = [kf(0, 1)];
  for (let t = 500, on = false; t <= durationMs; t += 500, on = !on) frames.push(kf(t, on ? 1 : 0.55, "hold"));
  return frames;
}
