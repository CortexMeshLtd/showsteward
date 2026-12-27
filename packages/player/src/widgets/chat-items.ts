/**
 * A line of the chat box as a chat look is given it (decision 72, S-O34): who said it, what they said, their roles as classes
 * and their colour, and nothing else the page knows of it (no ids, no channel, no time). Twitch's pictures are named by
 * their address on the Core's own server, for the overlay page to fetch and hand over (../looks/pictures.ts), with the
 * words that show until each is in: the same words, order and rules as the built-in line (chat.ts buildChatLine).
 */
import { overlayChatPicturePath, overlayEmotePath, type LookItem, type LookPiece } from "@showsteward/protocol";
import { readableNameColour } from "./chat-colour.js";
import { BADGE_LABELS } from "./chat-pictures.js";
import type { ChatLineOptions } from "./chat.js";
import type { ChatBadge, ChatLine } from "./feed-events.js";

const ROLE_CLASS: Readonly<Record<ChatBadge, string>> = { broadcaster: "host", moderator: "mod", vip: "vip", subscriber: "sub" };

/** With its words, and the picture where there is one to ask for. */
const piece = (text: string, picture: string | null, more: { readonly after?: string; readonly badge?: true } = {}): LookPiece =>
  picture === null && !more.badge ? text : { text, ...(picture === null ? {} : { picture }), ...more };

export function chatItem(line: ChatLine, options: ChatLineOptions): Omit<LookItem, "key"> {
  const channel = line.pictureChannel === undefined ? {} : { channel: line.pictureChannel };
  const badges = options.showBadges
    ? line.badges.map((badge) => {
        const twitch = line.badgePictures?.find((p) => p.badge === badge);
        const path = twitch ? overlayChatPicturePath({ kind: "badge", setId: twitch.setId, version: twitch.version, ...channel }) : null;
        return piece(BADGE_LABELS[badge], path, { badge: true });
      })
    : [];
  const words = line.fragments.map((part): LookPiece => {
    if (!options.showEmotes) return part.text;
    if ("emote" in part) return piece(part.text, overlayEmotePath(part.emote));
    if (!("cheer" in part)) return part.text;
    const { prefix, tier, bits } = part.cheer;
    const path = overlayChatPicturePath({ kind: "cheermote", prefix, tier, animated: true, theme: options.surface, ...channel });
    return path === null ? part.text : piece(part.text, path, { after: String(bits) });
  });
  const pieces = {
    ...(badges.length > 0 ? { name: [...badges, line.name] } : {}),
    ...(words.some((w) => typeof w !== "string") ? { message: words } : {}),
  };
  return {
    texts: { name: line.name, message: line.fragments.map((f) => f.text).join("") },
    ...(Object.keys(pieces).length > 0 ? { pieces } : {}),
    vars: {},
    ...(options.nameColours === "viewer" ? { colours: { "--name-colour": readableNameColour(line.color, line.userId, options.surface) } } : {}),
    classes: line.badges.map((badge) => ROLE_CLASS[badge]),
    pulse: [],
  };
}
