/**
 * What ShowSteward's relay does besides keeping messages (packages/core/src/donations/fake-relay.ts): the sign-ins that need its
 * secrets (apps/relay/src/sign-in.ts), and what it keeps of a message, how it seals that and which links it takes away, by its own code.
 */
import { generateKeyPairSync, sign } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readBmac } from "../../../apps/relay/src/bmac.js";
import { readFourthwall } from "../../../apps/relay/src/fourthwall.js";
import { readKofi } from "../../../apps/relay/src/kofi.js";
import { noRoomFor } from "../../../apps/relay/src/newest.js";
import { readPatreon } from "../../../apps/relay/src/patreon.js";
import { seal } from "../../../apps/relay/src/seal.js";
import { fourthwallSigned, patreonSigned, throneSigned } from "../../../apps/relay/src/signatures.js";
import { readThrone } from "../../../apps/relay/src/throne.js";
import { bmacRepeat } from "../../../packages/protocol/src/relay.js";
import type { FakeRelayOptions } from "../../../packages/core/src/donations/testing.js";

interface Service {
  /** Its sign-in page, with what the relay asks for. */
  page: string;
  asks: Record<string, string>;
  /** Where the relay asks for a token, and how it writes the question. */
  tokens: string;
  as: "json" | "form";
  client: { id: string; secret: string };
}
export type SignIns = Partial<Record<string, Service>>;

const one = (header: string | string[] | undefined): string | null => (Array.isArray(header) ? (header[0] ?? null) : (header ?? null));

/** Throne signs with a key of its own, which nobody else has: a test has one that it made up, and the relay here checks by that one. */
const THRONE = generateKeyPairSync("ed25519");
const THRONE_CHECKS_BY = THRONE.publicKey.export({ type: "spki", format: "der" }).toString("base64");
/** What Throne puts beside a message it sends at `at`, in ms. */
export const signedByThrone = (body: string, at: number, { privateKey } = THRONE): Record<string, string> => {
  const timestamp = String(Math.floor(at / 1_000));
  return { "x-signature-timestamp": timestamp, "x-signature-ed25519": sign(null, Buffer.from(`${timestamp}.${body}`), privateKey).toString("hex") };
};
/** The same by somebody who isn't Throne. */
export const signedByAStranger = (body: string, at: number): Record<string, string> => signedByThrone(body, at, generateKeyPairSync("ed25519"));

/** `toSeal` is given each message as it is about to be sealed: nobody can look at it after that. `now`: the relay's clock. */
export const keeps = (toSeal: string[], now: () => number): Pick<FakeRelayOptions, "kofi" | "seal" | "over" | "signed"> => ({
  kofi: readKofi,
  seal: (install, publicKey, message) => {
    toSeal.push(JSON.stringify(message));
    return seal(install, publicKey, message as Parameters<typeof seal>[2]);
  },
  over: noRoomFor,
  signed: signedFor(now),
});

function signedFor(now: () => number): NonNullable<FakeRelayOptions["signed"]> {
  return async ({ service, body, headers, key }) => {
    const bytes = new Uint8Array(body);
    const said = body.toString("utf8");
    switch (service) {
      case "patreon": {
        if (!patreonSigned(bytes, one(headers["x-patreon-signature"]), key)) return "unsigned";
        const kept = readPatreon(said, one(headers["x-patreon-event"]));
        return kept && { kept, id: `${kept.event}:${kept.memberId}:${kept.lastChargeDate}` };
      }
      case "fourthwall": {
        if (!(await fourthwallSigned(bytes, [one(headers["x-fourthwall-hmac-apps-sha256"])], [key]))) return "unsigned";
        const kept = readFourthwall(said);
        return kept && kept !== "not-taken" ? { kept, id: kept.id } : null;
      }
      case "bmac": {
        const kept = readBmac(said);
        return kept && { kept, id: bmacRepeat(kept) };
      }
      case "throne": {
        const given = { timestamp: one(headers["x-signature-timestamp"]), signature: one(headers["x-signature-ed25519"]) };
        if (!(await throneSigned(bytes, given, now(), THRONE_CHECKS_BY))) return "unsigned";
        const read = readThrone(said);
        return read && read !== "not-taken" ? { kept: read.message, id: read.message.id, account: read.creator } : null;
      }
    }
  };
}

export async function bodyOf(request: IncomingMessage): Promise<string> {
  let body = "";
  for await (const part of request) body += String(part);
  return body;
}
export const redirect = (response: ServerResponse, to: string, query: Record<string, string>): void =>
  void response.writeHead(302, { location: `${to}?${new URLSearchParams(query).toString()}` }).end();
export async function passOn(response: ServerResponse, to: string, type: string, body: string): Promise<void> {
  const from = await fetch(to, { method: "POST", headers: { "content-type": type }, body });
  response.writeHead(from.status, { "content-type": "application/json" }).end(await from.text());
}

/** The browser goes to the service, back to ShowSteward on this computer, and ShowSteward asks for the token. */
export async function signsIn(
  relay: string,
  name: string,
  step: string,
  services: SignIns,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<boolean> {
  const service = services[name];
  if (!service) return false;
  const back = `${relay}/oauth/${name}/return`;
  const { state = "", ...given } = Object.fromEntries(new URL(request.url ?? "/", relay).searchParams);
  if (step === "start") {
    redirect(response, service.page, { ...service.asks, redirect_uri: back, state: `${given.port}.${state}` });
    return true;
  }
  if (step === "return") {
    const dot = state.indexOf(".");
    redirect(response, `http://127.0.0.1:${state.slice(0, dot)}/donations/${name}`, { ...given, state: state.slice(dot + 1) });
    return true;
  }
  const { code, refreshToken } = JSON.parse(await bodyOf(request)) as { code?: string; refreshToken?: string };
  const asked: Record<string, string> = {
    ...(code === undefined
      ? { grant_type: "refresh_token", refresh_token: refreshToken ?? "" }
      : { grant_type: "authorization_code", code, redirect_uri: back }),
    client_id: service.client.id,
    client_secret: service.client.secret,
  };
  if (service.as === "json") await passOn(response, service.tokens, "application/json", JSON.stringify(asked));
  else await passOn(response, service.tokens, "application/x-www-form-urlencoded", new URLSearchParams(asked).toString());
  return true;
}
