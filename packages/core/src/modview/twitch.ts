/**
 * Twitch, as the mod view uses it (decision record 64): Twitch's list of the channel's moderators (S-55), the channels
 * this account moderates (D-53), and MV-18's calls in another channel as this account. Everything goes through one
 * port, so a test copy can give it the relay's Twitch stand-in (SHOWSTEWARD_MODVIEW_TWITCH, modViewTwitchFrom) while
 * the rest of Twitch stays off, and both go through the same Helix client and the same code below.
 *
 * Checked against Twitch's reference (December 2026):
 * - Get Moderators: GET /helix/moderation/moderators?broadcaster_id&first (≤100)&after, moderation:read or
 *   channel:manage:moderators; data[].user_id, user_login, user_name.
 * - EventSub channel.moderator.add and .remove v1, condition broadcaster_user_id, moderation:read only; event user_id,
 *   user_login, user_name (also when a mod is banned, timed out, made a VIP, or steps down).
 * - Get Moderated Channels: GET /helix/moderation/channels?user_id&first (≤100)&after, user:read:moderated_channels;
 *   data[].broadcaster_id, broadcaster_login, broadcaster_name.
 * - MV-18 (MODVIEW_WINDOW_CALLS): Send Chat Message (POST /chat/messages, user:write:chat), Delete Chat Messages
 *   (DELETE /moderation/chat with message_id: without one Twitch clears the whole chat, so one is required here), Ban
 *   User (POST /moderation/bans, data.user_id, duration for a time-out, reason), Unban User (DELETE /moderation/bans),
 *   Warn Chat User (POST /moderation/warnings, data.user_id and reason), Send a Shoutout (POST /chat/shoutouts) and
 *   Update Shield Mode Status (PUT /moderation/shield_mode, is_active), each with the moderator's own token and
 *   moderator_id = this account.
 */
import {
  MODVIEW_LIMITS,
  modLoginSchema,
  modNameSchema,
  modUserIdSchema,
  type ModViewWindowCallParams,
  type ModViewWindowCallResult,
  type ModWho,
  type TwitchAuthState,
  type TwitchFeature,
} from "@showsteward/protocol";
import type { EventSub } from "../eventsub/index.js";
import { createHelixClient, TwitchApiError, type HelixClient, type HelixRequest } from "../helix/index.js";
import type { Clock, HttpClient, Logger } from "../ports/index.js";
import { FEATURE_SCOPES, type TwitchTokenProvider } from "../twitch-auth/index.js";

export type ModTwitchFailure =
  /** Not signed in to Twitch. */
  | "signed-out"
  /** The sign-in lacks the feature's permission. */
  | "missing-scope"
  /** No answer, or a server error. */
  | "unreachable"
  /** Twitch said no (400, 403, 404, 409, 422...). `message` is Twitch's own words, for the log. */
  | "refused";

export class ModTwitchError extends Error {
  readonly failure: ModTwitchFailure;
  readonly status: number | null;
  constructor(failure: ModTwitchFailure, message: string, status: number | null = null) {
    super(message);
    this.name = "ModTwitchError";
    this.failure = failure;
    this.status = status;
  }
}

export const modTwitchFailureOf = (err: unknown): ModTwitchFailure => (err instanceof ModTwitchError ? err.failure : "unreachable");

export interface ModTwitchChange {
  added: boolean;
  who: ModWho;
}

/** What the mod view needs from Twitch. */
export interface ModViewTwitch {
  /** Who this ShowSteward is signed in to Twitch as: the channel. Null when not signed in. */
  me(): ModWho | null;
  /**
   * The streamer signed out here. False while Twitch only has to be asked again (a session that ended, no answer yet).
   * Not to be believed before the sign-in has said anything (`subscribe`): it is read after the mod view has started.
   */
  signedOut(): boolean;
  /** Whether the sign-in covers the feature. */
  has(feature: Extract<TwitchFeature, "mod-view" | "moderated-channels">): boolean;
  /** The access token, only for the relay's `Authorization: Twitch` (checked there with Twitch and forgotten). Throws ModTwitchError. */
  token(): Promise<string>;
  /** One Helix request as this account. Throws ModTwitchError. */
  helix<T>(request: HelixRequest): Promise<T>;
  /** Hear channel.moderator.add and .remove (true), or stop (false). */
  listen(on: boolean): void;
  onModerators(listener: (change: ModTwitchChange) => void): () => void;
  /** The sign-in, or what it allows, changed. */
  subscribe(listener: () => void): () => void;
  /** "twitch": the real one. "stand-in": a test copy's (SHOWSTEWARD_MODVIEW_TWITCH). */
  readonly kind: "twitch" | "stand-in";
}

