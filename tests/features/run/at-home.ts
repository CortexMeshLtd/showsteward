/**
 * The network at home, and the sites outside it, in a story about my lights, web requests and programs. Every address there is one
 * on 127.0.0.1 really: a connection ShowSteward makes to "192.168.1.20" or "board.example" is led to whatever the story has put
 * there, and one to anything else is refused. So the app asks for the address a person would type, and nothing real is ever reached.
 */
import { EventEmitter } from "node:events";
import { createServer as createHttp, request as httpRequest, type IncomingMessage, type RequestListener, type Server } from "node:http";
import { createServer as createHttps, request as httpsRequest } from "node:https";
import type { LookupAddress } from "node:dns";
import { isIP, Socket, type AddressInfo } from "node:net";
import path from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import type { CoreDeps } from "../../../packages/core/src/app/core-deps.js";
import { PRETEND_HA_CERTS } from "../../../packages/core/src/home-assistant/testing.js";
import type { MdnsBrowse, MdnsService } from "../../../packages/core/src/lights/index.js";
import { SITES_CERT } from "./sites-cert.js";
import type { World } from "./world.js";

type Connect = (this: Socket, ...args: unknown[]) => Socket;
interface Asked {
  host?: string;
  port?: number | string;
  path?: string;
  lookup?: (host: string, options: { all: true }, done: (err: Error | null, found: string | LookupAddress[]) => void) => void;
}
/** Signify's. */
const FINDER = "discovery.meethue.com";
const HERE = /^(localhost|127\.|::1$)/;
/** Where a site is, by its address: "https://board.example", "192.168.1.20". */
export function whereIs(address: string): { host: string; port: number; secure: boolean } {
  const url = new URL(/^\w+:\/\//.test(address) ? address : `https://${address}`);
  const secure = url.protocol === "https:";
  return { host: url.hostname, port: Number(url.port) || (secure ? 443 : 80), secure };
}
const listening = async (world: World, server: Server): Promise<number> => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  world.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return (server.address() as AddressInfo).port;
};

/** A request as a site got it. */
interface Got {
  method: string;
  headers: IncomingMessage["headers"];
  body: string;
}
/** One that isn't mine, or my router: it notes what it is asked, and answers as the story says. */
export class Site {
  readonly got: Got[] = [];
  private looked = 0;
  private status = 200;
  private words = "OK";
  private body = "";
  private after = 0;
  private silent = false;
  private on: string | null = null;
  away = false;
  /** "200 OK: 355 pounds", "404 Not Found", or "nothing" for one that never answers. */
  answers(said: string, after = 0): void {
    this.away = false;
    this.silent = said === "nothing";
    if (this.silent) return;
    const [, status, words, body = ""] = /^(\d{3}) ([^:]+)(?:: ([^]*))?$/.exec(said) ?? [];
    if (!status || !words) throw new Error(`A site answers "200 OK: its words" or "nothing", and never "${said}"`);
    Object.assign(this, { status: Number(status), words, body, after });
  }
  sendsOnTo(address: string): void {
    this.on = address;
  }
  /** What it got since the story last looked. */
  since(): Got[] {
    const since = this.got.slice(this.looked);
    this.looked = this.got.length;
    return since;
  }
  readonly listener: RequestListener = (request, response) => {
    if (this.away) return void request.socket.destroy();
    const parts: Buffer[] = [];
    request.on("data", (part: Buffer) => parts.push(part));
    request.on("end", () => {
      this.got.push({ method: request.method!, headers: request.headers, body: Buffer.concat(parts).toString("utf8") });
      if (this.silent) return;
      const answer = (): void => {
        response.statusMessage = this.words;
        if (this.on) response.writeHead(307, { location: this.on }).end();
        else response.writeHead(this.status, { "content-type": "text/plain" }).end(this.body);
      };
      if (this.after > 0) setTimeout(answer, this.after);
      else answer();
    });
  };
}

