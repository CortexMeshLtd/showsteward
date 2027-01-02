/**
 * Stream info (decision record 38): the title, category, language, tags, content labels and
 * branded content (D-23), and the four Twitch things chat commands and rules can do with them:
 * set the title, set the category, make a clip, add a stream marker.
 *
 * Twitch's Helix reference (https://dev.twitch.tv/docs/api/reference/, read December 2026):
 * - Get Channel Information, GET /helix/channels?broadcaster_id: title, game_id, game_name,
 *   broadcaster_language, tags, content_classification_labels, is_branded_content. No permission.
 * - Modify Channel Information, PATCH /helix/channels?broadcaster_id (channel:manage:broadcast):
 *   only the fields sent change. content_classification_labels is a list of { id, is_enabled };
 *   MatureGame cannot be set (a 400). A 409 means branded content cannot be changed right now; a
 *   429 too many changes in a short time.
 * - Search Categories, GET /helix/search/categories?query (an app or user token).
 * - Create Clip, POST /helix/clips?broadcaster_id (clips:edit): 202 with { id, edit_url }. It is
 *   made in the background: Get Clips by id lists it once it is done; Twitch says to give up after
 *   15 seconds of not finding it, and ShowSteward waits up to 60. Only while live (a 404 otherwise).
 *   The clip's page is https://clips.twitch.tv/<id>.
 * - Create Stream Marker, POST /helix/streams/markers (channel:manage:broadcast) with { user_id,
 *   description <= 140 }: only while live, and not in the first seconds or with VODs off.
 *
 * Nothing here runs for test runs: the callers say what would have happened instead.
 */
import {
  CONTENT_LABEL_IDS,
  MATURE_GAME_LABEL,
  STREAM_INFO_LIMITS,
  type ContentLabelId,
  type StreamCategory,
  type StreamInfo,
  type StreamInfoSaveParams,
} from "@showsteward/protocol";
import { TwitchApiError, UNSURE_MESSAGE, type HelixClient } from "../helix/index.js";
import type { ChannelMemory, ChannelSnapshot } from "../twitch-events/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";

const L = STREAM_INFO_LIMITS;
/** How long a clip may take before ShowSteward gives up on it. */
export const CLIP_WAIT_MS = 60_000;
/** The title and category seen within this time are used without asking Twitch again. */
const RECENT_MS = 60_000;
/** How often Get Clips is asked while a clip is being made. */
export const CLIP_POLL_MS = 3_000;

export const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";
export const ONLY_WHILE_LIVE_CLIP = "Clips work only while the stream is live.";
export const ONLY_WHILE_LIVE_MARKER = "Stream markers work only while the stream is live.";

/** A plain-words failure; `code` lets callers tell the kinds apart. */
export class StreamInfoError extends Error {
  constructor(
    readonly code: "invalid" | "not-signed-in" | "not-live" | "busy" | "twitch",
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "StreamInfoError";
  }
}