function helixFailure(err: unknown): ModTwitchError {
  if (err instanceof ModTwitchError) return err;
  if (err instanceof TwitchApiError) {
    if (err.code === "not-signed-in") return new ModTwitchError("signed-out", err.message, err.status);
    if (err.code === "missing-permission") return new ModTwitchError("missing-scope", err.message, err.status);
    if (err.code === "request-failed") return new ModTwitchError("refused", err.detail ?? err.message, err.status);
    return new ModTwitchError("unreachable", err.message, err.status);
  }
  return new ModTwitchError("signed-out", err instanceof Error ? err.message : "Not signed in to Twitch.");
}

/** A Twitch account as ModWho; null when Twitch's words don't fit (refuse, don't clean). */
export function whoOf(userId: unknown, login: unknown, name: unknown): ModWho | null {
  const id = modUserIdSchema.safeParse(userId);
  const lg = modLoginSchema.safeParse(typeof login === "string" ? login.toLowerCase() : login);
  if (!id.success || !lg.success) return null;
  const nm = modNameSchema.safeParse(name);
  return { userId: id.data, login: lg.data, name: nm.success ? nm.data : lg.data };
}

const MODERATOR_TYPES = ["channel.moderator.add", "channel.moderator.remove"] as const;

interface PortParts {
  kind: "twitch" | "stand-in";
  helix: HelixClient;
  tokens: Pick<TwitchTokenProvider, "getAccessToken">;
  account(): ModWho | null;
  signedOut(): boolean;
  granted(feature: TwitchFeature): boolean;
  subscribe(listener: () => void): () => void;
  eventSub: Pick<EventSub, "declare" | "onNotification"> | null;
}

function portOf(parts: PortParts): ModViewTwitch {
  let withdraw: (() => void)[] = [];
  return {
    kind: parts.kind,
    me: () => parts.account(),
    signedOut: () => parts.signedOut(),
    has: (feature) => parts.granted(feature),
    async token() {
      try {
        return await parts.tokens.getAccessToken("broadcaster");
      } catch (err) {
        throw helixFailure(err);
      }
    },
    async helix<T>(request: HelixRequest): Promise<T> {
      try {
        return (await parts.helix.request<T>("broadcaster", request)).body;
      } catch (err) {
        throw helixFailure(err);
      }
    },
    listen(on) {
      if (!parts.eventSub || on === withdraw.length > 0) return;
      if (!on) {
        for (const stop of withdraw) stop();
        withdraw = [];
        return;
      }
      const eventSub = parts.eventSub;
      withdraw = MODERATOR_TYPES.map((type) =>
        eventSub.declare({ type, version: "1", condition: (id) => ({ broadcaster_user_id: id }), feature: "mod-view", scopes: ["moderation:read"] }),
      );
    },
    onModerators(listener) {
      if (!parts.eventSub) return () => undefined;
      return parts.eventSub.onNotification((notification) => {
        if (!(MODERATOR_TYPES as readonly string[]).includes(notification.type)) return;
        const me = parts.account();
        const event = notification.event;
        if (!me || event.broadcaster_user_id !== me.userId) return;
        const who = whoOf(event.user_id, event.user_login, event.user_name);
        if (who) listener({ added: notification.type === "channel.moderator.add", who });
      });
    },
    subscribe: (listener) => parts.subscribe(listener),
  };
}

