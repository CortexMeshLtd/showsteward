/**
 * A small mDNS browser (RFC 6762, 6763) for finding a Hue Bridge (`_hue._tcp`) and Home Assistant
 * (`_home-assistant._tcp`) on the home network (decision record 63). No library: Node's own `dgram`.
 *
 * One question is asked from a port of our own on each IPv4 network card, which makes it a "one-shot" query:
 * responders answer to that port directly (RFC 6762 6.7), so ShowSteward never needs port 5353, which another
 * program (Bonjour, a browser) may hold. Answers are gathered for a short time and read strictly: a packet that
 * doesn't parse is dropped whole.
 */
import { createSocket, type Socket } from "node:dgram";
import { networkInterfaces } from "node:os";

/** One service found: its instance name, host, port, IPv4 addresses and TXT record. */
export interface MdnsService {
  /** "Philips Hue - 1A2B3C", "Home". */
  instance: string;
  /** "Philips-hue.local". */
  host: string;
  port: number;
  addresses: string[];
  txt: Record<string, string>;
}

/** Asks for `service` ("_hue._tcp") for `timeoutMs` and gives what answered. Never throws. */
export type MdnsBrowse = (service: string, timeoutMs: number) => Promise<MdnsService[]>;

const MDNS_ADDRESS = "224.0.0.251";
const MDNS_PORT = 5353;
const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33 } as const;

/** A DNS question for `name`'s PTR records. */
export function mdnsQuery(name: string): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(1, 4); // one question
  const question = Buffer.concat([encodeName(name), Buffer.from([0, TYPE.PTR, 0, 1])]);
  return Buffer.concat([header, question]);
}

function encodeName(name: string): Buffer {
  const parts = name.replace(/\.$/, "").split(".");
  const out: Buffer[] = [];
  for (const part of parts) {
    const bytes = Buffer.from(part, "utf8");
    if (bytes.length === 0 || bytes.length > 63) throw new Error(`bad DNS label in ${name}`);
    out.push(Buffer.from([bytes.length]), bytes);
  }
  out.push(Buffer.from([0]));
  return Buffer.concat(out);
}

export interface DnsRecord {
  name: string;
  type: number;
  /** PTR: the name pointed to. SRV: target, port. TXT: key=value. A: an address. */
  data: { ptr?: string; target?: string; port?: number; txt?: Record<string, string>; address?: string };
}

/** Reads a name at `offset`, following compression pointers; throws on anything malformed. */
function readName(buf: Buffer, offset: number): { name: string; next: number } {
  const labels: string[] = [];
  let at = offset;
  let next = -1;
  for (let jumps = 0; jumps < 20;) {
    if (at >= buf.length) throw new Error("name runs past the packet");
    const len = buf[at]!;
    if (len === 0) {
      if (next < 0) next = at + 1;
      return { name: labels.join("."), next };
    }
    if ((len & 0xc0) === 0xc0) {
      if (at + 1 >= buf.length) throw new Error("bad pointer");
      if (next < 0) next = at + 2;
      at = ((len & 0x3f) << 8) | buf[at + 1]!;
      jumps++;
      continue;
    }
    if ((len & 0xc0) !== 0) throw new Error("bad label");
    if (at + 1 + len > buf.length) throw new Error("label runs past the packet");
    labels.push(buf.toString("utf8", at + 1, at + 1 + len));
    at += 1 + len;
  }
  throw new Error("too many pointers");
}

