import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { createNodeWebSocketConnect } from "./socket.js";

/** A local stand-in on 127.0.0.1: nothing here reaches Twitch. */
let server: WebSocketServer | null = null;
afterEach(async () => {
  for (const client of server?.clients ?? []) client.terminate();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

function record() {
  const seen: string[] = [];
  let closed!: (value: [number, string]) => void;
  const closing = new Promise<[number, string]>((resolve) => (closed = resolve));
  let closes = 0;
  const events = {
    onOpen: () => void seen.push("open"),
    onMessage: (text: string) => void seen.push(text),
    onClose: (code: number, reason: string) => {
      closes++;
      closed([code, reason]);
    },
  };
  return { seen, closing, events, closes: () => closes };
}

describe("eventsub socket (Node's WebSocket)", () => {
  it("reports open, text messages and the server's close code once; a refused connection closes once", async () => {
    server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    // Only the first is closed by the server.
    server.once("connection", (socket) => {
      socket.send(JSON.stringify({ metadata: { message_type: "session_welcome" } }));
      socket.close(4003, "connection unused");
    });

    const connect = createNodeWebSocketConnect();
    const a = record();
    connect(`ws://127.0.0.1:${port}/ws`, a.events);
    await expect(a.closing).resolves.toEqual([4003, "connection unused"]);
    expect(a.seen).toEqual(["open", '{"metadata":{"message_type":"session_welcome"}}']);

    // Closed by the client: one close, with the client's code.
    const b = record();
    const link = connect(`ws://127.0.0.1:${port}/ws`, b.events);
    link.close(1000);
    const [code] = await b.closing;
    expect([1000, 1006]).toContain(code); // 1006 if it closed before the handshake finished
    expect(b.closes()).toBe(1);

    // Nothing listening: onClose, never a throw.
    for (const client of server.clients) client.terminate();
    await new Promise((resolve) => server!.close(resolve));
    const c = record();
    connect(`ws://127.0.0.1:${port}/ws`, c.events);
    await expect(c.closing).resolves.toEqual([1006, expect.any(String)]);
    expect(c.seen).toEqual([]);
  });
});
