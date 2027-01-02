/**
 * Web request steps as they travel (the fifth review, WEB5-4).
 *
 * - **In a set-up file or a rule file** (both ways: `forAnotherComputer`): what belongs to this PC is
 *   taken out and the step is held until it is looked at (protocol withoutThisComputer). A key in the
 *   address (a webhook's token in its path, `?key=` in its query) is replaced by ADDRESS_KEY_LEFT_OUT,
 *   and a header value that was never locked but holds a key (by its name, as S-17-web now locks them)
 *   becomes a secret that is not kept anywhere. On any PC the step then says to type them again, as it
 *   already did for a locked header.
 * - **In a whole backup** (`withoutWebKeys`), which may sit in a cloud folder: the same keys are left out, wherever
 *   such a step is, and nothing else changes. A restore says which steps need theirs again (`needsWebKey`).
 * - **In a support bundle**, which is made to be given to somebody else: the address keeps only its
 *   site, and every header value and body is left out. Nothing in them helps anyone fix a problem.
 *
 * In the protocol, with no Core imports, so the Core's rules and shows areas can use it.
 */
import { looksLikeCredential } from "./credential.js";
import { mapActionSteps } from "./needs-look.js";
import type { ActionNode } from "./rules.js";
import { ADDRESS_KEY_LEFT_OUT, LEFT_OUT_SECRET_REF, looksSecretHeader, WEB_REQUEST_ACTION, withoutThisComputer } from "./web-and-programs.js";

/** Query and path names whose value is a key. */
const KEY_NAME = /^(?:[a-z_-]*(?:token|secret|key|password|passwd|pwd|auth|sig|signature|hash)|code|state)$/i;
/** A path piece named like a key, so the next piece is the key (IFTTT's /with/key/<key>). */
const PATH_KEY_NAME = /^(?:key|keys|token|secret|apikey|api_key|api-key|access_token|signature|sig|password)$/i;
/** A word in braces, filled in from the event. */
const PLACEHOLDER = /^\{[A-Za-z0-9_]{1,32}\}$/;

const leftOut = (piece: string): boolean => !PLACEHOLDER.test(piece) && piece.length >= 8 && looksLikeCredential(decodeSafely(piece));

function decodeSafely(piece: string): string {
  try {
    return decodeURIComponent(piece);
  } catch {
    return piece;
  }
}

/** The host of an address as typed, lower case, or "". */
function hostOf(url: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/?#]*@)?([^/?#:]*)/i.exec(url.trim());
  return (m?.[1] ?? "").toLowerCase();
}

/** Webhook sites whose path is the key itself after a fixed start. */
function keyFromSegment(host: string, segments: readonly string[]): number {
  // Slack: /services/T…/B…/token. All of it is the key.
  if (host === "hooks.slack.com") return segments.indexOf("services") + 1 || segments.length;
  // Discord: /api/webhooks/<id>/<token> (and /api/v10/webhooks/…).
  if (/(^|\.)discord(app)?\.com$/.test(host)) {
    const at = segments.indexOf("webhooks");
    return at >= 0 ? at + 2 : segments.length;
  }
  return segments.length;
}

/** "https://name:password@example.com" without the name and password. */
const withoutSignIn = (site: string): string => site.replace(/^([a-z][a-z0-9+.-]*:\/\/).*@/i, "$1");

/**
 * An address with any key in it replaced by ADDRESS_KEY_LEFT_OUT, and without a user name and password: a path piece after one named like
 * a key (IFTTT's /with/key/<key>), a webhook site's token, a query value named like a key, and any
 * piece that looks like one (long and random).
 */
