/**
 * What app windows may load and open. Pure, so it is tested alone.
 *
 * Pages are served from the custom `showsteward://app/` scheme, never file://, so a page can
 * reach only the files below and nothing else on disk.
 */
import path from "node:path";
import { assetIdSchema, OVERLAY_CHAT_PICTURES_MOUNT, overlayChatPictureRequest } from "@showsteward/protocol";

export const APP_SCHEME = "showsteward";
export const APP_ORIGIN = `${APP_SCHEME}://app`;

/** Sent with every page. No remote content, no inline script or style, no plugins, no framing. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "media-src 'self'",
  "font-src 'self'",
  // Only its own origin: S-A09 reads a sound file from /assets/<id> to draw its waveform.
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

export const MIME_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

export interface AppFileRoots {
  /** HTML, CSS and images (apps/desktop/static). */
  static: string;
  /** Compiled page scripts, served under /js/ (apps/desktop/dist/renderer). */
  scripts: string;
}

/** The file for a `showsteward://app/...` URL, or null if it is not one the app serves. */
export function resolveAppFile(url: string, roots: AppFileRoots): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${APP_SCHEME}:` || parsed.host !== "app") return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (pathname === "/") pathname = "/index.html";
  if (pathname.includes("\\") || pathname.includes("\0")) return null;
  const segments = pathname.split("/").slice(1);
  if (segments.some((s) => s === "" || s === "." || s === "..")) return null;

  const [root, rest] = segments[0] === "js" ? [roots.scripts, segments.slice(1)] : [roots.static, segments];
  if (rest.length === 0 || !Object.hasOwn(MIME_TYPES, path.extname(rest.at(-1)!).toLowerCase())) return null;
  const base = path.resolve(root);
  const file = path.resolve(base, ...rest);
  return file.startsWith(base + path.sep) ? file : null;
}

/**
 * The asset id for a `showsteward://app/assets/<id>` URL, or null if it is not one. Those are
 * handed to the Core's overlay server (GET /assets/<id>), which serves the media asset store's files.
 */
export function assetIdOf(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${APP_SCHEME}:` || parsed.host !== "app") return null;
  const match = /^\/assets\/([^/]+)$/.exec(parsed.pathname);
  // An id in the media asset store ("3f2a….png", "bungee.ttf"): never a path, never "..".
  return match && assetIdSchema.safeParse(match[1]).success ? match[1]! : null;
}

/**
 * The overlay server's path for a page's picture or media: `/assets/<id>`, or an album picture's
 * `/music-art/<key>` (as the library's lists give it), or one of Twitch's chat badge or cheermote pictures,
 * `/chat-pictures/<key>` (Stage 2: the overlay previews' sample chatters wear Twitch's badges). Null for anything else.
 */
export function overlayPathOf(url: string): string | null {
  const asset = assetIdOf(url);
  if (asset !== null) return `/assets/${asset}`;
  const picture = /^showsteward:\/\/app(\/music-art\/[a-z][a-z0-9]*-[A-Za-z0-9_.~-]{1,200})$/.exec(url);
  if (picture) return picture[1]!;
  const chat = /^showsteward:\/\/app\/chat-pictures\/([A-Za-z0-9_.-]{1,400})$/.exec(url);
  return chat && overlayChatPictureRequest(chat[1]!) ? `/${OVERLAY_CHAT_PICTURES_MOUNT}/${chat[1]!}` : null;
}

/**
 * The permissions a window may have: reading the names of the fonts on this computer (the Local
 * Font Access API), so S-A10's font menu can list them; and the microphone, for S-32 "Make your own
 * voice" (decision record 40), sound only; and choosing the sound device a sound plays on, so a warning's voice
 * (D-45) is heard on the Listen device. Only for the app's own pages; everything else (the camera, notifications,
 * the clipboard…) is refused.
 */
export const ALLOWED_PERMISSIONS: readonly string[] = ["local-fonts", "media", "speaker-selection"];

/**
 * `mediaTypes`: for "media", what the page asks for (Electron's details.mediaTypes, or the one
 * details.mediaType of a check). Allowed only when it is sound and nothing else: never video.
 */
export function allowsPermission(permission: string, origin: string, mediaTypes: readonly string[] = []): boolean {
  if (!ALLOWED_PERMISSIONS.includes(permission)) return false;
  if (permission === "media" && (mediaTypes.length === 0 || mediaTypes.some((t) => t !== "audio"))) return false;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === `${APP_SCHEME}:` && parsed.host === "app";
  } catch {
    return false;
  }
}

/** Links that open in the user's browser: https only. Everything else is dropped. */
export function isSafeExternalUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}
