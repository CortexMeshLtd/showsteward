/**
 * Pictures inside a look's closed frame (decision 72, S-O34): Twitch's in a chat message, and a track's cover. The frame can ask for none of them: the overlay
 * page hands each one's bytes in under a name (../looks/pictures.ts), and here it becomes an <img> with an address of this
 * frame's own making. Until then, and if it never comes or isn't one that can be drawn, its words are there as plain text.
 */
import { LOOK_PICTURE_LIMITS, LOOK_PICTURE_TYPES, type LookPiece } from "@showsteward/protocol/widget-look-rules";

/** How they are drawn unless the look says otherwise: in a layer, so any rule of the look's own wins. */
export const PICTURE_CSS = `@layer ss{
html{--name-colour:var(--ss-accent)}
img.ss-cover{display:block;width:100%;height:100%;object-fit:cover}
img.ss-emote{height:1.3em;width:auto;margin:0 .05em;vertical-align:-.3em}
img.ss-channel{height:1.4em;width:1.4em;object-fit:cover;vertical-align:middle}
span.ss-amount{font-weight:700}
img.ss-badge{height:1.05em;width:auto;margin-right:.3em;vertical-align:-.15em}
span.ss-badge{display:inline-block;margin-right:.35em;padding:.05em .35em;border-radius:.25em;font-size:.62em;font-weight:700;letter-spacing:.04em;text-transform:uppercase;vertical-align:.15em;background:#312c3a;color:#b4adbf}
}`;

/** What a picture, or the words in its place, can be styled by. A badge is also `ss-mod`, by whose it is. */
export const pictureClass = ({ badge, role, cover, channel, alone }: Exclude<LookPiece, string>): string =>
  badge ? `ss-badge${role ? ` ss-${role}` : ""}` : cover ? "ss-cover" : channel ? "ss-channel" : alone ? "ss-picture" : "ss-emote";
/** What stands in for a picture that stands alone and can't be had, or that is an emoji: its words, on a tile. Nothing for one with none. */
export function standIn(doc: Document, { text, emoji }: Exclude<LookPiece, string>): ChildNode {
  if (text === "") return doc.createTextNode("");
  const words = doc.createElement("span");
  words.className = `ss-picture ${emoji ? "ss-emoji" : "ss-tile"}`;
  words.textContent = text;
  return words;
}
/** A cheer's amount, after its picture. */
export function afterPicture(doc: Document, after: string | undefined): readonly HTMLElement[] {
  if (after === undefined) return [];
  const amount = doc.createElement("span");
  amount.className = "ss-amount";
  amount.textContent = after;
  return [amount];
}

/** Words waiting for a picture that are looked through, for ones whose message has gone, once there are this many. */
const MOST_WAITING = 400;

export interface FramePictures {
  /** What stands for a piece now. It changes itself once the picture is in. */
  node(piece: LookPiece): Node;
  /** `own`: the streamer's own file, which may be bigger. `density`: how many of its dots are one px. */
  add(name: string, picture: unknown, more?: { readonly own?: boolean; readonly density?: number }): void;
  /** It can't be had now. */
  missing(name: string): void;
  forget(names: readonly string[]): void;
}