/** The real Twitch: the streamer's sign-in, a Helix client of its own and the Core's EventSub. */
export function createModViewTwitch(deps: {
  auth: TwitchTokenProvider & { state(): TwitchAuthState; subscribe(listener: (state: TwitchAuthState) => void): () => void };
  http: HttpClient;
  clock: Clock;
  logger: Logger;
  eventSub: Pick<EventSub, "declare" | "onNotification">;
}): ModViewTwitch {
  // A client of its own: MV-18's calls are in another channel, so a rehearsal of this one must not hold them (D-47).
  const helix = createHelixClient({ tokens: deps.auth, http: deps.http, clock: deps.clock, logger: deps.logger });
  return portOf({
    kind: "twitch",
    helix,
    tokens: deps.auth,
    account() {
      const slot = deps.auth.state().broadcaster;
      if (slot.status !== "signed-in" || !slot.account) return null;
      return whoOf(slot.account.userId, slot.account.login, slot.account.displayName);
    },
    signedOut: () => deps.auth.state().broadcaster.status === "signed-out",
    granted: (feature) => deps.auth.state().broadcaster.granted.includes(feature),
    subscribe: (listener) => deps.auth.subscribe(() => listener()),
    eventSub: deps.eventSub,
  });
}

// ---------------------------------------------------------------- a test copy's stand-in

/**
 * SHOWSTEWARD_MODVIEW_TWITCH, for tests: the address of the relay's Twitch stand-in on this computer
 * (apps/relay/src/local/twitch-stand-in.ts). As serviceFrom: taken only from a copy with a data folder of its own and
 * its secrets in memory, and only on this computer, so a variable left behind can't send anything anywhere.
 */
export function modViewTwitchFrom(env: NodeJS.ProcessEnv): string | null {
  const value = env.SHOWSTEWARD_MODVIEW_TWITCH;
  if (!value || !env.SHOWSTEWARD_DATA_DIR || env.SHOWSTEWARD_SECRET_STORE !== "memory") return null;
  return /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(value) ? value : null;
}

/** The client ID a test copy signs in to the stand-in with (it is set as TWITCH_CLIENT_ID on the test's relay). */
export const MODVIEW_STAND_IN_CLIENT_ID = "showstewardmodviewtest000000000";

/**
 * Twitch's stand-in: signed in the way Twitch's implicit flow signs in (GET /oauth2/authorize, which the stand-in
 * approves at once as the test's chosen user), checked with /oauth2/validate, and every Helix call sent to the
 * stand-in's /helix through the same Helix client as the real one. No EventSub: a test reads the list again instead.
 */
