/**
 * What ShowSteward's own windows tell each other (the browser's BroadcastChannel: only pages of the app's own address
 * hear it, on this PC). A panel can be open on the dashboard and in extra windows at once (D-61), so what one of them
 * asked Twitch, or was just told, is passed on: the others show the same at the same moment and don't ask again.
 * Anything that is the Core's to say comes from the Core, not from here.
 */
import type { ChatChattersResult, ExtraWindow, StreamInfo } from "@showsteward/protocol";

export type SaidBetweenWindows =
  /** Get Chatters' last answer, from the dashboard, which is the one that asks (chat/chatters-feed.ts). */
  | { what: "chatters"; answer: ChatChattersResult | null; busy: boolean }
  /** An extra window wants the chatters; `fresh`: somebody opened the list or pressed Refresh. */
  | { what: "chatters-wanted"; fresh: boolean }
  /** What Twitch has for this account's stream; `saved`: just changed in the window that says so. */
  | { what: "stream-info"; account: string; info: StreamInfo; saved: boolean }
  /** The streamer deleted this window in the window itself: the dashboard says so, with Undo. */
  | { what: "window-deleted"; window: ExtraWindow; at: number }
  /** It could not be deleted after all. */
  | { what: "window-kept"; id: string };

type Said<W extends SaidBetweenWindows["what"]> = Extract<SaidBetweenWindows, { what: W }>;

const listeners = new Set<(said: SaidBetweenWindows) => void>();
let channel: BroadcastChannel | null = null;
function open(): BroadcastChannel {
  if (channel) return channel;
  channel = new BroadcastChannel("showsteward.windows");
  channel.onmessage = (event: MessageEvent<SaidBetweenWindows>) => {
    for (const listener of [...listeners]) listener(event.data);
  };
  return channel;
}

/** Tells the app's other windows. This window doesn't hear itself. */
export function tellWindows(said: SaidBetweenWindows): void {
  open().postMessage(said);
}

/** Hears one thing the other windows say. Returns an unsubscribe function. */
export function hearWindows<W extends SaidBetweenWindows["what"]>(what: W, listener: (said: Said<W>) => void): () => void {
  open();
  const hear = (said: SaidBetweenWindows): void => {
    if (said.what === what) listener(said as Said<W>);
  };
  listeners.add(hear);
  return () => void listeners.delete(hear);
}
