/**
 * The fundraising page's address, as the streamer pasted or typed it, and which DonorDrive site and
 * page it means. The address decides which computer ShowSteward contacts, so only an ordinary public
 * website is taken: https, a name (never an IP address or a name on the home network), no port and
 * no sign-in name.
 */
export interface DonorDriveAddress {
  host: string;
  /** null: the address does not say (a short name of the streamer's own). A person's page is looked for first. */
  kind: "participant" | "team" | null;
  /** DonorDrive's number for the page, or its short name: the API takes either. */
  id: string;
}

export type ReadAddress = { ok: true; address: DonorDriveAddress } | { ok: false; message: string };

const ADDRESS_WORDS = {
  unreadable: "That isn't a fundraising page. Open your own page on the charity's website, then copy its address from your browser.",
  notHttps: "That address doesn't start with https://, so ShowSteward can't use it. Copy the address of your fundraising page from your browser.",
  notPublic: "That isn't the address of a public website. Open your fundraising page in a browser and copy the address from there.",
  extras: "That address has a port number or a sign-in name in it. Copy the plain address of your fundraising page from your browser.",
  noPage: "That isn't a fundraising page. Open your own page on the charity's website, then copy its address from your browser.",
  event: "That's the page for the whole event. Open your own fundraising page or your team's, then copy its address.",
} as const;

/** Endings used on home networks and for examples, which no public site has. */
const PRIVATE_ENDINGS = new Set(["localhost", "local", "lan", "home", "internal", "intranet", "corp", "arpa", "test", "invalid", "example", "onion"]);

/** A public website's name: letters, two parts or more, and an ending that is not a number (so never an IP address). */
export function isPublicHost(host: string): boolean {
  if (host.length > 253 || host !== host.toLowerCase()) return false;
  const parts = host.split(".");
  const ending = parts.at(-1) ?? "";
  if (parts.length < 2 || PRIVATE_ENDINGS.has(ending) || !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(ending)) return false;
  return parts.every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
}

const NUMBER = /^\d{1,12}$/;
const SHORT_NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,99}$/u;
/** Parts of a path that name a kind of page, or a file, and are never somebody's short name. */
const NOT_A_NAME = /^(?:participants?|teams?|events?|index\.cfm|donate|register|login|search)$/i;

export function readDonorDriveAddress(typed: string): ReadAddress {
  const refuse = (why: keyof typeof ADDRESS_WORDS): ReadAddress => ({ ok: false, message: ADDRESS_WORDS[why] });
  let text = typed.trim();
  if (text === "" || /\s/.test(text) || text.length > 1000) return refuse("unreadable");
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text)?.[1]?.toLowerCase();
  // Typed without its beginning, as browsers show it.
  if (scheme === undefined) text = `https://${text}`;
  else if (scheme === "http") text = `https://${text.slice(7)}`;
  else if (scheme !== "https") return refuse("notHttps");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return refuse("unreadable");
  }
  if (url.port !== "" || url.username || url.password) return refuse("extras");
  const host = url.hostname.replace(/\.$/, "");
  if (!isPublicHost(host)) return refuse(host.includes(".") || host.startsWith("[") || host === "localhost" ? "notPublic" : "unreadable");
  const page = pageOf(url);
  return page === "none" ? refuse("noPage") : page === "event" ? refuse("event") : { ok: true, address: { host, ...page } };
}

function pageOf(url: URL): { kind: DonorDriveAddress["kind"]; id: string } | "none" | "event" {
  // "?fuseaction=donordrive.participant&participantID=19265": DonorDrive does not mind the capitals.
  const query = new Map([...url.searchParams].map(([name, value]) => [name.toLowerCase(), value.trim()]));
  for (const [name, kind] of [
    ["participantid", "participant"],
    ["teamid", "team"],
  ] as const) {
    const id = query.get(name) ?? "";
    if (NUMBER.test(id)) return { kind, id };
  }
  if (query.has("eventid")) return "event";
  const parts = url.pathname.split("/").flatMap((part) => {
    try {
      const name = decodeURIComponent(part).trim();
      return name === "" ? [] : [name];
    } catch {
      return [];
    }
  });
  // The "Donate" button's page is the same page's.
  while (parts.length > 1 && /^(?:donate|donations?)$/i.test(parts.at(-1) ?? "")) parts.pop();
  const kind = parts.some((p) => /^teams?$/i.test(p)) ? "team" : parts.some((p) => /^participants?$/i.test(p)) ? "participant" : null;
  const last = parts.at(-1) ?? "";
  if (NUMBER.test(last)) return kind === null && parts.some((p) => /^events?$/i.test(p)) ? "event" : { kind, id: last };
  if (NOT_A_NAME.test(last) || !SHORT_NAME.test(last)) return parts.some((p) => /^events?$/i.test(p)) ? "event" : "none";
  return { kind, id: last };
}
