/**
 * Ads and raids on the signed-in channel, for the AI-assistant tools (moderation and channel point
 * rewards have their own modules: ../moderation and ../rewards). Each method is one Helix request
 * with the channel account's own token, naming its feature, so a sign-in without that permission
 * fails before anything is sent. Twitch's refusals come back as plain words.
 *
 * Twitch's reference (https://dev.twitch.tv/docs/api/reference/):
 * - Start Commercial, POST channels/commercial (ads#start-commercial): channel:edit:commercial;
 *   body { broadcaster_id, length }. Affiliates and Partners only, only while live. 429 while the
 *   last ad's cooldown runs or another ad or snooze is starting.
 * - Start a raid, POST raids (raids#start-a-raid) and Cancel a raid, DELETE raids
 *   (raids#cancel-a-raid): channel:manage:raids; 10 requests in 10 minutes. A raid can be
 *   cancelled until its 90-second countdown ends; 404 when there is none waiting.
 * - Get Users, GET users?login= (users#get-users): any token.
 *
 * Tokens never reach a message or a log: messages are written here, and logs carry only Twitch's
 * own status and message.
 */
import {
  TWITCH_MANAGE_LIMITS,
  type AdStartParams,
  type AdStartResult,
  type RaidStartParams,
  type RaidStartResult,
  type TwitchFeature,
  type TwitchUserRef,
} from "@showsteward/protocol";
import { TwitchApiError, type HelixClient, type HelixRequest } from "../helix/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { Logger } from "../ports/index.js";

export interface TwitchManageDeps {
  helix: Pick<HelixClient, "request">;
  /** The signed-in channel's Twitch user id, or null. */
  broadcasterId: () => string | null;
  logger: Logger;
}

/** The handlers, named as the app-contract methods are. */
export interface TwitchManageHandlers {
  "ads.start": (params: AdStartParams) => Promise<AdStartResult>;
  "raids.start": (params: RaidStartParams) => Promise<RaidStartResult>;
  "raids.cancel": () => Promise<null>;
}

type Feature = Extract<TwitchFeature, "ads" | "raids">;

const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";
/** Cancel a raid answered 404: the raid already went, or was cancelled on Twitch. The raids module ends its countdown on it. */
export const NO_RAID_WAITING = "There is no raid waiting to be cancelled. A raid can only be cancelled during its countdown, before it starts.";
const RAID_LIMIT = `Twitch allows ${TWITCH_MANAGE_LIMITS.raidRequestsPerWindow} raid requests every ${TWITCH_MANAGE_LIMITS.raidWindowMinutes} minutes. Try again in a few minutes.`;

const PERMISSION: Readonly<Record<Feature, string>> = {
  ads: "ShowSteward does not have Twitch's permission to run ads yet. Connect Twitch again and allow it.",
  raids: "ShowSteward does not have Twitch's permission to start raids yet. Connect Twitch again and allow it.",
};

/** What a refusal means for one request: plain words for Twitch's status and message, or null for the fallback. */
type Refusal = (status: number, detail: string) => string | null;

interface Call {
  feature: Feature | null;
  /** True when the request changes something (Twitch may have acted before failing). */
  write: boolean;
  refused: Refusal;
  /** When nothing more specific fits. */
  fallback: string;
}

type Data<T> = { data?: T[] } | null;

const has = (detail: string, pattern: RegExp): boolean => pattern.test(detail);

