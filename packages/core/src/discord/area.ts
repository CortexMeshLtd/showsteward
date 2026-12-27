/**
 * What ShowSteward keeps about Discord (S-47). The webhook's address is in the secure store, never here.
 *
 * Never exported (app-pages.ts NEVER_EXPORTED): a set-up file from somebody else must not switch posts on,
 * change their words or have your server pinged. Left out of support bundles: a recap waiting to go holds
 * the names it thanks.
 */
import {
  DISCORD_DEFAULT_WORDS,
  DISCORD_LIMITS,
  DISCORD_NEEDS,
  DISCORD_PINGS,
  DISCORD_POSTS,
  discordRoleIdSchema,
  type DiscordPing,
  type DiscordPost,
  type DiscordPostSettings,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** What a recap post says: names only, never amounts of money. */
export interface DiscordRecap {
  title: string;
  category: string;
  durationMinutes: number;
  newFollowers: number;
  thanks: string[];
}

export type ScheduleChange = "added" | "moved" | "cancelled" | "removed";

/**
 * A post waiting to go. `firstTry`: when it was first sent, so it is given up 10 minutes after that. `madeAt`:
 * when it was put on the list, so one never tried (ShowSteward closed, a rehearsal ran) has an age too (DISC4-6).
 */
export type DiscordWaiting = { id: string; firstTry: number | null; madeAt: number } & (
  | { post: "live"; channel: string; since: number; notBefore: number }
  | { post: "clip"; link: string; title: string }
  | { post: "schedule"; change: ScheduleChange; title: string; category: string; startsAt: number | null; weekly: boolean }
  | { post: "recap"; recap: DiscordRecap; byHand: boolean; recapId: string | null }
);

/** A post before it is put on the list. */
export type DiscordNewPost = DiscordWaiting extends infer W ? (W extends DiscordWaiting ? Omit<W, "id" | "firstTry" | "madeAt"> : never) : never;

export interface DiscordSettings {
  /** The webhook's id (not a secret: it can't post alone), its name in Discord and the address's last four letters. */
  hook: { id: string; name: string; ending: string } | null;
  needs: (typeof DISCORD_NEEDS)[number] | null;
  posts: Record<DiscordPost, DiscordPostSettings>;
  ping: { who: DiscordPing; role: string | null };
  waiting: DiscordWaiting[];
  /** The stream the post that you went live is about, so it is made once for each stream, also after a restart. */
  live: { channel: string; since: number; posted: boolean } | null;
  failed: { what: string; reason: string; at: number } | null;
}

export const DISCORD_DEFAULTS: DiscordSettings = {
  hook: null,
  needs: null,
  posts: {
    live: { on: false, words: DISCORD_DEFAULT_WORDS.live },
    recap: { on: false, words: DISCORD_DEFAULT_WORDS.recap },
    schedule: { on: false, words: DISCORD_DEFAULT_WORDS.schedule },
    clip: { on: false, words: DISCORD_DEFAULT_WORDS.clip },
  },
  ping: { who: "nobody", role: null },
  waiting: [],
  live: null,
  failed: null,
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v : null);
const time = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

function waitingOf(v: unknown): DiscordWaiting | null {
  const w = obj(v);
  const id = text(w?.id, 64);
  if (!w || !id) return null;
  const firstTry = time(w.firstTry);
  // Kept before `madeAt` was: its age is not known, so it counts as old and is given up, never sent late.
  const madeAt = time(w.madeAt) ?? firstTry ?? 0;
  switch (w.post) {
    case "live": {
      const channel = text(w.channel, 64);
      const since = time(w.since);
      const notBefore = time(w.notBefore);
      return channel && since !== null && notBefore !== null ? { id, firstTry, madeAt, post: "live", channel, since, notBefore } : null;
    }
    case "clip": {
      const link = text(w.link, 300);
      return link ? { id, firstTry, madeAt, post: "clip", link, title: text(w.title, 300) ?? "" } : null;
    }
    case "schedule": {
      const change = (["added", "moved", "cancelled", "removed"] as const).find((c) => c === w.change);
      return change
        ? {
            id,
            firstTry,
            madeAt,
            post: "schedule",
            change,
            title: text(w.title, 300) ?? "",
            category: text(w.category, 200) ?? "",
            startsAt: time(w.startsAt),
            weekly: w.weekly === true,
          }
        : null;
    }
    case "recap": {
      const r = obj(w.recap);
      if (!r) return null;
      const thanks = Array.isArray(r.thanks)
        ? r.thanks.filter((n): n is string => typeof n === "string" && n.length <= 100).slice(0, DISCORD_LIMITS.thanks)
        : [];
      return {
        id,
        firstTry,
        madeAt,
        post: "recap",
        recap: {
          title: text(r.title, 300) ?? "",
          category: text(r.category, 200) ?? "",
          durationMinutes: count(r.durationMinutes),
          newFollowers: count(r.newFollowers),
          thanks,
        },
        byHand: w.byHand === true,
        recapId: text(w.recapId, 40),
      };
    }
    default:
      return null;
  }
}

export const discordArea = defineArea<DiscordSettings>({
  name: "discord",
  version: 1,
  defaults: DISCORD_DEFAULTS,
  parse(data) {
    const d = obj(data);
    if (!d) throw new Error("discord settings must be an object");
    const h = obj(d.hook);
    const hookId = text(h?.id, 30);
    const hook = h && hookId && /^\d+$/.test(hookId) ? { id: hookId, name: text(h.name, DISCORD_LIMITS.name) ?? "", ending: text(h.ending, 4) ?? "" } : null;
    const postsIn = obj(d.posts);
    const posts = Object.fromEntries(
      DISCORD_POSTS.map((post) => {
        const p = obj(postsIn?.[post]);
        const words = text(p?.words, DISCORD_LIMITS.words);
        return [post, { on: p?.on === true, words: words === null || words.trim() === "" ? DISCORD_DEFAULT_WORDS[post] : words }];
      }),
    ) as Record<DiscordPost, DiscordPostSettings>;
    const p = obj(d.ping);
    const who = DISCORD_PINGS.find((w) => w === p?.who) ?? "nobody";
    const role = discordRoleIdSchema.safeParse(p?.role);
    const ping = who === "role" && !role.success ? { who: "nobody" as const, role: null } : { who, role: role.success ? role.data : null };
    const l = obj(d.live);
    const liveChannel = text(l?.channel, 64);
    const liveSince = time(l?.since);
    const f = obj(d.failed);
    const failedAt = time(f?.at);
    return {
      hook,
      needs: hook ? (DISCORD_NEEDS.find((n) => n === d.needs) ?? null) : null,
      posts,
      ping,
      waiting: Array.isArray(d.waiting)
        ? d.waiting
            .map(waitingOf)
            .filter((w) => w !== null)
            .slice(-DISCORD_LIMITS.waiting)
        : [],
      live: liveChannel && liveSince !== null ? { channel: liveChannel, since: liveSince, posted: l?.posted === true } : null,
      failed: f && failedAt !== null ? { what: text(f.what, 200) ?? "", reason: text(f.reason, 300) ?? "", at: failedAt } : null,
    };
  },
});
