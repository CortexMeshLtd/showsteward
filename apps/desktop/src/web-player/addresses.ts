/** Which network addresses are out on the internet. Everything else is this computer, its network, or nobody's. */
import { BlockList, isIP } from "node:net";
import type { NetworkInterfaceInfo } from "node:os";

/** Not the public internet (IANA's special-purpose registries). */
const V4: readonly [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
];
/** Inside the public range (2000::/3), but another address in disguise or an example. */
const V6: readonly [string, number][] = [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
];

const blocked = new BlockList();
for (const [net, prefix] of V4) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of V6) blocked.addSubnet(net, prefix, "ipv6");
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export type Interfaces = NodeJS.Dict<NetworkInterfaceInfo[]>;

/**
 * Whether a connection to this address leaves this network. With IPv6 a home's own devices have
 * public-looking addresses, so anything on the same network as one of this computer's counts as here.
 */
export function isPublicAddress(address: string, own: Interfaces): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  const kind = family === 4 ? "ipv4" : "ipv6";
  if (blocked.check(address, kind) || (family === 6 && !publicV6.check(address, "ipv6"))) return false;
  const here = new BlockList();
  for (const { address: mine, family: its } of Object.values(own).flatMap((list) => list ?? [])) {
    // Only this address's own kind: a BlockList reads an IPv4 address as IPv6 too (::ffff:1.2.3.4), and
    // the /64 around every computer's own ::1 holds all of those, so every site would count as here.
    if (its === "IPv4" && family === 4) here.addAddress(mine, "ipv4");
    else if (its === "IPv6" && family === 6) here.addSubnet(mine.replace(/%.*$/, ""), 64, "ipv6");
  }
  return !here.check(address, kind);
}
