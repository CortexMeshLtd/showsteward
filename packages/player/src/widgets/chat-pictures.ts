/**
 * Twitch's badge and cheermote pictures on the overlay's chat box (O-03) and the chat highlight (O-11), Stage 2.
 *
 * - The pictures come from the Core's own server (protocol's overlayChatPicturePath): the ones the chat panel
 *   has, fetched from Twitch by the Core and kept in its memory. The page names only what the line says (a
 *   badge's set and version, a cheer's prefix and tier), never an address.
 * - Until a picture is in, and when there is none (signed out, Twitch unreachable, "not found"), the words
 *   show: the role's word ("Mod"), the cheer as it was typed ("Cheer100"). A picture that fails to load is
 *   taken away and the words stay.
 * - Every string from the feed is set as text (textContent, text nodes, alt), never as HTML.
 */
import { overlayChatPicturePath, type ChatPictureTheme } from "@showsteward/protocol";
import type { ChatBadge, ChatBadgePicture, ChatCheer } from "./feed-events.js";

/** The words a role's badge shows until Twitch's picture is in, or when there is none. */
export const BADGE_LABELS: Readonly<Record<ChatBadge, string>> = {
  broadcaster: "Host",
  moderator: "Mod",
  vip: "VIP",
  subscriber: "Sub",
};

/**
 * Puts `picture` into `holder` in place of its words once it has loaded (at once when the page already has
 * it), with `after` behind it; leaves the words when it fails. The picture waits inside, hidden, meanwhile.
 */
function showWhenLoaded(holder: HTMLElement, picture: HTMLImageElement, src: string, after: (Node | string)[] = []): void {
  let settled = false;
  const show = (): void => {
    if (settled) return;
    settled = true;
    picture.hidden = false;
    holder.replaceChildren(picture, ...after);
    holder.classList.add("is-picture");
  };
  picture.hidden = true;
  picture.decoding = "async";
  picture.draggable = false;
  picture.addEventListener("load", show, { once: true });
  picture.addEventListener(
    "error",
    () => {
      if (settled) return;
      settled = true;
      picture.remove();
    },
    { once: true },
  );
  holder.append(picture);
  picture.src = src;
  if (picture.complete && picture.naturalWidth > 0) show();
}

/** One role's badge: its words, and Twitch's picture in their place once it is in. */
export function buildBadge(doc: Document, badge: ChatBadge, twitch: ChatBadgePicture | undefined, channel: string | undefined): HTMLElement {
  const mark = doc.createElement("span");
  mark.className = "ss-chat__badge";
  mark.dataset.badge = badge;
  mark.textContent = BADGE_LABELS[badge];
  const path = twitch ? overlayChatPicturePath({ kind: "badge", setId: twitch.setId, version: twitch.version, ...(channel ? { channel } : {}) }) : null;
  if (path) {
    mark.dataset.picture = path;
    const picture = doc.createElement("img");
    picture.className = "ss-chat__badge-pic";
    picture.alt = BADGE_LABELS[badge];
    showWhenLoaded(mark, picture, path);
  }
  return mark;
}

/** The marks before a line's name: one for each role, as `badges` lists them. */
export function buildBadges(
  doc: Document,
  line: { readonly badges: readonly ChatBadge[]; readonly badgePictures?: readonly ChatBadgePicture[]; readonly pictureChannel?: string },
): HTMLElement[] {
  return line.badges.map((badge) =>
    buildBadge(
      doc,
      badge,
      line.badgePictures?.find((p) => p.badge === badge),
      line.pictureChannel,
    ),
  );
}

/** "Cheer" of "Cheer100": the picture's name, for its alt text; the amount is drawn after it. */
export function cheerName(text: string, cheer: ChatCheer): string {
  const amount = String(cheer.bits);
  return text.endsWith(amount) && text.length > amount.length ? text.slice(0, -amount.length) : cheer.prefix;
}

/** A cheer: what was typed, and once Twitch's picture is in, the picture with the amount after it. */
export function buildCheer(doc: Document, text: string, cheer: ChatCheer, theme: ChatPictureTheme, channel: string | undefined): HTMLElement {
  const holder = doc.createElement("span");
  holder.className = "ss-chat__cheer";
  holder.textContent = text;
  const path = overlayChatPicturePath({
    kind: "cheermote",
    prefix: cheer.prefix,
    tier: cheer.tier,
    animated: true,
    theme,
    ...(channel ? { channel } : {}),
  });
  if (path) {
    holder.dataset.picture = path;
    const picture = doc.createElement("img");
    picture.className = "ss-chat__cheer-pic";
    picture.alt = cheerName(text, cheer);
    picture.title = text;
    const bits = doc.createElement("span");
    bits.className = "ss-chat__cheer-bits";
    bits.textContent = String(cheer.bits);
    showWhenLoaded(holder, picture, path, [bits]);
  }
  return holder;
}
