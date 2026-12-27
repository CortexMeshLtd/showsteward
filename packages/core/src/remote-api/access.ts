/**
 * Who may reach the Remote API (pure, so it is tested alone):
 * - Host header: exactly one of the listener's own names with its port. A web page can't make a
 *   browser send a Host it does not own, so this stops DNS rebinding.
 * - Origin: none (an app, the Stream Deck or Loupedeck plugin, curl), or this listener's own origin (the web
 *   deck page it serves). Any other origin is a web page somewhere else: refused.
 * - The LAN listener answers only addresses on the home network, never the internet.
 */
import { isIP } from "node:net";

/** A Host header naming one of `names` at `port`, and nothing else. */
export function hostAllowed(host: string | undefined, port: number | null, names: readonly string[]): boolean {
  if (!host || port === null) return false;
  const lower = host.toLowerCase();
  return names.some((name) => lower === `${name.toLowerCase()}:${port}`);
}

/** No Origin, or exactly `http://<the Host it was sent to>`. "null" and every other origin are refused. */
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (origin === undefined) return true;
  if (!host) return false;
  return origin.toLowerCase() === `http://${host.toLowerCase()}`;
}

/** Loopback, private (RFC 1918), link-local and unique-local addresses: this PC and the home network. */
export function isHomeAddress(address: string | undefined): boolean {
  if (!address) return false;
  let ip = address;
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (isIP(ip) === 4) {
    const [a = -1, b = -1] = ip.split(".").map(Number);
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (isIP(ip) === 6) {
    const lower = ip.toLowerCase();
    return lower === "::1" || lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb") || /^f[cd]/.test(lower);
  }
  return false;
}

/** This PC's IPv4 addresses on the home network, from the system's list of interfaces. */
export function lanAddresses(interfaces: NodeJS.Dict<{ address: string; family: string | number; internal: boolean }[]>): string[] {
  const found: string[] = [];
  for (const list of Object.values(interfaces)) {
    for (const entry of list ?? []) {
      const v4 = entry.family === "IPv4" || entry.family === 4;
      if (v4 && !entry.internal && isHomeAddress(entry.address) && !found.includes(entry.address)) found.push(entry.address);
    }
  }
  return found.slice(0, 16);
}
