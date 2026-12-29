/**
 * The assistants' tools for the mixer (decision 81), through the same `mixer.*` methods as the Studio's page. What a call
 * asks for is checked before the first part of it is done (lesson 287), and a change made of several parts is taken back
 * when one of them fails, so it is all done or none of it. The yes for switching the mixer on or off, for a new microphone
 * or capture card, and for one viewers would hear where they can't now, is asked by rule-guard.ts, in front of the methods
 * themselves; `hear` asks for all of one change together.
 *
 * tools.ts looks these runners up by name and their undo steps (runMixerUndo); nothing here uses tools.ts while it loads,
 * as the two import each other (lesson 228).
 */
import {
  MIXER_FIXED,
  MIXER_VOICE_SOUNDS,
  sameRuleData,
  type AlertAudioChange,
  type AssistantToolInput,
  type MixerApp,
  type MixerChannel,
  type MixerChoices,
  type MixerDevice,
  type MixerRemoved,
  type MixerState,
  type MixerToolName,
  type MixerUpdateParams,
} from "@showsteward/protocol";
import { ToolFailure, type CallCore, type ToolDeps, type ToolOutput } from "./tools.js";

type Change = MixerUpdateParams["change"];
type Sound = MixerState["channels"][number];
interface SceneHeard {
  scene: string;
  heard: boolean;
}

/** The volumes that work with the mixer on or off (decision 100). */
type AlertVolumes = Pick<AlertAudioChange, "alertVolume" | "effectVolume">;

/** How a change to the mixer is put back (S-26 "Undo"), while it is still as the change left it. */
export type MixerUndo =
  | { kind: "mixer-switch"; to: boolean; made: boolean }
  | { kind: "mixer-headphones"; to: MixerDevice | null; made: MixerDevice | null }
  | { kind: "mixer-change"; id: string; name: string; before: Change; made: Change; scenes: SceneHeard[]; game?: string | null }
  | { kind: "mixer-alert-volumes"; to: AlertVolumes; made: AlertVolumes; /** Only with the mixer on, which keeps them game by game. */ game?: string | null }
  | { kind: "mixer-take-out"; id: string; name: string; made: MixerChannel }
  | { kind: "mixer-put-back"; removed: MixerRemoved };

const MIXER_UNDO_KINDS: Readonly<Record<MixerUndo["kind"], true>> = {
  "mixer-switch": true,
  "mixer-headphones": true,
  "mixer-change": true,
  "mixer-alert-volumes": true,
  "mixer-take-out": true,
  "mixer-put-back": true,
};
export const isMixerUndo = (step: { kind: string }): step is MixerUndo => Object.hasOwn(MIXER_UNDO_KINDS, step.kind);

const quote = (name: string): string => `"${name}"`;
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
/** S-64's page. */
const PAGE = "#mixer";
const DEFAULT_DEVICE = "default";

const channelOf = ({ status: _status, ...channel }: Sound): MixerChannel => channel;

function soundIn(state: MixerState, ref: string): Sound {
  const found = state.channels.find((c) => c.id === ref) ?? state.channels.find((c) => same(c.name, ref));
  if (!found) throw new ToolFailure(`There is no sound called ${quote(ref)} in the mixer. get_mixer lists them.`);
  return found;
}

/** The mixer, where it can run at all. */
async function mixerNow(call: CallCore): Promise<MixerState> {
  const state = await call("mixer.get", {});
  if (!state.supported) throw new ToolFailure(state.why ?? "The mixer doesn't work on this computer.");
  return state;
}

/** A program by its file or its name: one that is open, or one of `kept`. */
function appIn(open: readonly MixerApp[], ref: string, kept: readonly MixerApp[] = []): MixerApp {
  const all = [...kept, ...open];
  const found = all.find((a) => a.exe === ref.trim().toLowerCase()) ?? all.find((a) => same(a.name, ref));
  if (!found) throw new ToolFailure(`${quote(ref)} isn't open on this PC. Ask the streamer to start it, then read get_mixer again with programs.`);
  return { exe: found.exe, name: found.name };
}

