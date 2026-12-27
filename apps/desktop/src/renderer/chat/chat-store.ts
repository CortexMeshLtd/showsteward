/**
 * The chat lines the window keeps, followed from the start (app.tsx), so they are there when the
 * Chat view opens, plus what the view remembers while another screen shows: whether it was
 * reading the newest line, the "New messages" button, and what was being typed.
 */
import type { ChatPanelLogChange } from "@showsteward/protocol";
import { applyChatLog, emptyChatLines, type ChatLines, type ChatLinesUpdate } from "./chat-format.js";

/** The view on screen, told about each change before it is drawn (removed lines are still there). */
export interface ChatViewHook {
  beforeDraw(update: ChatLinesUpdate): void;
}

export class ChatStore {
  readonly lines: ChatLines = emptyChatLines();
  version = 0;
  /** At the newest line (or not reading further up). */
  pinned = true;
  /** The "New messages below" button shows. */
  jump = false;
  draft = "";
  view: ChatViewHook | null = null;
  private readonly listeners = new Set<() => void>();

  apply(change: ChatPanelLogChange): void {
    const update = applyChatLog(this.lines, change);
    if (this.view) this.view.beforeDraw(update);
    else if (!update.replaced && !this.pinned && update.added.length > 0) this.jump = true;
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;
}
