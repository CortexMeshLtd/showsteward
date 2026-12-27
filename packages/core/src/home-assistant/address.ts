/**
 * Home Assistant's address as the streamer types it (S-54): "homeassistant.local:8123", "192.168.1.20:8123",
 * "http://…", "https://…" or a Home Assistant Cloud address. Read with `new URL()`, as a browser would.
 *
 * The sign-in goes to this address, so it is https unless the streamer types http:// themselves (HA5-1), and
 * plain http is taken only for an address on the home network: there Home Assistant's own apps use it too, and
 * S-54 says it isn't encrypted. Nothing ShowSteward does sends the sign-in anywhere but the address shown.
 */

/** The address as ShowSteward keeps it ("https://homeassistant.local:8123"), or null when it can't be one. */
export function normaliseAddress(typed: string): string | null {
  let t = typed.trim();
  if (t === "") return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = `https://${t}`;
  let url: URL;
  try {
    url = new URL(t);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "" || url.hostname === "") return null;
  return `${url.protocol}//${url.host}`;
}

/** True for a plain http address: nothing on it is encrypted. */
export const isPlainHttp = (address: string): boolean => address.startsWith("http://");

const PRIVATE_V4 = [/^10\./, /^127\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./];
const HOME_NAMES = /\.(local|lan|home|internal|home\.arpa|localdomain)$/;

/**
 * True when the address is on this home network: a private or loopback IP address, a name with no dots
 * ("homeassistant"), or a name ending .local, .lan, .home, .internal, .home.arpa or .localdomain.
 */
export function isHomeNetwork(address: string): boolean {
  let host: string;
  try {
    host = new URL(address).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1);
    return v6 === "::1" || /^f[cd][0-9a-f]{2}:/.test(v6) || /^fe[89ab][0-9a-f]:/.test(v6);
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return PRIVATE_V4.some((r) => r.test(host));
  return host === "localhost" || !host.includes(".") || HOME_NAMES.test(host);
}

/** Why ShowSteward won't use this address, or null: plain http is for the home network only. */
export function addressRefusal(address: string): string | null {
  if (isPlainHttp(address) && !isHomeNetwork(address))
    return `${shortAddress(address)} isn't on your home network, and over the internet ShowSteward signs in only with https. Type its https address, or your Home Assistant Cloud address.`;
  return null;
}

/** Where its WebSocket API is. */
export const websocketAddress = (address: string): string => `${address.replace(/^http/, "ws")}/api/websocket`;

/** "homeassistant.local:8123", for the page's words; a plain http address keeps its http:// so it is plain. */
export const shortAddress = (address: string): string => address.replace(/^https:\/\//, "");
