/**
 * Restoring a whole backup, where there is no page: chosen and restored through the Core as the page does it. ShowSteward then closes
 * and starts again by itself, which the app's window program sees to, and here a sentence that looks at what came of it.
 */
import { readdir } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { expect } from "vitest";
import { allOfMine } from "./my-set-up.js";
import { backupsOf } from "./backups-world.js";
import type { Core } from "../../../packages/core/src/app/core.js";
import type { Client, World } from "./world.js";

export class Restoring {
  /** It has asked to be started again. */
  private closes = false;
  /** One that waits for something, and hasn't answered yet. */
  private goingOn: Promise<unknown> | null = null;
  /** The ShowSteward that has one waiting for my stream to end. Closed, it forgets that. */
  private waits: Core | null = null;
  /** All I had before the first. */
  private before: Record<string, unknown> | null = null;
  /** What I have now is what I had before it, unless something was begun already. */
  async begins(): Promise<void> {
    this.before ??= await allOfMine(this.world);
  }
  get asItBegan(): Record<string, unknown> {
    if (!this.before) throw new Error("Nothing was done that could have changed anything");
    return this.before;
  }
  /** Parts that the story itself is about, and says all of. */
  readonly apart = new Set<string>();
  /** The copies of what was here that each has left, in turn. */
  readonly copies: string[] = [];
  /** What the backup I chose last goes by in ShowSteward. */
  private chosen: string | null = null;

  constructor(private readonly world: World) {
    world.onQuit = () => void (this.closes = true);
  }

  /** I choose this file. The answer: what is wrong with it. */
  async choose(name: string): Promise<{ client: Client; token: string; problem: string | null }> {
    const { world } = this;
    // Whatever I do comes some time after what I did last, and ShowSteward names its copies by the minute.
    const client = await world.client();
    const { token, problem } = await world.time.during(client.request("backups.inspectPath", { path: backupsOf(world).placeOf(name) }));
    this.chosen = token;
    return { client, token, problem };
  }
  async isSeen(): Promise<boolean> {
    if (!this.chosen) throw new Error("I have chosen no backup");
    return (await this.world.client()).request("backups.preview", { token: this.chosen }).then(
      ({ comesBack }) => comesBack.length > 0,
      () => false,
    );
  }
  async opens(name: string, password: string): Promise<void> {
    const { client, token, problem } = await this.choose(name);
    expect(problem).toBeNull();
    await this.world.does(async () => {
      const { ok, message } = await client.request("backups.unlock", { token, password });
      return ok ? {} : { message };
    });
  }

  async restore(name: string): Promise<void> {
    await this.asks(async (fromSetup) => {
      const { client, token, problem } = await this.choose(name);
      return problem ? { reason: problem } : client.request("backups.restore", { token, fromSetup });
    });
  }
  async undo(): Promise<void> {
    await this.asks(async () => (await this.world.client()).request("backups.undoRestore", {}));
  }
  private async asks(what: (fromSetup: boolean) => Promise<unknown>): Promise<void> {
    const { world } = this;
    await this.isOver();
    await this.begins();
    const { under } = await world.disk();
    if ([...under.away.values()].includes("silent")) {
      this.goingOn = what(world.isNew);
      return world.time.settle();
    }
    // Two in one minute would have the same name but for a number.
    await world.time.advance(60_000);
    under.asked.length = 0;
    const place = path.join(await world.dir(), "data", "backups", "whole");
    const had = await readdir(place).catch(() => [] as string[]);
    await world.does(async () => {
      const answer = (await what(world.isNew)) as { state?: string };
      this.waits = answer.state === "waiting" ? (await world.core()).core : null;
      return answer;
    });
    this.copies.push(...(await readdir(place).catch(() => [])).filter((name) => !had.includes(name)));
    if (world.next.startsWith("my PC goes off")) return this.goesOff();
    await this.isOver();
  }
  /** Whatever it still had to do is done: it has closed, and started again. */
  async isOver(): Promise<void> {
    const { world } = this;
    if (this.goingOn) await world.time.during(this.goingOn);
    this.goingOn = null;
    if (!world.isRunning) return;
    await world.time.settle();
    // It begins as the stream ends, and nobody but it can say when it is through.
    if (this.waits === (await world.core()).core && !(await world.isLive())) await world.time.until("The restore that waited is made", () => this.closes, 50);
    if (!this.closes) return;
    this.closes = false;
    this.waits = null;
    await world.closeShowSteward();
    await world.startShowSteward();
    await world.time.settle();
  }
  /** The PC goes off between two of the files that are put in place, and is off until it is started again. */
  private async goesOff(): Promise<void> {
    const { world } = this;
    if (!this.closes) throw new Error(`Nothing was to be put in place: ${world.answered.join(" · ")}`);
    this.closes = false;
    const { under } = await world.disk();
    await world.closeShowSteward();
    under.offAt = /[\\/]was[\\/]settings[\\/]rules\.json$/;
    world.after(() => ((under.offAt = null), (under.isOff = false)));
    await world.goesOffAsItStarts();
    expect(under.isOff).toBe(true);
    under.offAt = null;
    under.isOff = false;
  }

  /** Each part that isn't as it was before the first, with what it was and what it is. */
  async isAsItWas(): Promise<void> {
    const before = this.asItBegan;
    await this.isOver();
    const now = await allOfMine(this.world);
    // A stream that ends leaves its recap, whatever else there is.
    if (this.world.story.includes("my stream ends")) delete now.recaps;
    if (!("recaps" in now)) delete before.recaps;
    // Only what isn't, or a failure would name all there is.
    const others = [...new Set([...Object.keys(now), ...Object.keys(before)])].filter(
      (part) => !this.apart.has(part) && !isDeepStrictEqual(now[part], before[part]),
    );
    const of = (all: Record<string, unknown>) => Object.fromEntries(others.map((part) => [part, all[part]]));
    expect(of(now)).toEqual(of(before));
  }
}

const all = new WeakMap<World, Restoring>();
/** Of this story. */
export function restoringOf(world: World): Restoring {
  const has = all.get(world) ?? new Restoring(world);
  all.set(world, has);
  return has;
}
