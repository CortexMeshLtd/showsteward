/**
 * What ShowSteward keeps about Philips Hue (S-53; decision record 63). The bridge's key is in the secure store,
 * never here. The bridge's certificate is: it is public, and it is how ShowSteward knows the bridge again.
 *
 * Never exported: a set-up file from somebody else must not point ShowSteward at another bridge, or tick the
 * "I'm 18 or over" or the light-effects note for this streamer.
 */
import { LIGHTS_LIMITS } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";
import { addressText, parseBridgeAddress } from "./bridge-link.js";

export interface HueBridgeKept {
  /** The bridge id, 16 hex characters in lower case. */
  id: string;
  name: string;
  /** "192.168.1.40", as addressText() writes it. */
  address: string;
  pairedAt: number;
  /** The certificate it answered with at pairing: PEM, and its SHA-256 fingerprint. */
  certPem: string;
  fingerprint: string;
  /** It came with a backup, onto a PC with no bridge paired: a key kept with no bridge noted isn't taken as this one's. */
  fromBackup?: true;
}

export interface HueSettings {
  bridge: HueBridgeKept | null;
  /** "I'm 18 or over", asked once. */
  adult: boolean;
  /** The note about light effects was read. */
  effectsNoteSeen: boolean;
  /** When Signify's bridge finder was last asked: it may be asked once in 15 minutes, also across a restart. */
  finderAskedAt: number | null;
}

export const HUE_DEFAULTS: HueSettings = { bridge: null, adult: false, effectsNoteSeen: false, finderAskedAt: null };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
const time = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const PEM = /^-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]{40,8000}\n-----END CERTIFICATE-----\n$/;
const FINGERPRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

function bridgeOf(v: unknown): HueBridgeKept | null {
  const b = obj(v);
  if (!b) return null;
  const id = text(b.id, 16);
  const address = text(b.address, LIGHTS_LIMITS.address);
  const parsed = address ? parseBridgeAddress(address) : null;
  const pairedAt = time(b.pairedAt);
  const certPem = text(b.certPem, 9000);
  const fingerprint = text(b.fingerprint, 95);
  // Only in the one spelling ShowSteward writes: anything else is refused, not tidied.
  if (!id || !/^[0-9a-f]{16}$/.test(id) || !parsed || addressText(parsed) !== address || pairedAt === null) return null;
  if (!certPem || !PEM.test(certPem) || !fingerprint || !FINGERPRINT.test(fingerprint)) return null;
  return {
    id,
    name: text(b.name, LIGHTS_LIMITS.name) ?? "Hue Bridge",
    address,
    pairedAt,
    certPem,
    fingerprint,
    ...(b.fromBackup === true ? { fromBackup: true as const } : {}),
  };
}

export const hueArea = defineArea<HueSettings>({
  name: "hue",
  version: 1,
  defaults: HUE_DEFAULTS,
  parse(data) {
    const d = obj(data);
    if (!d) throw new Error("hue settings must be an object");
    return {
      bridge: bridgeOf(d.bridge),
      adult: d.adult === true,
      effectsNoteSeen: d.effectsNoteSeen === true,
      finderAskedAt: time(d.finderAskedAt),
    };
  },
  // The key in this PC's secure store is for the bridge paired here, so a backup never puts one with another certificate
  // in its place; and one that arrives where none is paired is marked, whatever the backup says of it.
  fromBackup(next, now) {
    if (!next.bridge) return next;
    if (!now.bridge) return { ...next, bridge: { ...next.bridge, fromBackup: true } };
    if (next.bridge.fingerprint !== now.bridge.fingerprint) return { ...next, bridge: now.bridge };
    const { fromBackup: _claimed, ...bridge } = next.bridge;
    return { ...next, bridge: { ...bridge, ...(now.bridge.fromBackup ? { fromBackup: true as const } : {}) } };
  },
});
