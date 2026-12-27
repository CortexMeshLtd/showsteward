/**
 * Sending a Web request step (decision record 63, S-17-web).
 *
 * - Only http and https, and redirects only to http or https, at most WEB_REQUEST_LIMITS.maxRedirects.
 *   A redirect to another site drops the secret headers and any Authorization or Cookie header, as a
 *   browser does. A 303 (or a 301 or 302 after a POST) goes on as a GET with no body.
 * - A redirect never leads home: one to this PC, the streamer's own network or a link-local address is refused, unless
 *   the address the streamer typed was already such a one. It is judged by the addresses the name gives, and the
 *   connection is made to those same ones (web-connect.ts), so a name that changes its mind gets nowhere.
 * - What is put in is escaped for where it goes: encoded in the address and in a form, escaped inside
 *   a JSON string, so a viewer's message can't break the body or add to it.
 * - A time limit for the whole of it, redirects and reading included, and at most maxReplyBytes read.
 * - A user name or password in the address is refused: it would travel with the rule. A header kept
 *   secret is the place for one.
 * - Nothing is logged but the site and the outcome: an address can hold a key in its query (lesson 67).
 * - The site itself (the scheme, the name and the port) never holds the event's details, and the address
 *   as sent is checked to be on the same site as the one typed, so what a viewer types can never choose
 *   where the request, or a secret header with it, goes (WEB5-6).
 * - A secret header value is sent only to the site it was kept for (WEB5-7).
 */
import { ADDRESS_KEY_LEFT_OUT, ADDRESS_KEY_LEFT_OUT_PROBLEM, methodHasBody, WEB_REQUEST_LIMITS, type WebRequestStep } from "@showsteward/protocol";
import { renderTemplate } from "../engine/index.js";
import type { Logger } from "../ports/index.js";
import { addressesOf, isAtHome, sendTo, type HostAddress, type WebHopAnswer } from "./web-connect.js";

/** "on": anywhere; "loopback": this computer only (the plan suite); "off": nowhere (any Core a test builds). */
export type WebMode = "on" | "loopback" | "off";

/** A request that could not be made or did not succeed, in plain words. `code` goes in the log (lesson 65). */
export class StepFailure extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "StepFailure";
    this.code = code;
  }
}

export interface WebAnswer {
  ok: boolean;
  status: number;
  /** "200 OK", "404 Not Found". */
  words: string;
  ms: number;
  /** The reply's text, at most WEB_REQUEST_LIMITS.replyChars. */
  reply: string;
}

export interface WebSender {
  /** Sends it. Resolves with any answer the site gave; rejects (StepFailure) when there was none. */
  send(step: WebRequestStep, variables: Readonly<Record<string, string>>, signal: AbortSignal): Promise<WebAnswer>;
  /** What stops the step working, in plain words, or null. */
  problem(step: WebRequestStep): string | null;
}

export interface WebSenderDeps {
  mode: WebMode;
  /** A secret header value by its reference; null when it is not on this PC. */
  readSecret(ref: string): Promise<string | null>;
  /** A secret kept on this PC by its reference, with the one site it is sent to (null: not known yet); null when it is not kept here. */
  keptSecret(ref: string): { origin: string | null } | null;
  /** Hides a value from the logs and support bundles. */
  registerSecret(value: string): void;
  now(): number;
  logger: Logger;
  /** Every address a URL's host has; the system's own answer otherwise. */
  addressesOf?: (url: string) => Promise<HostAddress[]>;
  /** Sends one request to those addresses; web-connect.ts's otherwise. */
  sendTo?: typeof sendTo;
}

const TOKEN = /\{\{|\}\}|\{[A-Za-z0-9_]{1,32}\}/g;
/** RFC 9110's token: what a header's name may be. */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
/** Headers the request makes itself. */
const OWN_HEADERS = new Set(["host", "content-length", "connection", "transfer-encoding", "keep-alive", "upgrade", "te", "trailer", "expect"]);
/** Headers that would carry a sign-in to another site after a redirect. */
const SIGN_IN_HEADERS = new Set(["authorization", "cookie", "proxy-authorization"]);

const STATUS_WORDS: Readonly<Record<number, string>> = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No Content",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  307: "Temporary Redirect",
  308: "Permanent Redirect",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  408: "Request Timeout",
  409: "Conflict",
  413: "Content Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

/** "404 Not Found". */
export const statusWords = (status: number, statusText = ""): string => `${status} ${statusText.trim() || STATUS_WORDS[status] || ""}`.trim();