/** A program of mine that ShowSteward has started. Nothing is run: it is open until the story says that it ends. */
export interface Started {
  file: string;
  args: readonly string[];
  startIn: string | undefined;
  open: boolean;
  /** For how long it has been. */
  since: () => number;
  ends: (code: number) => void;
}

/** What answers to a browser that looks round the network: a bridge, or a Home Assistant. */
export type Shown = Omit<MdnsService, "txt"> & { service: string; txt: Record<string, string> };

export class AtHome {
  /** By "address:port", the port it has on this computer. */
  private readonly places = new Map<string, number>();
  /** Each name's address. */
  private readonly names = new Map<string, string>();
  private readonly sites = new Map<string, Promise<Site>>();
  shown: Shown[] = [];
  /** What Signify's finder says is at home. */
  finder: { id: string; internalipaddress: string; port: number }[] = [];
  finderAsked = 0;
  readonly programs: Started[] = [];
  private looked = 0;
  /** Programs that aren't where they were. */
  readonly missing = new Set<string>();

  constructor(private readonly world: World) {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- it is put back as it was, and called on the socket it is for
    const real = Socket.prototype.connect as Connect;
    // The site's name is looked up here, never by the system: no look at another list, and none at the real network.
    const led = this.leads(real);
    Socket.prototype.connect = led;
    world.after(() => {
      Socket.prototype.connect = real;
    });
    trustSites();
  }
  async begins(): Promise<void> {
    // A story may have put things there before ShowSteward starts, and starts it more than once.
    if (this.names.has(FINDER)) return;
    const finder = createHttps(SITES_CERT, (_request, response) => {
      this.finderAsked++;
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(this.finder));
    });
    this.puts(`https://${FINDER}`, await listening(this.world, finder));
  }

  private leads(real: Connect): Connect {
    const { places, names } = this;
    return function (this: Socket, ...args: unknown[]) {
      // Node hands its own list of them on.
      const [first, ...more] = Array.isArray(args[0]) ? (args[0] as unknown[]) : args;
      const asked = (
        typeof first === "object" && first !== null ? first : { port: first, host: typeof more[0] === "string" ? more.shift() : undefined }
      ) as Asked;
      const { host, port, lookup, ...rest } = asked;
      // A named pipe. A request over http(s) has a path of null here.
      if (typeof asked.path === "string" || host === undefined || HERE.test(host)) return real.apply(this, args);
      const done = more.find((one) => typeof one === "function");
      const to = (address: string | undefined): void => {
        const place = address === undefined ? undefined : places.get(`${address}:${port}`);
        if (place !== undefined) {
          real.call(this, { ...rest, host: "127.0.0.1", port: place, autoSelectFamily: false }, ...(done ? [done] : []));
          return;
        }
        // A moment later, as the system has it.
        Object.assign(this, { connecting: true });
        process.nextTick(() => this.destroy(Object.assign(new Error(`connect ECONNREFUSED ${host}:${port}`), { code: "ECONNREFUSED" })));
      };
      if (isIP(host)) to(host);
      else if (lookup) lookup(host, { all: true }, (_err, found) => to(typeof found === "string" ? found : found?.[0]?.address));
      else to(names.get(host));
      return this;
    };
  }

  /** From now on it is there, and nothing else is. */
  puts(address: string, port: number): void {
    const { host, port: its } = whereIs(address);
    this.places.set(`${this.addressOf(host)}:${its}`, port);
  }
  takesAway(address: string): void {
    const { host, port } = whereIs(address);
    this.places.delete(`${this.addressOf(host)}:${port}`);
  }
  /** A name at home has an address there; any other has one on the internet, of those that are nobody's. */
  private addressOf(host: string): string {
    if (isIP(host)) return host;
    const has = this.names.get(host) ?? `${host.endsWith(".local") ? "192.168.1" : "203.0.113"}.${100 + this.names.size}`;
    this.names.set(host, has);
    return has;
  }

  /** The site at that address, there from the first time a story speaks of it. */
  site(address: string, own = false): Promise<Site> {
    const { host, port, secure } = whereIs(address);
    const name = `${secure ? "https" : "http"}://${host}:${port}`;
    const has = this.sites.get(name) ?? this.opens(name, secure, own);
    this.sites.set(name, has);
    return has;
  }
  private async opens(name: string, secure: boolean, own: boolean): Promise<Site> {
    const site = new Site();
    const server = secure ? createHttps(own ? PRETEND_HA_CERTS.home : SITES_CERT, site.listener) : createHttp(site.listener);
    this.puts(name, await listening(this.world, server));
    return site;
  }
  private askedBefore = 0;
  /** How much all of them were asked since the story last looked. */
  async newlyAsked(): Promise<number> {
    const all = (await Promise.all(this.sites.values())).reduce((sum, { got }) => sum + got.length, 0);
    const since = all - this.askedBefore;
    this.askedBefore = all;
    return since;
  }

  // ------------------------------------------------------------ what the app has in place of the real ones

  private readonly browse: MdnsBrowse = async (service, timeoutMs) => {
    // It listens for as long as it is given.
    // eslint-disable-next-line showsteward/no-real-waiting -- in the scenario's pretend time: how long it listens
    await new Promise((resolve) => setTimeout(resolve, timeoutMs));
    return this.shown.filter((one) => one.service === service);
  };
  private readonly starts = ((file: string, args: readonly string[], options: { cwd?: string } = {}) => {
    const program = Object.assign(new EventEmitter(), { pid: 1, stdout: null, stderr: null, stdin: null, unref: () => undefined, kill: () => true });
    const name = path.win32.basename(file);
    if (this.missing.has(name)) {
      setImmediate(() => program.emit("error", Object.assign(new Error(`spawn ${file} ENOENT`), { code: "ENOENT" })));
      return program;
    }
    const at = this.world.time.now();
    const started: Started = {
      file: name,
      args,
      startIn: options.cwd,
      since: () => this.world.time.now() - at,
      open: true,
      ends: (code) => {
        started.open = false;
        program.emit("exit", code, null);
      },
    };
    this.programs.push(started);
    setImmediate(() => program.emit("spawn"));
    return program;
  }) as unknown as NonNullable<CoreDeps["programs"]>;
  /** The programs started since the story last looked. */
  sinceStarted(): Started[] {
    const since = this.programs.slice(this.looked);
    this.looked = this.programs.length;
    return since;
  }
  readonly instead: Partial<CoreDeps> = {
    hue: "on",
    homeAssistant: "on",
    webRequests: "on",
    programs: this.starts,
    networkForTests: {
      browse: this.browse,
      addressesOf: (url) => {
        const host = new URL(url).hostname;
        const address = isIP(host) ? host : this.names.get(host);
        if (address) return Promise.resolve([{ address, family: 4 }]);
        return Promise.reject(Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" }));
      },
    },
  };
}

let trusts = false;
/** The sites' certificate is one that this computer trusts, as it does any site's: once in each run. */
function trustSites(): void {
  if (!trusts) setDefaultCACertificates([...getCACertificates("default"), SITES_CERT.cert]);
  trusts = true;
}

/** What my browser does with an address: it asks for the page, and says what is on it or where it sends me. */
export function browses(address: string): Promise<{ status: number; location: string | null; says: string }> {
  return new Promise((resolve, reject) => {
    // A person tells their browser to go on, where a Home Assistant at home has a certificate of its own.
    const asks = address.startsWith("https:") ? httpsRequest(address, { rejectUnauthorized: false, agent: false }) : httpRequest(address, { agent: false });
    asks.on("error", reject);
    asks.on("response", (answer) => {
      const parts: Buffer[] = [];
      answer.on("data", (part: Buffer) => parts.push(part));
      answer.on("end", () =>
        resolve({ status: answer.statusCode ?? 0, location: answer.headers.location ?? null, says: Buffer.concat(parts).toString("utf8") }),
      );
    });
    asks.end();
  });
}
