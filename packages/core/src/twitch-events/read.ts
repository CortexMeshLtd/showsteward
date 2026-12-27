/**
 * Defensive readers for Twitch's raw EventSub payloads: viewers, tiers and chat badges.
 * Nothing here throws; a field that is missing or the wrong shape reads as null.
 */
import { badgeSetRole, CHAT_PICTURE_TOKEN, MAX_CHAT_BADGES, type SubTier, type ViewerRef, type ViewerRole } from "@showsteward/protocol";

export type Raw = Readonly<Record<string, unknown>>;

export const obj = (value: unknown): Raw | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : null);
export const text = (value: unknown): string | null => (typeof value === "string" && value.length > 0 ? value : null);
export const int = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) ? value : null);

/** Cuts a viewer's text to a catalogue limit, on a whole character. */
export function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  // Do not leave half of a surrogate pair at the end.
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** Twitch's own account that stood in for anonymous gifters before `is_anonymous` existed. */
const ANONYMOUS_LOGINS = new Set(["ananonymousgifter", "ananonymouscheerer"]);

/**
 * A viewer from Twitch's `<prefix>user_id`, `<prefix>user_login` and `<prefix>user_name` fields.
 * The display name falls back to the login and the login to the lower-cased display name, as Twitch
 * leaves either empty now and then. Null without an id, or for Twitch's anonymous stand-in account.
 */
export function viewer(event: Raw, prefix: string): ViewerRef | null {
  const id = text(event[`${prefix}user_id`]);
  const name = text(event[`${prefix}user_name`])?.trim() || null;
  const login = text(event[`${prefix}user_login`])?.trim().toLowerCase() || name?.toLowerCase() || null;
  if (!id || !login || ANONYMOUS_LOGINS.has(login)) return null;
  return { id, login: clip(login, 64), displayName: clip(name ?? login, 64) };
}

/** Twitch's "1000", "2000", "3000" (and "prime" in older shapes) as 1, 2, 3. Anything else counts as 1, as V1 did. */
export function tierOf(value: unknown): SubTier {
  if (value === "2000") return 2;
  if (value === "3000") return 3;
  return 1;
}

export interface BadgeInfo {
  roles: ViewerRole[];
  /** Read from the subscriber badge's version; undefined when not a subscriber or not known (founders). */
  subTier: SubTier | undefined;
}

const ROLE_ORDER: readonly ViewerRole[] = ["broadcaster", "moderator", "vip", "subscriber"];

/**
 * Chat badges (`[{ set_id, id, info }]`) to roles, as V1's badgeList did: broadcaster, moderator
 * (also lead moderator), VIP, and subscriber (also founder). The sub tier comes from the subscriber
 * badge's version: Twitch numbers tier 2 badges from 2000 and tier 3 from 3000 (2012 is tier 2 at
 * 12 months); tier 1 versions are the month counts.
 */
export function badgeInfo(badges: unknown): BadgeInfo {
  const roles = new Set<ViewerRole>();
  let subTier: SubTier | undefined;
  if (Array.isArray(badges)) {
    for (const item of badges) {
      const badge = obj(item);
      const set = text(badge?.set_id);
      // The chat panel's badge pictures use the same list (protocol badgeSetRole), to stand a role's words in.
      const role = set ? badgeSetRole(set) : null;
      if (role) roles.add(role);
      if (set === "subscriber") {
        const version = Number(text(badge?.id));
        if (Number.isInteger(version)) subTier = version >= 3000 ? 3 : version >= 2000 ? 2 : 1;
      }
    }
  }
  return { roles: ROLE_ORDER.filter((role) => roles.has(role)), subTier };
}

/**
 * Chat badges (`[{ set_id, id, info }]`) as the chat panel draws them, in Twitch's order: each badge's set and
 * version, for Twitch's picture of it (`chat.getPicture`). One that holds a character Twitch never uses is left out.
 */
export function badgeList(badges: unknown): { setId: string; id: string }[] {
  const out: { setId: string; id: string }[] = [];
  if (!Array.isArray(badges)) return out;
  for (const item of badges) {
    const badge = obj(item);
    const setId = text(badge?.set_id);
    const id = text(badge?.id);
    if (setId && id && setId.length <= 64 && id.length <= 64 && CHAT_PICTURE_TOKEN.test(setId) && CHAT_PICTURE_TOKEN.test(id)) out.push({ setId, id });
    if (out.length >= MAX_CHAT_BADGES) break;
  }
  return out;
}

/**
 * A chat line's badges for its display, and the channel they belong to: the other channel's when `badges` are
 * its `source_badges` (a line from shared chat), otherwise the channel it was sent in. Empty when there are none.
 */
export function displayBadges(e: Raw, badges: unknown): { badges?: { setId: string; id: string }[]; channelId?: string } {
  const list = badgeList(badges);
  const channel = text(badges === e.source_badges ? e.source_broadcaster_user_id : e.broadcaster_user_id);
  return {
    ...(list.length > 0 ? { badges: list } : {}),
    ...(channel && channel.length <= 64 && CHAT_PICTURE_TOKEN.test(channel) ? { channelId: channel } : {}),
  };
}