/** The answer, authority and additional records of a DNS response. Throws on anything malformed. */
export function parseDnsResponse(buf: Buffer): DnsRecord[] {
  if (buf.length < 12) throw new Error("too short");
  const flags = buf.readUInt16BE(2);
  if ((flags & 0x8000) === 0) return []; // a question, not an answer
  const qd = buf.readUInt16BE(4);
  const total = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10);
  let at = 12;
  for (let i = 0; i < qd; i++) at = readName(buf, at).next + 4;
  const records: DnsRecord[] = [];
  for (let i = 0; i < total; i++) {
    const { name, next } = readName(buf, at);
    if (next + 10 > buf.length) throw new Error("record runs past the packet");
    const type = buf.readUInt16BE(next);
    const length = buf.readUInt16BE(next + 8);
    const start = next + 10;
    const end = start + length;
    if (end > buf.length) throw new Error("record data runs past the packet");
    const record: DnsRecord = { name, type, data: {} };
    if (type === TYPE.PTR) record.data.ptr = readName(buf, start).name;
    else if (type === TYPE.SRV && length >= 7) {
      record.data.port = buf.readUInt16BE(start + 4);
      record.data.target = readName(buf, start + 6).name;
    } else if (type === TYPE.A && length === 4) record.data.address = `${buf[start]}.${buf[start + 1]}.${buf[start + 2]}.${buf[start + 3]}`;
    else if (type === TYPE.TXT) {
      const txt: Record<string, string> = {};
      for (let p = start; p < end;) {
        const l = buf[p]!;
        const entry = buf.toString("utf8", p + 1, Math.min(p + 1 + l, end));
        const eq = entry.indexOf("=");
        if (entry.length > 0) txt[(eq < 0 ? entry : entry.slice(0, eq)).toLowerCase()] = eq < 0 ? "" : entry.slice(eq + 1);
        p += 1 + l;
      }
      record.data.txt = txt;
    }
    records.push(record);
    at = end;
  }
  return records;
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The services of `service` ("_hue._tcp.local") named in these records. */
export function servicesFrom(records: readonly DnsRecord[], service: string): MdnsService[] {
  const found = new Map<string, MdnsService>();
  for (const ptr of records.filter((r) => r.type === TYPE.PTR && same(r.name, service) && r.data.ptr)) {
    const full = ptr.data.ptr!;
    const srv = records.find((r) => r.type === TYPE.SRV && same(r.name, full));
    if (!srv?.data.target || !srv.data.port) continue;
    const host = srv.data.target;
    const addresses = [...new Set(records.filter((r) => r.type === TYPE.A && same(r.name, host) && r.data.address).map((r) => r.data.address!))];
    const txt = records.find((r) => r.type === TYPE.TXT && same(r.name, full))?.data.txt ?? {};
    const suffix = `.${service}`;
    const instance = full.toLowerCase().endsWith(suffix.toLowerCase()) ? full.slice(0, full.length - suffix.length) : full;
    found.set(full.toLowerCase(), { instance, host, port: srv.data.port, addresses, txt });
  }
  return [...found.values()];
}

/** The IPv4 addresses of this PC's network cards, leaving out its own (127.0.0.1). */
function localAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i): i is NonNullable<typeof i> => !!i && i.family === "IPv4" && !i.internal)
    .map((i) => i.address);
}

/** The real browser, on every IPv4 network card. */
export const mdnsBrowse: MdnsBrowse = (service, timeoutMs) =>
  new Promise((resolve) => {
    const name = `${service.replace(/\.local\.?$/, "")}.local`;
    const records: DnsRecord[] = [];
    const sockets: Socket[] = [];
    let query: Buffer;
    try {
      query = mdnsQuery(name);
    } catch {
      resolve([]);
      return;
    }
    for (const address of localAddresses()) {
      const socket = createSocket({ type: "udp4", reuseAddr: true });
      sockets.push(socket);
      socket.on("error", () => socket.close());
      socket.on("message", (msg) => {
        try {
          records.push(...parseDnsResponse(msg));
        } catch {
          // Not a DNS answer we can read: dropped whole.
        }
      });
      socket.bind(0, address, () => {
        try {
          socket.setMulticastInterface(address);
          socket.send(query, MDNS_PORT, MDNS_ADDRESS);
        } catch {
          socket.close();
        }
      });
    }
    setTimeout(() => {
      for (const socket of sockets) {
        try {
          socket.close();
        } catch {
          // already closed
        }
      }
      resolve(servicesFrom(records, name));
    }, timeoutMs).unref();
  });
