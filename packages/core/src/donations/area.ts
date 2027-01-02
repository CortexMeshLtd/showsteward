/**
 * What donations keep (decision record 51), in two settings areas:
 *
 * - `donations`: the streamer's choices for each service. Nothing about anybody else, so it travels in
 *   a set-up file.
 * - `donation-log`: the last 30 days' donations, with donors' names and messages, and when each service
 *   was connected on this PC. Never exported, and left out of support bundles.
 *
 * Keys, links and sign-ins are in neither: each adapter keeps its own in the secret store.
 */
import {
  DONATION_LIMITS,
  DONATION_PROVIDERS,
  donationRecordSchema,
  supporterNoteSchema,
  type DonationProviderId,
  type DonationRecord,
  type SupporterNote,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

const byService = <T>(make: () => T): Record<DonationProviderId, T> =>
  Object.fromEntries(DONATION_PROVIDERS.map((provider) => [provider, make()])) as Record<DonationProviderId, T>;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// ---- The streamer's choices ----

export interface DonationChoices {
  playAlerts: boolean;
  /** "Hide supporters' names" (decision record 65): off by default. */
  hideNames: boolean;
  /** 0: every one. */
  smallest: number;
  /** Fourthwall: the one-time note about its own Streamlabs link was dismissed. */
  noteSeen: boolean;
}

export interface DonationsSettings {
  /** What amounts are typed in, and what is meant when a service names none. "": not chosen, so the one of the computer's region (currency.ts). */
  currency: string;
  services: Record<DonationProviderId, DonationChoices>;
}

function choices(v: unknown): DonationChoices {
  const { playAlerts, smallest, hideNames, noteSeen } = isObject(v) ? v : {};
  return {
    playAlerts: playAlerts !== false,
    hideNames: hideNames === true,
    noteSeen: noteSeen === true,
    smallest: typeof smallest === "number" && smallest >= 0 && smallest <= DONATION_LIMITS.maxAmount ? smallest : 0,
  };
}

export const donationsArea = defineArea<DonationsSettings>({
  name: "donations",
  version: 1,
  defaults: { currency: "", services: byService(() => ({ playAlerts: true, smallest: 0, hideNames: false, noteSeen: false })) },
  parse(data) {
    if (!isObject(data)) throw new Error("donation settings must be an object");
    const services = isObject(data.services) ? data.services : {};
    return {
      currency: typeof data.currency === "string" && /^[A-Z]{3}$/.test(data.currency) ? data.currency : "",
      services: Object.fromEntries(DONATION_PROVIDERS.map((p) => [p, choices(services[p])])) as DonationsSettings["services"],
    };
  },
});

// ---- The list ----

/** A line of the list. It has all its alert says, so it can be played (again) later. */
export type KeptDonation = DonationRecord;

/** null when it can't be read. */
const parseKept = (v: unknown): KeptDonation | null => donationRecordSchema.safeParse(v).data ?? null;
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** What supporters did that is no payment: as many as a window is given. */
export const MOST_NOTES = 20;
/** The newest members of Buy Me a Coffee whose level is known. */
export const MOST_LEVELS = 1000;

export interface ServiceLog {
  /** When it was connected on this PC; null while it is not. */
  connectedAt: number | null;
  /** What it was connected to then (DonationAdapter.connectedTo); "" while it is not known. */
  connectedTo: string;
  /** Newest first. */
  donations: KeptDonation[];
  /** Newest first: what supporters did that is no payment (Buy Me a Coffee; Patreon's and Fourthwall's are in supporters.ts). */
  notes: SupporterNote[];
  /** Short hashes of the services' ids already handled, oldest first. */
  seen: string[];
  /** This month's counts: "2026-12". Kept apart from the list, which is cut to 30 days and 500 lines. */
  month: { id: string; count: number; missed: number };
}

export interface DonationLog {
  services: Record<DonationProviderId, ServiceLog>;
  /** When the stream began that the waiting donations may play in: the last one that started. Kept, so a restart in the middle carries on. */
  playingFor: number | null;
  /** A Ko-fi link was made on this PC and not given up. The link itself is in the password store; this tells an emptied store from no link at all. */
  kofiLink: boolean;
  /** The same of Throne. */
  throneLink: boolean;
  /** And of Buy Me a Coffee. */
  bmacLink: boolean;
  /** The level each member on Buy Me a Coffee was last heard to have, by the membership's id, newest first (bmac.ts). Nobody's name. */
  bmacLevels: { id: string; level: string }[];
  /**
   * The Streamlabs account signed in on this PC (decision record 65): its id and name as Streamlabs gives
   * them, "" each when it gives none. null when nobody is signed in. The sign-in itself is in the password
   * store; this tells an emptied store from no sign-in at all.
   */
  streamlabsAccount: { id: string; name: string } | null;
}

const emptyLog = (): ServiceLog => ({ connectedAt: null, connectedTo: "", donations: [], notes: [], seen: [], month: { id: "", count: 0, missed: 0 } });
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);

function parseServiceLog(v: unknown): ServiceLog {
  if (!isObject(v)) return emptyLog();
  const month = isObject(v.month) ? v.month : {};
  return {
    connectedAt: whole(v.connectedAt) || null,
    connectedTo: typeof v.connectedTo === "string" ? v.connectedTo.slice(0, 200) : "",
    // One line that can't be read is left out on its own.
    donations: listOf(v.donations)
      .map(parseKept)
      .filter((d) => d !== null),
    notes: listOf(v.notes)
      .flatMap((n) => supporterNoteSchema.safeParse(n).data ?? [])
      .slice(0, MOST_NOTES),
    seen: listOf(v.seen)
      .filter((s): s is string => typeof s === "string" && s.length <= 64)
      .slice(-DONATION_LIMITS.seen),
    month: { id: typeof month.id === "string" ? month.id.slice(0, 7) : "", count: whole(month.count), missed: whole(month.missed) },
  };
}

const levelsOf = (v: unknown): DonationLog["bmacLevels"] =>
  listOf(v)
    .flatMap((one) =>
      isObject(one) && typeof one.id === "string" && typeof one.level === "string" ? [{ id: one.id.slice(0, 200), level: one.level.slice(0, 100) }] : [],
    )
    .slice(0, MOST_LEVELS);

function accountOf(v: unknown): DonationLog["streamlabsAccount"] {
  if (!isObject(v)) return null;
  const text = (x: unknown): string => (typeof x === "string" ? x.slice(0, 200) : "");
  return { id: text(v.id), name: text(v.name) };
}

export const donationLogArea = defineArea<DonationLog>({
  name: "donation-log",
  version: 1,
  oneBackup: true,
  defaults: {
    services: byService(emptyLog),
    playingFor: null,
    kofiLink: false,
    throneLink: false,
    bmacLink: false,
    bmacLevels: [],
    streamlabsAccount: null,
  },
  parse(data) {
    if (!isObject(data)) throw new Error("the list of donations must be an object");
    const services = isObject(data.services) ? data.services : {};
    return {
      services: Object.fromEntries(DONATION_PROVIDERS.map((p) => [p, parseServiceLog(services[p])])) as DonationLog["services"],
      playingFor: whole(data.playingFor) || null,
      kofiLink: data.kofiLink === true,
      throneLink: data.throneLink === true,
      bmacLink: data.bmacLink === true,
      bmacLevels: levelsOf(data.bmacLevels),
      streamlabsAccount: accountOf(data.streamlabsAccount),
    };
  },
});
