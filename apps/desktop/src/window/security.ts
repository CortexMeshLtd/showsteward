/**
 * Locks down every window: pages come only from the app's own scheme, cannot navigate away, open
 * windows, attach web views, download, or get any permission but reading font names. Links to
 * https sites open in the user's browser.
 */
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { app, protocol, shell, type Session } from "electron";
import { isModViewSession } from "../modview-window/page-session.js";
import { isWebPlayerSession } from "../web-player/site-session.js";
import {
  APP_SCHEME,
  CONTENT_SECURITY_POLICY,
  MIME_TYPES,
  allowsPermission,
  overlayPathOf,
  isSafeExternalUrl,
  resolveAppFile,
  type AppFileRoots,
} from "./policy.js";

/**
 * Before the app is ready: the scheme is treated like https (secure, standard origin), and its
 * responses can be streamed, so video and sound from the media asset store can seek; and a page
 * can fetch() its own files (the media library reads a sound to draw its waveform).
 */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);
}

/** Statuses whose response has no body. */
const NO_BODY = new Set([101, 103, 204, 205, 304]);

/**
 *  * GET a path (policy.ts overlayPathOf) on the Core's overlay server (127.0.0.1 only), with the page's Range; the
 * answer comes back as it is: status, headers and body.
 */
function fetchAsset(port: number, path: string, method: string, range: string | null): Promise<Response> {
  return new Promise((resolve) => {
    const headers: Record<string, string> = { host: `127.0.0.1:${port}` };
    if (range) headers.range = range;
    const req = http.request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      const out = new Headers();
      for (const [name, value] of Object.entries(res.headers)) {
        if (value === undefined) continue;
        for (const v of Array.isArray(value) ? value : [value]) out.append(name, v);
      }
      const status = res.statusCode ?? 502;
      const body = method === "HEAD" || NO_BODY.has(status) ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>);
      if (!body) res.resume();
      resolve(new Response(body, { status, statusText: res.statusMessage, headers: out }));
    });
    req.on("error", () => resolve(new Response("ShowSteward is not running", { status: 502 })));
    req.end();
  });
}

export interface ServeOptions {
  /** The Core overlay server's port, or null while it is not known or not running (media assets then 503). */
  overlayPort?: () => Promise<number | null>;
}

/**
 * After ready: serve the app's pages from its own folders only, each with the CSP; and
 * showsteward://app/assets/<id>, /music-art/<key> and /chat-pictures/<key> from the Core's overlay server, so
 * pages can show and play the media asset store's files, and show album pictures and Twitch's chat badges and
 * cheermotes in the overlay previews, from their own origin.
 */
export function serveAppFiles(session: Session, roots: AppFileRoots, options: ServeOptions = {}): void {
  session.protocol.handle(APP_SCHEME, async (request) => {
    const asset = overlayPathOf(request.url);
    if (asset !== null) {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Not allowed", { status: 405 });
      const port = (await options.overlayPort?.().catch(() => null)) ?? null;
      if (port === null) return new Response("ShowSteward is not running", { status: 503 });
      return fetchAsset(port, asset, request.method, request.headers.get("range"));
    }
    const file = resolveAppFile(request.url, roots);
    if (!file) return new Response("Not found", { status: 404 });
    try {
      const body = await readFile(file);
      return new Response(body, {
        headers: {
          "content-type": MIME_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
          "content-security-policy": CONTENT_SECURITY_POLICY,
          "x-content-type-options": "nosniff",
          "cache-control": "no-store",
        },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

/**
 * Refuses every permission but the app's own pages reading the computer's font names and using the
 * microphone, sound only (policy.ts allowsPermission).
 */
export function denyPermissions(session: Session): void {
  session.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(allowsPermission(permission, details.requestingUrl, "mediaTypes" in details ? (details.mediaTypes ?? []) : [])),
  );
  session.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) =>
    allowsPermission(permission, requestingOrigin, details.mediaType ? [details.mediaType] : []),
  );
  session.setDevicePermissionHandler(() => false);
  session.on("will-download", (event) => event.preventDefault());
}

/**
 * For every web contents ever created, before it loads anything. The web player's panel (S-M17) shows
 * somebody else's site, which does navigate: it is told apart by its session, and web-player/panel.ts
 * has the rules for it. Its windows are made under those rules too. So does an MV-18 window's page (the relay's mod
 * view page, decision record 64), whose rules are in modview-window/host.ts.
 */
export function hardenAllContents(): void {
  app.on("web-contents-created", (_event, contents) => {
    if (isWebPlayerSession(contents.session) || isModViewSession(contents.session)) return;
    // A page never navigates; a plain https link opens in the browser instead.
    contents.on("will-navigate", (event) => {
      event.preventDefault();
      if (isSafeExternalUrl(event.url)) void shell.openExternal(event.url);
    });
    contents.on("will-redirect", (event) => event.preventDefault());
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (isSafeExternalUrl(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
  });
}
