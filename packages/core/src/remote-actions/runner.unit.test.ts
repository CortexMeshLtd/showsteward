/**
 * The one runner for the action list, with a fake Core: what a press calls, the checks before it
 * runs (input, ask-first, window actions), and the music actions that remember things.
 */
import type { RemoteActionId } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ActionContext } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { until } from "../ports/testing.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createFakeMixer } from "../mixer-fake/index.js";
import { createRemoteRunner, type CallCore, type LateOutcome, type RemoteRunnerDeps } from "./runner.js";

function fakePanic(presses = 2): RemoteRunnerDeps["panic"] {
  let phase: "off" | "on" | "undoing" = "off";
  const state = () => ({ phase }) as ReturnType<RemoteRunnerDeps["panic"]["state"]>;
  return {
    state,
    press: () => ((phase = "on"), state()),
    pressHotkey: () => (--presses === 0 && (phase = "on"), state()),
    undo: () => ((phase = "undoing"), state()),
  };
}

function fakeShows(presses: string[] = []): RemoteRunnerDeps["shows"] {
  let running = false;
  const press = (what: string) => (from: string) => (presses.push(`${what}:${from}`), { ok: true as const, done: what });
  return {
    state: () => ({ running: running ? {} : null }) as ReturnType<RemoteRunnerDeps["shows"]["state"]>,
    startShow: (from) => ((running = true), press("start")(from)),
    endShow: (from) => ((running = false), press("end")(from)),
    next: press("next"),
    back: () => ({ ok: false, reason: "This is the first part." }),
  };
}

function setup(answers: Record<string, unknown> = {}, over: Partial<RemoteRunnerDeps> = {}) {
  const calls: { method: string; params: unknown }[] = [];
  const call = ((method: string, params: unknown) => {
    calls.push({ method, params });
    return Promise.resolve(answers[method] ?? {});
  }) as CallCore;
  // The player keeps volumes from 0 to 1.
  let volume = 0.4;
  const music: string[] = [];
  const fired: string[] = [];
  const deps: RemoteRunnerDeps = {
    call,
    rule: (id) => (id === "r1" ? { id, name: "!hype", enabled: true } : id === "off" ? { id, name: "Quiet", enabled: false } : null),
    fire: (id, from) => {
      fired.push(`${id}:${from}`);
      return { ok: true };
    },
    catchUp: { hold: () => true, release: () => ({ total: 0, test: 0, summary: null, note: null }) },
    music: {
      state: () => ({ nowPlaying: { status: "playing" }, settings: { streamVolume: volume }, playlists: [] }),
      toggle: () => Promise.resolve(),
      next: () => Promise.resolve(),
      previous: () => Promise.resolve(),
      setVolumeFraction: (_o, v) => {
        volume = v;
        music.push(`volume ${v}`);
      },
      excludeCurrent: () => (music.push("exclude") === 1 ? { track: { title: "Paperweight Waltz" } } : { why: "Nothing is playing." }),
      duck: (key) => void music.push(`duck ${key}`),
      restore: (key) => void music.push(`restore ${key}`),
      playPlaylist: () => Promise.resolve(),
    },
    panic: fakePanic(),
    shows: fakeShows(),
    warnings: { show: () => "Mic silent", quiet: () => Promise.resolve() },
    // The overlay actions are tested with the real overlay (overlay/widget-show.unit.test.ts).
    overlay: {
      problem: () => null,
      turnWidget: () => Promise.resolve({ shown: true, changed: true }),
      turnWhole: () => ({ shown: true, changed: true }),
      hiddenBy: () => null,
      widgetName: () => null,
    },
    registry: { get: () => undefined },
    rehearsing: () => false,
    lastRaid: () => null,
    snoozeAd: () => Promise.resolve("Ad snoozed"),
    clock: createFakeTime().clock,
    logger: silentLogger,
    ...over,
  };
  return { runner: createRemoteRunner(deps), calls, music, fired };
}