export function createStandInTwitch(deps: { url: string; clientId?: string; clock: Clock; logger: Logger; fetch?: typeof fetch }): ModViewTwitch {
  const doFetch = deps.fetch ?? fetch;
  const clientId = deps.clientId ?? MODVIEW_STAND_IN_CLIENT_ID;
  const log = deps.logger.child("modview-twitch");
  let session: { token: string; who: ModWho; scopes: string[] } | null = null;
  let signing: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  async function signIn(): Promise<void> {
    const scopes = ["moderation:read", "user:read:moderated_channels", "user:write:chat", "moderator:manage:chat_messages", "moderator:manage:banned_users"];
    scopes.push("moderator:manage:warnings", "moderator:manage:shoutouts", "moderator:manage:shield_mode");
    const query = new URLSearchParams({
      response_type: "token",
      client_id: clientId,
      redirect_uri: `${deps.url}/signed-in`,
      scope: scopes.join(" "),
      state: "showsteward",
    });
    const answer = await doFetch(`${deps.url}/oauth2/authorize?${query.toString()}`, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
    const location = answer.headers.get("location") ?? "";
    await answer.body?.cancel().catch(() => undefined);
    const token = new URLSearchParams(location.split("#")[1] ?? "").get("access_token");
    if (!token) throw new ModTwitchError("signed-out", "The Twitch stand-in didn't sign in.");
    const check = await doFetch(`${deps.url}/oauth2/validate`, { headers: { authorization: `OAuth ${token}` }, signal: AbortSignal.timeout(10_000) });
    const said = (await check.json().catch(() => null)) as { user_id?: unknown; login?: unknown; scopes?: unknown } | null;
    const who = whoOf(said?.user_id, said?.login, said?.login);
    if (!check.ok || !who) throw new ModTwitchError("signed-out", "The Twitch stand-in didn't say who signed in.");
    session = { token, who, scopes: Array.isArray(said?.scopes) ? said.scopes.filter((s): s is string => typeof s === "string") : scopes };
    log.info("signed in to the Twitch stand-in", { login: who.login });
    for (const listener of listeners) listener();
  }
  const ensure = async (): Promise<NonNullable<typeof session>> => {
    if (!session) {
      signing ??= signIn().finally(() => (signing = null));
      await signing;
    }
    if (!session) throw new ModTwitchError("signed-out", "Not signed in to the Twitch stand-in.");
    return session;
  };
  // Helix calls go to the stand-in's /helix, through the real client (lesson 55).
  const http: HttpClient = {
    async request(request) {
      const url = request.url.replace(/^https:\/\/api\.twitch\.tv\/helix/, `${deps.url}/helix`);
      if (!url.startsWith(`${deps.url}/helix`)) throw new Error("Only the stand-in's Helix.");
      const answer = await doFetch(url, {
        method: request.method,
        headers: request.headers ?? {},
        ...(request.body === undefined ? {} : { body: request.body }),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      const headers: Record<string, string> = {};
      answer.headers.forEach((value, name) => (headers[name.toLowerCase()] = value));
      return { status: answer.status, headers, body: await answer.text() };
    },
  };
  const granted = (feature: TwitchFeature): boolean => FEATURE_SCOPES[feature].every((scope) => session?.scopes.includes(scope) ?? false);
  const tokens: TwitchTokenProvider = {
    clientId,
    getAccessToken: async () => (await ensure()).token,
    reportUnauthorized: async () => {
      session = null;
      return (await ensure()).token;
    },
    hasFeature: (_slot, feature) => granted(feature),
    hasAnyScope: (_slot, scopes) => scopes.some((scope) => session?.scopes.includes(scope) ?? false),
  };
  const helix = createHelixClient({ tokens, http, clock: deps.clock, logger: deps.logger });
  // Signs in at once, so me() knows the channel.
  void ensure().catch((err: unknown) => log.warn("couldn't sign in to the Twitch stand-in", { reason: err instanceof Error ? err.message : "unknown" }));
  return portOf({
    kind: "stand-in",
    helix,
    tokens,
    account: () => session?.who ?? null,
    signedOut: () => false,
    granted,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    eventSub: null,
  });
}

// ---------------------------------------------------------------- what the mod view reads and does

interface ModeratorRow {
  user_id?: unknown;
  user_login?: unknown;
  user_name?: unknown;
}
interface Page<T> {
  data?: T[];
  pagination?: { cursor?: string };
}

/**
 * Every moderator of the channel, all pages (S-55). Throws on any failure: a list cut short is never taken for the
 * whole one (lesson 125), so nobody is cut off because a page didn't come.
 */
export async function readModerators(twitch: ModViewTwitch, channel: ModWho): Promise<ModWho[]> {
  const mods: ModWho[] = [];
  let after: string | undefined;
  for (let page = 0; page < Math.ceil(MODVIEW_LIMITS.mods / 100) + 5; page++) {
    const answer = await twitch.helix<Page<ModeratorRow>>({
      path: "moderation/moderators",
      query: { broadcaster_id: channel.userId, first: 100, after },
      feature: "mod-view",
      background: true,
    });
    for (const row of answer.data ?? []) {
      const who = whoOf(row.user_id, row.user_login, row.user_name);
      if (who && !mods.some((m) => m.userId === who.userId)) mods.push(who);
    }
    after = answer.pagination?.cursor || undefined;
    if (!after) return mods;
  }
  throw new ModTwitchError("refused", "Twitch's list of moderators had more pages than the mod view can take.");
}

/** The channels this account moderates (D-53). Throws on any failure, so a list cut short is never taken for the whole. */
export async function readModeratedChannels(twitch: ModViewTwitch, me: ModWho): Promise<ModWho[]> {
  const channels = new Map<string, ModWho>();
  let after: string | undefined;
  for (let page = 0; page < 20; page++) {
    const answer = await twitch.helix<Page<{ broadcaster_id?: unknown; broadcaster_login?: unknown; broadcaster_name?: unknown }>>({
      path: "moderation/channels",
      query: { user_id: me.userId, first: 100, after },
      feature: "moderated-channels",
      background: true,
    });
    for (const row of answer.data ?? []) {
      const who = whoOf(row.broadcaster_id, row.broadcaster_login, row.broadcaster_name);
      if (who) channels.set(who.userId, who);
    }
    after = answer.pagination?.cursor || undefined;
    if (!after) return [...channels.values()];
  }
  throw new ModTwitchError("refused", "Twitch's list of channels had more pages than the mod view can take.");
}

const WINDOW_WORDS = {
  signedOut: "Sign in to Twitch in ShowSteward first.",
  missingScope: "ShowSteward's Twitch sign-in doesn't allow that yet. Add the permission under Connections, Twitch.",
  unreachable: "Twitch couldn't be reached. Try again in a moment.",
  refused: "Twitch didn't allow that.",
  missing: "That needs more than was sent.",
  notSent: "Twitch didn't send the message.",
} as const;

/**
 * MV-18: one of MODVIEW_WINDOW_CALLS on Helix, as this account, in one channel only: `broadcasterId`, from Twitch's own
 * list of the channels this account mods for, never from the window or the relay. The caller checks the channel gave
 * this account the mod view.
 */
export async function windowCall(twitch: ModViewTwitch, params: ModViewWindowCallParams, broadcasterId: string): Promise<ModViewWindowCallResult> {
  const me = twitch.me();
  if (!me) return { ok: false, message: WINDOW_WORDS.signedOut };
  const fail = (message: string): ModViewWindowCallResult => ({ ok: false, message });
  try {
    const asMod = { broadcaster_id: broadcasterId, moderator_id: me.userId };
    const reason = (params.text ?? "").slice(0, 500);
    switch (params.call) {
      case "chat.send": {
        if (!params.text?.trim()) return fail(WINDOW_WORDS.missing);
        const sent = await twitch.helix<Page<{ is_sent?: unknown }>>({
          method: "POST",
          path: "chat/messages",
          body: { broadcaster_id: broadcasterId, sender_id: me.userId, message: params.text },
          feature: "chat-send",
        });
        return sent.data?.[0]?.is_sent === true ? { ok: true, message: null } : fail(WINDOW_WORDS.notSent);
      }
      case "message.delete":
        // Without a message id Twitch would clear the whole chat.
        if (!params.messageId) return fail(WINDOW_WORDS.missing);
        await twitch.helix({ method: "DELETE", path: "moderation/chat", query: { ...asMod, message_id: params.messageId }, feature: "moderation" });
        return { ok: true, message: null };
      case "user.timeout":
      case "user.ban":
        if (!params.userId || (params.call === "user.timeout" && !params.seconds)) return fail(WINDOW_WORDS.missing);
        await twitch.helix({
          method: "POST",
          path: "moderation/bans",
          query: asMod,
          body: { data: { user_id: params.userId, ...(params.call === "user.timeout" ? { duration: params.seconds } : {}), ...(reason ? { reason } : {}) } },
          feature: "moderation",
        });
        return { ok: true, message: null };
      case "user.unban":
        if (!params.userId) return fail(WINDOW_WORDS.missing);
        await twitch.helix({ method: "DELETE", path: "moderation/bans", query: { ...asMod, user_id: params.userId }, feature: "moderation" });
        return { ok: true, message: null };
      case "user.warn":
        if (!params.userId || !reason.trim()) return fail(WINDOW_WORDS.missing);
        await twitch.helix({
          method: "POST",
          path: "moderation/warnings",
          query: asMod,
          body: { data: { user_id: params.userId, reason } },
          feature: "moderation",
        });
        return { ok: true, message: null };
      case "shoutout":
        if (!params.userId) return fail(WINDOW_WORDS.missing);
        await twitch.helix({
          method: "POST",
          path: "chat/shoutouts",
          query: { from_broadcaster_id: broadcasterId, to_broadcaster_id: params.userId, moderator_id: me.userId },
          feature: "shoutouts",
        });
        return { ok: true, message: null };
      case "shield":
        if (params.on === undefined) return fail(WINDOW_WORDS.missing);
        await twitch.helix({ method: "PUT", path: "moderation/shield_mode", query: asMod, body: { is_active: params.on }, feature: "shield-mode" });
        return { ok: true, message: null };
    }
  } catch (err) {
    const failure = modTwitchFailureOf(err);
    return fail(
      failure === "signed-out"
        ? WINDOW_WORDS.signedOut
        : failure === "missing-scope"
          ? WINDOW_WORDS.missingScope
          : failure === "refused"
            ? WINDOW_WORDS.refused
            : WINDOW_WORDS.unreachable,
    );
  }
}
