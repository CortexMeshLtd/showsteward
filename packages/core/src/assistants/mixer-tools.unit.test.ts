/**
 * The assistants' mixer tools (decision 81) with a mixer in memory that keeps the contract: what each changes, what Undo
 * puts back, and what the streamer is asked about on the PC every time.
 */
import {
  alertAudioChangeSchema,
  alertAudioSchema,
  ASSISTANT_TOOL_INPUTS,
  type AlertAudio,
  type AssistantToolInput,
  type RemoteActionCallInput,
  type RemoteState,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createFakeMixer } from "../mixer-fake/index.js";
import { createMicReader } from "./mic-heard.js";
import { createGuard, type RuleQuestion } from "./rule-guard.js";
import { runTool, runUndo, ToolFailure, type CallCore } from "./tools.js";

function setup(over: Parameters<typeof createFakeMixer>[0] = {}) {
  const mixer = createFakeMixer(over);
  let audio: AlertAudio = { muted: false, alertVolume: 80, effectVolume: 60 };
  const answers: typeof mixer.answers = {
    ...mixer.answers,
    "alertAudio.get": () => audio,
    "alertAudio.set": (change) => (audio = alertAudioSchema.parse({ ...audio, ...alertAudioChangeSchema.parse(change) })),
  };
  const raw = (async (method: string, params: Record<string, unknown>) => {
    const answer = answers[method];
    if (!answer) throw new ToolFailure(`no ${method} here`);
    return await answer(params);
  }) as unknown as CallCore;
  const asked: RuleQuestion[] = [];
  const answer = { yes: true };
  // The mixer's own tools ask nothing of OBS.
  const mics = createMicReader({
    obs: null,
    mixer: { state: () => mixer.state(), carrying: () => mixer.state().on, inputsFor: () => [], sourceUuid: () => null },
  });
  const ask = (question: RuleQuestion): Promise<void> => {
    asked.push(question);
    return answer.yes ? Promise.resolve() : Promise.reject(new ToolFailure("Not now"));
  };
  const guard = () => createGuard(raw, ["look", "setup"], ask, mics);
  const { call } = guard();
  // As it arrives: read with the tool's own input schema.
  const change = (args: AssistantToolInput<"change_mixer">) => {
    // One for each tool call, as assistants.ts makes it.
    const own = guard();
    return runTool("change_mixer", ASSISTANT_TOOL_INPUTS.change_mixer.parse(args), { call: own.call, hear: (...what) => own.hear(...what) });
  };
  const sound = (id: string) => mixer.state().channels.find((c) => c.id === id);
  return { mixer, call, raw, asked, answer, change, sound, audio: () => audio };
}

