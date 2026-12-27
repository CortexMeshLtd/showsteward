/**
 * The web player's only way out: everything its panel asks the network for comes through here (a proxy
 * on 127.0.0.1, set on the panel's session), so a site can't reach this computer, ShowSteward's own
 * server or anything on the local network, whatever it tries: a page's requests, sockets, WebRTC's
 * servers, or a name that answers with a private address (DNS rebinding). The name is looked up here
 * and the connection made to the address that was checked.
 *
 * Only tunnels (CONNECT), which is how a browser sends https and wss through a proxy. A plain http
 * request is refused. What is in the tunnel stays between the site and the panel.
 */
import { lookup, type LookupAddress } from "node:dns";
import http from "node:http";
import net from "node:net";
import { networkInterfaces } from "node:os";
import { isPublicHost } from "@showsteward/protocol";
import { isPublicAddress, type Interfaces } from "./addresses.js";

export interface GateOptions {
  /** Every address of a name (tests give their own). */
  lookupAll?: (host: string, done: (error: Error | null, addresses: LookupAddress[]) => void) => void;
  interfaces?: () => Interfaces;
  /** A test run: nothing is let out at all, so no real site is ever asked for anything. */
  shut?: boolean;
  /** Tests: where a checked connection really goes. */
  connect?: (options: net.TcpNetConnectOpts) => net.Socket;
  log?: (message: string) => void;
}

export interface Gate {
  readonly port: number;
  close(): void;
}

const REFUSED = "HTTP/1.1 403 Forbidden\r\nconnection: close\r\ncontent-length: 0\r\n\r\n";
const UNREACHABLE = "HTTP/1.1 502 Bad Gateway\r\nconnection: close\r\ncontent-length: 0\r\n\r\n";
const CONNECT_WITHIN_MS = 30_000;

/** "www.example.com:443" as a tunnel's target, or null. */
export function tunnelTarget(target: string | undefined): { host: string; port: number } | null {
  const m = /^([a-z0-9.-]{1,253}):(\d{1,5})$/i.exec(target ?? "");
  if (!m) return null; // an IPv6 address in brackets too: a site has a name
  const port = Number(m[2]);
  return port > 0 && port < 65_536 && isPublicHost(m[1]!) ? { host: m[1]!, port } : null;
}

/** The one gate, started when first asked for. One that did not start is tried again the next time. */
export function oneGate(start: () => Promise<Gate>): { get(): Promise<Gate>; close(): void } {
  let gate: Promise<Gate> | null = null;
  return {
    get() {
      if (gate) return gate;
      const starting = start();
      gate = starting;
      starting.catch(() => (gate = null));
      return starting;
    },
    close: () => void gate?.then((g) => g.close()).catch(() => undefined),
  };
}

export function startGate(options: GateOptions = {}): Promise<Gate> {
  const lookupAll =
    options.lookupAll ??
    ((host, done) =>
      lookup(host, { all: true }, (error, addresses) => {
        done(error, addresses);
      }));
  const interfaces = options.interfaces ?? networkInterfaces;
  const connect = options.connect ?? ((to) => net.connect(to));
  const sockets = new Set<net.Socket>();
  const keep = (socket: net.Socket): void => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  };

  const server = http.createServer((_request, response) => response.writeHead(403, { connection: "close" }).end());
  server.on("connection", keep);
  server.on("connect", (request, client: net.Socket, early) => {
    client.on("error", () => client.destroy());
    const target = options.shut ? null : tunnelTarget(request.url);
    if (!target) {
      options.log?.(`The web player's page was not let through to ${String(request.url).slice(0, 100)}`);
      return void client.end(REFUSED);
    }
    lookupAll(target.host, (error, addresses) => {
      if (client.destroyed) return;
      if (error || addresses.length === 0) return void client.end(UNREACHABLE);
      const own = interfaces();
      // One private address among them is enough to refuse: a name that says both is trying something.
      if (!addresses.every((a) => isPublicAddress(a.address, own))) {
        options.log?.(`${target.host} answered with an address on this computer's network, so the web player was not let through`);
        return void client.end(REFUSED);
      }
      const out = connect({
        host: target.host,
        port: target.port,
        autoSelectFamily: true,
        // The addresses just checked, not a second answer.
        lookup: (_host, asked, done) => {
          if (asked.all) done(null, addresses);
          else done(null, addresses[0]!.address, addresses[0]!.family);
        },
      });
      keep(out);
      let open = false;
      const slow = setTimeout(() => out.destroy(), CONNECT_WITHIN_MS);
      out.once("connect", () => {
        open = true;
        clearTimeout(slow);
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (early.length > 0) out.write(early);
        out.pipe(client);
        client.pipe(out);
      });
      out.on("error", () => out.destroy());
      out.once("close", () => {
        clearTimeout(slow);
        if (open || client.destroyed) client.destroy();
        else client.end(UNREACHABLE);
      });
      client.once("close", () => out.destroy());
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      server.on("error", () => undefined);
      resolve({
        port: (server.address() as net.AddressInfo).port,
        close() {
          server.close();
          for (const socket of sockets) socket.destroy();
        },
      });
    });
  });
}
