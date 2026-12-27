/**
 * The "chat.send" rule action: posts a message (a template) in the streamer's chat. It is an
 * automatic message, so it goes from the bot account when one is connected (decision record 27).
 * It waits its turn in the Chat messages lane (S-18: always in order), never behind an animation.
 * In a test run it sends nothing and reports what it would have sent (`onTestMessage`), which the
 * Core shows in the chat log marked as a test.
 */
import type { StreamEvent, TwitchSlot } from "@showsteward/protocol";
import type { ActionDefinition } from "../engine/index.js";
import { takeTurn, type RequestPlay } from "../scheduler/index.js";
import { MAYBE_POSTED, type Chat } from "./chat.js";

/** Longest template accepted. Rendered text over Twitch's limit is split (up to three messages) or refused. */
export const MAX_CHAT_TEMPLATE_LENGTH = 2000;

export interface ChatSendActionParams {
  /** A template: "Thanks for the follow, {user}!" */
  text: string;
  /** Reply to the chat message that started the rule (chat messages and commands only). */
  replyToTrigger: boolean;
  /** The line as the streamer typed it, when `text` was filled in already (a command's reply). Never in a saved step. */
  typed?: string;
}

/** What a test run would have sent. */
export interface ChatTestMessage {
  ruleId: string;
  runId: string;
  /** The message as it would be posted, split into the chat messages it would take. */
  parts: string[];
  /** The account it would come from now; null when no account could send it. */
  from: TwitchSlot | null;
  /** The chat message it would reply to. */
  replyTo: string | null;
}

export interface ChatSendActionOptions {
  /** Told what a test run would have sent, for the rule editor's test view. */
  onTestMessage?: (message: ChatTestMessage) => void;
  /** Waits for a turn in the Chat messages lane. Without it a message is sent at once. */
  requestPlay?: RequestPlay;
}

/** The message that started the run, when it was a chat message or command. */
export function triggerMessageId(event: StreamEvent): string | null {
  if (event.type !== "chat.message" && event.type !== "chat.command") return null;
  const id = (event.payload as { messageId?: unknown } | null)?.messageId;
  return typeof id === "string" && id ? id : null;
}

export function createChatSendAction(chat: Pick<Chat, "send" | "preview">, options: ChatSendActionOptions = {}): ActionDefinition<ChatSendActionParams> {
  return {
    name: "chat.send",
    label: "Send a chat message",
    outsideEffects: true,
    parse(params) {
      const { text, replyToTrigger = false } = params;
      if (typeof text !== "string" || text.trim().length === 0 || text.length > MAX_CHAT_TEMPLATE_LENGTH) {
        throw new Error(`write the chat message, up to ${MAX_CHAT_TEMPLATE_LENGTH} characters`);
      }
      if (typeof replyToTrigger !== "boolean") throw new Error("replyToTrigger must be true or false");
      return { text, replyToTrigger };
    },
    async run(params, context) {
      const text = context.render(params.text);
      const replyTo = params.replyToTrigger ? triggerMessageId(context.event) : null;
      // A replay shows again what was on stream. Its chat message went out the first time.
      if (context.replay) return context.note("Replay: not sent to chat again.");
      // As it goes to Twitch: with "Cover swear words" on, not quite what was written.
      const typed = params.typed ?? params.text;
      const preview = chat.preview(text, "automatic", typed);
      const goes = preview.ok ? preview.parts.join(" ") : text;
      if (context.test) {
        if (!preview.ok) throw new Error(preview.reason);
        context.logger.info("test run: this chat message was not sent", {
          rule: context.rule.id,
          run: context.runId,
          from: preview.from,
          parts: preview.parts.length,
          text: goes,
        });
        options.onTestMessage?.({ ruleId: context.rule.id, runId: context.runId, parts: preview.parts, from: preview.from, replyTo });
        context.note(`Test run: shown in the chat log only: "${goes.slice(0, 200)}"`);
        return;
      }
      const answer = options.requestPlay ? await takeTurn(options.requestPlay, context, { lane: "chat", label: `${context.rule.name} · chat` }) : null;
      if (answer && !answer.ok) throw new Error(answer.reason);
      try {
        // A run a rehearsal set going never reaches Twitch, also when its turn comes after the rehearsal (D-47).
        const result = await chat.send({ text, kind: "automatic", typed, replyTo, signal: context.signal, ...(context.rehearsal ? { rehearsal: true } : {}) });
        if (!result.ok) {
          const missing = result.feature ? { code: "missing-permission", feature: result.feature } : {};
          throw Object.assign(new Error(result.reason), { unsure: result.reason === MAYBE_POSTED || result.messageIds.length > 0, ...missing });
        }
        context.note(`Sent: "${goes.slice(0, 200)}"`);
      } finally {
        if (answer?.ok) answer.grant.release();
      }
    },
  };
}
