/** Which alerts a look shows nothing for: looked at once before a viewer sees any, kept through a restart, and found on stream too. */
import type { AnyAlertKey, LookOverReport } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type SettingsFileSystem } from "../settings/index.js";
import { alertsToTry } from "./look-over.js";
import { createNotShown, LOOK_OVER_MS, looksNotShownArea, stillHides, type LookingAt, type LookToSee } from "./not-shown.js";
import type { AlertSize } from "./widget-looks.js";

const hash = (letter: string) => letter.repeat(64);
const look = (letter: string): LookToSee => ({ id: `look-${letter}`, hash: hash(letter), type: "alert" });

async function pc(fs: SettingsFileSystem = createMemoryFileSystem()) {
  const settings = createSettings({ root: "/s", clock: { now: () => new Date(1_000_000) }, logger: silentLogger, areas: [looksNotShownArea], fs });
  await settings.open();
  const waits = new Set<{ run: () => void; ms: number }>();
  const now = { looks: [look("a")], sizes: ["cheer 1"], changes: 0 };
  const shown = createNotShown({
    settings,
    looks: () => now.looks,
    isKept: (h) => now.looks.some((l) => l.hash === h),
    sizes: () => now.sizes,
    schedule(run, ms) {
      const mine = { run, ms };
      waits.add(mine);
      return () => void waits.delete(mine);
    },
    changed: () => void now.changes++,
    logger: silentLogger,
  });
  const report = (at: LookingAt, more: Partial<LookOverReport> = {}): LookOverReport => ({
    ...{ hash: at.hash, turn: at.turn, done: true, whole: true, hides: [] },
    ...more,
  });
  return {
    fs,
    now,
    shown,
    report,
    waits,
    /** What is to be looked at, once it has been, with these found. */
    looked: async (hides: string[] = [], more: Partial<LookOverReport> = {}) => {
      const at = shown.next()!;
      shown.heard([report(at, { done: false })]);
      shown.heard([report(at, { hides, ...more })]);
      await settings.flush();
      return at.hash;
    },
    /** The time it is given is up. */
    tooLong: () => [...waits].forEach((w) => (waits.delete(w), w.run())),
  };
}

