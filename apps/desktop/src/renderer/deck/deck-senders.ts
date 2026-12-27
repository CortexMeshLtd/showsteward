/**
 * How the deck sends what can change faster than the PC answers (deck-senders.unit.test.ts runs them
 * alone): a slider's level and a held key. Each has one request at a time, so answers can't overtake
 * each other and a slow PC never ends on an older level or a hold nobody is holding.
 */

/** Sends the newest value; the ones that came while a request was out are skipped. */
export function createLatest<T>(send: (value: T) => Promise<unknown>): (value: T) => void {
  let next: { value: T } | null = null;
  let sending = false;
  return (value) => {
    next = { value };
    if (sending) return;
    sending = true;
    void (async () => {
      while (next) {
        const { value: now } = next;
        next = null;
        await send(now).catch(() => undefined);
      }
      sending = false;
    })();
  };
}

const LET_GO_TRIES = 5;
const LET_GO_AGAIN_MS = 1000;

/**
 * A held key: `true` when pressed, `false` when let go. The release waits for the press's answer and is
 * tried again if it fails; a press is sent once. `send` says whether the PC did it.
 */
export function createHold(
  send: (down: boolean) => Promise<boolean>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): (down: boolean) => void {
  let wanted = false;
  let sent = false;
  let sending = false;
  return (down) => {
    wanted = down;
    if (sending) return;
    sending = true;
    void (async () => {
      let tries = 0;
      while (wanted !== sent) {
        const now = wanted;
        const ok = await send(now).catch(() => false);
        // A press that seemed to fail may still have arrived, so it is let go all the same.
        if (now || ok || ++tries >= LET_GO_TRIES) sent = now;
        else await wait(LET_GO_AGAIN_MS);
      }
      sending = false;
    })();
  };
}
