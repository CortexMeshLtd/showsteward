/**
 * Sending something that must be seen (an alert, a sound, a replay) to the overlay page.
 *
 * The server's publishEvent answers with how many pages got the event, and none is not a failure
 * of its own: OBS may be closed, or the page may be loading again for a moment. So a send that
 * reached no page is tried again for a short while, then given up as not shown. After one has been
 * given up, the next ones are tried once each for a while, so a queue of alerts with OBS closed
 * does not wait again and again.
 */

/** How long a page is waited for. OBS loads the overlay again in a second or two. */
export const PAGE_WAIT_MS = 10_000;
const TRY_EVERY_MS = 250;
/** After giving up, nothing waits again for this long. */
export const NO_PAGE_MEMORY_MS = 60_000;

/** Why something did not show: the queue, the run and Activity all say it. */
export const NOT_SHOWN_REASON =
  "It did not show on stream: no overlay page was open in OBS. Check that OBS is open and the scene on air holds its layout's source, then replay it from Activity.";

/** True when a publish answer says it reached no page. Anything else counts as sent (tests publish to nothing). */
function reachedNobody(sent: unknown): boolean {
  return typeof sent === "object" && sent !== null && (sent as { value?: unknown }).value === 0;
}

export interface Delivery {
  /**
   * Sends until a page gets it. `send` publishes and throws when the server refused it. False when
   * no page came, or `stop` fired while waiting for one.
   */
  (send: () => unknown, wait: (ms: number, stop: AbortSignal) => Promise<boolean>, stop: AbortSignal): Promise<boolean>;
}

export function createDelivery(now: () => number): Delivery {
  let gaveUpAt: number | null = null;
  return async (send, wait, stop) => {
    if (!reachedNobody(send())) {
      gaveUpAt = null;
      return true;
    }
    const since = gaveUpAt === null ? null : now() - gaveUpAt;
    // Less than none has passed when the computer's clock was put back: nothing to go by, so it waits again.
    if (since !== null && since >= 0 && since < NO_PAGE_MEMORY_MS) return false;
    for (let waited = 0; waited < PAGE_WAIT_MS; waited += TRY_EVERY_MS) {
      if (stop.aborted || !(await wait(TRY_EVERY_MS, stop))) return false;
      if (!reachedNobody(send())) return true;
    }
    gaveUpAt = now();
    return false;
  };
}