const isLoopbackHost = (host: string): boolean => host === "localhost" || host === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);

/** The words in braces that are filled in, such as {user}. */
const PLACEHOLDER = /\{[A-Za-z0-9_]{1,32}\}/;

/** True when a placeholder is in the scheme, the site's name or its port: before the first "/", "?" or "#" after "://". */
export function placeholderInSite(url: string): boolean {
  const typed = url.trim();
  const start = typed.indexOf("://");
  if (start < 0) return PLACEHOLDER.test(typed.split(/[/?#]/)[0] ?? "");
  const rest = typed.slice(start + 3);
  const end = rest.search(/[/?#]/);
  return PLACEHOLDER.test(typed.slice(0, start + 3 + (end < 0 ? rest.length : end)));
}

/** "https://board.example.com:8443": the site of an address as typed, or null when it can't be read. */
export function addressOrigin(url: string): string | null {
  try {
    const parsed = new URL(url.trim().replace(TOKEN, "x"));
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : null;
  } catch {
    return null;
  }
}

/** "board.example.com", for the words. */
const hostOf = (origin: string): string => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
};

/** What a site can't be: the event's details. */
export const SITE_PLACEHOLDER_PROBLEM = "Put the event's details after the site's name: what a viewer types can't choose the site the request goes to.";

/** Why an address can't be used, or null. Words in braces are checked as if filled in. */
export function addressProblem(url: string, mode: WebMode): string | null {
  const typed = url.trim();
  if (!typed) return "Type the address to send it to.";
  if (typed.includes(ADDRESS_KEY_LEFT_OUT)) return ADDRESS_KEY_LEFT_OUT_PROBLEM;
  if (placeholderInSite(typed)) return SITE_PLACEHOLDER_PROBLEM;
  let parsed: URL;
  try {
    parsed = new URL(typed.replace(TOKEN, "x"));
  } catch {
    return "That address can't be read. Check it, such as https://example.com/hook.";
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "The address must start with https:// or http://.";
  if (parsed.username || parsed.password) return "Take the user name and password out of the address, and put them in a header kept secret.";
  if (mode === "loopback" && !isLoopbackHost(parsed.hostname)) return "This copy of ShowSteward sends web requests to this computer only.";
  return null;
}

/** What a header row can't be, or null. */
export function headerProblem(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null; // a row being filled in is left out
  if (!HEADER_NAME.test(trimmed)) return `"${trimmed.slice(0, 40)}" can't be a header's name. Use letters, digits and dashes.`;
  if (OWN_HEADERS.has(trimmed.toLowerCase())) return `ShowSteward sets "${trimmed}" itself. Take that header out.`;
  return null;
}

/** How what is put in the body is escaped: by the Content-Type, or by how the body starts when there is none. */
export function bodyKind(step: Pick<WebRequestStep, "headers" | "body">): "json" | "form" | "text" {
  const type = step.headers.find((h) => h.name.trim().toLowerCase() === "content-type" && h.secretRef === null)?.value.toLowerCase();
  if (type !== undefined) return type.includes("json") ? "json" : type.includes("x-www-form-urlencoded") ? "form" : "text";
  return /^\s*[[{]/.test(step.body) ? "json" : "text";
}

/** Inside a JSON string: what JSON.stringify gives, without its quotes. */
const jsonText = (value: string): string => JSON.stringify(value).slice(1, -1);

/** The body as it is sent, with the event's details escaped for its kind. */
export function renderBody(step: Pick<WebRequestStep, "headers" | "body">, variables: Readonly<Record<string, string>>): string {
  const kind = bodyKind(step);
  const encode = kind === "json" ? jsonText : kind === "form" ? encodeURIComponent : undefined;
  return renderTemplate(step.body, variables, { ...(encode ? { encode } : {}), max: WEB_REQUEST_LIMITS.maxBody * 2 });
}

/** What is put in an address: encoded, with RFC 3986's reserved !'()* too. */
export const encodeAddressValue = (value: string): string =>
  encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * The address as it is sent: what is put in is encoded, and only after the site's name (addressProblem
 * refuses it before), so it can't change where the request goes. send() checks the site again.
 */
export const renderAddress = (url: string, variables: Readonly<Record<string, string>>): string =>
  renderTemplate(url.trim(), variables, { encode: encodeAddressValue, max: WEB_REQUEST_LIMITS.maxAddress * 3 });

/** The site, for the log and the words: "board.example.com". */
const siteOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return "the site";
  }
};

async function readCapped(answer: WebHopAnswer): Promise<string> {
  const parts: Uint8Array[] = [];
  let total = 0;
  for await (const piece of answer.body as AsyncIterable<Uint8Array>) {
    const room = WEB_REQUEST_LIMITS.maxReplyBytes - total;
    parts.push(piece.length > room ? piece.subarray(0, room) : piece);
    total += Math.min(piece.length, room);
    // Leaving the loop closes the connection.
    if (total >= WEB_REQUEST_LIMITS.maxReplyBytes) break;
  }
  return new TextDecoder().decode(Buffer.concat(parts));
}

/** The reply as later steps get it: at most replyChars, never half a letter. */
export function cutReply(text: string): string {
  const chars = [...text.trim()];
  return chars.slice(0, WEB_REQUEST_LIMITS.replyChars).join("").slice(0, WEB_REQUEST_LIMITS.replyChars);
}

/** The same, given up when `signal` says so: looking a name up can't be stopped, only left. */
function orStopped<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stopped = (): void => reject(new Error("stopped"));
    if (signal.aborted) stopped();
    signal.addEventListener("abort", stopped, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stopped));
  });
}

