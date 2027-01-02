/**
 * Pairing a phone or tablet with the web deck (K-01, S-21; docs/v2/12-decks-and-hotkeys.md):
 *
 * 1. S-21 makes a code (`start`): a secret for the QR code's link (32 random bytes, after the # so
 *    it never reaches a request line, a log or a Referer) and six digits to type instead. It lasts
 *    two minutes and works once. A device that types five wrong ones is refused for that code, so one on the
 *    network can't stop another from pairing; thirty from all of them together and it stops working.
 * 2. The phone opens it (`open`): the code is used up, and a pairing request is made with its own
 *    secret (the phone keeps it) and a four-digit check code that both screens show.
 * 3. The phone asks (`ask`): S-21 shows "Allow "iPhone · Safari" to control ShowSteward?" with the
 *    check code. Nothing works until the PC says yes.
 * 4. Allow makes a device client; the phone collects its key once (`status`), and the request is
 *    gone. A key not collected in time is revoked again, and so is one made for a request that went
 *    while it was being made, so no key is left that nobody holds.
 *
 * Every secret is compared in constant time. Pure apart from the clock and random bytes, so it is
 * tested alone (pairing.unit.test.ts).
 */
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  PAIRING_MAX_WRONG,
  PAIRING_MAX_WRONG_IN_ALL,
  PAIRING_MS,
  type PairOpenResult,
  type PairStatus,
  type PairStatusResult,
  type RemoteApiState,
  type RemoteDeviceForm,
} from "@showsteward/protocol";

/** How long an allowed phone has to collect its key. */
const COLLECT_MS = 30_000;
const MAX_REQUESTS = 8;
const OLD_CODES = 8;
const NO_LONGER = "That code has run out or has been used. Make a new one on your PC, in Studio → Connections → Decks.";

interface Code {
  secret: string;
  typed: string;
  expiresAt: number;
  used: boolean;
  /** Wrong codes typed for it, by the address they came from. */
  wrong: Map<string, number>;
}

interface Request {
  /** S-21's handle for Allow and Refuse; the phone never sees it. */
  id: string;
  /** The phone's handle; S-21 never sees it. */
  secret: string;
  check: string;
  name: string;
  form?: RemoteDeviceForm;
  expiresAt: number;
  status: Exclude<PairStatus, "expired">;
  /** Allowed: the client made for it, and its key until the phone collects it. */
  client?: { id: string; token: string; name: string };
  /** Allow was pressed and its key is being made: a second answer does nothing. */
  answering?: boolean;
}

export type OpenOutcome = { ok: true; result: PairOpenResult } | { ok: false; reason: string };

export interface PairingDeps {
  now: () => number;
  /** The PC's name, shown on the phone. */
  pcName: () => string;
  /** Something S-21 shows changed (a code used, a device asking, a request gone). */
  onChange: () => void;
  /** A key that was never collected: the client goes again. */
  revoke: (clientId: string) => void;
  /** Tests only: the four digits both screens show. Left out: node:crypto's. */
  check?: (() => string | undefined) | undefined;
}

export interface Pairing {
  start(): { secret: string; typed: string; expiresAt: number };
  stop(): void;
  /** `address`: where the device calls from; wrong codes are counted for each. */
  open(code: string, name: string, address: string, form?: RemoteDeviceForm): OpenOutcome;
  ask(request: string): PairStatusResult;
  status(request: string): PairStatusResult;
  cancel(request: string): PairStatusResult;
  /** S-21's Allow or Refuse. `pair` makes the device client and returns its key. */
  answer(id: string, allow: boolean, pair: (name: string, form?: RemoteDeviceForm) => Promise<{ id: string; token: string; name: string }>): Promise<boolean>;
  state(): RemoteApiState["pairing"];
  /** The web deck was switched off: every code and request goes. */
  clear(): void;
  dispose(): void;
}

const sameSecret = (a: string, b: string): boolean => {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
};

