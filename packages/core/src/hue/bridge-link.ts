/**
 * Talking to a Hue Bridge on the home network (decision record 63; research 18): HTTPS only, never HTTP.
 *
 * - First contact (finding a bridge) reads its `/api/0/config` without checking its certificate, and notes the
 *   certificate. The bridge is accepted only when the certificate is named after the bridge's own id.
 * - Every later request trusts that one certificate and nothing else: no root certificates are shipped. A bridge
 *   that answers with another certificate fails in the handshake, before anything (the key included) is sent.
 */
import { Agent, request as httpsRequest, type RequestOptions } from "node:https";
import type { PeerCertificate } from "node:tls";
import { outOfDate, type OutOfDate } from "../home-assistant/index.js";

/** Where a bridge is: "192.168.1.40", or a host with a port ("127.0.0.1:8443" for a pretend one). */
export interface BridgeAddress {
  host: string;
  port: number;
}

/** The certificate a bridge answered with, noted at pairing. */
export interface PinnedCert {
  pem: string;
  /** SHA-256, as Node gives it: "AB:CD:…". */
  fingerprint: string;
}

const HOST = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*)$/i;

/** Reads a typed or found address. Null for anything else, an http:// address included. */
export function parseBridgeAddress(text: string): BridgeAddress | null {
  let t = text.trim();
  if (/^https:\/\//i.test(t)) t = t.slice(8);
  t = t.replace(/\/+$/, "");
  if (t === "" || t.includes("/") || t.includes("@") || /^[a-z]+:\/\//i.test(t)) return null;
  const m = /^([^:]+)(?::(\d{1,5}))?$/.exec(t);
  if (!m || !HOST.test(m[1]!)) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(m[1]!) && m[1]!.split(".").some((n) => Number(n) > 255)) return null;
  const port = m[2] === undefined ? 443 : Number(m[2]);
  if (port < 1 || port > 65_535) return null;
  return { host: m[1]!.toLowerCase(), port };
}

/** The address as ShowSteward keeps and shows it: the port only when it isn't 443. */
export const addressText = (a: BridgeAddress): string => (a.port === 443 ? a.host : `${a.host}:${a.port}`);

/** Why a request didn't get an answer, or got one ShowSteward can't use. */
export type BridgeFailure =
  | "different" // another certificate answered: nothing was sent
  | OutOfDate // the paired bridge's own certificate, refused for its dates: nothing was sent
  | "unreachable" // nothing answered, or it stopped answering
  | "key" // the bridge refused the key (401, 403)
  | "busy" // too many commands (429, 503)
  | "refused"; // any other refusal

export class BridgeError extends Error {
  constructor(
    readonly kind: BridgeFailure,
    message: string,
    /** A kept-open connection the bridge had already closed: nothing reached it, so one more try is safe. */
    readonly stale = false,
    /** What Node said. */
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = "BridgeError";
  }
}

/** Node's names for a certificate that isn't the trusted one. */
const NOT_TRUSTED = new Set([
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "CERT_SIGNATURE_FAILURE",
  "CERT_UNTRUSTED",
  "CERT_REJECTED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "ERR_SSL_WRONG_VERSION_NUMBER",
  "NOT_THE_PAIRED_BRIDGE",
]);

function failureOf(err: unknown, reused = false): BridgeError {
  if (err instanceof BridgeError) return err;
  const code = typeof (err as { code?: unknown })?.code === "string" ? (err as { code: string }).code : "";
  if (NOT_TRUSTED.has(code)) return new BridgeError("different", "This isn't the bridge you paired.", false, err);
  return new BridgeError("unreachable", "The bridge didn't answer.", reused && (code === "ECONNRESET" || code === "EPIPE"));
}

/** A certificate as PEM text. */
function pemOf(cert: PeerCertificate): string {
  const lines = cert.raw.toString("base64").match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`;
}

const cnOf = (cert: PeerCertificate): string => {
  const cn = (cert.subject as unknown as Record<string, unknown> | undefined)?.CN;
  return Array.isArray(cn) ? String(cn[0] ?? "") : typeof cn === "string" ? cn : "";
};

export interface BridgeAnswer {
  status: number;
  /** The answer read as JSON; null when it wasn't JSON. */
  json: unknown;
}

const MAX_BODY = 8 * 1024 * 1024;
/** A bridge's /api/0/config is about 1 KB: a probe reads no more than this (HUE5-1). */
const PROBE_MAX_BODY = 64 * 1024;

/**
 * One request. `timeoutMs` is how long it may be quiet; `whole`, when given, how long it may take in all, so something
 * that sends a byte every few seconds can't hold it open (HUE5-1).
 */
function send(
  options: RequestOptions,
  body: string | undefined,
  timeoutMs: number,
  onCert?: (cert: PeerCertificate) => void,
  limits: { whole?: number; maxBody?: number } = {},
): Promise<BridgeAnswer> {
  const maxBody = limits.maxBody ?? MAX_BODY;
  return new Promise((resolve, reject) => {
    let settled = false;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const done = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      if (deadline) clearTimeout(deadline);
      fn();
    };
    const req = httpsRequest(options, (res) => {
      if (onCert) {
        const socket = res.socket as unknown as { getPeerCertificate?: (detailed: boolean) => PeerCertificate };
        const cert = socket.getPeerCertificate?.(false);
        if (cert && cert.raw) onCert(cert);
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBody) {
          req.destroy();
          done(() => reject(new BridgeError("refused", "The bridge's answer was too long.")));
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json: unknown = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        done(() => resolve({ status: res.statusCode ?? 0, json }));
      });
      res.on("error", (err) => done(() => reject(failureOf(err))));
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      done(() => reject(new BridgeError("unreachable", "The bridge didn't answer in time.")));
    });
    req.on("error", (err) => done(() => reject(failureOf(err, req.reusedSocket))));
    if (limits.whole !== undefined)
      deadline = setTimeout(() => {
        req.destroy();
        done(() => reject(new BridgeError("unreachable", "The bridge didn't answer in time.")));
      }, limits.whole);
    req.end(body);
  });
}

export interface Probe {
  /** The bridge's id from its config, in lower case. */
  id: string;
  name: string;
  modelId: string;
  cert: PinnedCert;
}

/**
 * First contact: `/api/0/config`, which needs no key, with the certificate noted and not yet checked. Accepted only
 * when it answers with a bridge id and the certificate is named after that id. Never sends a key.
 */
export async function probeBridge(
  address: BridgeAddress,
  timeoutMs = 4_000,
): Promise<{ ok: true; bridge: Probe } | { ok: false; why: "unreachable" | "not-bridge" }> {
  let cert: PeerCertificate | null = null;
  let answer: BridgeAnswer;
  try {
    answer = await send(
      {
        host: address.host,
        port: address.port,
        path: "/api/0/config",
        method: "GET",
        rejectUnauthorized: false,
        agent: false,
        headers: { accept: "application/json" },
      },
      undefined,
      timeoutMs,
      (c) => (cert = c),
      { whole: timeoutMs, maxBody: PROBE_MAX_BODY },
    );
  } catch {
    return { ok: false, why: "unreachable" };
  }
  const config = answer.json as { bridgeid?: unknown; name?: unknown; modelid?: unknown } | null;
  const id = typeof config?.bridgeid === "string" ? config.bridgeid.toLowerCase() : "";
  const got = cert as PeerCertificate | null;
  if (answer.status !== 200 || !/^[0-9a-f]{16}$/.test(id) || !got || cnOf(got).toLowerCase() !== id) return { ok: false, why: "not-bridge" };
  return {
    ok: true,
    bridge: {
      id,
      name: typeof config?.name === "string" && config.name.trim() ? config.name.trim().slice(0, 100) : "Hue Bridge",
      modelId: typeof config?.modelid === "string" ? config.modelid.slice(0, 20) : "",
      cert: { pem: pemOf(got), fingerprint: got.fingerprint256 },
    },
  };
}

/** One bridge, trusting only its own certificate. */
export interface BridgeLink {
  readonly address: BridgeAddress;
  /** Any method and path; `key` adds the `hue-application-key` header. Throws a BridgeError when no answer could be used. */
  request(method: "GET" | "PUT" | "POST", path: string, options?: { body?: unknown; key?: string; timeoutMs?: number }): Promise<BridgeAnswer>;
  close(): void;
}

export function openBridgeLink(address: BridgeAddress, cert: PinnedCert): BridgeLink {
  const agent = new Agent({ keepAlive: true, maxSockets: 4 });
  return {
    address,
    async request(method, path, options = {}) {
      const body = options.body === undefined ? undefined : JSON.stringify(options.body);
      const headers: Record<string, string> = { accept: "application/json" };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (options.key) headers["hue-application-key"] = options.key;
      const once = (): Promise<BridgeAnswer> =>
        send(
          {
            host: address.host,
            port: address.port,
            path,
            method,
            headers,
            agent,
            ca: [cert.pem],
            allowPartialTrustChain: true,
            rejectUnauthorized: true,
            // The bridge is named by its id, not its address: compare the certificate itself with the one noted at pairing.
            checkServerIdentity: (_host, peer) => {
              if (peer.fingerprint256 === cert.fingerprint) return undefined;
              return Object.assign(new Error("not the paired bridge"), { code: "NOT_THE_PAIRED_BRIDGE" });
            },
          },
          body,
          options.timeoutMs ?? 5_000,
        );
      try {
        return await once().catch((err: unknown) => {
          // The bridge had closed a kept-open connection: once more, on a new one (where its certificate is checked again).
          if (err instanceof BridgeError && err.stale) return once();
          throw err;
        });
      } catch (err) {
        const failure = failureOf(err);
        // Before "another bridge": the paired one's certificate, only ended or not good yet, is still the paired one's.
        const dates = await outOfDate(failure, `https://${addressText(address)}`, cert);
        if (dates === "certificate-ended") throw new BridgeError(dates, "The bridge's certificate has ended, going by this PC's clock.");
        if (dates === "certificate-early") throw new BridgeError(dates, "The bridge's certificate isn't good yet, going by this PC's clock.");
        if (dates === "unknown") throw new BridgeError("unreachable", "The bridge didn't answer.");
        throw failure;
      }
    },
    close() {
      agent.destroy();
    },
  };
}
