/** What chat's pages ask ShowSteward to do (run/asked.ts). A cell with nothing in it: there is none. */
import type { ChatFilterAnswerParams, ChatFilterSave, ChatModerateParams, ChatModes } from "../../../../packages/protocol/src/index.js";
import { canBeAsked } from "../../run/asked.js";
import { everybody } from "../../run/people.js";
import { lasting } from "../../run/twitch-sent.js";

type Action = ChatModerateParams["action"];
type Of<A extends Action> = Extract<ChatModerateParams, { action: A }>;
/** By the name typed, or the one in the menu. */
const nameOf = (user: { id?: string; name?: string; login?: string }): string =>
  user.name ?? everybody().find(({ id, login }) => id === user.id || login === user.login?.toLowerCase())?.name ?? user.login ?? "";
const moderates = <A extends Action>(words: string, action: A, is: (asked: Of<A>) => boolean = () => true): void =>
  canBeAsked<ChatModerateParams>(words, "chat.moderate", {
    is: (asked) => asked.action === action && is(asked as Of<A>),
    with: (asked) => ({
      Who: "user" in asked ? nameOf(asked.user) : "",
      For: "seconds" in asked ? lasting(asked.seconds) : "",
      Words: "reason" in asked ? (asked.reason ?? "") : "message" in asked ? asked.message : "",
    }),
  });
moderates("Announce", "announce");
moderates("Shout out", "shoutout");
moderates("Make VIP", "vip", ({ on }) => on);
moderates("Remove VIP", "vip", ({ on }) => !on);
moderates("Time out", "timeout");
moderates("End time-out", "untimeout");
moderates("Ban", "ban");
moderates("Unban", "unban");
moderates("Warn", "warn");

const mode = (words: string, key: keyof ChatModes, lasts: (value: number) => number): void =>
  canBeAsked<Of<"modes">>(words, "chat.moderate", {
    is: ({ action, modes }) => action === "modes" && typeof modes[key] === "number",
    with: ({ modes }) => {
      const seconds = lasts(modes[key] as number);
      return { Who: "", Words: "", For: lasting(seconds), Wait: `${seconds} seconds` };
    },
  });
mode("Turn on slow mode", "slowSeconds", (seconds) => seconds);
mode("Turn on followers only", "followersMinutes", (minutes) => minutes * 60);
canBeAsked<{ on: boolean }>("Turn on shield mode", "shield.set", { is: ({ on }) => on });

canBeAsked<{ text: string; replyTo?: string | null }>("Send a message", "chat.send", {
  with: ({ text, replyTo }, { onTwitch }) => {
    const to = onTwitch.line(replyTo ?? "");
    return { Message: text, "Reply to": replyTo ? (to ? `${to.who.name}: ${to.text}` : replyTo) : "nobody" };
  },
});

canBeAsked<{ text: string }>("Block a word", "blockedWords.add", { with: ({ text }) => ({ Word: text }) });
canBeAsked<ChatFilterAnswerParams>("Undo time-out", "chatFilters.answer", {
  is: ({ answer }) => answer === "undo-timeout",
  with: ({ messageId }, { onTwitch }) => ({ Who: onTwitch.spoken.find(({ id }) => id === messageId)?.who.name }),
});
canBeAsked<ChatFilterSave>("Save the chat filters", "chatFilters.save", { with: ({ links }) => ({ "What ShowSteward says": links?.says }) });
