/**
 * One WebSocket session with Home Assistant's WebSocket API (research 19): `auth_required`, then `auth` with an
 * access token from signing in (auth.ts), then `auth_ok` or `auth_invalid`; after that, commands with ids and their `result`, and ping and pong.
 * Nothing is subscribed to: ShowSteward only asks (decision record 63, one way only).
 *
 * The access token is sent in the `auth` message only, and never logged.
 */
import WebSocket from "ws";
import type { Schedule } from "../ports/index.js";
import { isHomeNetwork, shortAddress, websocketAddress } from "./address.js";
import { codeOf, outOfDate, outOfDateReason, pinnedTls, UNTRUSTED_CERTIFICATE, type HaPin, type OutOfDate } from "./certificate.js";

/**
 * Why no session: nothing answered, it isn't Home Assistant, its certificate isn't trusted, the certificate isn't the
 * one the streamer trusted there (`different`), it has ended or isn't good yet, or the access token was refused.
 */
export interface LinkFailure {
  kind: "unreachable" | "not-ha" | "certificate" | "different" | OutOfDate | "no-https" | "refused";
  reason: string;
}

/** Home Assistant said no to a command, with its own code and words. */
export class HaRefusal extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "HaRefusal";
    this.code = code;
  }
}

/** The session ended, or an answer didn't come in time: whether the command was done is not known. */
export class HaGone extends Error {
  constructor(message = "Home Assistant stopped answering.") {
    super(message);
    this.name = "HaGone";
  }
}

export interface HaLink {
  /** Home Assistant's version, from `auth_required`. */
  readonly version: string;
  /** Sends a command (its id is added) and gives its `result`. Rejects with HaRefusal or HaGone. */
  call<T = unknown>(message: Record<string, unknown>, timeoutMs?: number): Promise<T>;
  /** True when a pong came back in time. */
  ping(timeoutMs: number): Promise<boolean>;
  close(): void;
  /** Called once when the session ends, whoever ended it. */
  onClose(listener: () => void): void;
}

export interface OpenOptions {
  address: string;
  /** Null: only check that Home Assistant answers (`auth_required`), then close. */
  token: string | null;
  schedule: Schedule;
  /** How long to wait for the handshake and for `auth_ok`. */
  timeoutMs?: number;
  /** The certificate the streamer trusted at this https address: the only one taken (certificate.ts). */
  pin?: HaPin | null;
}

export type OpenResult = { ok: true; version: string; link: HaLink | null } | { ok: false; failure: LinkFailure };

/** `closeTimeout` is missing from the types of `ws` (lesson 66: a closing line may not say so for 30 seconds). */
type SocketOptions = WebSocket.ClientOptions & { closeTimeout: number };

const CALL_MS = 10_000;
/** get_states and get_services of a big home can be several megabytes. */
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
const CERT_CODES = /^(CERT_|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_|ERR_TLS_CERT|ERR_SSL|HOSTNAME_MISMATCH)/;

async function failureOf(err: unknown, address: string, pin: HaPin | null, schedule: Schedule): Promise<LinkFailure> {
  const code = codeOf(err);
  const message = err instanceof Error ? err.message : String(err);
  // Something that speaks plain http answered an https address (HA5-1: no scheme typed is https).
  if (code === "ERR_SSL_WRONG_VERSION_NUMBER" || /wrong version number|packet length too long/i.test(message))
    return {
      kind: "no-https",
      reason: isHomeNetwork(address)
        ? `${shortAddress(address)} doesn't use https. If it is your Home Assistant at home, type http:// in front of its address. ShowSteward then signs in to it without encryption, as Home Assistant's own app does at home.`
        : `${shortAddress(address)} doesn't use https. Type its https address, or your Home Assistant Cloud address.`,
    };
  // Before "another certificate": one that has only ended is still the one trusted.
  const dates = await outOfDate(err, address, pin, schedule);
  if (dates === "certificate-ended" || dates === "certificate-early") return { kind: dates, reason: outOfDateReason(dates, address) };
  const silent: LinkFailure = {
    kind: "unreachable",
    reason: `Nothing answered at ${shortAddress(address)}. Check the address, and that Home Assistant is running.`,
  };
  if (dates === "unknown") return silent;
  // A certificate the streamer trusted here, and another answered: nothing was sent (as Hue's "different").
  if (dates === "different" || (pin && UNTRUSTED_CERTIFICATE.test(code)))
    return {
      kind: "different",
      reason: `${shortAddress(address)} answered with another certificate than the one you trusted there, so ShowSteward sent nothing.`,
    };
  // Never "use http instead": a certificate that fails is what an impostor on the network would show.
  if (CERT_CODES.test(code) || UNTRUSTED_CERTIFICATE.test(code))
    return {
      kind: "certificate",
      reason: isHomeNetwork(address)
        ? `This PC doesn't trust the certificate of ${shortAddress(address)}, so ShowSteward didn't sign in there. If it is your own Home Assistant at home, you can trust its certificate.`
        : `This PC doesn't trust the certificate of ${shortAddress(address)}, so ShowSteward didn't sign in there. Use your Home Assistant Cloud address, or an address with a certificate this PC trusts.`,
    };
  if (/Unexpected server response/i.test(message))
    return { kind: "not-ha", reason: `${shortAddress(address)} answered, but it isn't a Home Assistant address.` };
  return silent;
}

