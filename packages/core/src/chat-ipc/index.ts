/**
 * The chat module joined to windows (the chat panel): handlers for the chat.* methods and the
 * feed behind the chat.state and chat.log topics. The chat module itself (../chat) knows nothing
 * of windows.
 */
export {
  CHAT_PANEL_MAX_BYTES,
  createChatHandlers,
  createChatPanelFeed,
  MAX_REMEMBERED_DISPLAYS,
  newestThatFit,
  type ChatPanelFeed,
  type ChatPanelFeedDeps,
  type ChatPanelPublishers,
} from "./chat-ipc.js";