export function addressWithoutKeys(url: string): string {
  const typed = url.trim();
  const start = typed.indexOf("://");
  if (start < 0) return typed;
  const afterScheme = start + 3;
  const restStart = typed.slice(afterScheme).search(/[/?#]/);
  if (restStart < 0) return withoutSignIn(typed);
  const site = withoutSignIn(typed.slice(0, afterScheme + restStart));
  let rest = typed.slice(afterScheme + restStart);
  let fragment = "";
  const hash = rest.indexOf("#");
  if (hash >= 0) {
    fragment = rest.slice(hash + 1);
    rest = rest.slice(0, hash);
  }
  const q = rest.indexOf("?");
  const pathPart = q >= 0 ? rest.slice(0, q) : rest;
  const query = q >= 0 ? rest.slice(q + 1) : null;
  const segments = pathPart.split("/");
  const fromHere = keyFromSegment(hostOf(typed), segments);
  const cleanPath = segments
    .map((seg, i) => {
      if (!seg) return seg;
      if (i >= fromHere) return ADDRESS_KEY_LEFT_OUT;
      if (i > 0 && PATH_KEY_NAME.test(segments[i - 1] ?? "") && !PLACEHOLDER.test(seg)) return ADDRESS_KEY_LEFT_OUT;
      return leftOut(seg) ? ADDRESS_KEY_LEFT_OUT : seg;
    })
    .join("/");
  const cleanQuery =
    query === null
      ? null
      : query
          .split("&")
          .map((pair) => {
            const eq = pair.indexOf("=");
            if (eq < 0) return leftOut(pair) ? ADDRESS_KEY_LEFT_OUT : pair;
            const name = pair.slice(0, eq);
            const value = pair.slice(eq + 1);
            if (!value || PLACEHOLDER.test(value)) return pair;
            return KEY_NAME.test(decodeSafely(name)) || leftOut(value) ? `${name}=${ADDRESS_KEY_LEFT_OUT}` : pair;
          })
          .join("&");
  const cleanFragment = fragment && leftOut(fragment) ? ADDRESS_KEY_LEFT_OUT : fragment;
  return `${site}${cleanPath}${cleanQuery === null ? "" : `?${cleanQuery}`}${hash >= 0 ? `#${cleanFragment}` : ""}`;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** A header row as a rule holds it, with an unlocked value that holds a key made a secret kept nowhere. */
function headerForFile(header: unknown): unknown {
  if (!isObj(header) || header.secretRef != null) return header;
  const name = typeof header.name === "string" ? header.name : "";
  const value = typeof header.value === "string" ? header.value : "";
  if (!value || !looksSecretHeader(name, value)) return header;
  return { ...header, value: "", secretRef: LEFT_OUT_SECRET_REF, hint: null };
}

/** A web request step's params with its keys taken out, for a file. */
export function webParamsForFile(params: Obj): Obj {
  return {
    ...params,
    ...(typeof params.url === "string" ? { url: addressWithoutKeys(params.url) } : {}),
    ...(Array.isArray(params.headers) ? { headers: params.headers.map(headerForFile) } : {}),
  };
}

/** A tree as it leaves this PC in a set-up file or a rule file, or comes in from one. */
export const forAnotherComputerTree = (node: ActionNode): ActionNode =>
  mapActionSteps(withoutThisComputer(node), (step) => (step.action === WEB_REQUEST_ACTION ? { ...step, params: webParamsForFile(step.params) } : step));

/** Any settings, with `change` applied to the params of every web request step, wherever such a step is (rules, a running order, a stored profile). */
function mapWebSteps(value: unknown, change: (params: Obj) => Obj): unknown {
  if (Array.isArray(value)) return value.map((item) => mapWebSteps(item, change));
  if (!isObj(value)) return value;
  if (value.type === "action" && value.action === WEB_REQUEST_ACTION && isObj(value.params)) return { ...value, params: change(value.params) };
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapWebSteps(v, change)]));
}

/** Any settings with the keys of every web request step taken out, for a whole backup. */
export const withoutWebKeys = (value: unknown): unknown => mapWebSteps(value, webParamsForFile);

/** Whether a web request step in here had a key left out of the file it came in, so it has to be typed again. */
/** `isKept`: whether this PC still has a locked header's value, which no backup holds. */
export function needsWebKey(value: unknown, isKept: (ref: string) => boolean = () => true): boolean {
  let found = false;
  mapWebSteps(value, (params) => {
    const headers = Array.isArray(params.headers) ? (params.headers as unknown[]) : [];
    if (typeof params.url === "string" && params.url.includes(ADDRESS_KEY_LEFT_OUT)) found = true;
    if (headers.some((h) => isObj(h) && typeof h.secretRef === "string" && (h.secretRef === LEFT_OUT_SECRET_REF || !isKept(h.secretRef)))) found = true;
    return params;
  });
  return found;
}

/** "https://board.example.com/…": the site alone, for a support bundle. */
function siteOnly(url: unknown): unknown {
  if (typeof url !== "string") return url;
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)/i.exec(url.trim());
  return m ? `${withoutSignIn(m[1] ?? "")}/…` : "(left out)";
}

/**
 * Any settings, with every web request step's address cut to its site and its header values and body
 * left out, wherever such a step is (rules, a running order): for a support bundle (WEB5-4).
 */
export const webStepsForBundle = (value: unknown): unknown =>
  mapWebSteps(value, (p) => ({
    ...p,
    url: siteOnly(p.url),
    headers: Array.isArray(p.headers) ? (p.headers as unknown[]).map((h) => (isObj(h) ? { ...h, value: h.value ? "(left out)" : "" } : h)) : p.headers,
    body: typeof p.body === "string" && p.body ? "(left out)" : p.body,
  }));
