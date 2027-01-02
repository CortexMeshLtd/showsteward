/** The Mixer page's settings and buttons, by the words on them, for the stories with no page. */
import { FINE_ROWS, fineOf, voiceName, VOICES, withFine } from "../../../../apps/desktop/src/renderer/mixer/mixer-format.js";
import type { MixerSampleWhat } from "../../../../packages/protocol/src/index.js";
import { aSwitch, button, buttonLike, setting } from "../../run/by-name.js";
import type { Client, World } from "../../run/world.js";
import { changes, mixerNow, mixerSound, type MixerSound } from "../shared/mixer.js";

const MIC = "Microphone";
export type Voice = NonNullable<MixerSound["voice"]>;
export const voiceNow = async (world: World): Promise<Voice> => (await mixerSound(world, MIC)).voice!;
export const setsVoice = async (world: World, change: Partial<Voice>): Promise<unknown> =>
  changes(world, MIC, { voice: { ...(await voiceNow(world)), ...change } });
/** Another voice brings its own numbers. */
export async function choosesVoice(world: World, name: string): Promise<unknown> {
  const voice = VOICES.find((one) => one.name === name);
  if (!voice) throw new Error(`There is no voice "${name}". There are: ${VOICES.map((one) => one.name).join(" · ")}`);
  return setsVoice(world, { preset: voice.id, fine: null });
}
export const itsVoice = async (world: World): Promise<string> => voiceName((await voiceNow(world)).preset);

/** "+3 dB", "75%", "90 Hz". */
const numberIn = (words: string): number => (words === "Off" ? 0 : Number(/[−-]?[\d.]+/.exec(words)![0].replace("−", "-")));
for (const { title, key, words } of FINE_ROWS)
  setting(title, {
    get: async (world) => words(fineOf(await voiceNow(world))[key]),
    set: async (world, to) => setsVoice(world, withFine(await voiceNow(world), { [key]: numberIn(to) })),
  });

const mic = async (client: Client) => (await client.request("mixer.get", {})).channels.find(({ kind }) => kind === "mic")!;
const ofMic = (
  words: string,
  get: (sound: MixerSound) => boolean,
  change: (sound: MixerSound, on: boolean) => Partial<Pick<MixerSound, "even" | "voice">>,
): void =>
  aSwitch(
    words,
    async (client) => get(await mic(client)),
    async (client, on) => {
      const now = await mic(client);
      return client.request("mixer.update", { id: now.id, change: change(now, on) });
    },
  );
ofMic(
  "Remove background noise",
  ({ voice }) => voice!.noise,
  ({ voice }, noise) => ({ voice: { ...voice!, noise } }),
);
ofMic(
  "Take out breaths",
  ({ voice }) => voice!.breaths,
  ({ voice }, breaths) => ({ voice: { ...voice!, breaths } }),
);
/** On the side of my game, on the page: what I choose first there. */
aSwitch(
  "Keep it level",
  async (client) => (await client.request("mixer.get", {})).channels.find(({ kind }) => kind === "game")!.even,
  async (client, even) => {
    const { channels } = await client.request("mixer.get", {});
    return client.request("mixer.update", { id: channels.find(({ kind }) => kind === "game")!.id, change: { even } });
  },
);
ofMic(
  "Keep my voice level",
  ({ even }) => even,
  (_now, even) => ({ even }),
);

aSwitch(
  "Split music channel",
  async (client) => (await client.request("mixer.get", {})).splitMusic,
  (client, on) => client.request("mixer.setSplit", { on }),
);
export const DEFAULT_OUTPUT = "the computer's default output";
setting("Listen on", {
  get: async (world) => (await mixerNow(world)).headphones?.name ?? DEFAULT_OUTPUT,
  set: async (world, name) => {
    if (name !== DEFAULT_OUTPUT) await world.sound.has(name);
    const client = await world.client();
    const { outputs } = await client.request("mixer.choices", {});
    return client.request("mixer.setHeadphones", { device: outputs.find((one) => one.name === name) ?? null });
  },
});

const restart = async (world: World): Promise<unknown> => (await world.client()).request("mixer.restart", {});
button("Start it again", restart);
for (const words of ["Put it in", "Put it in them"]) button(words, async (world) => (await world.client()).request("mixer.repair", {}));

const sample = (words: string, what: MixerSampleWhat): void => button(words, async (world) => (await world.client()).request("mixer.sample", { what }));
sample("Record 5 seconds and listen", "mic");
sample("Play again", "again");
sample("Preview mix", "mix");
sample("Stop", "stop");

/** Beside a sound, under "Your headphones". */
for (const [words, muted] of [
  [/^Silence (.+) in your headphones$/, true],
  [/^Hear (.+) in your headphones$/, false],
] as const)
  buttonLike(words, async (world, name) => changes(world, name, { ears: { ...(await mixerSound(world, name)).ears, muted } }));
