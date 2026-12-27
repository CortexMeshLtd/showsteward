/**
 * Chat sending (roadmap tasks 2.4 sending half and 2.4a): messages to the streamer's chat from
 * their own account or an optional bot account (decision record 27), long-message splitting, a
 * paced queue per account, own-message marking for the chat reader, the "chat.send" rule action,
 * and a chat log model for windows. Reading chat from Twitch is the chat reader's job: it
 * publishes chat.message events, which this module only consumes.
 */
export {
  BOT_FALLBACK_NOTICE,
  BOT_RETRY_MS,
  createChat,
  MAX_OWN_MESSAGES,
  OWN_MESSAGE_TTL_MS,
  type Chat,
  type ChatDeps,
  type ChatMessageKind,
  type ChatPreview,
  type ChatSendFailure,
  type ChatSendRequest,
  type ChatSendResult,
  type ChatState,
} from "./chat.js";
export {
  createChatSendAction,
  MAX_CHAT_TEMPLATE_LENGTH,
  triggerMessageId,
  type ChatSendActionOptions,
  type ChatSendActionParams,
  type ChatTestMessage,
} from "./action.js";
export {
  CHAT_DELETION_EVENTS,
  createChatLog,
  DEFAULT_CHAT_LOG_LIMIT,
  type ChatLog,
  type ChatLogChange,
  type ChatLogEntry,
  type ChatLogState,
  type ChatLogStatus,
  type ChatLogUser,
  type CaughtMessage,
  type HeldMessage,
  type OtherChannelMessage,
  MAX_HELD_WAITING,
} from "./log.js";
export { MAX_WAITING, SEND_LIMITS, type RateLimit } from "./queue.js";
export { CHAT_COMMAND_REFUSAL, looksLikeChatCommand, MAX_MESSAGE_LENGTH, MAX_MESSAGE_PARTS, splitChatText, tidyChatText } from "./text.js";
export { describeDrop, type DropReason } from "./twitch.js";
