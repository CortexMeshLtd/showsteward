/**
 * The keeper that saves a giveaway as it is changed (S-63): typing goes as one save, a mod's change in the meantime
 * is read and the streamer's made again on top of it, a New giveaway waits for its prize, and a refusal can be undone.
 */
import { newGiveaway, type GiveawaySetup, type GiveawaysResult, type GiveawaysState } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGiveawayKeeper, type GiveawayKeeper } from "./giveaway-keeper.js";

const ELDEN = { ...newGiveaway("gv-elden01", "Elden Ring key", "Elden Ring key (Steam)"), version: 1 };

/** The Core's side: refuses an older version with changedElsewhere, as giveaways.save does, and a refused word. */
function fakeCore(first: GiveawaySetup | null) {
  let saved: GiveawaySetup | null = first;
  const state = (): GiveawaysState => ({ saved: saved ? [saved] : [] }) as unknown as GiveawaysState;
  const core = {
    sends: [] as { base: number | null; giveaway: GiveawaySetup }[],
    away: false,
    takenWord: null as string | null,
    get saved() {
      return saved;
    },
    /** A mod changes it from the mod view. */
    elsewhere(change: (g: GiveawaySetup) => GiveawaySetup) {
      saved = { ...change(saved!), version: saved!.version + 1 };
    },
    send(base: number | null, giveaway: GiveawaySetup): Promise<GiveawaysResult> {
      core.sends.push({ base, giveaway });
      if (core.away) return Promise.reject(Object.assign(new Error("away"), { code: "unavailable" }));
      if (saved && base !== saved.version)
        return Promise.resolve({ ok: false, state: state(), reason: "This giveaway was changed somewhere else.", changedElsewhere: true });
      if (core.takenWord && giveaway.enter.command.word === core.takenWord)
        return Promise.resolve({ ok: false, state: state(), reason: `!${core.takenWord} is already a command.`, changedElsewhere: false });
      saved = { ...giveaway, version: (saved?.version ?? 0) + 1 };
      return Promise.resolve({ ok: true, state: state(), message: "Saved", id: giveaway.id });
    },
  };
  return core;
}