function deviceIn(choices: MixerChoices, ref: string): MixerDevice {
  const found = choices.devices.find((d) => d.id === ref) ?? choices.devices.find((d) => same(d.name, ref));
  if (!found) throw new ToolFailure(`There is no microphone or capture card called ${quote(ref)} on this PC. get_mixer lists them with programs.`);
  return found;
}

const soundView = (c: Sound, scenes: MixerState["scenes"]) => ({
  id: c.id,
  name: c.name,
  kind: c.kind,
  from: c.status.from,
  state: c.status.state,
  why: c.status.why,
  volume: c.volume,
  muted: c.muted,
  headphoneVolume: c.ears.volume,
  headphoneMuted: c.ears.muted,
  ...(c.kind === "mic" ? {} : { lowerWhileTalking: c.duck }),
  keepLevel: c.even,
  notHeardIn: scenes.filter((s) => c.silentIn.includes(s.uuid)).map((s) => s.name),
  ...(c.kind === "game" || c.kind === "music" || c.kind === "app"
    ? { apps: c.apps.map((a) => ({ program: a.exe, name: a.name, open: c.status.open.includes(a.exe) })) }
    : {}),
  // Heard here too, and taken out by the streamer on Music, Sources: not part of `apps`, which is what can be changed.
  ...(c.status.followed ? { followedApps: c.status.followed.map((a) => ({ program: a.exe, name: a.name, open: c.status.open.includes(a.exe) })) } : {}),
  ...(c.kind === "mic" || c.kind === "device" || c.device ? { device: c.device?.name ?? DEFAULT_DEVICE } : {}),
  ...(c.voice
    ? {
        voice: c.voice.preset,
        noise: c.voice.noise,
        breaths: c.voice.breaths,
        fine: c.voice.fine ?? MIXER_VOICE_SOUNDS[c.voice.preset],
      }
    : {}),
});

type ChangeArgs = AssistantToolInput<"change_mixer">;

/** What the call changes on a sound, refused in words where the sound has no such thing. Reads what can be chosen only when it has to. */
async function changeFrom(args: ChangeArgs, sound: Sound, choices: () => Promise<MixerChoices>): Promise<Change> {
  const change: Change = {};
  if (args.name !== undefined) change.name = args.name;
  if (args.volume !== undefined) change.volume = args.volume;
  if (args.muted !== undefined) change.muted = args.muted;
  if (args.headphoneVolume !== undefined || args.headphoneMuted !== undefined)
    change.ears = { volume: args.headphoneVolume ?? sound.ears.volume, muted: args.headphoneMuted ?? sound.ears.muted };
  if (args.keepLevel !== undefined) change.even = args.keepLevel;
  if (args.lowerWhileTalking !== undefined) {
    if (sound.kind === "mic") throw new ToolFailure("The microphone can't be lowered while the streamer talks. Leave lowerWhileTalking out.");
    change.duck = args.lowerWhileTalking;
  }
  if (args.apps !== undefined) {
    if (sound.kind !== "game" && sound.kind !== "music")
      throw new ToolFailure("Only the game and the music have a list of programs. addApp adds another program.");
    const known = args.apps.every((ref) => sound.apps.some((a) => a.exe === ref.toLowerCase() || same(a.name, ref)));
    const open = known ? [] : (await choices()).apps;
    const picked = args.apps.map((ref) => appIn(open, ref, sound.apps));
    change.apps = picked.filter((a, i) => picked.findIndex((b) => b.exe === a.exe) === i);
  }
  if (args.device !== undefined) {
    if (sound.kind !== "mic" && sound.kind !== "device" && sound.kind !== "game")
      throw new ToolFailure(`${quote(sound.name)} doesn't come from a microphone or a capture card.`);
    change.device = same(args.device, DEFAULT_DEVICE) ? null : deviceIn(await choices(), args.device);
  }
  if (args.voice !== undefined || args.noise !== undefined || args.breaths !== undefined || args.fine !== undefined) {
    if (!sound.voice) throw new ToolFailure("Only the microphone has a voice, noise, breaths and fine numbers.");
    const preset = args.voice ?? sound.voice.preset;
    // Another voice brings its own numbers; the same one keeps those the streamer set.
    const numbers = args.voice !== undefined ? null : sound.voice.fine;
    const own = Object.fromEntries(Object.entries(args.fine ?? {}).filter(([, value]) => value !== undefined)) as NonNullable<ChangeArgs["fine"]>;
    change.voice = {
      preset,
      noise: args.noise ?? sound.voice.noise,
      breaths: args.breaths ?? sound.voice.breaths,
      fine: Object.keys(own).length > 0 ? { ...(numbers ?? MIXER_VOICE_SOUNDS[preset]), ...own } : numbers,
    };
  }
  return change;
}

