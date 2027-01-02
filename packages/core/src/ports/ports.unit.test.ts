/** scheduleAt: what is due by the clock runs once the clock says so, however early its timer ends. */
import { pbkdf2 } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { EventEmitter } from "node:events";
import { open } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createFakeTime, endingEarly } from "../twitch-fake/index.js";
import { scheduleAt } from "./index.js";
import { networkAtRest } from "./testing.js";

describe("scheduleAt", () => {
  it("runs once, never before its time, when each timer ends early", async () => {
    const time = createFakeTime();
    const now = () => time.clock.now().getTime();
    const at = now() + 1_000;
    const ran: number[] = [];
    scheduleAt(endingEarly(time.schedule), now, at, () => ran.push(now()));
    await time.advance(999);
    expect(ran).toEqual([]);
    await time.advance(5_000);
    expect(ran).toEqual([at]);
  });

  it("waits longer than one timer can, and runs at once for a time already past", async () => {
    const time = createFakeTime();
    const now = () => time.clock.now().getTime();
    const day = 24 * 60 * 60_000;
    const asked: number[] = [];
    const ran: string[] = [];
    const schedule: typeof time.schedule = (run, ms) => {
      asked.push(ms);
      return time.schedule(run, ms);
    };
    scheduleAt(schedule, now, now() + 40 * day, () => ran.push("far"));
    scheduleAt(schedule, now, now() - 5, () => ran.push("past"));
    await time.advance(39 * day);
    expect(ran).toEqual(["past"]);
    await time.advance(2 * day);
    expect(ran).toEqual(["past", "far"]);
    expect(Math.max(...asked)).toBeLessThan(2 ** 31);
  });

  it("is cancelled before its first wait ends, and while it waits for the rest", async () => {
    const time = createFakeTime();
    const now = () => time.clock.now().getTime();
    const ran: string[] = [];
    const early = endingEarly(time.schedule);
    scheduleAt(early, now, now() + 1_000, () => ran.push("first"))();
    const second = scheduleAt(early, now, now() + 1_000, () => ran.push("second"));
    await time.advance(999);
    second();
    await time.advance(5_000);
    expect(ran).toEqual([]);
  });
});

describe("networkAtRest", () => {
  class Pipe {}
  class TCP {}
  /** One end of a connection, as Node tells of it. */
  const end = (connecting: boolean, handle: object = new Pipe()) =>
    Object.assign(new EventEmitter(), {
      _handle: handle,
      connecting,
      destroyed: false,
      bytesRead: 0,
      bytesWritten: 0,
      readableFlowing: true,
      readableLength: 0,
    });
  const tell = (which: "client" | "server", socket: object): void => channel(`net.${which}.socket`).publish({ socket });
  const connected = (socket: ReturnType<typeof end>): void => {
    socket.connecting = false;
    socket.emit("connect");
  };
  const over = (...sockets: ReturnType<typeof end>[]): void => sockets.forEach((socket) => (socket.destroyed = true));

  it.each(["the one that asked", "the one taken"])("knows both ends of a named pipe when %s is told of first, as on a Mac it may be either", async (first) => {
    const web = end(true, new TCP());
    tell("client", web);
    // Two, one after the other: a wrong pair would leave the second waiting for the first.
    for (let i = 0; i < 2; i++) {
      const asked = end(true);
      const taken = end(false);
      tell("client", asked);
      if (first === "the one that asked") connected(asked);
      tell("server", taken);
      if (first === "the one taken") connected(asked);
      asked.bytesWritten = 5;
      let rested = false;
      if (i === 0) over(web);
      const rest = networkAtRest().then(() => (rested = true));
      for (let turn = 0; turn < 40; turn++) await new Promise((resolve) => setImmediate(resolve));
      expect(rested).toBe(false);
      taken.bytesRead = 5;
      await rest;
      over(asked, taken);
      await networkAtRest();
    }
  });

  it("waits for a file to be closed, on a disk that is busy", async () => {
    const file = await open(fileURLToPath(import.meta.url));
    // As many as Node has threads for the disk: the closing waits for one of them.
    const busy = Array.from(
      { length: Number(process.env.UV_THREADPOOL_SIZE ?? 4) },
      () => new Promise((done) => pbkdf2("a", "b", 200_000, 64, "sha512", done)),
    );
    let closed = false;
    void file.close().then(() => (closed = true));
    await networkAtRest();
    expect(closed).toBe(true);
    await Promise.all(busy);
  });
});
