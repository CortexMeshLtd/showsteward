/**
 * Reading Tiltify's answers (API v5). What was checked in their documents on 2026-12-20 is read by
 * name; anything else is only used when it is there and is what it should be. Nothing is guessed: an
 * answer without what it must have is null, and the caller says so.
 */
import type { DonationCampaign } from "@showsteward/protocol";
import type { TiltifyPhase } from "./charities-area.js";
import { donorNameOf, httpsUrl, idOf, isRow, rowsOf, textOf, type Row } from "./service-http.js";
import type { IncomingDonation } from "./types.js";

type CampaignMoney = DonationCampaign["raised"];
const MAX_TOTAL = 1_000_000_000;

/** {currency: "GBP", value: "12.50"}: the value is a decimal, as text. null when it is not money. */
export function tiltifyMoney(v: unknown): CampaignMoney | null {
  if (!isRow(v)) return null;
  const { value, currency } = v;
  const written = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^\d{1,15}(?:\.\d{1,10})?$/.test(written) || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  return { value: Math.min(Math.round(Number(written) * 100) / 100, MAX_TOTAL), currency };
}

export function tiltifyTime(v: unknown): number | null {
  const ms = typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) : NaN;
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

/** Every answer has what was asked for in `data`. */
export const dataOf = (answer: unknown): unknown => (isRow(answer) ? answer.data : undefined);

/** Where the next page starts; null when this was the last. */
export function nextPage(answer: unknown): string | null {
  const after = isRow(answer) && isRow(answer.metadata) ? answer.metadata.after : null;
  return typeof after === "string" && after !== "" && after.length <= 2000 ? after : null;
}

export function tiltifyPhase(v: unknown): TiltifyPhase | null {
  return v === "published" ? "live" : v === "retired" ? "ended" : v === "unpublished" ? "draft" : null;
}

/** Their own address for it, or the same on tiltify.com when they give only the path. */
function pageOf(v: unknown): string | null {
  const text = textOf(v, 1000);
  return httpsUrl(text.startsWith("/") && !text.startsWith("//") ? `https://tiltify.com${text}` : text);
}

export interface TiltifyCampaign {
  campaign: DonationCampaign;
  /** null when Tiltify gives a status not known here. */
  phase: TiltifyPhase | null;
  /** The charity's id: a campaign doesn't have its name (readTiltifyCause). "" when there is none, as on a team's campaign. */
  causeId: string;
}

/** The charity among the wider things a campaign belongs to: all there is on a team's campaign, which has no `cause_id`. */
function causeAmong(facts: unknown): string {
  return textOf(rowsOf(facts).find((fact) => fact.usage_type === "cause")?.name, 300);
}

/** The charity's name, in the answer to /causes/{id}; "" when it has none. */
export const readTiltifyCause = (row: unknown): string => (isRow(row) ? textOf(row.name, 300) : "");

/** `currency` stands in for a campaign that has no money on it yet, so that "0" can be shown. */
export function readTiltifyCampaign(row: unknown, now: number, currency: string): TiltifyCampaign | null {
  if (!isRow(row)) return null;
  const id = idOf(row.id);
  if (id === "") return null;
  const goal = tiltifyMoney(row.goal);
  return {
    campaign: {
      id,
      name: textOf(row.name, 300) || "Your campaign",
      charity: causeAmong(row.parent_facts),
      // With the supporting campaigns' money in it.
      raised: tiltifyMoney(row.total_amount_raised) ?? tiltifyMoney(row.amount_raised) ?? { value: 0, currency: goal?.currency ?? currency },
      goal: goal && goal.value > 0 ? goal : null,
      milestones: [],
      url: pageOf(row.url),
      updatedAt: now,
    },
    phase: tiltifyPhase(row.status),
    causeId: idOf(row.cause_id),
  };
}

export interface ListedCampaign {
  id: string;
  name: string;
  raised: CampaignMoney;
  live: boolean;
  team: boolean;
}

/**
 * The streamer's campaigns to choose from: live first, then newest first. `everything` has team
 * campaigns in it too; what is in it and not among the streamer's `own` is a team's.
 */
export function listTiltifyCampaigns(own: unknown, everything: unknown, currency: string): ListedCampaign[] {
  const mine = new Set(rowsOf(own).map((row) => idOf(row.id)));
  const seen = new Map<string, { row: Row; team: boolean }>();
  for (const row of [...rowsOf(own), ...rowsOf(everything)]) {
    const id = idOf(row.id);
    if (id !== "" && !seen.has(id)) seen.set(id, { row, team: !mine.has(id) });
  }
  return [...seen.values()]
    .flatMap(({ row, team }) => {
      const read = readTiltifyCampaign(row, 0, currency);
      if (!read) return [];
      const { id, name, raised } = read.campaign;
      // Not among what was checked, so only used for the order, when it is there.
      const made = tiltifyTime(row.published_at) ?? tiltifyTime(row.inserted_at) ?? 0;
      return [{ listed: { id, name, raised, live: read.phase === "live", team }, made }];
    })
    .sort((a, b) => Number(b.listed.live) - Number(a.listed.live) || b.made - a.made)
    .map(({ listed }) => listed)
    .slice(0, 100);
}

/** The milestones that are switched on, smallest first. */
export function readTiltifyMilestones(data: unknown): DonationCampaign["milestones"] {
  return rowsOf(data)
    .flatMap((row) => {
      const amount = tiltifyMoney(row.amount);
      return row.active !== false && amount ? [{ name: textOf(row.name, 300), amount }] : [];
    })
    .sort((a, b) => a.amount.value - b.amount.value)
    .slice(0, 50);
}

/** One donation; "unfinished" while its payment is (it is listed again once it has gone through); null when it cannot be read. */
export function readTiltifyDonation(row: Row, charity: string): IncomingDonation | "unfinished" | null {
  if (row.completed_at === null || row.completed_at === undefined) return "unfinished";
  const id = idOf(row.id);
  const at = tiltifyTime(row.completed_at);
  const amount = tiltifyMoney(row.amount);
  if (id === "" || at === null || !amount) return null;
  return {
    key: id,
    kind: "donation",
    at,
    donorName: donorNameOf(row.donor_name),
    amount: amount.value,
    currency: amount.currency,
    message: textOf(row.donor_comment, 1000),
    ...(charity ? { charity } : {}),
    test: false,
  };
}