describe("the action runner", () => {
  it("sets the panic button off with a deck's confirmed press or a hotkey's second one, and never undoes it with the same press", async () => {
    const { runner } = setup();
    expect(await runner.run({ action: "panic.undo", input: {} }, "deck")).toMatchObject({ ok: false });
    expect(await runner.run({ action: "panic.press", input: {} }, "deck")).toMatchObject({ ok: false, needsConfirm: true });
    expect(await runner.run({ action: "panic.press", input: {} }, "hotkey")).toEqual({ ok: true, done: "Press again for panic" });
    expect(await runner.run({ action: "panic.press", input: {} }, "hotkey")).toEqual({ ok: true, done: "Panic is on" });
    expect(await runner.run({ action: "panic.press", input: {}, confirmed: true }, "deck")).toEqual({ ok: true, done: "Panic is already on" });
    expect(await runner.run({ action: "panic.undo", input: {} }, "deck")).toEqual({ ok: true, done: "Panic undone" });
    // Still being undone: the button works again at once.
    expect(await runner.run({ action: "panic.press", input: {}, confirmed: true }, "deck")).toEqual({ ok: true, done: "Panic is on" });
  });

  it("moves the running order, and starts or ends the show whichever way round it is", async () => {
    const presses: string[] = [];
    const { runner } = setup({}, { shows: fakeShows(presses) });
    expect(await runner.run({ action: "shows.start-end", input: {}, on: false }, "deck")).toEqual({ ok: true, done: "No show is running" });
    await runner.run({ action: "shows.start-end", input: {} }, "hotkey");
    expect(await runner.run({ action: "shows.start-end", input: {}, on: true }, "deck")).toEqual({ ok: true, done: "The show is running already" });
    await runner.run({ action: "shows.next", input: {} }, "api");
    expect(await runner.run({ action: "shows.back", input: {} }, "deck")).toEqual({ ok: false, reason: "This is the first part." });
    await runner.run({ action: "shows.start-end", input: {}, on: false }, "api");
    expect(presses).toEqual(["start:hotkey", "next:deck", "end:deck"]);
  });

  it("opens the warnings and keeps the microphone quiet from a deck (D-45)", async () => {
    const quiet: string[] = [];
    const { runner } = setup({}, { warnings: { show: () => "Mic silent", quiet: () => Promise.resolve(void quiet.push("quiet")) } });
    expect(await runner.run({ action: "warnings.show", input: {} }, "deck")).toEqual({ ok: true, done: "Mic silent" });
    expect(await runner.run({ action: "warnings.quiet", input: {} }, "hotkey")).toEqual({ ok: true, done: "No microphone warning for 30 minutes" });
    expect(quiet).toEqual(["quiet"]);
  });

  it("answers a long action once it has started, and says later how it went; a quick refusal still answers the press", async () => {
    let finish: (note: string) => void = () => undefined;
    let fail: ((err: Error) => void) | null = null;
    const clip = {
      name: "twitch.clip",
      label: "Make a clip",
      parse: () => ({}),
      run: (_p: unknown, ctx: { note(text: string): void }) =>
        new Promise<void>((resolve, reject) => {
          if (fail) return reject(new Error("You are not live."));
          finish = (note) => (ctx.note(note), resolve());
        }),
    };
    const reports: LateOutcome[] = [];
    const { runner } = setup({}, { registry: { get: () => clip }, report: (o) => void reports.push(o), wait: () => new Promise((r) => setImmediate(r)) });
    expect(await runner.run({ action: "twitch.clip", input: {} }, "api", "Loupedeck")).toEqual({ ok: true, done: "Clip asked for" });
    expect(reports).toEqual([]);
    finish("Made a clip.");
    await until(() => expect(reports).toEqual([{ action: "twitch.clip", ok: true, text: "Made a clip.", from: "api", app: "Loupedeck" }]));
    fail = () => undefined;
    expect(await runner.run({ action: "twitch.clip", input: {} }, "api")).toEqual({ ok: false, reason: "You are not live." });
    expect(reports).toHaveLength(1);
  });

  it("gives what a deck puts on stream its own Replay, as no rule made it (lesson 147)", async () => {
    const runs: { params: unknown; ctx: ActionContext }[] = [];
    const animation = {
      name: "overlay.animation",
      label: "Play an animation",
      parse: (p: unknown) => p,
      run: (params: unknown, ctx: ActionContext) => void runs.push({ params, ctx }),
    };
    const { runner } = setup({}, { registry: { get: () => animation } });
    expect(await runner.run({ action: "effects.play", input: { target: "confetti" } }, "deck")).toMatchObject({ ok: true });
    const again = runs[0]!.ctx.again!({ test: true, replay: true });
    await until(() => expect(runs.length).toBe(2));
    expect(runs[1]!.params).toEqual(runs[0]!.params);
    expect(again).toEqual({ fired: true, runId: runs[1]!.ctx.runId });
    expect(runs[1]!.ctx).toMatchObject({ test: true, replay: true, rule: runs[0]!.ctx.rule });
  });

  it("marks what a press sets going while rehearsing as the rehearsal's, and only that (lesson 138)", async () => {
    let rehearsing = true;
    const runs: ActionContext[] = [];
    const animation = {
      name: "overlay.animation",
      label: "Play an animation",
      parse: (p: unknown) => p,
      run: (_p: unknown, ctx: ActionContext) => void runs.push(ctx),
    };
    const { runner } = setup({}, { registry: { get: () => animation }, rehearsing: () => rehearsing });
    const press = () => runner.run({ action: "effects.play", input: { target: "confetti" } }, "deck");
    expect(await press()).toMatchObject({ ok: true });
    // Its Replay says for itself what it is, whatever is on by then.
    rehearsing = false;
    runs[0]!.again!({ test: false, rehearsal: true });
    await until(() => expect(runs.length).toBe(2));
    expect(await press()).toMatchObject({ ok: true });
    rehearsing = true;
    runs[2]!.again!({ test: false });
    await until(() => expect(runs.length).toBe(4));
    expect(runs.map((ctx) => ctx.rehearsal === true)).toEqual([true, true, false, false]);
  });

  it("sends a marker's description as it is, braces and all, and none when there isn't one (a mod's marker, MV-08)", async () => {
    const notes: string[] = [];
    const marker = {
      name: "twitch.marker",
      label: "Add a stream marker",
      parse: (p: unknown) => p,
      run: (p: unknown, ctx: { render(template: string): string }) => void notes.push(ctx.render((p as { note: string }).note)),
    };
    const { runner } = setup({}, { registry: { get: () => marker } });
    expect(await runner.run({ action: "twitch.marker", input: { note: "Boss fight {user}" } }, "deck", "PixelWarden (mod view)")).toEqual({
      ok: true,
      done: "Marker added",
    });
    expect(await runner.run({ action: "twitch.marker", input: {} }, "deck")).toEqual({ ok: true, done: "Marker added" });
    expect(notes).toEqual(["Boss fight {user}", ""]);
  });

  it("leaves a toggle alone when it is already as the press asked", async () => {
    const { runner, calls } = setup({
      "queues.getState": { lanes: [{ id: "alerts", paused: true, held: false }] },
      "chat.getSettings": { modes: { slowSeconds: 30, followersMinutes: null, subscribersOnly: false, emotesOnly: false, uniqueChat: false } },
      "chat.moderate": { ok: true, done: "Done" },
      "obs.getState": { status: "connected", mics: [{ name: "Mic", muted: true }] },
    });
    expect(await runner.run({ action: "alerts.pause", input: {}, on: true }, "deck")).toEqual({ ok: true, done: "Alerts are already paused" });
    expect(calls.map((c) => c.method)).not.toContain("queues.resume");
    await runner.run({ action: "alerts.pause", input: {}, on: false }, "deck");
    expect(calls.at(-1)).toMatchObject({ method: "queues.resume" });
    // Off stays off; without `on` (an older plugin) it flips.
    await runner.run({ action: "chat.slow", input: {}, on: false }, "deck");
    expect(calls.at(-1)).toMatchObject({ params: { modes: { slowSeconds: null } } });
    await runner.run({ action: "chat.subs-only", input: {} }, "deck");
    expect(calls.at(-1)).toMatchObject({ params: { modes: { subscribersOnly: true } } });
    // The mic is never unmuted by a press that meant to mute it.
    await runner.run({ action: "obs.mic", input: { target: "Mic" }, on: true }, "deck");
    expect(calls.at(-1)).toEqual({ method: "obs.setInputMuted", params: { inputName: "Mic", muted: true } });
  });

  it("runs actions through the Core's own methods and says what happened", async () => {
    const { runner, calls, fired } = setup({
      "counters.change": { name: "Deaths", value: 13 },
      "shield.get": { active: false },
      "shield.set": { ok: true, done: "Shield mode on" },
    });
    expect(await runner.run({ action: "counters.add", input: { target: "deaths" } }, "deck")).toEqual({ ok: true, done: "Deaths: 13" });
    expect(calls.at(-1)).toEqual({ method: "counters.change", params: { id: "deaths", op: "add", via: "deck" } });
    expect(await runner.run({ action: "obs.scene", input: { target: "Gaming" } }, "hotkey")).toMatchObject({ ok: true });
    expect(calls.at(-1)).toEqual({ method: "obs.switchScene", params: { sceneName: "Gaming" } });
    expect(await runner.run({ action: "shield.toggle", input: {} }, "api")).toEqual({ ok: true, done: "Shield mode on" });
    expect(calls.at(-1)).toEqual({ method: "shield.set", params: { on: true } });
    const twice = setup({ "shield.get": { active: false, changing: "on" }, "shield.set": { ok: true, done: "Shield mode off" } });
    await twice.runner.run({ action: "shield.toggle", input: {} }, "deck");
    expect(twice.calls.at(-1)).toEqual({ method: "shield.set", params: { on: false } });
    expect(await runner.run({ action: "commands.run", input: { target: "r1" } }, "hotkey")).toEqual({ ok: true, done: "Ran !hype" });
    expect(fired).toEqual(["r1:hotkey"]);
  });

  it("refuses before running: missing input, a rule switched off, a window action, and an ad not yet confirmed", async () => {
    const { runner, calls } = setup({ "ads.start": { ok: true, done: "Ad running" } });
    expect(await runner.run({ action: "obs.scene", input: {} }, "deck")).toEqual({ ok: false, reason: '"Switch scene" needs a scene chosen.' });
    expect(await runner.run({ action: "rules.run", input: { target: "off" } }, "deck")).toEqual({
      ok: false,
      reason: '"Quiet" is switched off. Switch it on to run it.',
    });
    expect(await runner.run({ action: "windows.dashboard", input: {} }, "deck")).toMatchObject({ ok: false });
    expect(await runner.run({ action: "twitch.ad", input: {} }, "deck")).toMatchObject({ ok: false, needsConfirm: true });
    expect(calls.some((c) => c.method === "ads.start")).toBe(false);
    expect(await runner.run({ action: "twitch.ad", input: {}, confirmed: true }, "deck")).toMatchObject({ ok: true });
    // A hotkey is the streamer's own deliberate press: it never asks.
    expect(await runner.run({ action: "twitch.ad", input: {} }, "hotkey")).toMatchObject({ ok: true });
  });

  it("excludes the track playing, and says why when it does not", async () => {
    const { runner, music } = setup();
    expect(await runner.run({ action: "music.exclude", input: {} }, "hotkey")).toEqual({ ok: true, done: '"Paperweight Waltz" is excluded' });
    expect(await runner.run({ action: "music.exclude", input: {} }, "deck")).toMatchObject({ ok: false, reason: "Nothing is playing." });
    expect(music).toEqual(["exclude", "exclude"]);
  });

  it("mutes music back to where it was, and lowers it while held", async () => {
    const { runner, music } = setup();
    await runner.run({ action: "music.mute", input: {} }, "deck");
    await runner.run({ action: "music.mute", input: {} }, "deck");
    expect(music).toEqual(["volume 0", "volume 0.4"]);
    await runner.run({ action: "music.lower", input: {}, down: true }, "deck");
    expect(runner.lowered()).toBe(true);
    await runner.run({ action: "music.lower", input: {}, down: false }, "deck");
    expect(runner.lowered()).toBe(false);
    expect(music.slice(2)).toEqual(["duck remote-lower-deck", "restore remote-lower-deck"]);
  });

  it("sets volumes from 0 to 100 on the player's 0 to 1", async () => {
    const { runner, music } = setup();
    expect(await runner.run({ action: "music.stream-volume", input: { value: 33 } }, "deck")).toEqual({ ok: true, done: "Stream volume 33" });
    expect(await runner.run({ action: "music.volume-up", input: {} }, "hotkey")).toEqual({ ok: true, done: "Stream volume 38" });
    expect(music).toEqual(["volume 0.33", "volume 0.38"]);
  });
});

