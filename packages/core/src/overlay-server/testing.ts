/** For tests: the connection of an overlay page that OBS has open, for the real player (packages/player) to run on with no browser. */
import WebSocket from "ws";

/** How OBS shows its own pages to a server. */
export const OBS_BROWSER = "Mozilla/5.0 Chrome/127.0.0.0 OBS/32.0.1 Safari/537.36";

export interface ObsSocketHandlers {
  open(): void;
  message(data: unknown): void;
  close(code: number, reason: string): void;
}

/**
 * `address`: the source's, as OBS has it. `browser`: what has the page open, where that isn't OBS. `from`: whose page it says it is, where
 * that isn't its own address; null for one that doesn't say.
 */
export function openObsSocket(
  address: string,
  handlers: ObsSocketHandlers,
  browser = OBS_BROWSER,
  from: string | null = new URL(address).origin,
): { send(text: string): void; close(code?: number, reason?: string): void } {
  const { host, searchParams } = new URL(address);
  const socket = new WebSocket(`ws://${host}/feed`, searchParams.get("key") ?? [], {
    headers: { ...(from === null ? {} : { origin: from }), "user-agent": browser },
  });
  socket.on("open", () => handlers.open());
  socket.on("message", (data: Buffer) => handlers.message(data.toString()));
  socket.on("close", (code, reason) => handlers.close(code, reason.toString()));
  // It is always followed by a close.
  socket.on("error", () => undefined);
  return { send: (text) => socket.send(text), close: () => socket.terminate() };
}
