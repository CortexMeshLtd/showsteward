/** The chat filters as windows see them: the `chatFilters.*` and `blockedWords.*` methods. The `chatFilters.state` topic is published by app/core.ts. */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { ChatFiltersError, type ChatFilters } from "./chat-filters.js";

export type ChatFiltersMethod = Extract<keyof AppMethodHandlers, `chatFilters.${string}` | `blockedWords.${string}`>;

async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof ChatFiltersError) throw new IpcMethodError("bad_request", err.message);
    throw err;
  }
}

export function createChatFiltersHandlers(filters: ChatFilters): Pick<AppMethodHandlers, ChatFiltersMethod> {
  return {
    "chatFilters.get": () => {
      filters.opened();
      return filters.state();
    },
    "chatFilters.save": (patch) => call(() => filters.save(patch)),
    "chatFilters.setFamily": (params) => call(() => filters.setFamily(params)),
    "chatFilters.retryFamily": ({ part }) => call(() => filters.retryFamily(part)),
    "chatFilters.try": ({ text, only }) => filters.tryMessage(text, only),
    "chatFilters.swearWords": ({ level }) => ({ words: filters.swearWords(level) }),
    "chatFilters.answer": (params) => call(() => filters.answer(params)),
    "chatFilters.said": ({ messageId }) => ({ text: filters.said(messageId) }),
    "chatFilters.setAutomod": ({ level }) => filters.setAutomod(level),
    "blockedWords.list": () => filters.listBlockedWords(),
    "blockedWords.add": ({ text }) => filters.addBlockedWord(text),
    "blockedWords.remove": ({ id }) => filters.removeBlockedWord(id),
  };
}