/** The scenes the call names that would change, by OBS's id for each. */
function scenesFrom(args: ChangeArgs, sound: Sound, state: MixerState): SceneHeard[] {
  if (args.heardIn === undefined) return [];
  if (state.scenes.length === 0) throw new ToolFailure("OBS isn't connected, so its scenes aren't known. Ask the streamer to open OBS.");
  const wanted = new Map<string, boolean>();
  for (const { scene, heard } of args.heardIn) {
    const found = state.scenes.find((s) => s.name === scene) ?? state.scenes.find((s) => same(s.name, scene));
    if (!found) throw new ToolFailure(`OBS has no scene called ${quote(scene)}. get_mixer lists them.`);
    wanted.set(found.uuid, heard);
  }
  return [...wanted].filter(([scene, heard]) => sound.silentIn.includes(scene) === heard).map(([scene, heard]) => ({ scene, heard }));
}

const pick = <T extends object>(from: T, keys: readonly string[]): Partial<T> =>
  Object.fromEntries(Object.entries(from).filter(([key]) => keys.includes(key))) as Partial<T>;

/** What changed, for the activity list: "volume 40, muted, heard in 1 scene fewer". */
function changeWords(before: Change, made: Change, scenes: readonly SceneHeard[]): string {
  const more = scenes.filter((s) => s.heard).length;
  const fewer = scenes.length - more;
  const count = (n: number): string => `${n} scene${n === 1 ? "" : "s"}`;
  const words = [
    made.name !== undefined ? `called ${quote(made.name)} now` : null,
    made.volume !== undefined ? `volume ${made.volume}, was ${before.volume}` : null,
    made.muted !== undefined ? (made.muted ? "muted" : "unmuted") : null,
    made.ears !== undefined ? (made.ears.muted ? "silent in your headphones" : `volume ${made.ears.volume} in your headphones`) : null,
    made.duck !== undefined ? (made.duck > 0 ? `${made.duck}% lower while you talk` : "not lowered while you talk") : null,
    made.even !== undefined ? `keep it level ${made.even ? "on" : "off"}` : null,
    made.apps !== undefined ? (made.apps.length > 0 ? `comes from ${made.apps.map((a) => a.name).join(", ")}` : "no programs") : null,
    made.device !== undefined ? `comes from ${made.device?.name ?? "the computer's default microphone"}` : null,
    made.voice ? "how it sounds" : null,
    more > 0 ? `heard in ${count(more)} more` : null,
    fewer > 0 ? `not heard in ${count(fewer)}` : null,
  ].filter(Boolean);
  const text = words.join(", ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

async function switchMixer(on: boolean, call: CallCore): Promise<ToolOutput> {
  const before = await mixerNow(call);
  const done = await call("mixer.switch", { on });
  if (!done.ok) throw new ToolFailure(done.message ?? `The mixer could not be switched ${on ? "on" : "off"}.`);
  const words = on ? "on" : "off";
  const changed = before.on !== on;
  return {
    data: { on, message: done.message },
    title: changed ? `Switched the mixer ${words}` : `The mixer was already ${words}`,
    detail: done.message,
    change: changed,
    undo: changed ? { kind: "mixer-switch", to: before.on, made: on } : null,
    open: PAGE,
  };
}

/** Where the streamer listens. ShowSteward's own music goes there too. */
async function setHeadphones(ref: string, call: CallCore): Promise<ToolOutput> {
  const { headphones: before } = await mixerNow(call);
  let device: MixerDevice | null = null;
  if (!same(ref, DEFAULT_DEVICE)) {
    const { outputs } = await call("mixer.choices", {});
    const found = outputs.find((d) => d.id === ref) ?? outputs.find((d) => same(d.name, ref));
    if (!found) throw new ToolFailure(`There are no headphones or speakers called ${quote(ref)} on this PC. get_mixer lists them with programs.`);
    device = { id: found.id, name: found.name };
  }
  const done = await call("mixer.setHeadphones", { device });
  if (!done.ok) throw new ToolFailure(done.message ?? "The headphones could not be changed.");
  const changed = !sameRuleData(before, device);
  const name = device ? quote(device.name) : "the computer's default output";
  return {
    data: { headphones: device?.name ?? DEFAULT_DEVICE, message: done.message },
    title: changed ? `Set the mixer to play to you on ${name}` : `The mixer already played to you on ${name}`,
    detail: done.message,
    change: changed,
    undo: changed ? { kind: "mixer-headphones", to: before, made: device } : null,
    open: PAGE,
  };
}

/** The Alert sounds and Effect sounds volumes: the overlay's own, so they need no mixer. */
async function setAlertVolumes(wanted: AlertVolumes, call: CallCore): Promise<ToolOutput> {
  const [before, mixer] = await Promise.all([call("alertAudio.get", {}), call("mixer.get", {})]);
  const after = await call("alertAudio.set", wanted);
  const keys = (["alertVolume", "effectVolume"] as const).filter((key) => before[key] !== after[key]);
  const names = { alertVolume: "Alert sounds", effectVolume: "Effect sounds" };
  return {
    data: { alertSounds: after.alertVolume, effectSounds: after.effectVolume, muted: after.muted },
    title: keys.length > 0 ? `Set the volume of ${keys.map((key) => names[key]).join(" and ")}` : "The alert volumes were already like that",
    detail: keys.map((key) => `${names[key]} ${after[key]}, was ${before[key]}`).join("; ") || null,
    change: keys.length > 0,
    undo:
      keys.length > 0
        ? { kind: "mixer-alert-volumes", to: pick(before, keys), made: pick(after, keys), ...(mixer.on ? { game: mixer.game?.id ?? null } : {}) }
        : null,
    open: PAGE,
  };
}

async function addSound(args: ChangeArgs, call: CallCore): Promise<ToolOutput> {
  await mixerNow(call);
  const { id } = await call(
    "mixer.add",
    args.addEverythingElse
      ? { kind: "rest" }
      : args.addApp !== undefined
        ? { kind: "app", app: appIn((await call("mixer.choices", {})).apps, args.addApp) }
        : { kind: "device", device: deviceIn(await call("mixer.choices", {}), args.addDevice!) },
  );
  const state = await call("mixer.get", {});
  const made = soundIn(state, id);
  return {
    data: { added: soundView(made, state.scenes) },
    untrusted: true,
    title: `Added ${quote(made.name)} to the mixer`,
    change: true,
    undo: { kind: "mixer-take-out", id, name: made.name, made: channelOf(made) },
    open: PAGE,
  };
}

async function takeOut(sound: Sound, call: CallCore): Promise<ToolOutput> {
  if ((MIXER_FIXED as readonly string[]).includes(sound.id)) throw new ToolFailure(`${quote(sound.name)} is always in the mixer. Mute it instead.`);
  const removed = await call("mixer.remove", { id: sound.id });
  return {
    data: { takenOut: sound.name },
    untrusted: true,
    title: `Took ${quote(sound.name)} out of the mixer`,
    change: true,
    undo: { kind: "mixer-put-back", removed },
    open: PAGE,
  };
}

/** Sets the scenes and the rest of one sound; when a part fails, what was done already is put back and the failure is told. */
async function apply(call: CallCore, id: string, change: Change, scenes: readonly SceneHeard[], back: Change): Promise<void> {
  const done: SceneHeard[] = [];
  let changed = false;
  try {
    if (Object.keys(change).length > 0) {
      await call("mixer.update", { id, change });
      changed = true;
    }
    for (const scene of scenes) {
      await call("mixer.setScene", { id, ...scene });
      done.push(scene);
    }
  } catch (err) {
    for (const { scene, heard } of done) await call("mixer.setScene", { id, scene, heard: !heard }).catch(() => undefined);
    if (changed) await call("mixer.update", { id, change: back }).catch(() => undefined);
    throw err;
  }
}

const CHANGES = [
  "name",
  "volume",
  "muted",
  "headphoneVolume",
  "headphoneMuted",
  "lowerWhileTalking",
  "keepLevel",
  "heardIn",
  "apps",
  "device",
  "voice",
  "noise",
  "breaths",
  "fine",
] as const satisfies readonly (keyof ChangeArgs)[];
const ADDS = ["addApp", "addDevice", "addEverythingElse"] as const satisfies readonly (keyof ChangeArgs)[];

export const MIXER_RUNNERS: { [N in MixerToolName]: (args: AssistantToolInput<N>, deps: ToolDeps) => Promise<ToolOutput> } = {
  async get_mixer({ programs }, { call }) {
    const [state, alerts] = await Promise.all([call("mixer.get", {}), call("alertAudio.get", {})]);
    const choices = programs && state.supported ? await call("mixer.choices", {}) : null;
    return {
      data: {
        supported: state.supported,
        on: state.on,
        running: state.running,
        why: state.why,
        headphones: { device: state.headphones?.name ?? DEFAULT_DEVICE, pluggedIn: !state.headphonesMissing },
        // The sounds' volumes, mutes, lowerWhileTalking and notHeardIn are this game's; the rest is for every game.
        game: state.game?.name ?? null,
        sounds: state.channels.map((c) => soundView(c, state.scenes)),
        alertVolumes: { alertSounds: alerts.alertVolume, effectSounds: alerts.effectVolume, muted: alerts.muted },
        scenes: state.scenes.map((s) => s.name),
        onAir: state.scenes.find((s) => s.uuid === state.onAir)?.name ?? null,
        ...(choices
          ? {
              openPrograms: choices.apps.map((a) => ({ program: a.exe, name: a.name, makingSound: a.playing })),
              devices: choices.devices.map((d) => d.name),
              outputs: choices.outputs.map((d) => d.name),
            }
          : {}),
      },
      untrusted: true,
      title: "Read the mixer",
    };
  },

  async change_mixer(args, { call, hear }) {
    const changes = CHANGES.filter((key) => args[key] !== undefined);
    const adds = ADDS.filter((key) => args[key] !== undefined);
    const volumes: AlertVolumes = {
      ...(args.alertSounds === undefined ? {} : { alertVolume: args.alertSounds }),
      ...(args.effectSounds === undefined ? {} : { effectVolume: args.effectSounds }),
    };
    const setsVolumes = Object.keys(volumes).length > 0;
    const doing = [args.on !== undefined, args.headphones !== undefined, setsVolumes, adds.length > 0, args.takeOut === true, changes.length > 0].filter(
      Boolean,
    ).length;
    if (doing === 0)
      throw new ToolFailure("Say what to change: a sound with what is new, a sound to add or take out, alertSounds or effectSounds, headphones, or on.");
    if (doing > 1 || adds.length > 1)
      throw new ToolFailure(
        "One thing in each call: switch the mixer, choose the headphones, set the alert volumes, add one sound, take one out, or change one. Nothing was done.",
      );
    if (args.on !== undefined) return switchMixer(args.on, call);
    if (args.headphones !== undefined) return setHeadphones(args.headphones, call);
    if (setsVolumes) return setAlertVolumes(volumes, call);
    if (adds.length > 0) return addSound(args, call);

    const state = await mixerNow(call);
    if (args.sound === undefined) throw new ToolFailure("Say which sound, by its id or name from get_mixer.");
    const sound = soundIn(state, args.sound);
    if (args.takeOut) return takeOut(sound, call);

    const choices = () => call("mixer.choices", {});
    const wanted = await changeFrom(args, sound, choices);
    const scenes = scenesFrom(args, sound, state);
    const was = channelOf(sound);
    const differs = (Object.keys(wanted) as (keyof Change)[]).filter((key) => !sameRuleData(was[key], wanted[key]));
    const change = pick(wanted, differs);
    const before = pick(was, differs);
    await hear?.(sound.id, change, scenes);
    await apply(call, sound.id, change, scenes, before);
    const after = await call("mixer.get", {});
    const now = soundIn(after, sound.id);
    const made = pick(channelOf(now), differs);
    const changed = differs.length > 0 || scenes.length > 0;
    return {
      data: { sound: soundView(now, after.scenes), on: after.on },
      untrusted: true,
      title: changed ? `Changed ${quote(sound.name)} in the mixer` : `${quote(sound.name)} was already like that`,
      detail: changed ? changeWords(before, made, scenes) : null,
      change: changed,
      undo: changed ? { kind: "mixer-change", id: sound.id, name: now.name, before, made, scenes, game: after.game?.id ?? null } : null,
      open: PAGE,
    };
  },
};

export const isMixerTool = (name: string): name is MixerToolName => Object.hasOwn(MIXER_RUNNERS, name);
export const runMixerTool = <N extends MixerToolName>(name: N, args: AssistantToolInput<N>, deps: ToolDeps): Promise<ToolOutput> =>
  MIXER_RUNNERS[name](args, deps);

// ---------------------------------------------------------------- undo

const OTHER_GAME = "Another game is picked now, and that change was for the game before. Pick that one again, then undo.";
const changedSince = (what: string): ToolFailure => new ToolFailure(`${what} has changed since then, so undoing this would lose that change.`);

/** Puts back a change to the mixer. Returns the toast's words. */
export async function runMixerUndo(step: MixerUndo, call: CallCore): Promise<string> {
  if (step.kind === "mixer-alert-volumes") {
    const [{ on, game }, now] = await Promise.all([call("mixer.get", {}), call("alertAudio.get", {})]);
    if (on && step.game !== undefined && step.game !== (game?.id ?? null)) throw new ToolFailure(OTHER_GAME);
    if (!sameRuleData(pick(now, Object.keys(step.made)), step.made)) throw changedSince("The volume");
    await call("alertAudio.set", step.to);
    return "The volume is as it was.";
  }
  const state = await mixerNow(call);
  switch (step.kind) {
    case "mixer-switch": {
      if (state.on !== step.made) throw new ToolFailure(`The mixer has been switched ${step.made ? "off" : "on"} since then, so it was left as it is.`);
      const done = await call("mixer.switch", { on: step.to });
      if (!done.ok) throw new ToolFailure(done.message ?? `The mixer could not be switched ${step.to ? "on" : "off"}.`);
      return `The mixer is ${step.to ? "on" : "off"} again.`;
    }
    case "mixer-headphones": {
      if (!sameRuleData(state.headphones, step.made)) throw changedSince("Where you listen");
      const done = await call("mixer.setHeadphones", { device: step.to });
      if (!done.ok) throw new ToolFailure(done.message ?? "The headphones could not be changed.");
      return `You listen on ${step.to ? quote(step.to.name) : "the computer's default output"} again.`;
    }
    case "mixer-change": {
      const sound = state.channels.find((c) => c.id === step.id);
      if (!sound) throw new ToolFailure(`${quote(step.name)} has been taken out of the mixer since then.`);
      // Volumes and scenes are kept game by game: another game's aren't what this changed (decision 82).
      const ofGame = step.scenes.length > 0 || ["volume", "muted", "duck"].some((key) => key in step.made);
      if (ofGame && step.game !== undefined && step.game !== (state.game?.id ?? null)) throw new ToolFailure(OTHER_GAME);
      const keys = Object.keys(step.made);
      const as = pick(channelOf(sound), keys);
      if (!sameRuleData(as, step.made) || step.scenes.some((s) => sound.silentIn.includes(s.scene) === s.heard)) throw changedSince(quote(sound.name));
      const scenes = step.scenes.map(({ scene, heard }) => ({ scene, heard: !heard }));
      await apply(call, step.id, step.before, scenes, step.made);
      return `${quote(step.before.name ?? sound.name)} is as it was.`;
    }
    case "mixer-take-out": {
      const sound = state.channels.find((c) => c.id === step.id);
      if (!sound) return `${quote(step.name)} has already been taken out.`;
      if (!sameRuleData(channelOf(sound), step.made)) throw changedSince(quote(sound.name));
      await call("mixer.remove", { id: step.id });
      return `${quote(sound.name)} was taken out of the mixer.`;
    }
    case "mixer-put-back": {
      const { channel } = step.removed;
      if (state.channels.some((c) => c.id === channel.id)) return `${quote(channel.name)} is back already.`;
      await call("mixer.restore", step.removed);
      return `${quote(channel.name)} is back in the mixer.`;
    }
  }
}
