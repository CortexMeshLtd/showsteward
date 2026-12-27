/**
 * The `charities` settings area: which campaign each charity service follows, the last total read,
 * and how far its donations have been read, so nothing is read from the beginning again. Nothing
 * secret: Tiltify's sign-in is in the secret store. No donors either: the framework keeps those.
 */
import { donationCampaignSchema, type DonationCampaign } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";
import { isPublicHost } from "./donordrive-address.js";

/** How far a campaign's donations have been read. Both by the service's own clock. */
export interface ReadSoFar {
  /** When the streamer chose it: donations from before are not theirs to play. */
  from: number;
  /** The newest donation handed on. */
  seenTo: number;
}

export const TILTIFY_PHASES = ["draft", "live", "ended"] as const;
export type TiltifyPhase = (typeof TILTIFY_PHASES)[number];

export interface TiltifyFollow extends ReadSoFar {
  id: string;
  team: boolean;
  phase: TiltifyPhase;
  campaign: DonationCampaign;
}

export interface DonorDrivePage {
  host: string;
  kind: "participant" | "team";
  id: string;
}

export interface DonorDriveFollow extends ReadSoFar {
  page: DonorDrivePage;
  /** Its money has the streamer's currency put in when it is read: DonorDrive names none. */
  campaign: DonationCampaign;
}

export interface CharitiesSettings {
  tiltify: { account: { id: string; name: string } | null; follow: TiltifyFollow | null };
  donordrive: DonorDriveFollow | null;
  twitch: {
    /** The streamer disconnected it: it stays off although Twitch allows it. */
    off: boolean;
    /** It has been on, for this channel: if Twitch stops allowing it, that is said. */
    channel: string | null;
    /** The campaign running, or the last one, with its final total. */
    campaign: DonationCampaign | null;
    running: boolean;
  };
}

export const CHARITIES_DEFAULTS: CharitiesSettings = {
  tiltify: { account: null, follow: null },
  donordrive: null,
  twitch: { off: false, channel: null, campaign: null, running: false },
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const id = (v: unknown): string => (typeof v === "string" && v.length > 0 && v.length <= 200 ? v : "");
const time = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);

function campaign(v: unknown): DonationCampaign | null {
  const read = donationCampaignSchema.safeParse(v);
  return read.success ? read.data : null;
}

function readTiltify(v: unknown): CharitiesSettings["tiltify"] {
  const account = isObj(v) && isObj(v.account) && id(v.account.id) ? { id: id(v.account.id), name: id(v.account.name) } : null;
  const f = isObj(v) && account ? v.follow : null;
  const total = isObj(f) ? campaign(f.campaign) : null;
  const phase = isObj(f) ? TILTIFY_PHASES.find((p) => p === f.phase) : undefined;
  const follow =
    isObj(f) && id(f.id) && total && phase ? { id: id(f.id), team: f.team === true, phase, campaign: total, from: time(f.from), seenTo: time(f.seenTo) } : null;
  return { account, follow };
}

function readDonorDrive(v: unknown): DonorDriveFollow | null {
  if (!isObj(v) || !isObj(v.page)) return null;
  const { host, kind } = v.page;
  const total = campaign(v.campaign);
  const page = id(v.page.id);
  // Checked here too: this host is contacted without the streamer typing it again.
  if (typeof host !== "string" || !isPublicHost(host) || !page || (kind !== "participant" && kind !== "team") || !total) return null;
  return { page: { host, kind, id: page }, campaign: total, from: time(v.from), seenTo: time(v.seenTo) };
}

/** Checks the saved document; a service whose part cannot be used starts unconnected, and the others keep theirs. */
export function parseCharities(data: unknown): CharitiesSettings {
  if (!isObj(data)) throw new Error("charities settings must be an object");
  const t = isObj(data.twitch) ? data.twitch : {};
  const last = campaign(t.campaign);
  return {
    tiltify: readTiltify(data.tiltify),
    donordrive: readDonorDrive(data.donordrive),
    twitch: { off: t.off === true, channel: id(t.channel) || null, campaign: last, running: last !== null && t.running === true },
  };
}

export const charitiesArea = defineArea<CharitiesSettings>({ name: "charities", version: 1, defaults: CHARITIES_DEFAULTS, parse: parseCharities });

/** The same campaign, apart from when it was read. */
export const sameCampaign = (a: DonationCampaign | null, b: DonationCampaign | null): boolean =>
  a === b || (a !== null && b !== null && JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 }));
