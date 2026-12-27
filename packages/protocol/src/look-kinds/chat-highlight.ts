/** What a Chat highlight's own look is given (decision 72; O-11): a chat message, in the words S-O34 has for one. */
import type { LookKind } from "../widget-look-rules.js";
import { COMING, GOING, TEST } from "./cards.js";

export const CHAT_HIGHLIGHT_LOOK = {
  texts: { name: "Who said it", message: "What they said, with emotes as pictures", test: TEST },
  vars: {
    "--name-colour": "The viewer's own colour on Twitch",
    "--message-px": "While .tight is on, the text size in px at which the message fits",
    "--name-px": "While .tight is on, the text size in px at which the name fits",
    "--message-lines": "While .tight is on, how many lines of the message fit",
  },
  classes: {
    mod: "On the widget for a moderator's message",
    vip: "On the widget for a VIP's message",
    sub: "On the widget for a subscriber's message",
    host: "On the widget for your own message",
    action: "On the widget for a message sent with /me",
    long: "On the widget for a message of over 120 characters",
    tight: "On the widget when the message is too long for its box at your text size",
    coming: COMING,
    going: GOING,
  },
  lists: {},
} as const satisfies LookKind;
