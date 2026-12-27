/**
 * One request to addresses already looked up and checked (web-request.ts). A name can give one address when it is asked
 * about and another a moment later, so the connection is made to the very addresses that were judged, and is never one kept
 * open from before.
 */
import { lookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { networkInterfaces } from "node:os";
import { createBrotliDecompress, createUnzip } from "node:zlib";
import type { Readable } from "node:stream";

/** An IP address and its kind, as Node's own lookup gives it. */
export interface HostAddress {
  address: string;
  family: number;
}

/** This computer, home and work networks, shared ones such as Tailscale's, link-local ones, and nobody's web server. */
const HOME_V4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  HOME_V4.addSubnet(net, bits);
/** The internet's part of IPv6. An IPv4 address written as IPv6 is outside it, or in the ranges below. */
const PUBLIC_V6 = new BlockList();
PUBLIC_V6.addSubnet("2000::", 3, "ipv6");
const WRAPPED_V4 = new BlockList();
WRAPPED_V4.addSubnet("2001::", 32, "ipv6");
WRAPPED_V4.addSubnet("2002::", 16, "ipv6");

/** On the same IPv6 network as this PC: at home those look like any other address on the internet. */
function besideThisPc(address: string): boolean {
  const here = new BlockList();
  for (const list of Object.values(networkInterfaces()))
    for (const { address: own, family } of list ?? []) if (family === "IPv6" && PUBLIC_V6.check(own, "ipv6")) here.addSubnet(own, 64, "ipv6");
  return here.check(address, "ipv6");
}

/** Whether an address is this PC, one on the streamer's own network, or a link-local one. What can't be read counts as one. */
export function isAtHome(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return HOME_V4.check(address);
  return kind !== 6 || !PUBLIC_V6.check(address, "ipv6") || WRAPPED_V4.check(address, "ipv6") || besideThisPc(address);
}

/** Every address the host of a URL has now. */
export async function addressesOf(url: string): Promise<HostAddress[]> {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  const family = isIP(host);
  return family ? [{ address: host, family }] : lookup(host, { all: true });
}

export interface WebHop {
  method: string;
  headers: readonly (readonly [string, string])[];
  body?: string;
  signal: AbortSignal;
}

export interface WebHopAnswer {
  status: number;
  statusText: string;
  location: string | null;
  /** The reply, read as it comes. Destroying it closes the connection. */
  body: Readable;
}

/** Unpacked when the site packed it without being asked to. */
function unpacked(answer: IncomingMessage): Readable {
  const how = answer.headers["content-encoding"]?.trim().toLowerCase();
  const unpack = how === "br" ? createBrotliDecompress() : how === "gzip" || how === "x-gzip" || how === "deflate" ? createUnzip() : null;
  if (!unpack) return answer;
  answer.on("error", (err) => unpack.destroy(err));
  unpack.on("close", () => answer.destroy());
  return answer.pipe(unpack);
}

/** Sends one request to `addresses` and no other; the site's name is still the one asked for, and checked against its certificate. */
export function sendTo(url: string, addresses: readonly HostAddress[], hop: WebHop): Promise<WebHopAnswer> {
  const to = new URL(url);
  // As fetch reads them: a header that can't be sent throws a TypeError that says so, and two of one name are joined.
  const headers = new Headers(hop.headers.map(([name, value]): [string, string] => [name, value]));
  if (!headers.has("accept")) headers.set("accept", "*/*");
  if (!headers.has("user-agent")) headers.set("user-agent", "node");
  if (!headers.has("accept-encoding")) headers.set("accept-encoding", "identity");
  if (hop.body !== undefined || !["GET", "HEAD", "DELETE"].includes(hop.method)) headers.set("content-length", String(Buffer.byteLength(hop.body ?? "")));
  const pinned: LookupFunction = (_host, options, done) => {
    if (options.all) return done(null, [...addresses]);
    const [first] = addresses;
    if (first) done(null, first.address, first.family);
    else done(Object.assign(new Error("no address"), { code: "ENOTFOUND" }), "");
  };
  return new Promise((resolve, reject) => {
    const send = to.protocol === "https:" ? httpsRequest : httpRequest;
    const request = send(to, {
      method: hop.method,
      headers: Object.fromEntries(headers),
      // Never one kept from before: that may lead to another address than these.
      agent: false,
      lookup: pinned,
      signal: hop.signal,
    });
    request.on("error", reject);
    request.on("response", (answer) =>
      resolve({
        status: answer.statusCode ?? 0,
        statusText: answer.statusMessage ?? "",
        location: answer.headers.location ?? null,
        body: unpacked(answer),
      }),
    );
    request.end(hop.body);
  });
}