describe("the mixer from a deck or a hotkey (decision 81)", () => {
  it("sets, steps and mutes one sound, and two quick presses of Louder are two steps", async () => {
    const mixer = createFakeMixer();
    const { runner } = setup({}, { mixer });
    const press = (action: RemoteActionId, target: string, more: { value?: number; on?: boolean } = {}) => {
      const { value, on } = more;
      return runner.run({ action, input: { target, ...(value === undefined ? {} : { value }) }, ...(on === undefined ? {} : { on }) }, "deck");
    };
    expect(await press("mixer.volume", "game", { value: 40 })).toEqual({ ok: true, done: "Game volume 40" });
    expect(await Promise.all([press("mixer.louder", "game"), press("mixer.louder", "game")])).toEqual([
      { ok: true, done: "Game volume 45" },
      { ok: true, done: "Game volume 50" },
    ]);
    await press("mixer.volume", "music", { value: 3 });
    expect(await press("mixer.quieter", "music")).toEqual({ ok: true, done: "Music volume 0" });
    // At the end already: nothing is sent.
    const sent = mixer.calls.length;
    expect(await press("mixer.quieter", "music")).toEqual({ ok: true, done: "Music volume 0" });
    expect(mixer.calls).toHaveLength(sent);

    expect(await press("mixer.mute", "mic", { on: true })).toEqual({ ok: true, done: "Microphone muted" });
    // A late press never turns it back, and a muted sound's volume can still be set.
    expect(await press("mixer.mute", "mic", { on: true })).toEqual({ ok: true, done: "Microphone is already muted" });
    expect(await press("mixer.louder", "mic")).toEqual({ ok: true, done: "Microphone volume 85, still muted" });
    expect(await press("mixer.mute", "mic")).toEqual({ ok: true, done: "Microphone on" });

    // The headphones' four change what the streamer hears, and nothing of the stream's.
    const before = mixer.state().channels[1]!;
    const quick = await Promise.all([press("mixer.ears-quieter", "game"), press("mixer.ears-mute", "game")]);
    expect(quick.map((r) => r.ok && r.done)).toEqual(["Game volume 95 in your headphones", "Game muted in your headphones"]);
    expect(await press("mixer.ears-volume", "game", { value: 20 })).toEqual({ ok: true, done: "Game volume 20 in your headphones, still muted" });
    expect(await press("mixer.ears-louder", "game")).toEqual({ ok: true, done: "Game volume 25 in your headphones, still muted" });
    expect(mixer.state().channels[1]).toEqual({ ...before, ears: { volume: 25, muted: true } });
  });

  it("says that the mixer is off, that the sound has gone, or why the mixer can't run", async () => {
    const mixer = createFakeMixer({ on: false });
    const { runner } = setup({}, { mixer });
    const mute = (target?: string) => runner.run({ action: "mixer.mute", input: target ? { target } : {} }, "hotkey");
    expect(await mute("mic")).toEqual({ ok: false, reason: "The mixer is off." });
    expect(await mute()).toEqual({ ok: false, reason: '"Mute a sound" needs a sound chosen.' });
    mixer.set({ on: true });
    expect(await mute("app-9")).toEqual({ ok: false, reason: "That sound has been taken out of the mixer. Choose another." });
    mixer.set({ supported: false, why: "The mixer is for Windows." });
    expect(await mute("mic")).toEqual({ ok: false, reason: "The mixer is for Windows." });
    expect(mixer.calls).toEqual([]);
    expect(await setup().runner.run({ action: "mixer.mute", input: { target: "mic" } }, "deck")).toMatchObject({ ok: false });
  });
});