export function openLink(options: OpenOptions): Promise<OpenResult> {
  const { address, token, schedule } = options;
  const limit = options.timeoutMs ?? CALL_MS;
  const pin = options.pin && address.startsWith("https://") ? options.pin : null;
  return new Promise((resolve) => {
    const socketOptions: SocketOptions = {
      handshakeTimeout: limit,
      closeTimeout: 1_000,
      perMessageDeflate: false,
      maxPayload: MAX_MESSAGE_BYTES,
      // A trusted certificate of the streamer's: that one and nothing else (certificate.ts). `ws` hands these to Node's
      // tls.connect as they are; its own type for checkServerIdentity isn't the one Node calls, hence the cast.
      ...(pin ? (pinnedTls(pin) as unknown as Partial<WebSocket.ClientOptions>) : {}),
    };
    let ws: WebSocket;
    try {
      ws = new WebSocket(websocketAddress(address), socketOptions);
    } catch (err) {
      void failureOf(err, address, pin, schedule).then((failure) => resolve({ ok: false, failure }));
      return;
    }
    let settled = false;
    let version = "";
    let open: HaLinkImpl | null = null;
    const settle = (result: OpenResult | Promise<OpenResult>): void => {
      if (settled) return;
      settled = true;
      cancelTimer();
      if (result instanceof Promise || !result.ok || result.link === null) ws.close();
      resolve(result);
    };
    const cancelTimer = schedule(() => {
      settle({
        ok: false,
        failure: {
          kind: "unreachable",
          reason: `Nothing answered at ${shortAddress(address)} in time. Check the address, and that Home Assistant is running.`,
        },
      });
      ws.terminate();
    }, limit);
    ws.on("error", (err) => {
      if (!settled) settle(failureOf(err, address, pin, schedule).then((failure): OpenResult => ({ ok: false, failure })));
    });
    ws.on("close", () => {
      if (!settled) settle({ ok: false, failure: { kind: "unreachable", reason: `${shortAddress(address)} closed the connection. Check the address.` } });
      open?.ended();
    });
    ws.on("message", (data, isBinary) => {
      if (isBinary) return;
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(
          Buffer.isBuffer(data) ? data.toString("utf8") : Buffer.concat(Array.isArray(data) ? data : [Buffer.from(data)]).toString("utf8"),
        ) as Record<string, unknown>;
      } catch {
        if (!settled) settle({ ok: false, failure: { kind: "not-ha", reason: `${shortAddress(address)} answered, but it isn't a Home Assistant address.` } });
        return;
      }
      if (open) {
        open.heard(message);
        return;
      }
      if (message.type === "auth_required") {
        version = typeof message.ha_version === "string" ? message.ha_version.slice(0, 40) : "";
        if (token === null) settle({ ok: true, version, link: null });
        else ws.send(JSON.stringify({ type: "auth", access_token: token }));
        return;
      }
      if (message.type === "auth_ok" && token !== null) {
        open = new HaLinkImpl(ws, version, schedule);
        settle({ ok: true, version, link: open });
        return;
      }
      if (message.type === "auth_invalid") {
        settle({
          ok: false,
          failure: {
            kind: "refused",
            reason: "Home Assistant didn't accept ShowSteward's sign-in.",
          },
        });
        return;
      }
      if (!settled) settle({ ok: false, failure: { kind: "not-ha", reason: `${shortAddress(address)} answered, but it isn't a Home Assistant address.` } });
    });
  });
}

class HaLinkImpl implements HaLink {
  private next = 1;
  private readonly waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; cancel: () => void }>();
  private readonly closeListeners: (() => void)[] = [];
  private done = false;

  constructor(
    private readonly ws: WebSocket,
    readonly version: string,
    private readonly schedule: Schedule,
  ) {}

  call<T>(message: Record<string, unknown>, timeoutMs = CALL_MS): Promise<T> {
    if (this.done || this.ws.readyState !== WebSocket.OPEN) return Promise.reject(new HaGone());
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      const cancel = this.schedule(() => {
        this.waiting.delete(id);
        reject(new HaGone("Home Assistant didn't answer in time."));
      }, timeoutMs);
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject, cancel });
      try {
        this.ws.send(JSON.stringify({ ...message, id }));
      } catch {
        cancel();
        this.waiting.delete(id);
        reject(new HaGone());
      }
    });
  }

  async ping(timeoutMs: number): Promise<boolean> {
    try {
      await this.call({ type: "ping" }, timeoutMs);
      return true;
    } catch {
      return false;
    }
  }

  heard(message: Record<string, unknown>): void {
    const id = typeof message.id === "number" ? message.id : null;
    const wait = id === null ? undefined : this.waiting.get(id);
    if (!wait || id === null) return;
    this.waiting.delete(id);
    wait.cancel();
    if (message.type === "pong") wait.resolve(null);
    else if (message.type === "result" && message.success === true) wait.resolve(message.result);
    else if (message.type === "result") {
      const error = (message.error ?? {}) as { code?: unknown; message?: unknown };
      wait.reject(
        new HaRefusal(
          typeof error.code === "string" ? error.code : "unknown",
          typeof error.message === "string" ? error.message.slice(0, 300) : "no reason given",
        ),
      );
    } else wait.reject(new HaGone("Home Assistant sent something unexpected."));
  }

  ended(): void {
    if (this.done) return;
    this.done = true;
    for (const [, wait] of this.waiting) {
      wait.cancel();
      wait.reject(new HaGone());
    }
    this.waiting.clear();
    for (const listener of this.closeListeners.splice(0)) listener();
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      this.ws.terminate();
    }
    // Lesson 66: don't wait for the line to say it closed before letting the rest of ShowSteward know.
    this.ended();
  }

  onClose(listener: () => void): void {
    if (this.done) listener();
    else this.closeListeners.push(listener);
  }
}
