/**
 * Where a browser comes back to after a sign-in: a listener on this computer only, on a port the
 * system picks, open only while the sign-in is.
 *
 * - It takes one return, at one path, that carries the state made for this sign-in. Anything else,
 *   such as a web page guessing at ports, is refused and changes nothing.
 * - The browser shows how it went, in plain words.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface BrowserReturn {
  port: number;
  state: string;
  close(): void;
}

/** What the browser came back with. null: the streamer said no, or the service did. */
export type Returned = { code: string } | null;

export async function openBrowserReturn(options: {
  path: string;
  /** Called once. Its answer is what the browser's page says. */
  onReturn: (returned: Returned) => Promise<{ title: string; text: string }>;
}): Promise<BrowserReturn> {
  const state = randomBytes(32).toString("base64url");
  let used = false;
  const server = createServer((req, res) => {
    const { port } = server.address() as AddressInfo;
    // A name that was pointed at this computer is not how the relay sends a browser here.
    if (req.headers.host !== `127.0.0.1:${port}`) return plain(res, 403);
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      return plain(res, 400);
    }
    if (url.pathname !== options.path) return plain(res, 404);
    if (req.method !== "GET") return plain(res, 405);
    if (!same(url.searchParams.get("state") ?? "", state)) return plain(res, 403);
    if (used) return plain(res, 410);
    used = true;
    const code = url.searchParams.get("code") ?? "";
    options.onReturn(code !== "" && code.length <= 2000 ? { code } : null).then(
      (said) => page(res, said),
      () => page(res, { title: "That didn't work", text: "Go back to ShowSteward and try again." }),
    );
  });
  server.on("clientError", (_err, socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  server.unref();
  return {
    port: (server.address() as AddressInfo).port,
    state,
    close() {
      used = true;
      // The page being written is still finished; nothing new is taken.
      server.close();
      server.closeIdleConnections();
    },
  };
}

const same = (a: string, b: string): boolean => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

const HEADERS = {
  "Cache-Control": "no-store",
  // The address of this page holds the code.
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  Connection: "close",
};

function plain(res: ServerResponse, status: number): void {
  res.writeHead(status, { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" });
  res.end();
}

const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(res: ServerResponse, { title, text }: { title: string; text: string }): void {
  res.writeHead(200, { ...HEADERS, "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="en-GB"><meta charset="utf-8"><title>ShowSteward</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#14121a;color:#f2eff7;font:17px/1.5 system-ui,sans-serif}main{max-width:26rem;padding:2rem;text-align:center}h1{font-size:1.5rem;margin:0 0 .5rem}p{margin:0;color:#c3bdd0}</style>
<main><h1>${escape(title)}</h1><p>${escape(text)}</p></main></html>
`);
}