export function createPairing(deps: PairingDeps): Pairing {
  let code: Code | null = null;
  /** The digits of the codes before this one. The Decks page shows a new one as soon as one is used or has run out, and somebody may still type the old. */
  let old: string[] = [];
  const requests: Request[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  /** Drops what has run out; true when anything went. */
  function sweep(): boolean {
    const now = deps.now();
    let changed = false;
    if (code && code.expiresAt <= now) {
      ends();
      changed = true;
    }
    for (const r of requests.filter((x) => x.expiresAt <= now)) {
      drop(r);
      changed = true;
    }
    return changed;
  }

  function ends(): void {
    if (code) old = [code.typed, ...old].slice(0, OLD_CODES);
    code = null;
  }

  /** A request goes, and with it a key it was given but never collected. */
  function drop(r: Request): void {
    const at = requests.indexOf(r);
    if (at >= 0) requests.splice(at, 1);
    if (r.client) deps.revoke(r.client.id);
  }

  /** Wakes at the next expiry, so S-21's prompt and code go when they run out. */
  function schedule(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    const times = [code?.expiresAt, ...requests.map((r) => r.expiresAt)].filter((t): t is number => t !== undefined);
    if (times.length === 0) return;
    const wait = Math.max(0, Math.min(...times) - deps.now()) + 50;
    timer = setTimeout(() => {
      timer = null;
      if (sweep()) deps.onChange();
      schedule();
    }, wait);
    timer.unref?.();
  }

  const changed = (): void => {
    schedule();
    deps.onChange();
  };

  const find = (secret: string): Request | undefined => requests.find((r) => sameSecret(r.secret, secret));

  const statusOf = (r: Request | undefined): PairStatusResult =>
    r ? { status: r.status, expiresAt: r.expiresAt } : { status: "expired", expiresAt: deps.now() };

  return {
    start() {
      sweep();
      ends();
      const typed = String(randomInt(0, 1_000_000)).padStart(6, "0");
      code = { secret: randomBytes(32).toString("base64url"), typed, expiresAt: deps.now() + PAIRING_MS, used: false, wrong: new Map() };
      changed();
      return { secret: code.secret, typed: code.typed, expiresAt: code.expiresAt };
    },
    stop() {
      if (!code) return;
      code = null;
      changed();
    },
    open(given, name, address, form) {
      sweep();
      const typed = given.replace(/\s+/g, "");
      if (!code || code.used) return { ok: false, reason: NO_LONGER };
      // The QR code's secret can't be guessed, so nobody's wrong codes stand in its way. Six digits can be.
      if (!sameSecret(given, code.secret)) {
        const wrong = code.wrong.get(address) ?? 0;
        if (wrong >= PAIRING_MAX_WRONG) return { ok: false, reason: "Too many wrong codes from this device. Press New code on your PC, then type that one." };
        if (!sameSecret(typed, code.typed)) {
          code.wrong.set(address, wrong + 1);
          if ([...code.wrong.values()].reduce((a, b) => a + b, 0) >= PAIRING_MAX_WRONG_IN_ALL) {
            ends();
            changed();
          }
          if (old.includes(typed)) return { ok: false, reason: NO_LONGER };
          return { ok: false, reason: "That code doesn't match. Check the code on your PC and try again." };
        }
      }
      code.used = true;
      const request: Request = {
        id: randomBytes(8).toString("hex"),
        secret: randomBytes(32).toString("base64url"),
        check: deps.check?.() ?? String(randomInt(0, 10_000)).padStart(4, "0"),
        name,
        ...(form ? { form } : {}),
        expiresAt: deps.now() + PAIRING_MS,
        status: "ready",
      };
      requests.push(request);
      while (requests.length > MAX_REQUESTS) drop(requests[0]!);
      changed();
      return { ok: true, result: { request: request.secret, check: request.check, pc: deps.pcName().slice(0, 64), name, expiresAt: request.expiresAt } };
    },
    ask(secret) {
      sweep();
      const r = find(secret);
      if (r?.status === "ready") {
        r.status = "waiting";
        changed();
      }
      return statusOf(r);
    },
    status(secret) {
      sweep();
      const r = find(secret);
      if (!r) return statusOf(r);
      if (r.status === "allowed" && r.client) {
        // The key is handed over once; then the request is gone.
        requests.splice(requests.indexOf(r), 1);
        changed();
        return { status: "allowed", expiresAt: r.expiresAt, token: r.client.token, name: r.client.name };
      }
      if (r.status === "refused" || r.status === "cancelled") {
        requests.splice(requests.indexOf(r), 1);
        changed();
      }
      return statusOf(r);
    },
    cancel(secret) {
      const r = find(secret);
      if (r) {
        drop(r);
        changed();
      }
      return r ? { status: "cancelled", expiresAt: r.expiresAt } : statusOf(r);
    },
    async answer(id, allow, pair) {
      sweep();
      const r = requests.find((x) => x.id === id && x.status === "waiting" && !x.answering);
      if (!r) return false;
      if (!allow) {
        r.status = "refused";
        changed();
        return true;
      }
      r.answering = true;
      let client: { id: string; token: string; name: string };
      try {
        client = await pair(r.name, r.form);
      } finally {
        r.answering = false;
      }
      // Cancelled, run out or switched off while the key was being made: nobody will collect it.
      if (!requests.includes(r)) {
        deps.revoke(client.id);
        return false;
      }
      r.client = client;
      r.status = "allowed";
      r.expiresAt = deps.now() + COLLECT_MS;
      changed();
      return true;
    },
    state() {
      sweep();
      return {
        codeExpiresAt: code && !code.used ? code.expiresAt : null,
        codeUsed: code?.used ?? false,
        asking: requests.filter((r) => r.status === "waiting").map((r) => ({ id: r.id, name: r.name, check: r.check, expiresAt: r.expiresAt })),
      };
    },
    clear() {
      code = null;
      for (const r of [...requests]) drop(r);
      changed();
    },
    dispose() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * A device's name from its browser's User-Agent, as S-21 lists it: "iPhone · Safari",
 * "Pixel 9 · Chrome", "Android tablet · Firefox". The streamer can rename it.
 */
export function deviceNameFrom(userAgent: string | undefined): string {
  const ua = userAgent ?? "";
  let device = "Phone or tablet";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua))) device = "iPad";
  else if (/iPhone/.test(ua)) device = "iPhone";
  else if (/Android/.test(ua)) {
    // "Linux; Android 14; Pixel 9)": the model, unless the browser hides it ("K").
    const model = /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?\)/.exec(ua)?.[1]?.trim();
    device = model && model !== "K" && model.length <= 30 ? model : /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  } else if (/Windows/.test(ua)) device = "Windows PC";
  else if (/Macintosh/.test(ua)) device = "Mac";
  else if (/CrOS/.test(ua)) device = "Chromebook";
  else if (/Linux/.test(ua)) device = "Linux PC";
  let browser = "";
  if (/SamsungBrowser/.test(ua)) browser = "Samsung Internet";
  else if (/Edg(A|iOS)?\//.test(ua)) browser = "Edge";
  else if (/Firefox|FxiOS/.test(ua)) browser = "Firefox";
  else if (/CriOS|Chrome\//.test(ua)) browser = "Chrome";
  else if (/Safari\//.test(ua)) browser = "Safari";
  return (browser ? `${device} · ${browser}` : device).slice(0, 60);
}

/** Whether it is a phone, a tablet or a computer, from the same words; undefined where they don't say. */
export function deviceFormFrom(userAgent: string | undefined): RemoteDeviceForm | undefined {
  const ua = userAgent ?? "";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua))) return "tablet";
  if (/iPhone/.test(ua)) return "phone";
  // Android's browsers say "Mobile" on a phone, and leave it out on a tablet.
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "phone" : "tablet";
  return /Windows|Macintosh|CrOS|Linux/.test(ua) ? "computer" : undefined;
}

/** The name, or "<name> 2", "<name> 3"… when a device already has it. */
export function uniqueName(name: string, taken: readonly string[]): string {
  if (!taken.includes(name)) return name;
  for (let n = 2; ; n++) {
    const next = `${name.slice(0, 56)} ${n}`;
    if (!taken.includes(next)) return next;
  }
}
