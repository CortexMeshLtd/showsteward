/** The sender's spacing, merging and retries, with a pretend bridge that answers at once and pretend time. */
import { describe, expect, it } from "vitest";
import { steadyNow } from "../ports/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import type { BridgeAnswer, BridgeError } from "./bridge-link.js";
import { createSender, SEND_GAP_MS } from "./sender.js";

function setup(answers: number[] = []) {
  const time = createFakeTime();
  const now = steadyNow(time.clock);
  const sent: { at: number; path: string; body: Record<string, unknown> }[] = [];
  const start = now();
  const sender = createSender({
    put: (path, body): Promise<BridgeAnswer> => {
      sent.push({ at: now() - start, path, body });
      return Promise.resolve({ status: answers.shift() ?? 200, json: { errors: [{ description: "sorry" }], data: [] } });
    },
    schedule: time.schedule,
    now,
  });
  return { time, sender, sent };
}

describe("the Hue sender", () => {
  it("sends a room at most once a second and lights ten a second, each kind on its own", async () => {
    const { time, sender, sent } = setup();
    const all = [
      sender.send("grouped_light/a", { on: { on: true } }),
      sender.send("scene/s", { recall: { action: "active" } }),
      sender.send("light/1", { on: { on: true } }),
      sender.send("light/2", { on: { on: true } }),
      sender.send("light/3", { on: { on: true } }),
    ];
    await time.advance(2_000);
    await Promise.all(all);
    expect(sent.map((s) => [s.path, s.at])).toEqual([
      ["grouped_light/a", 0],
      ["light/1", 0],
      ["light/2", SEND_GAP_MS.light],
      ["light/3", 2 * SEND_GAP_MS.light],
      ["scene/s", SEND_GAP_MS.group],
    ]);
  });

  it("merges commands for a target that is still waiting, the newer values winning", async () => {
    const { time, sender, sent } = setup();
    const first = sender.send("grouped_light/a", { on: { on: true } });
    const waiting = [
      sender.send("grouped_light/a", { on: { on: true }, color: { xy: { x: 0.1, y: 0.1 } }, dimming: { brightness: 20 } }),
      sender.send("grouped_light/a", { color_temperature: { mirek: 300 }, dimming: { brightness: 90 } }),
      sender.send("grouped_light/a", { dynamics: { duration: 400 } }),
    ];
    await time.advance(1_000);
    await Promise.all([first, ...waiting]);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({
      at: 1_000,
      path: "grouped_light/a",
      body: { on: { on: true }, color_temperature: { mirek: 300 }, dimming: { brightness: 90 }, dynamics: { duration: 400 } },
    });
  });

  it("gives a busy bridge a second and one more try, and says when some of it was done", async () => {
    const { time, sender, sent } = setup([429, 207, 503, 503, 404, 403]);
    const retried = sender.send("light/1", { on: { on: true } });
    await time.advance(1_000);
    expect(await retried).toEqual({ partly: true });
    expect(sent.map((s) => s.at)).toEqual([0, 1_000]);

    const busy = sender.send("light/1", { on: { on: false } });
    const busyResult = busy.catch((e: unknown) => e);
    await time.advance(2_000);
    expect(await busyResult).toMatchObject({ kind: "busy" });

    const refused = sender.send("light/1", { on: { on: false } }).catch((e: unknown) => e);
    await time.advance(200);
    const said = (await refused) as BridgeError;
    expect(said.kind).toBe("refused");
    expect(said.message).toBe("The bridge refused it: sorry.");

    const key = sender.send("light/1", { on: { on: false } }).catch((e: unknown) => e);
    await time.advance(200);
    expect(await key).toMatchObject({ kind: "key" });
  });

  it("drops what waits when cleared, telling each sender why", async () => {
    const { time, sender, sent } = setup();
    void sender.send("grouped_light/a", { on: { on: true } });
    const waiting = sender.send("grouped_light/b", { on: { on: true } }).catch((e: Error) => e.message);
    sender.clear("Disconnected.");
    expect(await waiting).toBe("Disconnected.");
    await time.advance(2_000);
    expect(sent.map((s) => s.path)).toEqual(["grouped_light/a"]);
  });
});
