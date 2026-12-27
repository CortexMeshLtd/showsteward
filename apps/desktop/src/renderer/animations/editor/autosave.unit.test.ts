/**
 * The editor's saving against the Core's real animation library (in memory), through the real store:
 * what is saved, what each way out is told, and what happens when something else changes the animation.
 */
import { createAnimationLibrary, createMemoryFileSystem } from "@showsteward/core";
import { templateDocument } from "@showsteward/player";
import type { AnimationDocument } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutosave, SAVE_DELAY_MS } from "./autosave.js";
import type { SaveState } from "./editor-format.js";
import { createEditorStore } from "./editor-store.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const quiet: Parameters<typeof createAnimationLibrary>[0]["logger"] = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => quiet,
};

async function setup() {
  const library = createAnimationLibrary({
    dir: "/data/animations",
    fs: createMemoryFileSystem(),
    rules: { list: () => [] },
    clock: { now: () => new Date(1_000) },
    logger: quiet,
  });
  await library.save(templateDocument("text-pop", { id: "pop", name: "Pop", stage: { width: 1920, height: 1080 } }));
  const opened = library.openedAt("pop")!;
  const store = createEditorStore(opened.document);
  /** "down": the Core cannot be reached. "lost": the save arrives, its answer does not. */
  let link: "up" | "down" | "lost" = "up";
  let state: SaveState = { kind: "saved" };
  const failures: string[] = [];
  const autosave = createAutosave({
    opened,
    doc: () => store.getState().doc,
    follow: (doc) => void store.run({ name: "Change made somewhere else", run: () => doc }),
    send: async (document, madeFrom) => {
      if (link === "down") throw new Error("ShowSteward is not running");
      const entry = await library.save(document, madeFrom ?? undefined);
      if (link === "lost") throw new Error("No answer");
      return entry.updatedAt!;
    },
    open: () => (link === "down" ? Promise.reject(new Error("down")) : Promise.resolve(library.openedAt("pop"))),
    onState: (s) => (state = s),
    onFailed: (p) => failures.push(p),
  });
  store.subscribe(autosave.changed);
  const change = (patch: Partial<AnimationDocument>): void => void store.run({ name: "Change", run: (doc) => ({ ...doc, ...patch }) });
  /** Another window, or an AI assistant. */
  const elsewhere = async (patch: Partial<AnimationDocument>): Promise<void> => {
    const entry = await library.save({ ...library.get("pop"), ...patch });
    autosave.seen(entry.updatedAt);
  };
  return {
    library,
    store,
    autosave,
    change,
    elsewhere,
    failures,
    state: () => state,
    link: (to: typeof link) => (link = to),
    core: () => library.openedAt("pop")?.document,
  };
}
const settle = () => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2);

describe("the animation editor's saving", () => {
  it("saves the last good version when a later change cannot be saved, and says so to whatever wants to leave", async () => {
    const t = await setup();
    t.change({ name: "Good" });
    // 100 ms later, before the first was saved: a length the schema refuses.
    await vi.advanceTimersByTimeAsync(100);
    t.change({ durationMs: 5 });
    await settle();
    expect(t.core()).toMatchObject({ name: "Good" });
    expect(t.state()).toMatchObject({ kind: "invalid" });
    expect(t.autosave.dirty()).toBe(true);
    expect(await t.autosave.flush()).toMatchObject({
      kind: "invalid",
      problem: expect.stringMatching(/^This animation cannot be saved as it is\. durationMs/) as string,
    });
    // Put right: saved, and free to leave.
    t.store.undo();
    expect(await t.autosave.flush()).toEqual({ kind: "saved" });
    expect(t.autosave.dirty()).toBe(false);
  });

  it("keeps a change it could not send, says so once, and saves it when the Core is back", async () => {
    const t = await setup();
    t.link("down");
    t.change({ name: "While away" });
    await settle();
    t.change({ name: "Still away" });
    await settle();
    expect(t.state()).toMatchObject({ kind: "failed" });
    expect(t.failures).toEqual(["ShowSteward is not running."]);
    expect(await t.autosave.flush()).toEqual({ kind: "failed", problem: "ShowSteward is not running." });
    t.link("up");
    t.autosave.retry();
    await settle();
    expect(t.core()).toMatchObject({ name: "Still away" });
    expect(t.autosave.dirty()).toBe(false);
  });

  it("a save whose answer was lost is found out, not taken for somebody else's change", async () => {
    const t = await setup();
    t.link("lost");
    t.change({ name: "Arrived" });
    expect(await t.autosave.flush()).toEqual({ kind: "saved" });
    t.link("up");
    t.change({ name: "Next" });
    expect(await t.autosave.flush()).toEqual({ kind: "saved" });
    expect(t.core()).toMatchObject({ name: "Next" });
  });

  it("follows a change made elsewhere when nothing here is unsaved, with Undo back to this one", async () => {
    const t = await setup();
    await t.elsewhere({ name: "By the assistant" });
    await settle();
    expect(t.store.getState().doc.name).toBe("By the assistant");
    expect(t.autosave.dirty()).toBe(false);
    t.store.undo();
    await settle();
    expect(t.core()).toMatchObject({ name: "Pop" });
  });

  it("asks when both changed: the other version stays until the answer, and either can be kept", async () => {
    const t = await setup();
    t.change({ name: "Mine" });
    await t.elsewhere({ name: "Theirs" });
    await settle();
    expect(t.state()).toMatchObject({ kind: "changed", deleted: false });
    expect(await t.autosave.flush()).toMatchObject({ kind: "changed" });
    expect(t.core()).toMatchObject({ name: "Theirs" });
    t.autosave.keepMine();
    await settle();
    expect(t.core()).toMatchObject({ name: "Mine" });

    t.change({ name: "Mine again" });
    await t.elsewhere({ name: "Theirs again" });
    await settle();
    expect(t.autosave.useTheirs()).toBe(true);
    expect(t.store.getState().doc.name).toBe("Theirs again");
    expect(t.state()).toEqual({ kind: "saved" });
    t.store.undo();
    expect(t.store.getState().doc.name).toBe("Mine again");
  });

  it("an animation deleted elsewhere is not brought back by a save, only by being asked to", async () => {
    const t = await setup();
    await t.library.remove("pop");
    t.change({ name: "Mine" });
    await settle();
    expect(t.state()).toMatchObject({ kind: "changed", deleted: true });
    expect(t.core()).toBeUndefined();
    t.autosave.keepMine();
    await settle();
    expect(t.core()).toMatchObject({ name: "Mine" });
    await t.library.remove("pop");
    t.autosave.seen(null);
    await settle();
    expect(t.autosave.useTheirs()).toBe(false);
    expect(t.autosave.dirty()).toBe(false);
    expect(t.core()).toBeUndefined();
  });

  it("closing sends a change still waiting for its timer", async () => {
    const t = await setup();
    t.change({ name: "Just typed" });
    t.autosave.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.core()).toMatchObject({ name: "Just typed" });
  });
});
