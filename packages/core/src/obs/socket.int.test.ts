import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { systemSchedule } from "../ports/index.js";
import { connectObs, ObsConnectError } from "./client.js";
import { SUBPROTOCOL } from "./protocol.js";
import { createWsSocketFactory } from "./socket.js";

/** The answer to the password "pw" with the salt "abc" and the challenge "xyz", worked out apart from the app. */
const RIGHT_ANSWER = "kPPB6ygZX6j/LzSwyKFzE55IjFZGAp9BC44WmPEBU1Y=";

/** A loopback stand-in for OBS: the real `ws` adapter against real sockets, no OBS. */
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const portOf = (server: { address(): AddressInfo | string | null }): number => (server.address() as AddressInfo).port;

function closeHttp(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = portOf(server);
  await closeHttp(server);
  return port;
}

const connect = (port: number, password: string | null) =>
  connectObs({ socket: createWsSocketFactory(), url: `ws://127.0.0.1:${port}`, password, eventSubscriptions: 0, schedule: systemSchedule, timeoutMs: 2_000 });

describe("obs socket over ws", () => {
  it("tells a closed port from another program, and completes the v5 handshake with a password", async () => {
    await expect(connect(await freePort(), null)).rejects.toMatchObject({ kind: "refused" });

    const http = createServer((_req, res) => res.writeHead(404).end("not here"));
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => closeHttp(http));
    const failure = await connect(portOf(http), null).catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(ObsConnectError);
    expect(failure).toMatchObject({ kind: "not-obs" });

    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0, handleProtocols: (protocols) => (protocols.has(SUBPROTOCOL) ? SUBPROTOCOL : false) });
    await new Promise<void>((resolve) => wss.once("listening", resolve));
    cleanups.push(() => new Promise((resolve) => wss.close(() => resolve())));
    wss.on("connection", (socket) => {
      socket.send(JSON.stringify({ op: 0, d: { obsWebSocketVersion: "5.7.6", rpcVersion: 1, authentication: { salt: "abc", challenge: "xyz" } } }));
      socket.on("message", (raw) => {
        const { op, d } = JSON.parse((raw as Buffer).toString("utf8")) as { op: number; d: Record<string, unknown> };
        if (op === 1) {
          if (d.authentication !== RIGHT_ANSWER) socket.close(4009, "Authentication failed.");
          else socket.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
        } else if (op === 6) {
          socket.send(
            JSON.stringify({
              op: 7,
              d: { requestType: d.requestType, requestId: d.requestId, requestStatus: { result: true, code: 100 }, responseData: { obsVersion: "33.0.3" } },
            }),
          );
        }
      });
    });
    const port = portOf(wss);
    await expect(connect(port, "wrong")).rejects.toMatchObject({ kind: "wrong-password", closeCode: 4009 });
    const session = await connect(port, "pw");
    expect(await session.request("GetVersion")).toEqual({ obsVersion: "33.0.3" });
    session.close();
    expect((await session.closed).code).toBe(1000);
  });
});