/** Why there was no answer: the code from Node ("ECONNREFUSED"), or the error's name. */
function codeOf(err: unknown): string {
  const cause = (err as { cause?: { code?: unknown } } | null)?.cause;
  if (cause && typeof cause.code === "string") return cause.code;
  const own = (err as { code?: unknown } | null)?.code;
  if (typeof own === "string") return own;
  return err instanceof Error ? err.name : "unknown";
}

export function createWebSender(deps: WebSenderDeps): WebSender {
  const log = deps.logger.child("web-request");
  const look = deps.addressesOf ?? addressesOf;
  const sendOne = deps.sendTo ?? sendTo;

  /** Why a secret header can't go with this step, or null. */
  function secretProblem(name: string, ref: string, url: string): string | null {
    const kept = deps.keptSecret(ref);
    const label = name.trim().slice(0, 40);
    if (!kept) return `The secret value of the header "${label}" isn't kept on this PC. Type it again.`;
    const site = addressOrigin(url);
    if (kept.origin !== null && kept.origin !== site)
      return `The secret value of the header "${label}" was kept for ${hostOf(kept.origin)}, so ShowSteward won't send it to ${site ? hostOf(site) : "another site"}. Type it again for this address.`;
    return null;
  }

  function problem(step: WebRequestStep): string | null {
    const address = addressProblem(step.url, deps.mode);
    if (address) return address;
    for (const h of step.headers) {
      const bad = headerProblem(h.name);
      if (bad) return bad;
      if (h.secretRef !== null && h.name.trim()) {
        const secret = secretProblem(h.name, h.secretRef, step.url);
        if (secret) return secret;
      }
    }
    return null;
  }

  async function headersFor(step: WebRequestStep, variables: Readonly<Record<string, string>>): Promise<{ name: string; value: string; secret: boolean }[]> {
    const out: { name: string; value: string; secret: boolean }[] = [];
    for (const h of step.headers) {
      const name = h.name.trim();
      if (!name) continue;
      if (h.secretRef !== null) {
        const value = await deps.readSecret(h.secretRef);
        if (value === null)
          throw new StepFailure(`The secret value of the header "${name.slice(0, 40)}" isn't kept on this PC. Type it again.`, "secret-missing");
        deps.registerSecret(value);
        out.push({ name, value, secret: true });
      } else {
        out.push({ name, value: renderTemplate(h.value, variables, { max: WEB_REQUEST_LIMITS.maxHeaderValue }), secret: false });
      }
    }
    return out;
  }

  async function send(step: WebRequestStep, variables: Readonly<Record<string, string>>, signal: AbortSignal): Promise<WebAnswer> {
    if (deps.mode === "off") throw new StepFailure("Web requests are switched off in this copy of ShowSteward.", "off");
    const bad = problem(step);
    if (bad) throw new StepFailure(bad, "not-ready");
    let url = renderAddress(step.url, variables);
    const again = addressProblem(url, deps.mode);
    if (again) throw new StepFailure(again, "bad-address");
    // Whatever was put in, it goes to the site typed: the secrets were kept for that one (WEB5-6, WEB5-7).
    if (addressOrigin(url) !== addressOrigin(step.url))
      throw new StepFailure("What was put in the address changed its site, so nothing was sent.", "address-site");
    let method: string = step.method;
    let body: string | undefined = methodHasBody(step.method) ? renderBody(step, variables) : undefined;
    let headers = await headersFor(step, variables);
    if (body !== undefined && body !== "" && !headers.some((h) => h.name.toLowerCase() === "content-type"))
      headers.push({ name: "Content-Type", value: bodyKind(step) === "json" ? "application/json" : "text/plain; charset=utf-8", secret: false });
    const seconds = step.timeoutSeconds;
    const timer = new AbortController();
    const stop = setTimeout(() => timer.abort(), seconds * 1000);
    const both = AbortSignal.any([signal, timer.signal]);
    const started = deps.now();
    const firstSite = siteOf(url);
    /** The address typed is itself this PC or one at home, so it may send the request on to another there. */
    let typedAtHome = false;
    try {
      for (let hop = 0; ; hop++) {
        let response: WebHopAnswer;
        try {
          const addresses = await orStopped(look(url), both);
          if (hop === 0) typedAtHome = addresses.length > 0 && addresses.every((a) => isAtHome(a.address));
          else if (!typedAtHome && addresses.some((a) => isAtHome(a.address)))
            throw new StepFailure(
              "The site sent it on to this PC or your home network, so ShowSteward stopped. If that is where it should go, type that address in the step.",
              "redirect-home",
            );
          response = await sendOne(url, addresses, {
            method,
            headers: headers.map((h): [string, string] => [h.name, h.value]),
            ...(body !== undefined && body !== "" ? { body } : {}),
            signal: both,
          });
        } catch (err) {
          if (err instanceof StepFailure) throw err;
          if (timer.signal.aborted)
            throw new StepFailure(`No answer within ${seconds} second${seconds === 1 ? "" : "s"}, so {reply} is left empty.`, "timeout");
          if (signal.aborted) throw new StepFailure("Stopped before it was answered.", "stopped");
          const code = codeOf(err);
          const header = err instanceof TypeError && /header/i.test(err.message);
          throw new StepFailure(
            header
              ? "A header holds something that can't be sent. Check its name and value."
              : `ShowSteward couldn't reach ${siteOf(url)} (${code}), so {reply} is left empty.`,
            code,
          );
        }
        const { location } = response;
        if (response.status >= 300 && response.status < 400 && location !== null) {
          response.body.on("error", () => undefined).destroy();
          if (hop >= WEB_REQUEST_LIMITS.maxRedirects)
            throw new StepFailure(`It was sent on more than ${WEB_REQUEST_LIMITS.maxRedirects} times, so ShowSteward stopped.`, "too-many-redirects");
          let next: URL;
          try {
            next = new URL(location, url);
          } catch {
            throw new StepFailure("It was sent on to an address that can't be read, so ShowSteward stopped.", "bad-redirect");
          }
          if (next.protocol !== "https:" && next.protocol !== "http:")
            throw new StepFailure("It was sent on to an address that isn't http or https, so ShowSteward stopped.", "redirect-scheme");
          if (deps.mode === "loopback" && !isLoopbackHost(next.hostname))
            throw new StepFailure("It was sent on to another computer, which this copy of ShowSteward doesn't send to.", "redirect-away");
          if (next.origin !== new URL(url).origin) headers = headers.filter((h) => !h.secret && !SIGN_IN_HEADERS.has(h.name.toLowerCase()));
          if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")) {
            method = "GET";
            body = undefined;
            headers = headers.filter((h) => h.name.toLowerCase() !== "content-type");
          }
          url = next.href;
          continue;
        }
        let text: string;
        try {
          text = await readCapped(response);
        } catch {
          if (timer.signal.aborted)
            throw new StepFailure(`No answer within ${seconds} second${seconds === 1 ? "" : "s"}, so {reply} is left empty.`, "timeout");
          text = "";
        }
        const ms = Math.max(0, deps.now() - started);
        const words = statusWords(response.status, response.statusText);
        const ok = response.status >= 200 && response.status < 300;
        if (ok) log.info("web request answered", { site: firstSite, status: response.status, ms });
        else log.warn("web request refused", { site: firstSite, status: response.status, ms });
        return { ok, status: response.status, words, ms, reply: cutReply(text) };
      }
    } catch (err) {
      if (err instanceof StepFailure) log.warn("web request failed", { site: firstSite, code: err.code });
      throw err;
    } finally {
      clearTimeout(stop);
    }
  }

  return { send, problem };
}
