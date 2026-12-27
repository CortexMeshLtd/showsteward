/**
 * What raid welcome reads from Twitch about the raider, and the shoutout it sends (decision record 58, checked
 * against https://dev.twitch.tv/docs/api/reference on 2026-12-20).
 *
 * - Get Channel Information, GET /helix/channels?broadcaster_id: `game_name`, what they were playing. No scope.
 * - Get Clips, GET /helix/clips?broadcaster_id&started_at&ended_at&first: listed by how often each was watched,
 *   between two dates (without `ended_at` Twitch takes a week after `started_at`, so both are sent). No scope.
 *   `duration` is in seconds, with a fraction (a 30-second clip may say 30.1); clips are at most 60. With `id` it
 *   answers for that clip, and with no data when it has gone.
 * - Send a Shoutout, POST /helix/chat/shoutouts: moderator:manage:shoutouts ("shoutouts"). One every 2 minutes, and
 *   the same channel once every 60 minutes; going past either is a 429. Only while live.
 * - EventSub channel.shoutout.create v1 (moderator:read:shoutouts or moderator:manage:shoutouts): every shoutout
 *   sent, from ShowSteward or not, with `cooldown_ends_at` and `target_cooldown_ends_at`.
 */
import type { RaidClip } from "@showsteward/protocol";
import type { SubscriptionDeclaration } from "../eventsub/index.js";
import type { HelixClient } from "../helix/index.js";

export const SHOUTOUT_CREATE_SUBSCRIPTION: SubscriptionDeclaration = {
  type: "channel.shoutout.create",
  version: "1",
  condition: (id) => ({ broadcaster_user_id: id, moderator_user_id: id }),
  feature: "shoutouts",
  scopes: ["moderator:read:shoutouts", "moderator:manage:shoutouts"],
};

/** Twitch's own gaps between shoutouts, when it hasn't said. */
export const SHOUTOUT_GAP_MS = 2 * 60_000;
export const SAME_CHANNEL_GAP_MS = 60 * 60_000;
/** O-27/D-46: "the most watched from the last 30 days, or of all time if there are none". */
export const RECENT_CLIPS_MS = 30 * 24 * 60 * 60_000;
/** Clips asked for at once: the most watched come first, so the first page is enough. */
const CLIPS_PAGE = 50;

type Helix = Pick<HelixClient, "request">;

/** What they were playing; null when Twitch doesn't say. Throws as Helix does. */
export async function raiderCategory(helix: Helix, raiderId: string): Promise<string | null> {
  const { body } = await helix.request<{ data?: { game_name?: unknown }[] } | null>("broadcaster", { path: "channels", query: { broadcaster_id: raiderId } });
  const name = body?.data?.[0]?.game_name;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

interface HelixClip {
  id?: unknown;
  title?: unknown;
  duration?: unknown;
  view_count?: unknown;
  created_at?: unknown;
}

function clipOf(raw: HelixClip): RaidClip | null {
  if (typeof raw.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(raw.id)) return null;
  const seconds = typeof raw.duration === "number" && Number.isFinite(raw.duration) ? raw.duration : null;
  if (seconds === null || seconds <= 0 || seconds > 120) return null;
  const madeAt = typeof raw.created_at === "string" ? Date.parse(raw.created_at) : NaN;
  return {
    id: raw.id,
    title: typeof raw.title === "string" ? raw.title.slice(0, 140) : "",
    seconds,
    views: typeof raw.view_count === "number" && raw.view_count >= 0 ? Math.floor(raw.view_count) : 0,
    madeAt: Number.isFinite(madeAt) && madeAt > 0 ? madeAt : 0,
  };
}

/** How far over "Longest clip" a clip may be: Twitch gives lengths with a fraction, so its 30-second clips can say 30.1. */
export const CLIP_LENGTH_SLACK_SECONDS = 0.5;

/** The most watched of `clips` no longer than `maxSeconds` (and its slack). */
export function mostWatched(clips: readonly RaidClip[], maxSeconds: number): RaidClip | null {
  let best: RaidClip | null = null;
  for (const clip of clips) if (clip.seconds <= maxSeconds + CLIP_LENGTH_SLACK_SECONDS && (best === null || clip.views > best.views)) best = clip;
  return best;
}

/** Whether Twitch still has the clip: asked again just before it is shown, as it may have been deleted since. Throws as Helix does. */
export async function clipStillThere(helix: Helix, clipId: string): Promise<boolean> {
  const { body } = await helix.request<{ data?: HelixClip[] } | null>("broadcaster", { path: "clips", query: { id: clipId } });
  return (body?.data ?? []).some((raw) => raw.id === clipId);
}

/** Their most watched clip from the last 30 days, or of all time if there are none; null when none is short enough. Throws as Helix does. */
export async function raiderClip(helix: Helix, raiderId: string, maxSeconds: number, now: number): Promise<RaidClip | null> {
  const ask = async (from: number | null): Promise<RaidClip | null> => {
    const query: Record<string, string | number> = { broadcaster_id: raiderId, first: CLIPS_PAGE };
    if (from !== null) {
      query.started_at = new Date(from).toISOString();
      query.ended_at = new Date(now).toISOString();
    }
    const { body } = await helix.request<{ data?: HelixClip[] } | null>("broadcaster", { path: "clips", query });
    const clips = (body?.data ?? []).flatMap((raw) => clipOf(raw) ?? []);
    return mostWatched(clips, maxSeconds);
  };
  return (await ask(now - RECENT_CLIPS_MS)) ?? (await ask(null));
}
