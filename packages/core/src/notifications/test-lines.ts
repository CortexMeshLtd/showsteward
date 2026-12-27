/**
 * D-21 "Chat lines": a few made-up viewers saying hello, for trying the chat log and chat commands
 * without anyone in chat. Published as tests: the chat log marks them, commands in them run as
 * tests, and nothing reaches Twitch.
 *
 * A viewer with a role wears Twitch's badge for it (PRETEND_TWITCH_BADGES), as a real one does, so the chat
 * panel draws Twitch's picture for it when the Core has Twitch's badges, and the role's word until then.
 */
import { PRETEND_TWITCH_BADGES } from "@showsteward/protocol";
import type { PublishInput } from "../engine/index.js";

type Role = "subscriber" | "vip" | "moderator";

const LINES: readonly { id: string; login: string; name: string; text: string; roles?: Role[] }[] = [
  { id: "test-viewer-1", login: "mossy_owl", name: "mossy_owl", text: "hi! just found the stream" },
  { id: "test-viewer-2", login: "alexplays", name: "alexplays", text: "that creeper had a plan", roles: ["subscriber"] },
  { id: "test-viewer-3", login: "pixelwarden", name: "PixelWarden", text: "welcome in everyone", roles: ["moderator"] },
  { id: "test-viewer-4", login: "tin_can_tom", name: "tin_can_tom", text: "!lurk back in ten" },
  { id: "test-viewer-5", login: "rookwood", name: "Rookwood", text: "this is the cosiest stream", roles: ["vip"] },
];

/** Twitch's badges for a made-up viewer's roles, as channel.chat.message gives them. */
const badgesOf = (roles: readonly Role[]): { setId: string; id: string }[] =>
  roles.map((role) => ({ setId: PRETEND_TWITCH_BADGES[role].setId, id: PRETEND_TWITCH_BADGES[role].version }));

/** The sample lines as bus events. `serial` keeps each batch's message ids apart. */
export function sampleChatLines(serial: number): PublishInput[] {
  return LINES.map((line, i) => {
    const roles = line.roles ?? [];
    return {
      type: "chat.message",
      source: "test",
      payload: {
        messageId: `test-line-${serial}-${i}`,
        user: { id: line.id, login: line.login, displayName: line.name, roles },
        text: line.text,
        fromShowSteward: false,
        display: {
          color: "",
          isAction: false,
          fragments: [{ type: "text", text: line.text }],
          reply: null,
          ...(roles.length > 0 ? { badges: badgesOf(roles) } : {}),
        },
      },
    };
  });
}