describe("the assistants' mixer tools", () => {
  it("read every sound, and list what can be chosen only when asked", async () => {
    const { mixer, call } = setup();
    await mixer.setScene("game", "u-brb", false);
    const { data } = await runTool("get_mixer", {}, { call });
    expect(data).toMatchObject({
      supported: true,
      on: true,
      headphones: { device: "default", pluggedIn: true },
      scenes: ["Gameplay", "BRB"],
      onAir: "Gameplay",
    });
    const sounds = (data as { sounds: Record<string, unknown>[] }).sounds;
    expect(sounds[0]).toMatchObject({ id: "mic", headphoneMuted: true, voice: "clear", noise: true, breaths: true, device: "default", fine: { richness: 20 } });
    expect(sounds[0]).not.toHaveProperty("lowerWhileTalking");
    expect(sounds[1]).toMatchObject({ id: "game", volume: 65, headphoneVolume: 100, lowerWhileTalking: 35, notHeardIn: ["BRB"], apps: [] });
    expect(data).not.toHaveProperty("openPrograms");
    expect((await runTool("get_mixer", { programs: true }, { call })).data).toMatchObject({
      openPrograms: [
        { program: "javaw.exe", name: "Minecraft", makingSound: true },
        { program: "spotify.exe", name: "Spotify", makingSound: false },
      ],
      devices: ["Webcam microphone"],
      outputs: ["Headphones (Arctis Nova 7)"],
    });
  });

  it("change a sound's volume, level, scenes and programs in one call, and Undo puts back just that", async () => {
    const { mixer, raw, change, sound, asked } = setup();
    const done = await change({
      sound: "game",
      volume: 40,
      muted: false,
      lowerWhileTalking: 50,
      heardIn: [{ scene: "brb", heard: false }],
      apps: ["Minecraft"],
    });
    expect(sound("game")).toMatchObject({ volume: 40, duck: 50, silentIn: ["u-brb"], apps: [{ exe: "javaw.exe", name: "Minecraft" }] });
    expect(done).toMatchObject({
      title: 'Changed "Game" in the mixer',
      detail: "Volume 40, was 65, 50% lower while you talk, comes from Minecraft, not heard in 1 scene",
      change: true,
    });
    // It wasn't muted: only what changed is sent, and is put back.
    expect(mixer.calls[0]).toEqual(["mixer.update", { id: "game", change: { volume: 40, duck: 50, apps: [{ exe: "javaw.exe", name: "Minecraft" }] } }]);
    await mixer.update({ id: "game", change: { name: "Games" } });
    expect(await runUndo(done.undo!, raw)).toBe('"Games" is as it was.');
    expect(sound("game")).toMatchObject({ name: "Games", volume: 65, duck: 35, silentIn: [], apps: [] });
    await expect(runUndo(done.undo!, raw)).rejects.toThrow('"Games" has changed since then');
    // A new program is asked about, with its file. One that is there already, and the rest of a change, is not.
    expect(asked.map((q) => [q.title, q.why])).toEqual([
      ['Use "Minecraft" (javaw.exe) for "Game" in the mixer', 'Viewers would hear the sound from "Minecraft" (javaw.exe) whenever the mixer is on.'],
    ]);

    expect(await change({ sound: "Games", volume: 65 })).toMatchObject({ title: '"Games" was already like that', change: false, undo: null });
  });

  it("read and set the Alert sounds and Effect sounds volumes with the mixer on, off or not there, and Undo puts back just those", async () => {
    for (const over of [{}, { on: false }, { on: false, supported: false, why: "Not on this computer." }]) {
      const { mixer, call, raw, change, asked, audio } = setup(over);
      expect((await runTool("get_mixer", {}, { call })).data).toMatchObject({ alertVolumes: { alertSounds: 80, effectSounds: 60, muted: false } });
      const done = await change({ effectSounds: 25 });
      expect(done).toMatchObject({ change: true, detail: "Effect sounds 25, was 60", data: { alertSounds: 80, effectSounds: 25 } });
      expect(audio()).toEqual({ muted: false, alertVolume: 80, effectVolume: 25 });
      await change({ alertSounds: 10 });
      await runUndo(done.undo!, raw);
      expect(audio()).toEqual({ muted: false, alertVolume: 10, effectVolume: 60 });
      await expect(runUndo(done.undo!, raw)).rejects.toThrow("changed since then");
      expect(await change({ alertSounds: 10, effectSounds: 60 })).toMatchObject({ change: false, undo: null });
      await expect(change({ alertSounds: 10, sound: "game", volume: 5 })).rejects.toThrow("One thing in each call");
      expect(asked).toEqual([]);
      expect(mixer.calls).toEqual([]);
    }
  });

  it("keep an Undo of the alert volumes to the game they were set for", async () => {
    const { mixer, raw, change, audio } = setup();
    const done = await change({ alertSounds: 30 });
    mixer.set({ game: { id: "g1", name: "Hat Shop" } });
    await expect(runUndo(done.undo!, raw)).rejects.toThrow("Another game is picked now");
    expect(audio().alertVolume).toBe(30);
  });

  it("change what the streamer hears without the stream's volume or mute, and the headphones it is heard on", async () => {
    const { change, sound, raw, mixer, asked } = setup();
    const quieter = await change({ sound: "game", headphoneVolume: 30 });
    expect(sound("game")).toMatchObject({ volume: 65, muted: false, ears: { volume: 30, muted: false } });
    expect(quieter.detail).toBe("Volume 30 in your headphones");
    await runUndo(quieter.undo!, raw);
    expect(sound("game")?.ears).toEqual({ volume: 100, muted: false });
    await change({ sound: "alerts", headphoneMuted: true });
    expect(sound("alerts")).toMatchObject({ muted: false, ears: { volume: 60, muted: true } });

    const chosen = await change({ headphones: "headphones (arctis nova 7)" });
    expect(mixer.state().headphones).toEqual({ id: "{out-1}", name: "Headphones (Arctis Nova 7)" });
    expect(await runUndo(chosen.undo!, raw)).toBe("You listen on the computer's default output again.");
    await expect(runUndo(chosen.undo!, raw)).rejects.toThrow("has changed since then");
    await expect(change({ headphones: "Speakers" })).rejects.toThrow("no headphones or speakers");
    await expect(change({ headphones: "default", sound: "game", volume: 3 })).rejects.toThrow("One thing in each call");
    // Only the streamer hears any of it.
    expect(asked).toEqual([]);
  });

  it("change how the microphone sounds: another voice brings its numbers, and single ones go over it", async () => {
    const { change, sound, raw } = setup();
    const first = await change({ sound: "Microphone", fine: { richness: 45 }, breaths: false });
    expect(sound("mic")?.voice).toMatchObject({ preset: "clear", noise: true, breaths: false, fine: { richness: 45, trebleDb: 3 } });
    await change({ sound: "mic", voice: "radio" });
    expect(sound("mic")?.voice).toEqual({ preset: "radio", noise: true, breaths: false, fine: null });
    await expect(runUndo(first.undo!, raw)).rejects.toThrow("has changed since then");
    await expect(change({ sound: "music", noise: true })).rejects.toThrow("Only the microphone has a voice");
    await expect(change({ sound: "mic", lowerWhileTalking: 10 })).rejects.toThrow("can't be lowered");
  });

  it("check everything first, and take back what was done when a later part fails (lesson 287)", async () => {
    const { mixer, change, sound } = setup();
    await expect(change({ sound: "game", volume: 10, heardIn: [{ scene: "Nope", heard: false }] })).rejects.toThrow('no scene called "Nope"');
    await expect(change({ sound: "game", volume: 10, apps: ["Hollow Knight"] })).rejects.toThrow("isn't open on this PC");
    await expect(change({ sound: "game", volume: 10, on: false })).rejects.toThrow("One thing in each call");
    await expect(change({ sound: "game" })).rejects.toThrow("Say what to change");
    expect(mixer.calls).toEqual([]);
    // OBS loses the scene between the two parts.
    const { scenes } = mixer.state();
    const stop = mixer.subscribe((s) => {
      if (s.scenes.length > 0 && s.channels[1]!.volume === 10) mixer.set({ scenes: [] });
    });
    await expect(change({ sound: "game", volume: 10, heardIn: [{ scene: "BRB", heard: false }] })).rejects.toThrow("OBS has no such scene");
    stop();
    mixer.set({ scenes });
    expect(sound("game")).toMatchObject({ volume: 65, silentIn: [] });
  });

  it("add a sound and take one out, each with an Undo, but never one that is always there", async () => {
    const { mixer, change, sound, raw, asked } = setup();
    const added = await change({ addApp: "Spotify" });
    expect(added.title).toBe('Added "Spotify" to the mixer');
    expect(sound("app-1")).toMatchObject({ kind: "app", apps: [{ exe: "spotify.exe", name: "Spotify" }] });
    const taken = await change({ sound: "Spotify", takeOut: true });
    expect(sound("app-1")).toBeUndefined();
    expect(await runUndo(taken.undo!, raw)).toBe('"Spotify" is back in the mixer.');
    await mixer.update({ id: "app-1", change: { volume: 1 } });
    await expect(runUndo(added.undo!, raw)).rejects.toThrow("has changed since then");
    await mixer.update({ id: "app-1", change: { volume: 75 } });
    expect(await runUndo(added.undo!, raw)).toBe('"Spotify" was taken out of the mixer.');
    await expect(change({ sound: "mic", takeOut: true })).rejects.toThrow("always in the mixer");
    expect(asked.map((q) => q.title)).toEqual(['Add "Spotify" (spotify.exe) to the mixer']);
    await change({ addEverythingElse: true });
    expect(asked[1]).toMatchObject({
      title: "Add everything else on this PC to the mixer",
      why: "Viewers would hear every program that isn't in the mixer already whenever the mixer is on.",
    });
  });

  it("ask on the PC every time before the whole mixer is switched, naming what it mutes or gives back", async () => {
    const { mixer, change, raw, asked, answer } = setup({ on: false });
    answer.yes = false;
    await expect(change({ on: true })).rejects.toThrow("Not now");
    expect(mixer.state().on).toBe(false);
    answer.yes = true;
    const done = await change({ on: true });
    expect(done).toMatchObject({ title: "Switched the mixer on", undo: { kind: "mixer-switch", to: false, made: true } });
    await change({ on: false });
    const on = {
      title: "Switch the mixer on",
      why: 'Viewers would hear the mixer\'s sound from now on. It mutes these OBS sources: "Mic/Aux", "Desktop Audio".',
    };
    const off = {
      title: "Switch the mixer off",
      why: 'Viewers would no longer hear the mixer\'s sound. It unmutes these OBS sources: "Mic/Aux", "Desktop Audio".',
    };
    expect(asked).toEqual([on, on, off]);
    await expect(runUndo(done.undo!, raw)).rejects.toThrow("has been switched off since then");
  });

  it("ask before a microphone or a capture card goes in, and can never record one", async () => {
    const { change, sound, call, asked, answer, mixer } = setup();
    await change({ sound: "mic", device: "Webcam microphone" });
    expect(sound("mic")?.device).toEqual({ id: "{dev-1}", name: "Webcam microphone" });
    answer.yes = false;
    await expect(change({ sound: "mic", device: "default" })).rejects.toThrow("Not now");
    await expect(change({ addDevice: "Webcam microphone" })).rejects.toThrow("Not now");
    expect(asked.map((a) => a.title)).toEqual([
      'Use "Webcam microphone" for "Microphone" in the mixer',
      'Use the computer\'s default microphone for "Microphone" in the mixer',
      'Add "Webcam microphone" to the mixer',
    ]);
    expect(mixer.calls).toHaveLength(1);
    await expect(call("mixer.sample", { what: "mic" })).rejects.toThrow("An assistant can't do that");
  });

  it("ask once, naming all of it, before viewers hear a microphone where they can't now, and never before they stop hearing it", async () => {
    const { mixer, change, sound, asked, answer, raw } = setup();
    // Muted, silent and down: all free.
    await change({ sound: "mic", muted: true, volume: 0, heardIn: [{ scene: "BRB", heard: false }] });
    expect(asked).toEqual([]);
    expect(sound("mic")).toMatchObject({ muted: true, volume: 0, silentIn: ["u-brb"] });

    answer.yes = false;
    const back = { sound: "mic", muted: false, volume: 70, heardIn: [{ scene: "BRB", heard: true }] };
    await expect(change(back)).rejects.toThrow("Not now");
    for (const one of [{ muted: false }, { volume: 1 }, { heardIn: [{ scene: "BRB", heard: true }] }])
      await expect(change({ sound: "mic", ...one }), JSON.stringify(one)).rejects.toThrow("Not now");
    expect(sound("mic")).toMatchObject({ muted: true, volume: 0, silentIn: ["u-brb"] });
    expect(asked[0]).toEqual({
      title: 'Let viewers hear "Microphone"',
      why: 'Viewers will hear your microphone. This will unmute it, turn it up from 0 and let it be heard in the scene "BRB".',
    });
    expect(asked).toHaveLength(4);
    // Still muted after it: the question doesn't say more than is so.
    expect(asked[2]?.why).toBe("Viewers will hear your microphone whenever the mixer is on and it isn't muted. This will turn it up from 0.");

    answer.yes = true;
    const done = await change(back);
    expect(asked).toHaveLength(5);
    expect(sound("mic")).toMatchObject({ muted: false, volume: 70, silentIn: [] });
    // Other sounds than a microphone or a capture card are as free as before.
    await change({ sound: "music", muted: true });
    await change({ sound: "music", muted: false });
    expect(asked).toHaveLength(5);
    await mixer.update({ id: "game", change: { device: { id: "{dev-1}", name: "Webcam microphone" }, muted: true } });
    await change({ sound: "game", muted: false });
    expect(asked[5]?.why).toContain('Viewers will hear the microphone or capture card "Webcam microphone"');
    // The streamer's own Undo asks nothing.
    await runUndo(done.undo!, raw);
    expect(asked).toHaveLength(6);
  });

  it("take back a change that failed half way without a question, the microphone's mute with it", async () => {
    const { mixer, change, sound, asked } = setup();
    const stop = mixer.subscribe((s) => {
      if (s.scenes.length > 0 && s.channels[0]!.muted) mixer.set({ scenes: [] });
    });
    await expect(change({ sound: "mic", muted: true, device: "Webcam microphone", heardIn: [{ scene: "BRB", heard: false }] })).rejects.toThrow(
      "OBS has no such scene",
    );
    stop();
    expect(sound("mic")).toMatchObject({ muted: false, device: null });
    expect(asked).toHaveLength(1);
  });

  it("say why where the mixer can't run", async () => {
    const { call, change } = setup({ supported: false, on: false, running: "off", why: "The mixer is for Windows." });
    expect((await runTool("get_mixer", { programs: true }, { call })).data).toMatchObject({ supported: false, why: "The mixer is for Windows." });
    await expect(change({ on: true })).rejects.toThrow("The mixer is for Windows.");
  });
});

