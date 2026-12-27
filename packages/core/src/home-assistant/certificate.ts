/**
 * Trusting a Home Assistant at home that has a certificate of its own (S-54; HA5-1), the way the Hue bridge's is
 * remembered (hue/bridge-link.ts): the certificate is shown to the streamer once, with its fingerprint, and trusted
 * only when they say so. From then on every connection to that address trusts that one certificate and nothing else:
 * one that answers with another fails in the handshake, before anything (a token included) is sent.
 *
 * - Offered only for an https address on the home network, and only for a certificate that hasn't ended.
 * - Kept with the address, in the `home-assistant` settings area, which no window can write (IPC5-1) and which never
 *   goes in a set-up file or support bundle; its fingerprint is kept beside the sign-in in the secure store too, so
 *   the sign-in is sent only to the certificate it was made with (lesson 205).
 */
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { connect as tlsConnect, type PeerCertificate, type TLSSocket } from "node:tls";
import { systemSchedule, type Schedule } from "../ports/index.js";
import { shortAddress } from "./address.js";

/** A certificate the streamer trusted: PEM, and its SHA-256 fingerprint ("AB:CD:…"). */
export interface HaPin {
  pem: string;
  fingerprint: string;
}

/** What a look at an address's certificate found. */
export interface PeekedCertificate {
  pin: HaPin;
  /** Its common name, or "". */
  name: string;
  /** When it ends (ms), or null when that can't be read. */
  validTo: number | null;
}

/** Node's names for a certificate that isn't trusted, or isn't the one trusted. */
export const UNTRUSTED_CERTIFICATE =
  /^(CERT_|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_|ERR_TLS_CERT|HOSTNAME_MISMATCH|NOT_THE_TRUSTED_CERTIFICATE)/;

export const codeOf = (err: unknown): string => (typeof (err as { code?: unknown })?.code === "string" ? (err as { code: string }).code : "");

/** A certificate refused for its dates only: it has ended, or isn't good yet, going by this PC's clock. */
export type OutOfDate = "certificate-ended" | "certificate-early";
const OUT_OF_DATE: Readonly<Record<string, OutOfDate>> = { CERT_HAS_EXPIRED: "certificate-ended", CERT_NOT_YET_VALID: "certificate-early" };

/**
 * Whether a connection failed for its certificate's dates. Node gives the last thing wrong with a certificate, so
 * somebody else's that has ended reads the same as the trusted one that has: with a `pin`, the certificate is looked at
 * again, and one that isn't the trusted one is `different`. "unknown": it couldn't be looked at. Null: another reason.
 */
export async function outOfDate(
  err: unknown,
  address: string,
  pin: HaPin | null,
  schedule: Schedule = systemSchedule,
): Promise<OutOfDate | "different" | "unknown" | null> {
  // fetch gives its reason in `cause`.
  const why = OUT_OF_DATE[codeOf(err)] ?? OUT_OF_DATE[codeOf((err as { cause?: unknown } | null)?.cause)];
  if (!why || !pin) return why ?? null;
  const seen = await peekCertificate(address, schedule);
  if (!seen) return "unknown";
  return seen.pin.fingerprint === pin.fingerprint ? why : "different";
}

export const outOfDateReason = (why: OutOfDate, address: string): string =>
  why === "certificate-ended"
    ? `The certificate of ${shortAddress(address)} has ended, going by this PC's clock, so ShowSteward sent nothing. Check this PC's date and time. If they are right, make Home Assistant a new certificate, then try again.`
    : `The certificate of ${shortAddress(address)} isn't good yet, going by this PC's clock, so ShowSteward sent nothing. Check this PC's date and time, then try again.`;

/** A certificate as PEM text. */
function pemOf(cert: PeerCertificate): string {
  const lines = cert.raw.toString("base64").match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`;
}

const cnOf = (cert: PeerCertificate): string => {
  const cn = (cert.subject as unknown as Record<string, unknown> | undefined)?.CN;
  return Array.isArray(cn) ? String(cn[0] ?? "") : typeof cn === "string" ? cn : "";
};

/** Where an https address is, for a TLS connection; null for anything else. */
function hostPort(address: string): { host: string; port: number } | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  return { host: url.hostname.replace(/^\[|\]$/g, ""), port: url.port ? Number(url.port) : 443 };
}

/**
 * Looks at the certificate an https address answers with, without trusting it, and sends nothing over the
 * connection. Null when nothing answered with one in time.
 */
export function peekCertificate(address: string, schedule: Schedule, timeoutMs = 5_000): Promise<PeekedCertificate | null> {
  const where = hostPort(address);
  if (!where) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    let socket: TLSSocket | null = null;
    let cancel: () => void = () => undefined;
    const finish = (value: PeekedCertificate | null): void => {
      if (settled) return;
      settled = true;
      cancel();
      socket?.destroy();
      resolve(value);
    };
    cancel = schedule(() => finish(null), timeoutMs);
    try {
      socket = tlsConnect({ host: where.host, port: where.port, rejectUnauthorized: false, ...(isIP(where.host) ? {} : { servername: where.host }) }, () => {
        const cert = socket?.getPeerCertificate(false);
        if (!cert || !cert.raw || !cert.fingerprint256) return finish(null);
        const ends = Date.parse(cert.valid_to);
        finish({ pin: { pem: pemOf(cert), fingerprint: cert.fingerprint256 }, name: cnOf(cert).slice(0, 200), validTo: Number.isFinite(ends) ? ends : null });
      });
      socket.on("error", () => finish(null));
    } catch {
      finish(null);
    }
  });
}

/**
 * TLS options that trust this one certificate and nothing else: no root certificates, and the certificate itself
 * compared whole, so its name and the address don't have to match (a self-signed one at home rarely names it).
 */
export function pinnedTls(pin: HaPin): {
  ca: string[];
  allowPartialTrustChain: true;
  rejectUnauthorized: true;
  checkServerIdentity: (host: string, peer: PeerCertificate) => Error | undefined;
} {
  return {
    ca: [pin.pem],
    allowPartialTrustChain: true,
    rejectUnauthorized: true,
    checkServerIdentity: (_host, peer) =>
      peer.fingerprint256 === pin.fingerprint ? undefined : Object.assign(new Error("not the trusted certificate"), { code: "NOT_THE_TRUSTED_CERTIFICATE" }),
  };
}

/** One form POST over a connection that trusts only `pin`. Never follows a redirect; reads at most 1 MB. */
export function pinnedPost(url: URL, body: string, pin: HaPin, timeoutMs: number): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      fn();
    };
    const req = httpsRequest(
      {
        host: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        // A connection of its own every time: a resumed session would skip the certificate's check.
        agent: false,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
        ...pinnedTls(pin),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 1024 * 1024) {
            req.destroy();
            done(() => reject(new Error("Home Assistant's answer was too long.")));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          let json: unknown = null;
          try {
            json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            json = null;
          }
          done(() => resolve({ status: res.statusCode ?? 0, json }));
        });
        res.on("error", (err) => done(() => reject(err)));
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      done(() => reject(new Error("Home Assistant didn't answer in time.")));
    });
    req.on("error", (err) => done(() => reject(err)));
    req.end(body);
  });
}