export function createTwitchManageHandlers(deps: TwitchManageDeps): TwitchManageHandlers {
  const log = deps.logger.child("twitch-manage");

  function channel(): string {
    const id = deps.broadcasterId();
    if (!id) throw new IpcMethodError("unavailable", NOT_SIGNED_IN);
    return id;
  }

  /** A Helix error as an IpcMethodError with plain words. */
  function problem(err: unknown, call: Call, path: string): Error {
    if (err instanceof IpcMethodError || !(err instanceof TwitchApiError)) return err instanceof Error ? err : new Error(String(err));
    switch (err.code) {
      case "not-signed-in":
        return new IpcMethodError("unavailable", err.message);
      case "missing-permission":
        return new IpcMethodError("unavailable", call.feature ? PERMISSION[call.feature] : err.message);
      case "rate-limited":
        return new IpcMethodError("unavailable", err.message);
      case "twitch-unavailable":
        return new IpcMethodError(
          "unavailable",
          call.write
            ? "Twitch could not be reached, so ShowSteward cannot tell whether that happened. Check on Twitch before trying again."
            : "Twitch could not be reached. Try again in a moment.",
        );
      case "request-failed":
        break;
    }
    const detail = err.detail ?? "";
    log.info("Twitch refused a channel change", { path, status: err.status, detail });
    return new IpcMethodError("bad_request", (err.status !== null ? call.refused(err.status, detail) : null) ?? call.fallback);
  }

  async function send<T>(request: HelixRequest & { feature?: Feature }, call: Omit<Call, "feature" | "write">): Promise<T> {
    const full: Call = { ...call, feature: request.feature ?? null, write: (request.method ?? "GET") !== "GET" };
    try {
      return (await deps.helix.request<T>("broadcaster", request)).body;
    } catch (err) {
      throw problem(err, full, request.path);
    }
  }

  /** A channel name (with or without "@") looked up on Twitch. */
  async function lookUp(name: string): Promise<TwitchUserRef> {
    const login = name.trim().replace(/^@/, "").toLowerCase();
    const body = await send<Data<{ id?: unknown; login?: unknown; display_name?: unknown }>>(
      { path: "users", query: { login } },
      { refused: () => null, fallback: `ShowSteward could not look up ${login} on Twitch. Try again in a moment.` },
    );
    const user = body?.data?.[0];
    if (!user || typeof user.id !== "string" || user.id === "") throw new IpcMethodError("bad_request", `There is no Twitch channel called ${login}.`);
    const found = typeof user.login === "string" && user.login ? user.login : login;
    return { id: user.id, login: found, name: typeof user.display_name === "string" && user.display_name ? user.display_name : found };
  }

  return {
    async "ads.start"({ seconds }) {
      const broadcaster = channel();
      const body = await send<Data<{ length?: unknown; message?: unknown; retry_after?: unknown }>>(
        { method: "POST", path: "channels/commercial", body: { broadcaster_id: broadcaster, length: seconds }, feature: "ads" },
        {
          refused: (status, detail) => {
            if (status === 400 && has(detail, /live|stream/i)) return "Twitch only runs ads while you are live.";
            if (status === 429)
              return has(detail, /progress|snooze/i)
                ? "Another ad or snooze is already starting on your channel. Try again in a moment."
                : "The last ad's cooldown has not finished, so Twitch did not start another. Try again in a few minutes.";
            return null;
          },
          fallback: "Twitch would not run an ad. Ads need Twitch Affiliate or Partner, and you need to be live.",
        },
      );
      const ad = body?.data?.[0];
      const whole = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
      return {
        lengthSeconds: whole(ad?.length),
        retryAfterSeconds: whole(ad?.retry_after),
        message: typeof ad?.message === "string" ? ad.message.slice(0, 500) : "",
      };
    },

    async "raids.start"({ channel: name }) {
      const broadcaster = channel();
      const to = await lookUp(name);
      if (to.id === broadcaster) throw new IpcMethodError("bad_request", "You cannot raid your own channel.");
      const body = await send<Data<{ created_at?: unknown }>>(
        { method: "POST", path: "raids", query: { from_broadcaster_id: broadcaster, to_broadcaster_id: to.id }, feature: "raids" },
        {
          refused: (status, detail) => {
            if (status === 400) {
              if (has(detail, /block/i)) return `${to.name} has blocked your channel, so you cannot raid them.`;
              if (has(detail, /too (large|big|many)|size|viewers/i)) return `${to.name} does not accept raids as big as yours.`;
              return `${to.name} does not accept raids from your channel.`;
            }
            if (status === 404) return `There is no Twitch channel called ${to.login}.`;
            if (status === 409) return "You are already raiding another channel. Cancel that raid first.";
            if (status === 429) return RAID_LIMIT;
            return null;
          },
          fallback: `Twitch would not start a raid on ${to.name}.`,
        },
      );
      const at = typeof body?.data?.[0]?.created_at === "string" ? Date.parse(body.data[0].created_at) : Number.NaN;
      return { to, createdAt: Number.isFinite(at) && at >= 0 ? at : Date.now() };
    },

    async "raids.cancel"() {
      const broadcaster = channel();
      await send(
        { method: "DELETE", path: "raids", query: { broadcaster_id: broadcaster }, feature: "raids" },
        {
          refused: (status) => {
            if (status === 404) return NO_RAID_WAITING;
            if (status === 429) return RAID_LIMIT;
            return null;
          },
          fallback: "Twitch would not cancel the raid.",
        },
      );
      return null;
    },
  };
}
