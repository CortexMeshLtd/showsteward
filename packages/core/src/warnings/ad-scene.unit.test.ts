/**
 * S-48, a scene for ad breaks: switched to when ads start and back when they end, only from the scenes chosen (none
 * chosen: never from a waiting or ending scene), left alone when somebody else changes the scene meanwhile, never
 * while the panic button is on, and still back after OBS was away, refused, or ShowSteward restarted.
 */
import { WARNINGS_STARTING_SETTINGS, type AdSwitch, type WarningsSettings } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createAdScene, type AdSceneDeps } from "./ad-scene.js";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};

function setup(chosen: Partial<WarningsSettings["ads"]> = {}, start: { kept?: AdSwitch | null; scene?: string; at?: number } = {}) {
  const time = createFakeTime(start.at);
  const world = {
    connected: true,
    refuse: false,
    scene: start.scene ?? "Gameplay",
    scenes: ["Gameplay", "Be right back", "Starting soon", "Ending", "Chat"],
    ad: null as { endsAt: number; pretend?: boolean } | null,
    /** The scenes a rehearsal's break said it asks OBS for. */
    pretended: [] as string[],
    part: null as string | null,
    panic: false,
    switches: [] as string[],
    kept: start.kept ?? (null as AdSwitch | null),
  };
  const obsListeners = new Set<() => void>();
  const adListeners = new Set<() => void>();
  const panicListeners = new Set<() => void>();
  const obsChanged = (): void => obsListeners.forEach((l) => l());
  const obs = {
    state: () =>
      world.connected
        ? { status: "connected", scenes: world.scenes.map((name) => ({ name })), currentScene: { name: world.scene } }
        : { status: "connecting", scenes: [], currentScene: null },
    subscribe: (l: () => void) => {
      obsListeners.add(l);
      return () => void obsListeners.delete(l);
    },
    switchScene: ({ sceneName }: { sceneName: string }) => {
      if (!world.connected) return Promise.reject(new Error("OBS isn't connected."));
      if (world.refuse) return Promise.reject(new Error("OBS refused the switch."));
      world.switches.push(sceneName);
      world.scene = sceneName;
      obsChanged();
      return Promise.resolve();
    },
  } as unknown as AdSceneDeps["obs"];
  const deps: AdSceneDeps = {
    settings: () => ({ ...WARNINGS_STARTING_SETTINGS.ads, switchScene: true, scene: "Be right back", ...chosen }),
    obs,
    adBreak: {
      playing: () => world.ad,
      onChange: (l) => {
        adListeners.add(l);
        return () => void adListeners.delete(l);
      },
    },
    pretend: {
      expect: (_type, matches) => {
        world.pretended.push(...world.scenes.filter((scene) => matches?.({ scene })));
        return () => undefined;
      },
    },
    panic: {
      on: () => world.panic,
      subscribe: (l) => {
        panicListeners.add(l);
        return () => void panicListeners.delete(l);
      },
    },
    waitingScenes: () => ["Be right back", "Starting soon"],
    part: () => world.part,
    kept: () => world.kept,
    keep: (next) => void (world.kept = next),
    onChange: () => undefined,
    now: () => time.clock.now().getTime(),
    schedule: time.schedule,
    logger: silentLogger,
  };
  const scene = createAdScene(deps);
  const ads = async (on: boolean, pretend = false): Promise<void> => {
    world.ad = on ? { endsAt: time.clock.now().getTime() + 90_000, pretend } : null;
    adListeners.forEach((l) => l());
    await settle();
  };
  /** The panic button, with its own scene step as panic.ts does it: to its scene, unless that is on already. */
  const panic = async (on: boolean, scene = "Chat"): Promise<void> => {
    world.panic = on;
    if (on && world.scene !== scene) {
      world.scene = scene;
      obsChanged();
    }
    panicListeners.forEach((l) => l());
    await settle();
  };
  return { time, world, scene, ads, panic, obsChanged, deps };
}

describe("a scene for ad breaks (S-48)", () => {
  it("switches while ads play and back when they end", async () => {
    const t = setup();
    t.scene.start();
    await t.ads(true);
    expect(t.world.scene).toBe("Be right back");
    expect(t.scene.state()).toEqual({ playing: { endsAt: t.world.ad!.endsAt, scene: "Be right back", back: "Gameplay" }, problem: null, stuck: null });
    await t.ads(false);
    expect(t.world.switches).toEqual(["Be right back", "Gameplay"]);
    expect(t.scene.state()).toEqual({ playing: null, problem: null, stuck: null });
    expect(t.world.kept).toBeNull();
  });

  it("says that both switches of a rehearsal's break are pretend, and no others (D-47)", async () => {
    const t = setup();
    t.scene.start();
    await t.ads(true, true);
    await t.ads(false);
    expect(t.world.switches).toEqual(["Be right back", "Gameplay"]);
    expect(t.world.pretended).toEqual(["Be right back", "Gameplay"]);
    await t.ads(true);
    await t.ads(false);
    expect(t.world.switches).toHaveLength(4);
    expect(t.world.pretended).toHaveLength(2);
  });

  it("switches only from the scenes chosen, and leaves a scene changed during the ads alone", async () => {
    const t = setup({ onlyFrom: ["Gameplay"] });
    t.scene.start();
    t.world.scene = "Chat";
    await t.ads(true);
    await t.ads(false);
    expect(t.world.switches).toEqual([]);

    t.world.scene = "Gameplay";
    await t.ads(true);
    t.world.scene = "Starting soon";
    t.obsChanged();
    await t.ads(false);
    expect(t.world.switches).toEqual(["Be right back"]);
    expect(t.world.scene).toBe("Starting soon");
  });

  it("WARN4-6: with no scenes chosen, never switches away from a waiting or an ending scene", async () => {
    const t = setup({ onlyFrom: [] });
    t.scene.start();
    for (const scene of ["Starting soon", "Ending"]) {
      t.world.scene = scene;
      await t.ads(true);
      await t.ads(false);
    }
    expect(t.world.switches).toEqual([]);
    t.world.scene = "Chat";
    await t.ads(true);
    expect(t.world.scene).toBe("Be right back");
  });

  it("doesn't go back when the running order moved on meanwhile; Go back now goes at once", async () => {
    const t = setup();
    t.scene.start();
    t.world.part = "p1";
    await t.ads(true);
    t.world.part = "p2";
    await t.ads(false);
    expect(t.world.scene).toBe("Be right back");
    expect(t.scene.state().stuck).toBeNull();

    t.world.scene = "Gameplay";
    await t.ads(true);
    expect(await t.scene.back()).toBeNull();
    expect(t.world.scene).toBe("Gameplay");
    expect(await t.scene.back()).toBe("The ads have ended.");
  });

  it("says why the scene didn't change", async () => {
    const t = setup({ scene: "Gone" });
    t.scene.start();
    await t.ads(true);
    expect(t.scene.state().problem).toEqual({ title: "The scene didn't change for the ads", text: 'There is no "Gone" in OBS now.' });
    await t.ads(false);
    expect(t.scene.state().problem).toBeNull();

    const off = setup();
    off.world.connected = false;
    off.scene.start();
    await off.ads(true);
    expect(off.scene.state().problem?.text).toBe("OBS isn't connected.");
  });
});

