/**
 * Every answer the window process gives a page is registered here, and nowhere else (trusted.unit.test.ts holds the
 * other files to that): who is asking is checked first, so a handler can't be added without the check.
 */
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { isTrustedPageUrl } from "./allow-list.js";
import type { BridgeResponse } from "./api.js";

/** The top frame of a window showing the app's own page. */
export function trusted(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  return frame !== null && frame === event.sender.mainFrame && isTrustedPageUrl(frame.url);
}

export const refuse = (code: string, message: string): BridgeResponse => ({ ok: false, error: { code, message } });

/** An error as the page is told it, with its code when it has one. */
export const failed = (err: unknown): BridgeResponse => {
  const { code = "internal", message = String(err) } = err as { code?: string; message?: string };
  return refuse(code, message);
};

type Answer<T> = T | Promise<T>;

/** Answers a page that isn't always the app's own: `who` says who is asking, or null for a caller that is refused. */
export function handleFrom<Who>(
  channel: string,
  who: (event: IpcMainInvokeEvent) => Who | null,
  refusal: string,
  run: (asking: Who, ...args: unknown[]) => Answer<BridgeResponse>,
): void {
  ipcMain.handle(channel, async (event, ...args: unknown[]): Promise<BridgeResponse> => {
    const asking = who(event);
    if (asking === null) return refuse("forbidden", refusal);
    try {
      return await run(asking, ...args);
    } catch (err) {
      return failed(err);
    }
  });
}

/** Answers the app's own pages; any other caller is refused, and an error goes back as an answer. */
export function handle(channel: string, run: (event: IpcMainInvokeEvent, ...args: unknown[]) => Answer<BridgeResponse>): void {
  handleFrom(channel, (event) => (trusted(event) ? event : null), "Only the app's own pages may use the bridge.", run);
}

/** For the few that answer with a state of their own: any caller but the app's own pages is told `nothing`. */
export function handleState<T>(channel: string, nothing: T, run: (event: IpcMainInvokeEvent) => T): void {
  ipcMain.handle(channel, (event): T => (trusted(event) ? run(event) : nothing));
}

/** Hears what the app's own pages say and wait for no answer to; anyone else isn't heard. */
export function listen(channel: string, run: (event: IpcMainEvent, ...args: unknown[]) => void): void {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    if (trusted(event)) run(event, ...args);
  });
}

/** Stops answering and hearing on these channels. */
export function stopHandling(channels: readonly string[]): void {
  for (const channel of channels) {
    ipcMain.removeHandler(channel);
    ipcMain.removeAllListeners(channel);
  }
}
