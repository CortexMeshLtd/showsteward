/**
 * The bridge's presence line (S-26 "Connected now"): while the assistant app runs the bridge, it
 * holds GET /presence open on the Core's loopback endpoint with the assistant's key. MCP over HTTP
 * keeps no connection of its own, so this is how ShowSteward knows the app is there.
 *
 * The Core writes a line every 20 seconds. A line silent for three times that is given up and
 * opened again (lesson 10: a connection that only waits must also notice when it has gone quiet),
 * as is one that closes; while ShowSteward is not running it tries every few seconds.
 */
export interface PresenceDeps {
  key: string;
  /** The MCP endpoint's URL now, or null when ShowSteward is not running or assistants are off. */
  endpoint: () => Promise<string | null>;
  fetch: typeof fetch;
  log: (line: string) => void;
  /** Tests pass shorter times. */
  silentMs?: number;
  retryMs?: number;
}

export interface Presence {
  stop(): void;
}

const SILENT_MS = 60_000;
const RETRY_MS = 5_000;

/** The presence line's URL beside the MCP endpoint's. */
export function presenceUrl(mcpUrl: string): string {
  const url = new URL(mcpUrl);
  url.pathname = "/presence";
  return url.toString();
}

export function holdPresence(deps: PresenceDeps): Presence {
  let stopped = false;
  let current: AbortController | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  const silentMs = deps.silentMs ?? SILENT_MS;

  const later = (): void => {
    if (stopped) return;
    retry = setTimeout(() => void open(), deps.retryMs ?? RETRY_MS);
    retry.unref?.();
  };

  async function open(): Promise<void> {
    retry = null;
    if (stopped || !deps.key) return;
    const url = await deps.endpoint().catch(() => null);
    if (!url || stopped) return later();
    const abort = new AbortController();
    current = abort;
    let quiet: ReturnType<typeof setTimeout> | null = null;
    const heard = (): void => {
      if (quiet) clearTimeout(quiet);
      quiet = setTimeout(() => abort.abort(), silentMs);
      quiet.unref?.();
    };
    try {
      heard();
      const response = await deps.fetch(presenceUrl(url), { headers: { Authorization: `Bearer ${deps.key}` }, signal: abort.signal });
      if (!response.ok || !response.body) {
        if (response.status === 401) {
          // Removed from ShowSteward: asking again would never work.
          deps.log("ShowSteward does not know this key, so it can't show this assistant as connected.");
          stopped = true;
        }
        return;
      }
      const reader = response.body.getReader();
      for (;;) {
        const { done } = await reader.read();
        if (done) break;
        heard();
      }
    } catch {
      // Closed, given up as silent, or ShowSteward went away: open it again below.
    } finally {
      if (quiet) clearTimeout(quiet);
      if (current === abort) current = null;
      later();
    }
  }

  void open();
  return {
    stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      current?.abort();
    },
  };
}