describe("which alerts a look shows nothing for", () => {
  it("looks at each version once, the first of them first, and still knows after a restart", async () => {
    const p = await pc();
    p.now.looks = [look("a"), look("b")];
    expect(await p.looked(["raid *"])).toBe(hash("a"));
    expect(await p.looked()).toBe(hash("b"));
    expect([p.shown.next(), p.shown.of(hash("a")), p.shown.of(hash("b"))]).toEqual([null, ["raid *"], []]);
    const again = await pc(p.fs);
    again.now.looks = p.now.looks;
    expect([again.shown.next(), again.shown.of(hash("a"))]).toEqual([null, ["raid *"]]);
    // Changed, it is another: this one has never been looked at.
    again.now.looks = [look("c")];
    expect(again.shown.next()).toMatchObject({ hash: hash("c") });
  });

  it("looks again when an alert has got a size it wasn't looked at in", async () => {
    const p = await pc();
    await p.looked();
    expect(p.shown.next()).toBeNull();
    p.now.sizes = ["cheer 1", "cheer 2"];
    expect(await p.looked(["cheer variation-2"])).toBe(hash("a"));
    expect([p.shown.next(), p.shown.of(hash("a"))]).toEqual([null, ["cheer variation-2"]]);
  });

  it("goes by what is said of this look and this turn alone, and begins again with the version it is changed to meanwhile", async () => {
    const p = await pc();
    const at = p.shown.next()!;
    p.shown.heard([p.report(at, { turn: at.turn - 1, hides: ["raid *"] }), p.report(at, { hash: hash("z"), hides: ["raid *"] })]);
    expect([p.shown.next(), p.shown.of(hash("a"))]).toEqual([at, []]);
    p.now.looks = [look("b")];
    const next = p.shown.next()!;
    expect(next).toMatchObject({ hash: hash("b"), turn: at.turn + 1 });
    p.shown.heard([p.report(at, { hides: ["raid *"] })]);
    expect(p.shown.of(hash("a"))).toEqual([]);
  });

  it("passes over one that couldn't be drawn, or takes a minute, until the next start, and keeps nothing of it", async () => {
    const p = await pc();
    p.now.looks = [look("a"), look("b"), look("c")];
    await p.looked([], { whole: false });
    const slow = p.shown.next()!;
    expect(slow.hash).toBe(hash("b"));
    // Its page may take its time to come: the minute is from its first word.
    expect(p.waits.size).toBe(0);
    p.shown.heard([p.report(slow, { done: false })]);
    expect([...p.waits].map((w) => w.ms)).toEqual([LOOK_OVER_MS]);
    p.tooLong();
    expect(p.shown.next()).toMatchObject({ hash: hash("c") });
    const again = await pc(p.fs);
    again.now.looks = p.now.looks;
    expect(again.shown.next()).toMatchObject({ hash: hash("a") });
  });

  it("keeps what an alert on stream found, also where looking at it finds nothing, until it is tried again", async () => {
    const p = await pc();
    p.shown.seenOnStream(hash("a"), ["raid variation-1"]);
    expect(p.shown.of(hash("a"))).toEqual(["raid variation-1"]);
    await p.looked(["cheer *"]);
    expect(p.shown.of(hash("a"))).toEqual(["cheer *", "raid variation-1"]);

    const answer = p.shown.again(hash("a"));
    // Looked at again, though it has been.
    await p.looked(["cheer *"]);
    expect(await answer).toEqual(["cheer *"]);
    expect([p.shown.of(hash("a")), p.shown.next()]).toEqual([["cheer *"], null]);
  });

  it("answers that it couldn't look, and forgets nothing, when no page comes or it can't be drawn", async () => {
    const p = await pc();
    await p.looked(["raid *"]);
    const nobody = p.shown.again(hash("a"));
    p.tooLong();
    expect([await nobody, p.shown.next()]).toEqual(["late", null]);
    const undrawn = p.shown.again(hash("a"));
    await p.looked([], { whole: false });
    expect([await undrawn, p.shown.of(hash("a"))]).toEqual(["undrawn", ["raid *"]]);
  });

  it("knows a whole kind to hold each of its sizes", () => {
    expect(stillHides(["raid variation-1", "cheer *"], ["raid *", "cheer *"])).toBe(true);
    expect(stillHides(["raid *"], ["raid variation-1"])).toBe(false);
    expect(stillHides([""], [])).toBe(false);
  });
});

describe("what a look is looked at as", () => {
  type SampleCard = Parameters<typeof alertsToTry>[0];
  const made = ((ask: { kind: AnyAlertKey; id?: string; variation?: number }) => {
    if (ask.id === "gone") throw new Error("deleted");
    const values: Record<string, string> = { user: "Wren", ...(ask.kind === "subscription" ? { tier: "Tier 1" } : {}) };
    return { play: { animation: "marquee-raid", text: {}, variables: values, durationMs: null }, alert: ask.kind, values, variation: ask.variation ?? null };
  }) as unknown as SampleCard;
  const size = (kind: AnyAlertKey, variation: number, more: Partial<AlertSize> = {}): AlertSize => ({ kind, alert: kind, variation, byTier: false, ...more });
  const of = (kind: AnyAlertKey, sizes: AlertSize[]) =>
    alertsToTry(made, sizes, null)
      .filter((t) => t.kind === kind)
      .map(({ now }) => [/\bvariation-(\d+)/.exec(now.classes.join(" "))?.[1], now.texts.tier]);

  it("is every kind, each sub tier by itself, and each size of the streamer's own", () => {
    expect(of("raid", [size("raid", 1), size("raid", 4)])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
      ["1", undefined],
      ["4", undefined],
    ]);
    const tiers = ["Tier 1", "Tier 2", "Tier 3"];
    expect(of("subscription", [size("subscription", 1)])).toEqual([undefined, undefined, "1"].flatMap((n) => tiers.map((tier) => [n, tier])));
    // One whose sizes are the tiers has its own already.
    expect(of("subscription", [size("subscription", 2, { byTier: true })]).at(-1)).toEqual(["2", "Tier 1"]);
  });

  it("leaves out what has gone since, and never the kinds for the sizes", () => {
    expect(of("raid", [size("raid", 1, { alert: "gone" })])).toHaveLength(2);
    const many = Array.from({ length: 900 }, (_, i) => size("cheer", i + 1));
    const tried = alertsToTry(made, many, null);
    expect([tried.length, new Set(tried.map((t) => t.kind)).size]).toEqual([400, 24]);
  });
});