describe("WARN4-2: the scene for ad breaks and the panic button", () => {
  it("panic pressed during the ads: nothing goes back at their end, nor later", async () => {
    const t = setup();
    t.scene.start();
    await t.ads(true);
    expect(t.world.scene).toBe("Be right back");
    // Panic whose scene is the ads' own: its scene step finds it already on.
    await t.panic(true, "Be right back");
    await t.ads(false);
    expect(t.world.switches).toEqual(["Be right back"]);
    expect(t.world.scene).toBe("Be right back");
    expect(t.world.kept).toBeNull();
    // Panic undone: still nothing, the switch back was forgotten.
    await t.panic(false);
    t.obsChanged();
    await settle();
    expect(t.world.switches).toEqual(["Be right back"]);
    expect(await t.scene.back()).toBe("The ads have ended.");
  });

  it("ads starting while panic is on leave the panic scene on air, and switch nothing at their end", async () => {
    const t = setup();
    t.scene.start();
    await t.panic(true);
    await t.ads(true);
    expect(t.world.scene).toBe("Chat");
    await t.ads(false);
    expect(t.world.switches).toEqual([]);
    expect(t.scene.state()).toEqual({ playing: null, problem: null, stuck: null });
  });

  it("Go back now while panic is on is refused with the reason", async () => {
    const t = setup();
    t.scene.start();
    await t.ads(true);
    t.world.panic = true; // Panic's step hasn't been told yet.
    expect(await t.scene.back()).toBe("Panic is on, so the scene stays as it is.");
    expect(t.world.scene).toBe("Be right back");
  });
});

describe("WARN4-3: back after the ads", () => {
  it("OBS away as the ads end: says so, and goes back when OBS is connected again", async () => {
    const t = setup();
    t.scene.start();
    await t.ads(true);
    t.world.connected = false;
    t.obsChanged();
    await t.ads(false);
    expect(t.scene.state().stuck).toEqual({
      title: 'Still on "Be right back" after the ads',
      text: `OBS isn't connected. ShowSteward switches back to "Gameplay" when it is.`,
    });
    t.world.connected = true;
    t.obsChanged();
    await settle();
    expect(t.world.scene).toBe("Gameplay");
    expect(t.scene.state().stuck).toBeNull();
    expect(t.world.kept).toBeNull();
  });

  it("OBS refusing the switch back: says so until Go back now works", async () => {
    const t = setup();
    t.scene.start();
    await t.ads(true);
    t.world.refuse = true;
    await t.ads(false);
    expect(t.world.scene).toBe("Be right back");
    expect(t.scene.state().stuck).toEqual({
      title: 'Still on "Be right back" after the ads',
      text: 'ShowSteward couldn\'t switch back to "Gameplay". OBS refused the switch.',
    });
    expect(await t.scene.back()).toBe("OBS refused the switch.");
    t.world.refuse = false;
    expect(await t.scene.back()).toBeNull();
    expect(t.world.scene).toBe("Gameplay");
    expect(t.scene.state().stuck).toBeNull();
  });

  it("the streamer changing scene themselves takes the line away", async () => {
    const t = setup();
    t.scene.start();
    await t.ads(true);
    t.world.refuse = true;
    await t.ads(false);
    expect(t.scene.state().stuck).not.toBeNull();
    t.world.scene = "Chat";
    t.obsChanged();
    expect(t.scene.state().stuck).toBeNull();
    expect(t.world.kept).toBeNull();
  });

  it("a restart during the ads: the new Core goes back when they would have ended", async () => {
    const first = setup();
    const stop = first.scene.start();
    await first.ads(true);
    const kept = first.world.kept;
    expect(kept).toMatchObject({ scene: "Be right back", back: "Gameplay", part: null });
    stop();

    // The new Core: OBS is on "Be right back"; ad-breaks.ts knows of no ad after a restart.
    const second = setup({}, { kept, scene: "Be right back", at: first.time.clock.now().getTime() + 30_000 });
    second.scene.start();
    await settle();
    expect(second.world.switches).toEqual([]);
    await second.time.advance(61_000);
    await settle();
    expect(second.world.switches).toEqual(["Gameplay"]);
    expect(second.world.kept).toBeNull();
  });
});
