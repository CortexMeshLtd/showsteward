/** The Listen player's host: open while the Core wants it, opened again after a crash, and keeping the process running meanwhile. */
import type { MusicListenPlayer } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { startListenHost } from "./host.js";

function setup() {
  let say: (wanted: MusicListenPlayer) => void = () => undefined;
  const opened: { page: string; open: boolean; crash: () => void }[] = [];
  const holding: boolean[] = [];
  let timers: (() => void)[] = [];
  const host = startListenHost({
    core: {
      subscribe(_topic, listener) {
        say = listener;
        return () => undefined;
      },
    },
    open(page, onGone) {
      const entry = { page, open: true, crash: () => onGone("crashed") };
      opened.push(entry);
      return { close: () => void (entry.open = false) };
    },
    onHolding: (is) => void holding.push(is),
    setTimer(fn) {
      timers.push(fn);
      return () => void (timers = timers.filter((t) => t !== fn));
    },
  });
  const ring = (): void => timers.splice(0).forEach((fn) => fn());
  return { host, opened, holding, ring, say: (page: string | null) => say({ page }) };
}

describe("the Listen player's host", () => {
  it("has one page open while it is wanted, changes it with the address, and says when the process is needed", async () => {
    const { host, opened, holding, say } = setup();
    say(null);
    await host.ready();
    expect([host.holding(), opened.length, holding]).toEqual([false, 0, []]);
    say("http://127.0.0.1:1/music/?listen=a");
    say("http://127.0.0.1:1/music/?listen=a");
    expect([host.holding(), opened.length]).toEqual([true, 1]);
    say("http://127.0.0.1:2/music/?listen=b"); // the Core started again
    expect(opened.map((o) => o.open)).toEqual([false, true]);
    say(null);
    expect([host.holding(), opened.some((o) => o.open), holding]).toEqual([false, false, [true, false]]);
  });

  it("opens a page that crashed again, a few times, and not once it is no longer wanted", () => {
    const { opened, ring, say } = setup();
    say("http://127.0.0.1:1/music/?listen=a");
    for (let i = 0; i < 10; i++) {
      opened.at(-1)!.crash();
      ring();
    }
    expect(opened).toHaveLength(6);
    say(null);
    say("http://127.0.0.1:1/music/?listen=a");
    opened.at(-1)!.crash();
    say(null);
    ring();
    expect(opened).toHaveLength(7);
  });
});