describe("game layouts from a deck or a hotkey (decision 77)", () => {
  it("puts a game on stream, or Default, and refuses one that has been deleted", async () => {
    const { runner, calls } = setup({ "gameLayouts.get": { games: [{ id: "game-1", name: "Minecraft" }] } });
    const press = (target: string) => runner.run({ action: "overlay.game", input: { target } }, "deck");
    expect(await press("game-1")).toEqual({ ok: true, done: "Minecraft is on stream" });
    expect(await press("default")).toEqual({ ok: true, done: "Default is on stream" });
    expect(await press("game-2")).toEqual({ ok: false, reason: "That game has been deleted. Choose another." });
    expect(calls.filter((c) => c.method === "gameLayouts.use").map((c) => c.params)).toEqual([{ id: "game-1" }, { id: null }]);
  });
});

describe("giveaways and the Coins raffle from a deck, a hotkey or an assistant (decision 68)", () => {
  it("says who pressed, does nothing for a Run of the giveaway already open, and refuses in words with none running", async () => {
    const by: string[] = [];
    let now: { giveaway: string; phase: string } | null = null;
    const ok = (message: string) => ({ ok: true as const, message }) as never;
    const giveaways = {
      state: () => ({ saved: [{ id: "gv-key0001", name: "Game key" }], now }) as never,
      run: (id: string, who: { kind: string }) => {
        by.push(`run ${id} ${who.kind}`);
        now = { giveaway: id, phase: "open" };
        return Promise.resolve(ok("Game key is open"));
      },
      close: (who: { kind: string }) => (by.push(`close ${who.kind}`), Promise.resolve(ok("Closed"))),
      draw: (_: unknown, who: { kind: string }) => (by.push(`draw ${who.kind}`), Promise.resolve(ok("Drawn"))),
      accept: () => Promise.resolve(ok("Accepted")),
      redraw: () => Promise.resolve(ok("Drawn again")),
      pick: () => Promise.resolve({ ok: false as const, reason: "Nobody is in chat." } as never),
    };
    const raffle = (params: { pot: number | null }, who: { kind: string }) => {
      by.push(`raffle ${params.pot} ${who.kind}`);
      return Promise.resolve({ ok: true as const, state: {} as never, message: "A raffle for 500 Coins is open for 30 seconds." });
    };
    const { runner } = setup({}, { giveaways, raffle } as Partial<RemoteRunnerDeps>);
    expect(await runner.run({ action: "giveaways.draw", input: {} }, "deck")).toEqual({
      ok: false,
      reason: "No giveaway is running, so there is nobody to draw.",
    });
    expect(await runner.run({ action: "giveaways.run", input: { target: "gv-gone001" } }, "deck")).toMatchObject({ ok: false });
    expect(await runner.run({ action: "giveaways.run", input: { target: "gv-key0001" } }, "hotkey")).toEqual({ ok: true, done: "Game key is open" });
    expect(await runner.run({ action: "giveaways.run", input: { target: "gv-key0001" } }, "deck")).toEqual({
      ok: true,
      done: "Game key is already open",
    });
    await runner.run({ action: "giveaways.close", input: {} }, "api", undefined, "assistant:claude");
    await runner.run({ action: "giveaways.draw", input: {} }, "deck");
    expect(await runner.run({ action: "giveaways.pick", input: {}, confirmed: true }, "deck")).toEqual({ ok: false, reason: "Nobody is in chat." });
    expect(await runner.run({ action: "giveaways.raffle", input: { value: 500 } }, "deck")).toMatchObject({ ok: true });
    expect(by).toEqual(["run gv-key0001 hotkey", "close assistant", "draw deck", "raffle 500 deck"]);
  });
});
