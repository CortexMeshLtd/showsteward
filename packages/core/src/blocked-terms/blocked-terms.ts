/**
 * The channel's own blocked terms on Twitch: S-36 "Blocked words" shows, adds and takes them off
 * (decision records 34 and 54), Read aloud never reads them (S-31), and they are covered on stream.
 *
 * - Get Blocked Terms, GET /helix/moderation/blocked_terms?broadcaster_id&moderator_id&first&after,
 *   with moderator:read:blocked_terms (the "blocked-terms" feature), asked for on the Twitch page
 *   (S-03). With the broadcaster as moderator_id, private terms are listed too.
 *   https://dev.twitch.tv/docs/api/reference/moderation#get-blocked-terms
 * - Read when Twitch connects or the permission is given, and again every few minutes, because
 *   Twitch sends no event when a term is added on its site. A term AutoMod added for a while is
 *   left out once its `expires_at` has passed.
 * - Add Blocked Term (POST, body {text}, 2 to 500 characters) and Remove Blocked Term (DELETE, id), on
 *   the same path with moderator:manage:blocked_terms (the "blocked-terms-manage" feature). Adding one
 *   that is there already returns the one there. Checked 2026-12-20.
 * - A term may start or end with `*` (Twitch's wildcard): the clean-up (../words) reads it so.
 * - A read that fails keeps the last list, and is tried again within seconds until one has worked:
 *   until then chat would be read aloud with whatever list there is. The last list is also kept on this PC
 *   (blocked-terms.json), so it applies from the start, before Twitch has answered. Only a channel
 *   whose list has never been read has none.
 */
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { SettingsFileSystem } from "../settings/index.js";

/** Waits between tries until the first read has worked; the last one repeats. */
export const BLOCKED_TERMS_FIRST_TRIES_MS = [2_000, 5_000, 10_000, 30_000, 60_000] as const;
/** How often the list is read again while ShowSteward runs. */
export const BLOCKED_TERMS_REFRESH_MS = 5 * 60_000;
/** Twitch's page size is at most 100; at most this many pages are read. */
const PAGE = 100;
const MAX_PAGES = 20;
/** Twitch's own limit for a term. */
const MAX_TERM = 500;

export interface BlockedTermsDeps {
  helix: Pick<HelixClient, "request">;
  /** The channel's Twitch user id, or null when not signed in. */
  broadcasterId: () => string | null;
  /** Whether the channel account may read blocked terms. */
  permitted: () => boolean;
  /** The list changed: read again, added to or taken from. */
  onChange?: () => void;
  clock: Clock;
  logger: Logger;
  /** Where the last list is kept, so it applies before Twitch answers. Without it the list is in memory only. */
  store?: { fs: Pick<SettingsFileSystem, "readText" | "writeAtomic" | "ensureDir">; dir: string; file: string };
}

/** One blocked term. */
export interface BlockedTerm {
  /** Twitch's id for it; "" in a list kept by a ShowSteward from before ids were. */
  id: string;
  text: string;
  /** When it stops being blocked (ms since the Unix epoch), or null for one that stays. */
  expiresAt: number | null;
  createdAt: number | null;
  /** The moderator who added it, by Twitch id; null when not known. */
  moderatorId: string | null;
}

export interface BlockedTerms {
  /** The terms in force now. */
  words(): readonly string[];
  /** The same with their details, as last read. */
  list(): readonly BlockedTerm[];
  /** Twitch has answered for the channel signed in now, since ShowSteward started. */
  known(): boolean;
  /** Reads the list from Twitch again. Never throws. */
  refresh(): Promise<void>;
  /** Adds one, or finds it there already. Throws what Helix throws. */
  add(text: string): Promise<BlockedTerm>;
  /** Takes one off. Not there any more is done. Throws what Helix throws. */
  remove(id: string): Promise<void>;
  /** Reads it now and every few minutes. Returns a function that stops. */
  start(): () => void;
}

interface RawTerm {
  id?: unknown;
  text?: unknown;
  expires_at?: unknown;
  created_at?: unknown;
  moderator_id?: unknown;
}

const timeOf = (value: unknown): number | null => {
  const at = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(at) && at >= 0 ? at : null;
};

/** Twitch's term, or null for one that cannot be read. */
function termFrom(raw: RawTerm | undefined): BlockedTerm | null {
  if (typeof raw?.text !== "string" || !raw.text.trim()) return null;
  return {
    id: typeof raw.id === "string" ? raw.id : "",
    text: raw.text.slice(0, MAX_TERM),
    expiresAt: timeOf(raw.expires_at),
    createdAt: timeOf(raw.created_at),
    moderatorId: typeof raw.moderator_id === "string" ? raw.moderator_id : null,
  };
}

/** The kept list, or null when there is none that can be read. */
function parseKept(text: string | null): { channel: string; terms: BlockedTerm[] } | null {
  if (text === null) return null;
  try {
    const raw = JSON.parse(text) as { channel?: unknown; terms?: unknown };
    if (typeof raw.channel !== "string" || !Array.isArray(raw.terms)) return null;
    const number = (v: unknown): number | null => (typeof v === "number" ? v : null);
    const word = (v: unknown): string | null => (typeof v === "string" ? v : null);
    const terms = (raw.terms as Partial<BlockedTerm>[]).flatMap((t) =>
      typeof t?.text === "string"
        ? [
            {
              id: word(t.id) ?? "",
              text: t.text.slice(0, MAX_TERM),
              expiresAt: number(t.expiresAt),
              createdAt: number(t.createdAt),
              moderatorId: word(t.moderatorId),
            },
          ]
        : [],
    );
    return { channel: raw.channel, terms };
  } catch {
    return null;
  }
}