describe("the giveaway's keeper", () => {
  let core: ReturnType<typeof fakeCore>;
  let keeper: GiveawayKeeper;
  beforeEach(() => {
    vi.useFakeTimers();
    core = fakeCore(ELDEN);
    keeper = createGiveawayKeeper(ELDEN, true, { send: (base, g) => core.send(base, g), changed: () => undefined });
  });
  afterEach(() => vi.useRealTimers());

  it("sends typing once the keys stop, as one save from the version it was made on", async () => {
    keeper.change((g) => ({ ...g, prize: "Elden" }), { key: "prize", typing: true });
    keeper.change((g) => ({ ...g, prize: "Elden Ring" }), { key: "prize", typing: true });
    expect(keeper.now().prize).toBe("Elden Ring");
    expect(core.sends).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(700);
    expect(core.sends).toHaveLength(1);
    expect(core.sends[0]!.base).toBe(1);
    expect(core.saved?.prize).toBe("Elden Ring");
    expect(keeper.dirty()).toBe(false);
  });

  it("waits with half-typed words until their box is left, however long that takes (decision 94)", async () => {
    keeper = createGiveawayKeeper(ELDEN, true, { send: (base, g) => core.send(base, g), changed: () => undefined, typing: () => true });
    keeper.change((g) => ({ ...g, prize: "Elden R" }), { key: "prize", typing: true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(core.sends).toHaveLength(0);
    expect(keeper.dirty()).toBe(true);
    keeper.left();
    await vi.advanceTimersByTimeAsync(0);
    expect(core.saved?.prize).toBe("Elden R");
    keeper.left();
    await vi.advanceTimersByTimeAsync(0);
    expect(core.sends).toHaveLength(1);
  });

  it("keeps a mod's change and the streamer's both, and says it was changed elsewhere", async () => {
    core.elsewhere((g) => ({ ...g, winners: { ...g.winners, count: 3 } }));
    keeper.change((g) => ({ ...g, pin: true }));
    expect(await keeper.settle()).toBe(true);
    // Refused once as changed elsewhere, then sent again on top of the mod's copy.
    expect(core.sends.map((s) => s.base)).toEqual([1, 2]);
    expect(core.saved).toMatchObject({ pin: true, winners: { count: 3 } });
    expect(keeper.elsewhere()).toBe(true);
    keeper.seen();
    expect(keeper.elsewhere()).toBe(false);
  });

  it("follows a newer copy from the Core, says so, and knows when it was deleted", () => {
    keeper.follow({ ...ELDEN, name: "Elden key", version: 2 });
    expect(keeper.now().name).toBe("Elden key");
    expect(keeper.elsewhere()).toBe(true);
    // An older copy arriving late is ignored.
    keeper.follow({ ...ELDEN, version: 1 });
    expect(keeper.now().name).toBe("Elden key");
    keeper.follow(null);
    expect(keeper.gone()).toBe(true);
  });

  it("says why a save was refused, and takes the change back on Undo", async () => {
    core.takenWord = "hype";
    keeper.change((g) => ({ ...g, enter: { ...g.enter, command: { on: true, word: "hype" } } }));
    expect(await keeper.settle()).toBe("!hype is already a command.");
    expect(keeper.problem()).toBe("!hype is already a command.");
    expect(keeper.now().enter.command.word).toBe("hype");
    keeper.undo();
    await vi.runAllTimersAsync();
    expect(keeper.problem()).toBeNull();
    expect(keeper.now().enter.command.word).toBe("join");
  });

  it("waits while the Core is away, and sends when it is back", async () => {
    core.away = true;
    keeper.connected(false);
    keeper.change((g) => ({ ...g, how: "I'll whisper the key." }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(core.sends).toHaveLength(0);
    expect(await keeper.settle()).toMatch(/isn't answering/);
    expect(keeper.problem()).toBeNull();
    core.away = false;
    keeper.connected(true);
    // Being back is what sends it: no time passes here.
    await vi.advanceTimersByTimeAsync(0);
    expect(core.saved?.how).toBe("I'll whisper the key.");
    expect(keeper.dirty()).toBe(false);
  });

  it("tries again by itself when the Core seems to be there but didn't answer", async () => {
    core.away = true;
    keeper.change((g) => ({ ...g, how: "I'll whisper the key." }));
    expect(await keeper.settle()).toMatch(/isn't answering/);
    core.away = false;
    await vi.runAllTimersAsync();
    expect(core.saved?.how).toBe("I'll whisper the key.");
  });
});

describe("a New giveaway", () => {
  it("is held until it has a prize, then made with no base version", async () => {
    vi.useFakeTimers();
    const core = fakeCore(null);
    const fresh = newGiveaway("gv-new0000001");
    const keeper = createGiveawayKeeper(fresh, false, { send: (base, g) => core.send(base, g), changed: () => undefined });
    keeper.change((g) => ({ ...g, name: "Sticker pack" }));
    await vi.runAllTimersAsync();
    expect(core.sends).toHaveLength(0);
    expect(keeper.held()).not.toBeNull();
    expect(keeper.saved()).toBe(false);
    keeper.change((g) => ({ ...g, prize: "Sticker pack from my shop" }), { key: "prize", typing: true });
    await vi.runAllTimersAsync();
    expect(core.sends).toHaveLength(1);
    expect(core.sends[0]!.base).toBeNull();
    expect(core.saved).toMatchObject({ name: "Sticker pack", prize: "Sticker pack from my shop" });
    expect(keeper.saved()).toBe(true);
    expect(keeper.held()).toBeNull();
    vi.useRealTimers();
  });
});