export function createFramePictures(doc: Document): FramePictures {
  const here = new Map<string, string>();
  const reading = new Map<string, HTMLImageElement>();
  const waiting = new Map<string, Map<ChildNode, Exclude<LookPiece, string>>>();
  /** Those that couldn't be had, so far. */
  const missed = new Set<string>();
  const densities = new Map<string, number>();
  let count = 0;

  const drawn = (address: string, piece: Exclude<LookPiece, string>): Node => {
    const { text, after } = piece;
    const img = doc.createElement("img");
    img.className = pictureClass(piece);
    // A cheer's amount is written beside its picture, so it isn't said twice.
    img.alt = after !== undefined && text.endsWith(after) && text.length > after.length ? text.slice(0, -after.length) : text;
    img.decoding = "async";
    img.draggable = false;
    // By how dense it is, so it is as big by itself as the drawing it was made of.
    const density = densities.get(piece.picture ?? "");
    if (density !== undefined) img.srcset = `${address} ${density}x`;
    img.src = address;
    if (after === undefined) return img;
    const both = doc.createDocumentFragment();
    both.append(img, ...afterPicture(doc, after));
    return both;
  };

  const words = (piece: Exclude<LookPiece, string>): ChildNode => {
    if (!piece.badge) return doc.createTextNode(piece.text);
    const mark = doc.createElement("span");
    mark.className = pictureClass(piece);
    mark.textContent = piece.text;
    return mark;
  };

  const tidy = () => {
    count = 0;
    for (const [name, nodes] of waiting) {
      for (const node of nodes.keys()) if (!node.isConnected) nodes.delete(node);
      count += nodes.size;
      if (nodes.size === 0) waiting.delete(name);
    }
  };

  return {
    node(piece) {
      if (typeof piece === "string") return doc.createTextNode(piece);
      const name = piece.picture;
      if (piece.emoji) return standIn(doc, piece);
      const address = name === undefined ? undefined : here.get(name);
      if (address !== undefined) return drawn(address, piece);
      if (piece.alone && (name === undefined || missed.has(name))) return standIn(doc, piece);
      // One that stands alone has nothing there until it is known whether it can be had.
      const node = piece.alone ? doc.createTextNode("") : words(piece);
      // Another channel's picture is one no frame is ever given.
      if (name === undefined || piece.channel) return node;
      if (count >= MOST_WAITING) tidy();
      let nodes = waiting.get(name);
      if (!nodes) waiting.set(name, (nodes = new Map<ChildNode, Exclude<LookPiece, string>>()));
      nodes.set(node, piece);
      count++;
      return node;
    },

    add(name, picture, { own = false, density } = {}) {
      if (here.has(name) || reading.has(name)) return;
      const { bytes, px } = own ? LOOK_PICTURE_LIMITS.own : LOOK_PICTURE_LIMITS;
      if (!(picture instanceof Blob) || !(LOOK_PICTURE_TYPES as readonly string[]).includes(picture.type) || picture.size > bytes) return;
      missed.delete(name);
      if (density !== undefined && density > 0) densities.set(name, density);
      const address = URL.createObjectURL(picture);
      // Its size is known before any of it is drawn, so a small file can't be made into a huge picture.
      const probe = new Image();
      reading.set(name, probe);
      const over = (fits: boolean) => {
        if (reading.get(name) !== probe) return URL.revokeObjectURL(address);
        reading.delete(name);
        const nodes = waiting.get(name);
        waiting.delete(name);
        count -= nodes?.size ?? 0;
        if (!fits) {
          missed.add(name);
          for (const [node, piece] of nodes ?? []) if (piece.alone && node.isConnected) node.replaceWith(standIn(doc, piece));
          return URL.revokeObjectURL(address);
        }
        here.set(name, address);
        for (const [node, piece] of nodes ?? []) if (node.isConnected) node.replaceWith(drawn(address, piece));
      };
      probe.addEventListener("load", () => over(probe.naturalWidth > 0 && probe.naturalHeight > 0 && probe.naturalWidth <= px && probe.naturalHeight <= px));
      probe.addEventListener("error", () => over(false));
      probe.src = address;
    },

    missing(name) {
      if (here.has(name) || reading.has(name)) return;
      missed.add(name);
      if (missed.size > LOOK_PICTURE_LIMITS.inFrame) missed.delete(missed.values().next().value!);
      // Those in lines of words stay in the list: they are words already, and it may come after all.
      const nodes = waiting.get(name);
      for (const [node, piece] of nodes ?? []) {
        if (!piece.alone) continue;
        if (node.isConnected) node.replaceWith(standIn(doc, piece));
        nodes!.delete(node);
        count--;
      }
      if (nodes?.size === 0) waiting.delete(name);
    },

    forget(names) {
      for (const name of names) {
        reading.delete(name);
        densities.delete(name);
        const address = here.get(name);
        if (address === undefined) continue;
        here.delete(name);
        URL.revokeObjectURL(address);
      }
    },
  };
}
