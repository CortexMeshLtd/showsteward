/**
 * The internet of a scenario: every site is on one server in this process, and no name is ever looked up for real. The web
 * player's gate (apps/desktop/src/web-player/gate.ts) lets out to here, and this keeps what was reached.
 */
import type { LookupAddress } from "node:dns";
import http from "node:http";
import net from "node:net";
import type { GateOptions } from "../../../apps/desktop/src/web-player/gate.js";

/** Out on the internet, as far as an address can say. */
const PUBLIC = "93.184.216.34";
/** This computer's own on its network at home. */
const MINE = { address: "192.168.0.2", family: "IPv4" };
/** How long a site that answers slowly takes, in ms. */
export const SLOWLY = 3_000;

type Trouble = "refuses" | "never answers" | "is slow";

export class Internet {
  online = true;
  /** Everything a connection was made to, by the address that was really used. */
  readonly reached: { host: string; address: string; port: number }[] = [];
  readonly trouble = new Map<string, Trouble>();
  /** Names whose owner has them answer with another address than one on the internet. */
  readonly names = new Map<string, string>();
  /** The files a site hands out to keep, by their address. */
  readonly files = new Set<string>();
  private server: http.Server | null = null;

  /** What the gate is started with. */
  readonly forGate: Required<Pick<GateOptions, "lookupAll" | "interfaces" | "connect">> = {
    interfaces: () => ({ home: [MINE] }) as unknown as ReturnType<NonNullable<GateOptions["interfaces"]>>,
    lookupAll: (host, done) => {
      if (!this.online) return done(new Error(`getaddrinfo ENOTFOUND ${host}`), []);
      const address = this.addressOf(host);
      done(null, [{ address, family: net.isIP(address) } satisfies LookupAddress]);
    },
    connect: (to) => {
      let address = "";
      to.lookup!(to.host!, { all: true }, (_error, found) => (address = (found as LookupAddress[])[0]!.address));
      return this.connect(to.host!, address, to.port);
    },
  };

  private addressOf = (host: string): string => (net.isIP(host) ? host : host === "localhost" ? "127.0.0.1" : (this.names.get(host) ?? PUBLIC));
  connect(host: string, address: string, port: number): net.Socket {
    this.reached.push({ host, address, port });
    const trouble = this.trouble.get(host);
    if (trouble !== "refuses" && trouble !== "never answers" && port === 443) return net.connect((this.server!.address() as net.AddressInfo).port, "127.0.0.1");
    const socket = new net.Socket();
    if (trouble !== "never answers") process.nextTick(() => socket.destroy(new Error("connect ECONNREFUSED")));
    return socket;
  }
  /** With nothing in between: what a session does that isn't told to use the gate. */
  straight(host: string, port: number): net.Socket {
    return this.connect(host, this.addressOf(host), port);
  }

  async start(): Promise<void> {
    if (this.server) return;
    const server = http.createServer((request, response) => {
      const address = `https://${request.headers.host}${request.url}`;
      const answer = (): void => {
        response.writeHead(200, { connection: "close", ...(this.files.has(address) ? { "content-disposition": "attachment" } : {}) });
        response.end(address);
      };
      if (this.trouble.get(request.headers.host ?? "") === "is slow") setTimeout(answer, SLOWLY);
      else answer();
    });
    this.server = server;
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  }
  stop(): void {
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
  }
}
