/**
 * Turns a request target into a route. Pure: no file system.
 *
 * URL shapes:
 *   /feed                  WebSocket feed (upgrade only)
 *   /music-feed            the music page's own WebSocket (upgrade only)
 *   /<mount>/<path...>     a file from the folder mounted under <mount>
 *   /<mount>/              that folder's index.html
 *   /assets/<id>           a media asset by id (its own route, like a mount without a folder)
 *   /<name>/<id>           the same for anything else looked up by id (the server's `byId`)
 *   /overlay/<number>      a layout's own address (decision 61): the overlay folder's index.html, which reads the number
 *
 * The query string is ignored (pages may add ?v= to bust a cache). Anything else is "not-found".
 */
import { MUSIC_FEED_PATH } from "@showsteward/protocol";

export type Route =
  | { readonly kind: "feed" }
  | { readonly kind: "music-feed" }
  | { readonly kind: "file"; readonly mount: string; readonly segments: readonly string[]; readonly directory: boolean }
  | { readonly kind: "not-found" };

export const NOT_FOUND: Route = Object.freeze({ kind: "not-found" });
export const FEED_SEGMENT = "feed";
/** /assets/<id>: one file from the media asset store, looked up by its id (never a path). */
export const ASSETS_SEGMENT = "assets";
/** Longest request target accepted. Overlay URLs are short. */
export const MAX_TARGET_LENGTH = 2048;

/** Mount names: a lower-case word, like overlay names. */
export const MOUNT_NAME = /^[a-z][a-z0-9-]{0,31}$/;

// Windows treats these as devices whatever the extension (CON, NUL.txt, COM1.webm ...).
const WINDOWS_DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
// Characters Windows forbids in names, plus control characters. ":" also blocks drive letters and
// NTFS alternate data streams ("file.webm::$DATA").
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARS = /[<>:"|?*\\/\u0000-\u001f\u007f]/;
// Encoded slash, backslash or NUL in the raw segment.
const ENCODED_SEPARATOR = /%(2f|5c|00)/i;

/** One raw path segment, decoded, or null if it could reach outside its folder or hide a file. */
export function decodeSegment(raw: string): string | null {
  if (raw === "" || raw.includes("\\") || ENCODED_SEPARATOR.test(raw)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (decoded === "" || decoded.startsWith(".")) return null; // ".", "..", and dot files (.git, .env)
  if (FORBIDDEN_CHARS.test(decoded)) return null;
  if (decoded.endsWith(".") || decoded.endsWith(" ")) return null; // Windows drops these, aliasing other names
  if (WINDOWS_DEVICE.test(decoded)) return null;
  return decoded;
}

/** The overlay page's mount: `/overlay/<number>` is one layout's own address (decision 61), served as the folder's index.html. */
export const OVERLAY_PAGE_MOUNT = "overlay";
const LAYOUT_NUMBER = /^[1-9][0-9]{0,3}$/;

export function parseTarget(target: string | undefined): Route {
  if (!target || target.length > MAX_TARGET_LENGTH || !target.startsWith("/")) return NOT_FOUND;
  const end = target.search(/[?#]/);
  const pathname = end === -1 ? target : target.slice(0, end);
  const rest = pathname.split("/").slice(1); // drop the "" before the leading slash
  if (rest.length === 1 && rest[0] === FEED_SEGMENT) return { kind: "feed" };
  if (rest.length === 1 && rest[0] === MUSIC_FEED_PATH) return { kind: "music-feed" };

  const mount = rest[0] ?? "";
  if (!MOUNT_NAME.test(mount) || rest.length < 2) return NOT_FOUND;
  const fileParts = rest.slice(1);
  if (mount === OVERLAY_PAGE_MOUNT && fileParts.length === 1 && LAYOUT_NUMBER.test(fileParts[0]!))
    return { kind: "file", mount, segments: [], directory: true };
  const directory = fileParts[fileParts.length - 1] === "";
  if (directory) fileParts.pop();
  const segments: string[] = [];
  for (const raw of fileParts) {
    const segment = decodeSegment(raw);
    if (segment === null) return NOT_FOUND;
    segments.push(segment);
  }
  return { kind: "file", mount, segments, directory };
}
