/**
 * Which Twitch channel a sign-in belongs to, from Twitch itself: so that only a channel's own streamer
 * can put up, or take down, the list of sounds under its name (sounds.ts). The token is sent to Twitch
 * and forgotten; it is never kept or logged.
 */
import type { Env } from "./env.js";
import { loopbackOrigin, readText } from "./http.js";

const TWITCH_ID = "https://id.twitch.tv";
const PATIENCE_MS = 10_000;
/** Twitch's answer is about 200 bytes. */
const MOST_ANSWERED = 8 * 1024;
const TOKEN = /^[A-Za-z0-9_.-]{1,512}$/;

export type TwitchCheck =
  /** The channel the sign-in is for, made by ShowSteward, and its user id (the mod view needs it). */
  | { login: string; userId: string }
  /** Twitch does not know it, it has ended, or it was made by another app or by the mod view's page. */
  | "refused"
  | "unreachable"
  /** No client ID set, or the tests' stand-in is anywhere but this computer. */
  | "not-set-up";

/** `Authorization: Twitch <access token>`, or null. */
export function readTwitchToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  if (!/^twitch /i.test(header)) return null;
  const token = header.slice(7).trim();
  return TOKEN.test(token) ? token : null;
}

/** id.twitch.tv, or the tests' stand-in on this computer; null when the stand-in's address is anywhere else. */
export const twitchIdOrigin = (env: Env): string | null => (env.TWITCH_TEST_URL ? loopbackOrigin(env.TWITCH_TEST_URL) : TWITCH_ID);

/**
 * Asks Twitch whose the token is (GET /oauth2/validate). Only a token ShowSteward itself asked for counts. The mod
 * view's page signs mods in under the same client, so its tokens are told apart by `openid` (MODVIEW_TWITCH_SCOPES),
 * which the app never asks for: a token that got out of a mod's browser can't claim that person's own channel.
 */
export async function twitchLogin(token: string, env: Env): Promise<TwitchCheck> {
  if (!env.TWITCH_CLIENT_ID) return "not-set-up";
  const base = twitchIdOrigin(env);
  if (!base) return "not-set-up";
  let answer: Response;
  try {
    answer = await fetch(`${base}/oauth2/validate`, {
      headers: { authorization: `OAuth ${token}` },
      redirect: "manual",
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
  } catch {
    return "unreachable";
  }
  if (!answer.ok) {
    await answer.body?.cancel().catch(() => undefined);
    return answer.status === 401 ? "refused" : "unreachable";
  }
  let said: unknown;
  try {
    said = JSON.parse((await readText(answer, MOST_ANSWERED)) ?? "");
  } catch {
    return "unreachable";
  }
  const { login, client_id: clientId, user_id: userId, scopes } = (typeof said === "object" && said !== null ? said : {}) as Record<string, unknown>;
  if (typeof login !== "string" || typeof clientId !== "string" || typeof userId !== "string") return "unreachable";
  if (clientId !== env.TWITCH_CLIENT_ID || (Array.isArray(scopes) && scopes.includes("openid"))) return "refused";
  return { login: login.toLowerCase(), userId };
}
