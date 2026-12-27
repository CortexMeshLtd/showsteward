/**
 * Presets a provider asked to have taken out (decision record 50), without waiting for an update: one
 * small file beside the update feed, `web-player.json`, read from the same address the app already asks
 * for updates, and from nowhere else. It can only take a preset away and say why.
 *
 *   { "withdrawn": [{ "id": "epidemic-sound", "why": "Epidemic Sound asked us to take this out." }] }
 *
 * No file there (the usual case) means nothing is withdrawn. No answer changes nothing: what was last
 * heard stays.
 */
import { webPlayerWithdrawnSchema } from "@showsteward/protocol";

export type Withdrawn = { id: string; why: string }[];

const MAX_BYTES = 20_000;

/** The list's address, from the update feed's configuration (app-update.yml); null when it has no plain https address. */
export function withdrawnListUrl(feedConfig: string): string | null {
  const url = /^url:\s*['"]?(https:\/\/[^\s'"]+)['"]?\s*$/m.exec(feedConfig)?.[1];
  return url && URL.canParse(url) ? new URL("web-player.json", url.endsWith("/") ? url : `${url}/`).href : null;
}

export function parseWithdrawn(text: string): Withdrawn | null {
  if (text.length > MAX_BYTES) return null;
  try {
    const parsed = webPlayerWithdrawnSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.withdrawn : null;
  } catch {
    return null;
  }
}

/** null: not known now. */
export async function fetchWithdrawn(url: string, get: typeof fetch): Promise<Withdrawn | null> {
  try {
    const answer = await get(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (answer.status === 404) return [];
    return answer.ok ? parseWithdrawn(await answer.text()) : null;
  } catch {
    return null;
  }
}
