/**
 * What ShowSteward keeps about Home Assistant (S-54; decision record 63). The refresh token Home Assistant gives at
 * sign-in is in the secure store, never here: only who signed in, by their name in Home Assistant, and when.
 *
 * A certificate the streamer trusted at an https address at home (a self-signed one, HA5-1) is kept here with the
 * address it belongs to, as the Hue bridge's is: it is public, and it is how ShowSteward knows that Home Assistant
 * again. Its fingerprint is also kept beside the sign-in in the secure store (home-assistant.ts), so a certificate
 * written here by anything else is not trusted with the sign-in.
 *
 * Never exported: a set-up file from somebody else must not point ShowSteward at another Home Assistant, or make it
 * trust another certificate. No window can write it (IPC5-1). A whole backup leaves the certificate out, and never brings
 * one in: on a new PC the streamer is shown its fingerprint again.
 */
import { HA_FINGERPRINT, LIGHTS_LIMITS } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";
import { normaliseAddress } from "./address.js";

export interface HomeAssistantSettings {
  /** "http://homeassistant.local:8123", as normaliseAddress() keeps it. */
  address: string | null;
  /** Its name in Home Assistant ("Home") and its version, as it last said. */
  name: string | null;
  version: string | null;
  /**
   * Signed in on Home Assistant's own page. Only with an address. A long-lived token kept by an earlier copy
   * ({ kind: "token" }) is read as not signed in: that way in is gone (decision record 63).
   */
  auth: { kind: "signed-in"; user: string | null; madeAt: number } | null;
  /** The one certificate trusted at `address` (PEM and SHA-256 fingerprint). Only with an https address. */
  certificate: { pem: string; fingerprint: string } | null;
}

export const HOME_ASSISTANT_DEFAULTS: HomeAssistantSettings = { address: null, name: null, version: null, auth: null, certificate: null };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
/** The same check as Hue's kept certificate (hue/area.ts). */
const PEM = /^-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]{40,8000}\n-----END CERTIFICATE-----\n$/;

function certificateOf(v: unknown): HomeAssistantSettings["certificate"] {
  const c = obj(v);
  const pem = text(c?.pem, 9000);
  const fingerprint = text(c?.fingerprint, 95);
  if (!pem || !PEM.test(pem) || !fingerprint || !HA_FINGERPRINT.test(fingerprint)) return null;
  return { pem, fingerprint };
}

export const homeAssistantArea = defineArea<HomeAssistantSettings>({
  name: "home-assistant",
  version: 1,
  defaults: HOME_ASSISTANT_DEFAULTS,
  parse(data) {
    const d = obj(data);
    if (!d) throw new Error("home-assistant settings must be an object");
    const kept = text(d.address, LIGHTS_LIMITS.address);
    // Only an address in the one spelling ShowSteward writes: anything else is refused, not tidied.
    const address = kept !== null && normaliseAddress(kept) === kept ? kept : null;
    const a = obj(d.auth);
    const madeAt = typeof a?.madeAt === "number" && Number.isInteger(a.madeAt) && a.madeAt >= 0 ? a.madeAt : null;
    const auth = address && a?.kind === "signed-in" && madeAt !== null ? { kind: "signed-in" as const, user: text(a.user, LIGHTS_LIMITS.name), madeAt } : null;
    return {
      address,
      name: address ? text(d.name, LIGHTS_LIMITS.name) : null,
      version: address ? text(d.version, 40) : null,
      auth,
      certificate: address?.startsWith("https://") ? certificateOf(d.certificate) : null,
    };
  },
  forBackup: (value) => ({ ...value, certificate: null }),
  // Only the one the streamer trusted on this PC, while the address is still the one they trusted it at.
  fromBackup: (next, now) => ({ ...next, certificate: next.address !== null && next.address === now.address ? now.certificate : null }),
});
