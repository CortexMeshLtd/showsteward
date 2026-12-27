/**
 * Fits a chat highlight to its box (O-11; owner, 2026-12-24). A message the card has no room for is drawn smaller, down to
 * SMALLEST_PX, and one that is too long even so ends in "…", after a whole line. One that fits is left exactly as it is.
 *
 * It is worked out once, here, for the built-in card and for a look of the streamer's own, which runs no scripts: a look is
 * told the sizes as `.tight` and its numbers (highlightNow). So the look people start from (core
 * widget-looks/built-in-looks/chat-highlight.ts) has the same tight card as page/player.css: the same room round the words,
 * and the same heights of its lines. Change one and the other, and ROOM.
 */

/** The smallest a message or a name is ever drawn, in canvas pixels, unless the streamer's own size is smaller. */
export const SMALLEST_PX = 16;

/** The tight card (page/player.css `.is-tight`), as the theme with the least room has it. */
const ROOM = {
  /** Its padding and border, both sides together. */
  across: 56,
  down: 38,
  /** Between the name and the message. */
  gap: 4,
  /** The height of a line, in its own text size. */
  name: 1.4,
  message: 1.25,
} as const;
/** A name takes no more than this of the width: a look's badges are not spaced quite as the card's are. */
const NAME_SHARE = 0.96;

export interface HighlightFit {
  /** The text sizes of the message and of the name, in canvas pixels. */
  readonly message: number;
  readonly name: number;
  /** How many lines of the message there is room for. */
  readonly lines: number;
}
export interface FittedCard {
  /** How the built-in card is drawn; null: as ever. */
  readonly card: HighlightFit | null;
  /** The same for a look, whose card is a little roomier round the words, so it can need it a little sooner. */
  readonly look: HighlightFit | null;
}
const AS_EVER: FittedCard = { card: null, look: null };

/** The first of `sizes`, which go down, that fits; the last when none does. */
function largest(sizes: readonly number[], fits: (size: number) => boolean): number {
  let from = 0;
  let to = sizes.length - 1;
  while (from < to) {
    const half = (from + to) >> 1;
    if (fits(sizes[half]!)) to = half;
    else from = half + 1;
  }
  return sizes[from]!;
}
/** From the usual size down to the smallest, by whole pixels. */
const sizesFrom = (usual: number): number[] => {
  const least = Math.min(SMALLEST_PX, usual);
  const sizes = [usual];
  for (let px = Math.ceil(usual) - 1; px > least; px--) sizes.push(px);
  if (usual > least) sizes.push(least);
  return sizes;
};

const px = (n: number): string => `${n}px`;

function wear(card: HTMLElement, fit: HighlightFit | null): void {
  card.classList.toggle("is-tight", fit !== null);
  for (const [name, value] of [
    ["--ss-hl-message-size", fit && px(fit.message)],
    ["--ss-hl-name-size", fit && px(fit.name)],
    ["--ss-hl-lines", fit && String(fit.lines)],
  ] as const) {
    if (value === null) card.style.removeProperty(name);
    else card.style.setProperty(name, value);
  }
}

/** Measures the card in its box, both on the page, and leaves it drawn to fit. `fontSize`: the streamer's text size. */
export function fitHighlightCard(box: HTMLElement, card: HTMLElement, fontSize: number): FittedCard {
  const { clientWidth: width, clientHeight: height } = box;
  // Not laid out, as on a hidden page: it is asked again once it is.
  if (!(width > 0 && height > 0)) return AS_EVER;
  const [who, body] = [card.querySelector<HTMLElement>(".ss-hl__who"), card.querySelector<HTMLElement>(".ss-hl__msg")];
  const name = card.querySelector<HTMLElement>(".ss-hl__name");
  if (!who || !body || !name) return AS_EVER;
  wear(card, null);

  const cut = (): boolean => card.scrollHeight > card.clientHeight + 1 || who.scrollWidth > who.clientWidth + 1;
  const cardCut = cut();
  card.classList.add("is-like-look");
  const lookCut = cardCut || cut();
  if (!lookCut) {
    card.classList.remove("is-like-look");
    return AS_EVER;
  }

  // As the tight card of the theme with the least room, so every one of them has room for what fits here.
  wear(card, { message: SMALLEST_PX, name: SMALLEST_PX, lines: 1 });
  const across = Math.max(1, width - ROOM.across);
  const long = card.dataset.long !== undefined;
  const usual = { message: long ? fontSize * 0.77 : fontSize, name: fontSize * 0.77 };
  who.style.width = px(across * NAME_SHARE);
  const nameAtMost = largest(sizesFrom(usual.name), (size) => {
    who.style.fontSize = px(size);
    return name.scrollWidth <= name.clientWidth;
  });
  /** The name keeps its size beside the message's, as far as it can. */
  const nameBeside = (message: number): number => Math.min(nameAtMost, Math.max(Math.min(SMALLEST_PX, usual.name), (message * usual.name) / usual.message));
  const roomFor = (message: number): number => height - ROOM.down - ROOM.gap - ROOM.name * nameBeside(message);
  body.style.width = px(across);
  // All of its lines. Without its clamp a -webkit-box would lay out each emote as a box of its own.
  body.style.display = "block";
  const message = largest(sizesFrom(usual.message), (size) => {
    body.style.fontSize = px(size);
    return body.scrollHeight <= roomFor(size) + 0.5;
  });
  for (const element of [who, body]) for (const set of ["width", "font-size", "display"]) element.style.removeProperty(set);
  card.classList.remove("is-like-look");

  const fit: HighlightFit = {
    message,
    name: nameBeside(message),
    lines: Math.max(1, Math.floor((roomFor(message) + 0.5) / (ROOM.message * message))),
  };
  wear(card, cardCut ? fit : null);
  return { card: cardCut ? fit : null, look: fit };
}
