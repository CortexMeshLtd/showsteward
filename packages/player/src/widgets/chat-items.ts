/**
 * A chat message as the theme's HTML, and a look of the streamer's own (decision 72, S-O34), is given it: who said it, what
 * they said, their roles as classes and their colour, and nothing else the page knows of it (no ids, no time). Twitch's
 * pictures are named by their address on the Core's own server, with the words that show until each is in.
 */
import { overlayChatPicturePath, overlayEmotePath, type LookItem, type LookPiece } from "@showsteward/protocol";
import { readableNameColour, type ChatSurface } from "./chat-colour.js";
import type { ChatBadge, ChatLine } from "./feed-events.js";

/** How a message is drawn. `surface`: what it is on, for names in the viewers' own colours. */
export interface MessageOptions {
  readonly surface: ChatSurface;
  readonly showBadges: boolean;
  readonly showEmotes: boolean;
  readonly nameColours: "theme" | "viewer";
}
type Message = Pick<ChatLine, "name" | "userId" | "color" | "badges" | "badgePictures" | "pictureChannel" | "fragments">;
/** A class and the words a badge shows until Twitch's picture is in, or when there is none. */
const ROLES = {
  broadcaster: { role: "host", words: "Host" },
  moderator: { role: "mod", words: "Mod" },
  vip: { role: "vip", words: "VIP" },
  subscriber: { role: "sub", words: "Sub" },
} as const satisfies Readonly<Record<ChatBadge, { readonly role: string; readonly words: string }>>;

export const wordsOf = ({ fragments }: Pick<ChatLine, "fragments">): string => fragments.map((part) => part.text).join("");

/** A message, wherever it is shown: the chat box and the chat highlight. */
export function messageItem(line: Message, options: MessageOptions): Pick<LookItem, "texts" | "pieces" | "colours" | "classes"> {
  const channel = line.pictureChannel === undefined ? {} : { channel: line.pictureChannel };
  const badges = (options.showBadges ? line.badges : []).map((badge): LookPiece => {
    const twitch = line.badgePictures?.find((p) => p.badge === badge);
    const picture = twitch ? overlayChatPicturePath({ kind: "badge", setId: twitch.setId, version: twitch.version, ...channel }) : null;
    const { role, words } = ROLES[badge];
    return { text: words, ...(picture === null ? {} : { picture }), badge: true, role };
  });
  const words = line.fragments.map((part): LookPiece => {
    if (!options.showEmotes || !("emote" in part || "cheer" in part)) return part.text;
    if ("emote" in part) {
      const picture = overlayEmotePath(part.emote);
      return picture === null ? part.text : { text: part.text, picture };
    }
    const { prefix, tier, bits } = part.cheer;
    const picture = overlayChatPicturePath({ kind: "cheermote", prefix, tier, animated: true, theme: options.surface, ...channel });
    return picture === null ? part.text : { text: part.text, picture, after: String(bits) };
  });
  const pieces = {
    ...(badges.length > 0 ? { name: [...badges, line.name] } : {}),
    ...(words.some((w) => typeof w !== "string") ? { message: words } : {}),
  };
  return {
    texts: { name: line.name, message: wordsOf(line) },
    ...(Object.keys(pieces).length > 0 ? { pieces } : {}),
    ...(options.nameColours === "viewer" ? { colours: { "--name-colour": readableNameColour(line.color, line.userId, options.surface) } } : {}),
    classes: line.badges.map((badge) => ROLES[badge].role),
  };
}

/** A line of the chat box. D-35: one from another channel says whose, with that channel's picture from Twitch. */
export function chatItem(line: ChatLine, options: MessageOptions): Omit<LookItem, "key"> {
  const { texts, pieces, classes, ...rest } = messageItem(line, options);
  const { source } = line;
  const from: LookItem["pieces"] =
    source?.picture === undefined ? {} : { source: [{ text: "", picture: source.picture, channel: true as const }, source.name] };
  return {
    ...rest,
    texts: { ...texts, source: source?.name ?? "" },
    ...(pieces || source?.picture !== undefined ? { pieces: { ...pieces, ...from } } : {}),
    vars: {},
    classes: [...classes, ...(line.action ? ["action"] : []), ...(source ? ["other"] : [])],
    pulse: [],
  };
}