export interface StreamInfoDeps {
  helix: Pick<HelixClient, "request">;
  /** The signed-in channel's Twitch user id, or null. */
  broadcasterId: () => string | null;
  /** Whether the channel account may change stream info. */
  hasFeature: (feature: "stream-info" | "clips") => boolean;
  /** Whether the stream is live now, or a rehearsal stands in for one. */
  live: () => boolean;
  /** Told what Twitch has, and which rule is about to change it. */
  memory: ChannelMemory;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

/**
 * Who asked for a clip. "streamer": a press of their own (the dashboard, a hotkey, a deck) or their own
 * !clip in chat; "chat": somebody else's !clip; "rule": a rule started by something else (a cheer, a timer).
 * Discord posts only the streamer's (S-47, DISC4-2).
 */
export type ClipBy = "streamer" | "chat" | "rule";

export interface MadeClip {
  id: string;
  url: string;
}

export interface AddedMarker {
  /** Seconds into the stream, when Twitch says. */
  positionSeconds: number | null;
}

/** Who asked for a change: a rule (so its own trigger does not start it again) or a person. */
export interface ChangedBy {
  ruleId?: string;
}

/** How the reason starts when only half of "title and category in one go" worked. */
export const TITLE_ONLY = "The title changed, but not the category. ";

export interface StreamInfoService {
  get(): Promise<StreamInfo>;
  save(params: StreamInfoSaveParams): Promise<StreamInfo>;
  searchCategories(query: string): Promise<StreamCategory[]>;
  /** The title now: the one seen within the last minute, else Twitch's answer, else the last one seen. */
  title(): Promise<string>;
  /** The category now, or null. */
  category(): Promise<StreamCategory | null>;
  setTitle(title: string, by?: ChangedBy): Promise<string>;
  /** Both in one change on Twitch. A category Twitch doesn't know leaves the title changed, and says so. */
  setTitleAndCategory(title: string, query: string, by?: ChangedBy): Promise<{ title: string; category: StreamCategory; exact: boolean }>;
  /** Sets the category to the closest match Twitch finds; `exact` is false when it was not the name typed. */
  setCategory(query: string, by?: ChangedBy): Promise<{ category: StreamCategory; exact: boolean }>;
  /** Makes a clip and waits until Twitch has it. One at a time: another while one is being made fails as "busy". */
  createClip(by: ClipBy): Promise<MadeClip>;
  /** Told of each clip made, once Twitch has it, with who asked (S-47: Discord posts the streamer's). Returns stop. */
  onClip(listener: (clip: MadeClip & { by: ClipBy }) => void): () => void;
  /** `own`: ShowSteward put it there by itself (a recap's "chat went wild"), so `onMarker` is not told. */
  addMarker(note: string, options?: { own?: boolean }): Promise<AddedMarker>;
  /** Each marker Twitch took that the streamer made (a rule, a command, a deck), with its words: the recap lists them (S-45). */
  onMarker(listener: (marker: { note: string; at: number }) => void): () => void;
  /** Asks Twitch what the channel shows, so the first title or category change can say what it was. Never throws. */
  refresh(): Promise<void>;
}

interface RawChannel {
  title?: unknown;
  game_id?: unknown;
  game_name?: unknown;
  broadcaster_language?: unknown;
  tags?: unknown;
  content_classification_labels?: unknown;
  is_branded_content?: unknown;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/** A tag as Twitch takes it: letters and digits only, up to 25 characters. */
export function cleanTag(tag: string): string {
  return tag.replace(/[^\p{L}\p{N}]/gu, "").slice(0, L.maxTagLength);
}

/** Plain words for a Twitch refusal of a stream info change. */
export function streamInfoProblem(err: unknown, what: string): string {
  if (err instanceof StreamInfoError) return err.message;
  if (!(err instanceof TwitchApiError)) return `Could not ${what}.`;
  switch (err.code) {
    case "not-signed-in":
      return NOT_SIGNED_IN;
    case "missing-permission":
      return err.feature === "clips"
        ? "ShowSteward does not have Twitch's permission to make clips yet. Choose Allow on Twitch in Connections."
        : "ShowSteward does not have Twitch's permission to change your stream info yet. Choose Allow on Twitch in Connections.";
    case "rate-limited":
      return `Twitch says there have been too many changes in a short time, so it did not ${what}. Try again in a minute.`;
    case "twitch-unavailable":
      return err.unsure ? UNSURE_MESSAGE : `Twitch could not be reached, so it did not ${what}.`;
    case "request-failed":
      break;
  }
  const detail = (err.detail ?? "").toLowerCase();
  if (err.status === 429) return `Twitch says there have been too many changes in a short time, so it did not ${what}. Try again in a minute.`;
  if (err.status === 409) return "Twitch is not letting you change branded content right now. Try again later.";
  if (err.status === 400) {
    if (detail.includes("title")) return `That title is longer than Twitch allows (${L.maxTitle} characters).`;
    if (detail.includes("tag")) return "Twitch would not take one of the tags: each is up to 25 letters or digits, with no spaces or symbols.";
    if (detail.includes("game") || detail.includes("category")) return "Twitch does not know that category.";
    if (detail.includes("label") || detail.includes("classification")) return "Twitch would not take the content labels.";
    return `Twitch would not ${what}.`;
  }
  if (err.status === 403) return `Twitch does not allow this channel to ${what}.`;
  return `Twitch would not ${what}.`;
}

export function createStreamInfo(deps: StreamInfoDeps): StreamInfoService {
  const log = deps.logger.child("stream-info");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  let clipping = false;
  const clipListeners = new Set<(clip: MadeClip & { by: ClipBy }) => void>();
  const markerListeners = new Set<(marker: { note: string; at: number }) => void>();

  let known: string | null = null;
  function channel(): string {
    const id = deps.broadcasterId();
    if (id && known && id !== known) deps.memory.clear(); // another channel: nothing is known of it yet
    known = id ?? known;
    if (!id) throw new StreamInfoError("not-signed-in", NOT_SIGNED_IN);
    return id;
  }

  const wait = (ms: number): Promise<void> => new Promise((resolve) => schedule(resolve, ms));

  /** `afterSave`: what is read is the change itself, so it is not taken as what the channel showed before. */
  async function read(afterSave = false): Promise<StreamInfo> {
    const id = channel();
    const { body } = await deps.helix.request<{ data?: RawChannel[] } | null>("broadcaster", { path: "channels", query: { broadcaster_id: id } });
    const raw = body?.data?.[0] ?? {};
    const enabled = new Set(
      Array.isArray(raw.content_classification_labels) ? raw.content_classification_labels.filter((l): l is string => typeof l === "string") : [],
    );
    const labels = Object.fromEntries(CONTENT_LABEL_IDS.map((label) => [label, enabled.has(label)])) as Record<ContentLabelId, boolean>;
    const categoryId = str(raw.game_id, 64);
    const info: StreamInfo = {
      title: str(raw.title, L.maxTitle),
      category: categoryId ? { id: categoryId, name: str(raw.game_name, 200) } : null,
      language: str(raw.broadcaster_language, 16) || "en",
      tags: Array.isArray(raw.tags)
        ? raw.tags
            .filter((t): t is string => typeof t === "string")
            .slice(0, L.maxTags)
            .map((t) => t.slice(0, L.maxTagLength))
        : [],
      labels,
      matureGame: enabled.has(MATURE_GAME_LABEL),
      brandedContent: raw.is_branded_content === true,
      canSave: deps.hasFeature("stream-info"),
    };
    // An answer for a channel that has been signed out meanwhile says nothing about this one.
    if (deps.broadcasterId() === id) {
      const snapshot = { title: info.title, category: info.category };
      if (afterSave) deps.memory.show(snapshot, now());
      else deps.memory.seed(snapshot, now());
    }
    return info;
  }

  async function patch(body: Record<string, unknown>, what: string, by?: ChangedBy): Promise<void> {
    const id = channel();
    if (by?.ruleId) deps.memory.expect(by.ruleId, now());
    try {
      await deps.helix.request("broadcaster", { method: "PATCH", path: "channels", query: { broadcaster_id: id }, body, feature: "stream-info" });
    } catch (err) {
      throw new StreamInfoError("twitch", streamInfoProblem(err, what), { cause: err });
    }
  }

  function checkTitle(title: string): string {
    const clean = title.replace(/\s+/g, " ").trim();
    if (!clean) throw new StreamInfoError("invalid", "The title cannot be empty.");
    if ([...clean].length > L.maxTitle) throw new StreamInfoError("invalid", `That title is longer than Twitch allows (${L.maxTitle} characters).`);
    return clean;
  }

  /** `what`: what it was all for, for the words when even that didn't work. */
  async function titleAlone(title: string, what: string, by?: ChangedBy): Promise<string> {
    const clean = checkTitle(title);
    await patch({ title: clean }, what, by);
    deps.memory.show({ title: clean }, now());
    log.info("title changed", by?.ruleId ? { rule: by.ruleId } : {});
    return clean;
  }

  async function search(query: string): Promise<StreamCategory[]> {
    const q = query.trim().slice(0, 100);
    if (!q) return [];
    let body: { data?: { id?: unknown; name?: unknown }[] } | null;
    try {
      ({ body } = await deps.helix.request<typeof body>("broadcaster", { path: "search/categories", query: { query: q, first: L.maxCategoryResults } }));
    } catch (err) {
      throw new StreamInfoError("twitch", streamInfoProblem(err, "search its categories"), { cause: err });
    }
    return (body?.data ?? [])
      .filter((c) => typeof c.id === "string" && typeof c.name === "string")
      .slice(0, L.maxCategoryResults)
      .map((c) => ({ id: (c.id as string).slice(0, 64), name: (c.name as string).slice(0, 200) }));
  }

  async function closest(query: string): Promise<{ category: StreamCategory; exact: boolean }> {
    const typed = query.replace(/\s+/g, " ").trim();
    if (!typed) throw new StreamInfoError("invalid", "Say which category: the name after the command.");
    channel();
    const found = await search(typed);
    const exact = found.find((c) => c.name.toLowerCase() === typed.toLowerCase());
    const category = exact ?? found[0];
    if (!category) throw new StreamInfoError("invalid", `Twitch has no category like "${typed.slice(0, 60)}".`);
    return { category, exact: exact !== undefined };
  }

  /** What was seen within the last minute, so a chat full of !title does not ask Twitch each time. */
  function recent(): ChannelSnapshot | null {
    if (deps.broadcasterId()) channel();
    const at = deps.memory.currentAt();
    return at !== null && Math.abs(now() - at) <= RECENT_MS ? deps.memory.current() : null;
  }

  async function get(afterSave: boolean): Promise<StreamInfo> {
    try {
      return await read(afterSave);
    } catch (err) {
      throw new StreamInfoError(err instanceof StreamInfoError ? err.code : "twitch", streamInfoProblem(err, "say what your stream info is"), { cause: err });
    }
  }

  async function current(): Promise<StreamInfo | null> {
    try {
      return await read();
    } catch (err) {
      log.debug("could not read the stream info", { error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  }

  const service: StreamInfoService = {
    get: () => get(false),

    async save(params) {
      const body: Record<string, unknown> = {};
      if (params.title !== undefined) body.title = checkTitle(params.title);
      if (params.categoryId !== undefined) body.game_id = params.categoryId.trim().slice(0, 64);
      if (params.language !== undefined) {
        const language = params.language.trim().toLowerCase();
        if (!/^[a-z]{2,3}$|^other$/.test(language)) throw new StreamInfoError("invalid", "Choose a language from the list.");
        body.broadcaster_language = language;
      }
      if (params.tags !== undefined) {
        const tags = [...new Set(params.tags.map(cleanTag).filter(Boolean))];
        if (tags.length > L.maxTags) throw new StreamInfoError("invalid", `Twitch allows up to ${L.maxTags} tags.`);
        body.tags = tags;
      }
      if (params.labels !== undefined) {
        const unknown = Object.keys(params.labels).find((id) => !(CONTENT_LABEL_IDS as readonly string[]).includes(id));
        if (unknown === MATURE_GAME_LABEL) throw new StreamInfoError("invalid", "Mature-rated game cannot be ticked: Twitch sets it from the category.");
        if (unknown) throw new StreamInfoError("invalid", "That is not one of Twitch's content labels.");
        body.content_classification_labels = Object.entries(params.labels).map(([id, on]) => ({ id, is_enabled: on }));
      }
      if (params.brandedContent !== undefined) body.is_branded_content = params.brandedContent;
      if (Object.keys(body).length > 0) await patch(body, "save the stream info");
      log.info("stream info saved", { fields: Object.keys(body) });
      return get(true);
    },

    async searchCategories(query) {
      channel();
      return search(query);
    },

    async title() {
      const info = recent() ?? (await current());
      return info?.title ?? deps.memory.current()?.title ?? "";
    },

    async category() {
      const info = recent() ?? (await current());
      return info ? info.category : (deps.memory.current()?.category ?? null);
    },

    setTitle: (title, by) => titleAlone(title, "change the title", by),

    async setTitleAndCategory(title, query, by) {
      const clean = checkTitle(title);
      let found: { category: StreamCategory; exact: boolean };
      try {
        found = await closest(query);
      } catch (err) {
        await titleAlone(clean, "change the title and category", by);
        throw new StreamInfoError(err instanceof StreamInfoError ? err.code : "twitch", `${TITLE_ONLY}${streamInfoProblem(err, "find it")}`, { cause: err });
      }
      await patch({ title: clean, game_id: found.category.id }, "change the title and category", by);
      deps.memory.show({ title: clean, category: { ...found.category } }, now());
      log.info("title and category changed", by?.ruleId ? { rule: by.ruleId } : {});
      return { title: clean, ...found };
    },

    async setCategory(query, by) {
      const { category, exact } = await closest(query);
      await patch({ game_id: category.id }, "change the category", by);
      deps.memory.show({ category: { ...category } }, now());
      log.info("category changed", by?.ruleId ? { rule: by.ruleId } : {});
      return { category, exact };
    },

    async createClip(by) {
      const id = channel();
      if (!deps.live()) throw new StreamInfoError("not-live", ONLY_WHILE_LIVE_CLIP);
      if (clipping) throw new StreamInfoError("busy", "A clip is already being made.");
      clipping = true;
      try {
        let made: { data?: { id?: unknown }[] } | null;
        try {
          ({ body: made } = await deps.helix.request<typeof made>("broadcaster", {
            method: "POST",
            path: "clips",
            query: { broadcaster_id: id },
            feature: "clips",
          }));
        } catch (err) {
          if (err instanceof TwitchApiError && err.status === 404) throw new StreamInfoError("not-live", ONLY_WHILE_LIVE_CLIP, { cause: err });
          throw new StreamInfoError("twitch", streamInfoProblem(err, "make a clip"), { cause: err });
        }
        const madeId: unknown = made?.data?.[0]?.id;
        if (typeof madeId !== "string" || !madeId) throw new StreamInfoError("twitch", "Twitch did not say which clip it made.");
        const clipId: string = madeId;
        const until = now() + CLIP_WAIT_MS;
        while (now() < until) {
          await wait(CLIP_POLL_MS);
          try {
            const found: { body: { data?: { id?: unknown }[] } | null } = await deps.helix.request<{ data?: { id?: unknown }[] } | null>("broadcaster", {
              path: "clips",
              query: { id: clipId },
            });
            const clip: { id?: unknown } | undefined = found.body?.data?.[0];
            if (clip && clip.id === clipId) {
              log.info("clip made");
              const madeClip = { id: clipId, url: `https://clips.twitch.tv/${encodeURIComponent(clipId)}` };
              for (const listener of clipListeners) listener({ ...madeClip, by });
              return madeClip;
            }
          } catch (err) {
            log.debug("could not ask Twitch about a clip yet", { error: err instanceof Error ? err.message : String(err) });
          }
        }
        throw new StreamInfoError("twitch", "Twitch did not finish the clip within a minute, so there is no link for it.");
      } finally {
        clipping = false;
      }
    },

    onClip(listener) {
      clipListeners.add(listener);
      return () => clipListeners.delete(listener);
    },

    async addMarker(note, options) {
      const id = channel();
      if (!deps.live()) throw new StreamInfoError("not-live", ONLY_WHILE_LIVE_MARKER);
      const description = [...note.replace(/\s+/g, " ").trim()].slice(0, L.maxMarkerNote).join("");
      let body: { data?: { position_seconds?: unknown }[] } | null;
      try {
        ({ body } = await deps.helix.request<typeof body>("broadcaster", {
          method: "POST",
          path: "streams/markers",
          body: description ? { user_id: id, description } : { user_id: id },
          feature: "stream-info",
        }));
      } catch (err) {
        if (err instanceof TwitchApiError && err.status === 404)
          throw new StreamInfoError("not-live", "Twitch could not add a marker: the stream is not live, or past broadcasts are switched off.", { cause: err });
        throw new StreamInfoError("twitch", streamInfoProblem(err, "add a stream marker"), { cause: err });
      }
      const position = body?.data?.[0]?.position_seconds;
      log.info("stream marker added");
      if (!options?.own)
        for (const listener of [...markerListeners]) {
          try {
            listener({ note: description, at: now() });
          } catch (err) {
            log.warn("a marker listener failed", { error: err });
          }
        }
      return { positionSeconds: typeof position === "number" && Number.isFinite(position) ? position : null };
    },

    async refresh() {
      if (deps.broadcasterId()) await current();
    },

    onMarker(listener) {
      markerListeners.add(listener);
      return () => void markerListeners.delete(listener);
    },
  };
  return service;
}

/** "3:12:07" for a marker's place in the stream. */
export function formatPosition(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
