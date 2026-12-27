/**
 * The past streams on Twitch, for S-45's "Watch on Twitch". Twitch's reference
 * (https://dev.twitch.tv/docs/api/reference/#get-videos, read 2026-12-20): Get Videos,
 * GET /helix/videos, by `user_id` with `type=archive` (newest first) or by `id`. It needs no
 * permission. A video that has been deleted is not in the answer (Twitch answers 404 for an id it
 * doesn't have).
 */
import { TwitchApiError, type HelixClient } from "../helix/index.js";

export interface PastStream {
  readonly id: string;
  readonly createdAt: number;
}

interface VideoRow {
  id?: unknown;
  created_at?: unknown;
  type?: unknown;
}

/** A past stream's link at a place in it, a few seconds early so the moment isn't missed. */
export function pastStreamUrl(video: string, offsetMs: number): string {
  const total = Math.max(0, Math.floor(offsetMs / 1000) - 10);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `https://www.twitch.tv/videos/${encodeURIComponent(video)}?t=${h}h${m}m${s}s`;
}

/** The channel's newest past streams. Throws when Twitch can't be asked. */
export async function readPastStreams(helix: Pick<HelixClient, "request">, channel: string): Promise<PastStream[]> {
  const { body } = await helix.request<{ data?: VideoRow[] } | null>("broadcaster", {
    path: "videos",
    query: { user_id: channel, type: "archive", first: 20 },
    background: true,
  });
  const out: PastStream[] = [];
  for (const row of body?.data ?? []) {
    const createdAt = typeof row.created_at === "string" ? Date.parse(row.created_at) : NaN;
    if (typeof row.id === "string" && /^\d{1,30}$/.test(row.id) && Number.isFinite(createdAt)) out.push({ id: row.id, createdAt });
  }
  return out;
}

/** Whether Twitch still has the past stream. Throws when Twitch can't be asked: not knowing is not "gone". */
export async function pastStreamThere(helix: Pick<HelixClient, "request">, video: string): Promise<boolean> {
  try {
    const { body } = await helix.request<{ data?: VideoRow[] } | null>("broadcaster", { path: "videos", query: { id: video } });
    return (body?.data ?? []).some((row) => row.id === video);
  } catch (err) {
    if (err instanceof TwitchApiError && err.status === 404) return false;
    throw err;
  }
}

/** A past stream starts as the stream does; Twitch's two times can differ a little. */
export const SAME_PAST_STREAM_MS = 10 * 60_000;

/** The past stream that began with this part of the stream, if Twitch has one. */
export function pastStreamOf(list: readonly PastStream[], startedAt: number): string | null {
  let best: PastStream | null = null;
  for (const v of list) {
    const gap = Math.abs(v.createdAt - startedAt);
    if (gap <= SAME_PAST_STREAM_MS && (!best || gap < Math.abs(best.createdAt - startedAt))) best = v;
  }
  return best?.id ?? null;
}