describe("run_action on the mixer's sounds", () => {
  it("has an Undo that puts the volume or the mute back, on the side it changed, while it is still as the assistant left it", async () => {
    const mixer = createFakeMixer();
    const state = () => {
      const { on, channels } = mixer.state();
      return { mixer: { on, channels: channels.map((c) => ({ ...c, icon: "x" })) } } as unknown as RemoteState;
    };
    const ran: RemoteActionCallInput[] = [];
    const actions = {
      state: () => Promise.resolve(state()),
      choices: () => Promise.reject(new Error("not needed")),
      run: async (call: RemoteActionCallInput) => {
        ran.push(call);
        const { volume, muted, ears } = mixer.state().channels[1]!;
        if (call.action === "mixer.mute") await mixer.update({ id: "game", change: { muted: call.on ?? !muted } });
        else if (call.action === "mixer.ears-volume") await mixer.update({ id: "game", change: { ears: { ...ears, volume: call.input!.value! } } });
        else await mixer.update({ id: "game", change: { volume: call.input!.value ?? volume - 5 } });
        return { ok: true as const, done: "done" };
      },
    };
    const deps = { call: (() => Promise.reject(new Error("not needed"))) as unknown as CallCore, actions };
    const quieter = await runTool("run_action", { action: "mixer.quieter", target: "game" }, deps);
    const muted = await runTool("run_action", { action: "mixer.mute", target: "game" }, deps);
    const ears = await runTool("run_action", { action: "mixer.ears-volume", target: "game", value: 20 }, deps);
    await runUndo(quieter.undo!, deps.call, actions);
    expect(mixer.state().channels[1]).toMatchObject({ volume: 65, muted: true, ears: { volume: 20 } });
    await runUndo(muted.undo!, deps.call, actions);
    await runUndo(ears.undo!, deps.call, actions);
    expect(mixer.state().channels[1]).toMatchObject({ volume: 65, muted: false, ears: { volume: 100 } });
    expect(ran.slice(3)).toEqual([
      { action: "mixer.volume", input: { target: "game", value: 65 }, confirmed: true },
      { action: "mixer.mute", input: { target: "game" }, on: false, confirmed: true },
      { action: "mixer.ears-volume", input: { target: "game", value: 100 }, confirmed: true },
    ]);
    await expect(runUndo(quieter.undo!, deps.call, actions)).rejects.toThrow("has changed since then");
  });
});
