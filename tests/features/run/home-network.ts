/**
 * The devices that can call ShowSteward over a network, each from its own address. They are all in this process, so an address is
 * only what ShowSteward is told of whoever calls it. Nothing goes further than this computer.
 */
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { request, type OutgoingHttpHeaders } from "node:http";
import type { Socket } from "node:net";
import type { World } from "./world.js";

export interface Call {
  port: number;
  path: string;
  method?: "GET" | "POST";
  headers?: OutgoingHttpHeaders;
  /** Sent as JSON. */
  body?: unknown;
  /** Where it calls from. */
  address: string;
}
export interface Answer {
  status: number;
  type: string;
  text: string;
  /** The same as it came: a picture or a font is no text. */
  body: Buffer;
}

export class HomeNetwork {
  /** Who has which end of a call, by its port. */
  private readonly callers = new Map<number, string>();
  private isWatched = false;
  private devices = 0;
  constructor(private readonly world: World) {}

  /** One more device on my Wi-Fi. */
  address(): string {
    this.devices += 1;
    return `192.168.1.${20 + this.devices}`;
  }
  private watch(): void {
    if (this.isWatched) return;
    this.isWatched = true;
    const comes = (message: unknown): void => {
      const { socket } = message as { socket: Socket };
      const { remotePort, remoteAddress } = socket;
      Object.defineProperty(socket, "remoteAddress", { configurable: true, get: () => this.callers.get(remotePort!) ?? remoteAddress });
    };
    subscribe("net.server.socket", comes);
    this.world.after(() => unsubscribe("net.server.socket", comes));
  }
  /** What it is answered with, or null when nothing is there. */
  call(call: Call): Promise<Answer | null> {
    return this.world.time.during(this.asks(call), 50);
  }
  /** The same, for whoever goes on with something else until the answer comes. */
  asks({ port, path, method = "GET", headers = {}, body, address }: Call): Promise<Answer | null> {
    this.watch();
    const text = body === undefined ? undefined : JSON.stringify(body);
    return new Promise<Answer | null>((resolve, reject) => {
      const asked = request({
        host: "127.0.0.1",
        port,
        path,
        method,
        agent: false,
        headers: { ...(text === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }), ...headers },
      });
      asked.on("socket", (socket) => socket.once("connect", () => this.callers.set(socket.localPort!, address)));
      asked.on("error", (err: NodeJS.ErrnoException) => (err.code === "ECONNREFUSED" ? resolve(null) : reject(err)));
      asked.on("response", (answer) => {
        const parts: Buffer[] = [];
        answer.on("data", (part: Buffer) => parts.push(part));
        answer.on("end", () => {
          const all = Buffer.concat(parts);
          resolve({ status: answer.statusCode ?? 0, type: String(answer.headers["content-type"] ?? ""), text: all.toString("utf8"), body: all });
        });
      });
      asked.end(text);
    });
  }
}
