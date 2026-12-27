/**
 * The two chat actions commands and timed messages use. Both go through the chat module's own
 * "chat.send" action (same account choice, splitting, pacing, Chat messages lane and test-run
 * preview); they add:
 *
 * - a refusal of any text that starts with / or . once filled in, so a reply can never run a
 *   Twitch chat command, even when a viewer types "!echo /ban someone" (the chat module also
 *   refuses any automatic message part that would);
 * - for command replies, empty values for {args} and {1} to {9} when the viewer gave none, and a
 *   second check with the chat module that the message that started the run was not one of
 *   ShowSteward's own (the engine already ignores those; this guards the reply path itself);
 * - for timed messages, sending the next message of a list in turn.
 */
import {
  CHAT_COMMAND_REFUSAL,
  createChatSendAction,
  looksLikeChatCommand,
  triggerMessageId,
  MAX_CHAT_TEMPLATE_LENGTH,
  type Chat,
  type ChatSendActionOptions,
} from "../chat/index.js";
import { renderTemplate, type ActionContext, type ActionDefinition } from "../engine/index.js";
import { MAX_ROTATION } from "./definitions.js";

export const COMMAND_REPLY_ACTION = "chat.command-reply";
export const NEXT_MESSAGE_ACTION = "chat.next-message";

export type CommandsChat = Pick<Chat, "send" | "preview" | "isOwnMessage">;

export interface CommandReplyParams {
  /** A template: "Join the Discord, {user}: https://..." */
  text: string;
  replyToTrigger: boolean;
}

export interface NextMessageParams {
  messages: string[];
}

/** Placeholders a viewer may leave out ("!so" with no name): filled with nothing rather than shown as written. */
const EMPTY_ARGUMENTS: Readonly<Record<string, string>> = { args: "", input: "", 1: "", 2: "", 3: "", 4: "", 5: "", 6: "", 7: "", 8: "", 9: "" };

function template(value: unknown, what: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > MAX_CHAT_TEMPLATE_LENGTH) {
    throw new Error(`${what} must be a message of 1 to ${MAX_CHAT_TEMPLATE_LENGTH} characters`);
  }
  return value;
}

export interface CommandActions {
  reply: ActionDefinition<CommandReplyParams>;
  next: ActionDefinition<NextMessageParams>;
}

export function createCommandActions(chat: CommandsChat, options: ChatSendActionOptions = {}): CommandActions {
  const send = createChatSendAction(chat, options);
  /** Rule id -> index of the message to post next. In memory: after a restart the list starts again from the top. */
  const positions = new Map<string, number>();

  /** Sends already-filled text through chat.send. Its template step must not run again: a viewer's "{user}" stays as typed. */
  async function sendText(typed: string, variables: Readonly<Record<string, string>>, replyToTrigger: boolean, context: ActionContext): Promise<void> {
    const text = renderTemplate(typed, variables);
    if (looksLikeChatCommand(text)) throw new Error(CHAT_COMMAND_REFUSAL);
    await send.run({ text, replyToTrigger, typed }, { ...context, render: (filled) => filled });
  }

  const reply: ActionDefinition<CommandReplyParams> = {
    name: COMMAND_REPLY_ACTION,
    label: "Reply to a chat command",
    outsideEffects: true,
    parse(params) {
      const { replyToTrigger = false } = params;
      if (typeof replyToTrigger !== "boolean") throw new Error("replyToTrigger must be true or false");
      return { text: template(params.text, "text"), replyToTrigger };
    },
    async run(params, context) {
      const messageId = triggerMessageId(context.event);
      if (messageId !== null && chat.isOwnMessage(messageId)) {
        context.logger.info("a command in ShowSteward's own message was ignored", { rule: context.rule.id, run: context.runId });
        return;
      }
      await sendText(params.text, { ...EMPTY_ARGUMENTS, ...context.variables }, params.replyToTrigger, context);
    },
  };

  const next: ActionDefinition<NextMessageParams> = {
    name: NEXT_MESSAGE_ACTION,
    label: "Send the next message from a list",
    outsideEffects: true,
    parse(params) {
      const { messages } = params;
      if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_ROTATION) {
        throw new Error(`messages must be a list of 1 to ${MAX_ROTATION} messages`);
      }
      return { messages: messages.map((m, i) => template(m, `messages[${i}]`)) };
    },
    async run(params, context) {
      const index = (positions.get(context.rule.id) ?? 0) % params.messages.length;
      // Moved on before sending, so one message that cannot be sent does not hold up the rest.
      // A test run shows the next message without using it up.
      if (!context.test) positions.set(context.rule.id, (index + 1) % params.messages.length);
      await sendText(params.messages[index] ?? "", context.variables, false, context);
    },
  };

  return { reply, next };
}
