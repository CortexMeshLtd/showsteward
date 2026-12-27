/**
 * Fetches a channel's picture from Twitch's picture server (static-cdn.jtvnw.net) as a data: URL,
 * so a window can show it under its CSP, which loads nothing from the internet. Only that server,
 * only pictures, at most MAX_PICTURE_BYTES, within PICTURE_TIMEOUT_MS. Nothing is written to disk.
 */
import { MAX_PICTURE_URL_LENGTH } from "@showsteward/protocol";
import { TWITCH_PICTURE } from "./shared-chat.js";

export const PICTURE_TIMEOUT_MS = 10_000;
/** Base64 grows a file by a third: this keeps the data: URL within the protocol's limit. */
export const MAX_PICTURE_BYTES = Math.floor(((MAX_PICTURE_URL_LENGTH - 64) * 3) / 4);
const TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

type Fetch = (
  url: string,
  init: { redirect: "error"; signal: AbortSignal },
) => Promise<{
  ok: boolean;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

/**
 * A picture fetcher for the shared chat and raids modules. `fetchImpl` is the global fetch outside tests.
 * `allowed`: the addresses it fetches, Twitch's picture server unless a module that needs another of
 * Twitch's servers says so (chat pictures: ../chat-pictures/chat-pictures.ts CHAT_PICTURE_URL).
 */
export function createPictureFetcher(fetchImpl: Fetch = fetch, allowed: RegExp = TWITCH_PICTURE): (url: string) => Promise<string | null> {
  return async (url) => {
    if (!allowed.test(url)) return null;
    const response = await fetchImpl(url, { redirect: "error", signal: AbortSignal.timeout(PICTURE_TIMEOUT_MS) });
    if (!response.ok) return null;
    const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!TYPES.has(type)) return null;
    const length = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(length) && length > MAX_PICTURE_BYTES) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_PICTURE_BYTES) return null;
    return `data:${type};base64,${bytes.toString("base64")}`;
  };
}