export function createBlockedTerms(deps: BlockedTermsDeps): BlockedTerms {
  const log = deps.logger.child("blocked-terms");
  let terms: BlockedTerm[] = [];
  /** The channel `terms` is for. */
  let channel: string | null = null;
  /** The channel Twitch has answered for since ShowSteward started. */
  let answeredFor: string | null = null;
  let latest = 0;
  let kept = "";

  async function load(): Promise<void> {
    if (!deps.store) return;
    try {
      const text = await deps.store.fs.readText(deps.store.file);
      const found = parseKept(text);
      // Twitch's own answer, if it came first, is newer.
      if (found && channel === null) ({ channel, terms } = found);
    } catch (err) {
      log.warn("could not read the kept list of blocked words", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function keep(): Promise<void> {
    if (!deps.store || channel === null) return;
    const text = JSON.stringify({ channel, terms });
    if (text === kept) return;
    try {
      await deps.store.fs.ensureDir(deps.store.dir);
      await deps.store.fs.writeAtomic(deps.store.file, text);
      kept = text;
    } catch (err) {
      log.warn("could not keep the list of blocked words on this PC", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function refresh(): Promise<void> {
    const id = deps.broadcasterId();
    // Without the permission nothing is asked. The last list known still applies: not being able to look is no reason to say them.
    if (!id || !deps.permitted()) return;
    const turn = ++latest;
    try {
      const next: BlockedTerm[] = [];
      let after: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const { body } = await deps.helix.request<{ data?: RawTerm[]; pagination?: { cursor?: unknown } } | null>("broadcaster", {
          path: "moderation/blocked_terms",
          query: { broadcaster_id: id, moderator_id: id, first: PAGE, after },
          feature: "blocked-terms",
        });
        for (const raw of body?.data ?? []) {
          const term = termFrom(raw);
          if (term) next.push(term);
        }
        const cursor = body?.pagination?.cursor;
        if (typeof cursor !== "string" || !cursor || (body?.data?.length ?? 0) === 0) break;
        after = cursor;
      }
      // A newer read, or another channel: this answer is too late.
      if (turn !== latest || id !== deps.broadcasterId()) return;
      const same = answeredFor === id && JSON.stringify(next) === JSON.stringify(terms);
      terms = next;
      channel = id;
      answeredFor = id;
      if (!same) deps.onChange?.();
      await keep();
    } catch (err) {
      log.debug("could not read the channel's blocked terms", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** A change made here: what a read already on its way says is older than it. */
  async function changed(id: string, next: BlockedTerm[]): Promise<void> {
    if (id !== deps.broadcasterId()) return;
    latest++;
    terms = next;
    channel = id;
    deps.onChange?.();
    await keep();
  }

  function list(): readonly BlockedTerm[] {
    // Another channel's list never applies.
    if (channel === null || channel !== deps.broadcasterId()) return [];
    const now = deps.clock.now().getTime();
    return terms.filter((t) => t.expiresAt === null || t.expiresAt > now);
  }

  function signedIn(): string {
    const id = deps.broadcasterId();
    if (!id) throw new Error("Connect Twitch first: there is no channel signed in.");
    return id;
  }

  return {
    words: () => list().map((t) => t.text),
    list,
    known: () => answeredFor !== null && answeredFor === deps.broadcasterId(),
    refresh,
    async add(text) {
      const id = signedIn();
      const { body } = await deps.helix.request<{ data?: RawTerm[] } | null>("broadcaster", {
        method: "POST",
        path: "moderation/blocked_terms",
        query: { broadcaster_id: id, moderator_id: id },
        body: { text },
        feature: "blocked-terms-manage",
      });
      const term = termFrom(body?.data?.[0]) ?? { id: "", text, expiresAt: null, createdAt: deps.clock.now().getTime(), moderatorId: id };
      await changed(id, [term, ...terms.filter((t) => t.id !== term.id && t.text.toLowerCase() !== term.text.toLowerCase())]);
      return term;
    },
    async remove(termId) {
      const id = signedIn();
      try {
        await deps.helix.request("broadcaster", {
          method: "DELETE",
          path: "moderation/blocked_terms",
          query: { broadcaster_id: id, moderator_id: id, id: termId },
          feature: "blocked-terms-manage",
        });
      } catch (err) {
        if (!(err instanceof TwitchApiError) || err.status !== 404) throw err;
      }
      await changed(
        id,
        terms.filter((t) => t.id !== termId),
      );
    },
    start() {
      let timer: NodeJS.Timeout | null = null;
      let stopped = false;
      let tries = 0;
      const next = (): void => {
        if (stopped) return;
        const id = deps.broadcasterId();
        const waiting = id !== null && deps.permitted() && answeredFor !== id;
        const wait = waiting ? (BLOCKED_TERMS_FIRST_TRIES_MS[Math.min(tries++, BLOCKED_TERMS_FIRST_TRIES_MS.length - 1)] ?? 0) : BLOCKED_TERMS_REFRESH_MS;
        if (!waiting) tries = 0;
        timer = setTimeout(() => void refresh().then(next), wait);
        timer.unref?.();
      };
      void load().then(refresh).then(next);
      return () => {
        stopped = true;
        if (timer) clearTimeout(timer);
      };
    },
  };
}
