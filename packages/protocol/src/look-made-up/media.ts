/** Made-up data for the kinds with a picture or a video (decision 96), and for the name tag of who set an animation off. */
import { LONG_NAME, lastStep, oneOf, type LookMadeUp } from "../look-steps.js";
import { always, cardMadeUp, goesAndComesBack, type LookScenes, type LookStages } from "./scenes.js";

/** The streamer's own picture and words; a made-up picture only where none is chosen (the overlay server's own, widgets/image.ts). */
export const IMAGE_MADE_UP: LookMadeUp = {
  viewers: false,
  live({ props, steps }) {
    const step = lastStep(steps, "long", "none");
    if (props.asset && !step) return null;
    return {
      ...(props.asset ? {} : { sample: true }),
      ...(step ? { label: step.id === "long" ? "The prize of the night, for whoever finds the village first" : "" } : {}),
    };
  },
};

/** A Sounds widget's `sample` (packages/player/src/widgets/sounds.ts). */
interface SoundPlayed {
  readonly name: string;
  readonly by: string;
}
const PLAYED = [
  { name: "#bonk", by: "tin_can_tom" },
  { name: "#airhorn", by: "mossy_owl" },
  { name: "#tada", by: "DeeDeeBricks" },
] as const satisfies readonly SoundPlayed[];
const video: LookScenes<SoundPlayed> = always(({ presses }) => oneOf(PLAYED, presses.length + 1));
export const SOUNDS_MADE_UP = cardMadeUp<SoundPlayed>("sample", {
  usual: video,
  long: always(() => ({ name: "#the-longest-name-there-is", by: LONG_NAME })),
  away: goesAndComesBack(video),
} satisfies LookStages<SoundPlayed>);

/** A stage's `tagSample` (packages/player/src/animation/name-tags.ts). */
export interface NameTagMadeUp {
  /** Another one is another tag. */
  readonly id: string;
  readonly kind: "command" | "reward";
  readonly name: string;
  readonly what: string;
}
const TAGS = [
  { kind: "command", name: "tin_can_tom", what: "!hype" },
  { kind: "reward", name: "Rookwood", what: "Hydrate!" },
  { kind: "command", name: "mossy_owl", what: "!lurk" },
  { kind: "reward", name: "DeeDeeBricks", what: "Pick the next song" },
] as const satisfies readonly Omit<NameTagMadeUp, "id">[];
const tag: LookScenes<NameTagMadeUp> = always(({ from, presses }) => ({ id: `made-up-${from}-${presses.length}`, ...oneOf(TAGS, presses.length + 1) }));
export const NAME_TAG_MADE_UP = cardMadeUp<NameTagMadeUp>("tagSample", {
  usual: tag,
  long: always(({ from }) => ({ id: `made-up-long-${from}`, kind: "reward", name: LONG_NAME, what: "Choose what we build next, whatever it is" })),
  away: goesAndComesBack(tag),
} satisfies LookStages<NameTagMadeUp>);

/** A stage's `replaySample` (packages/player/src/animation/replay.ts). */
export interface ReplayMadeUp {
  /** Another one comes in from the start. */
  readonly id: string;
  /** How far it has got, and how long it is, in seconds. */
  readonly at: number;
  readonly length: number;
  /** It is on its way out. */
  readonly going?: true;
}
const replay = (from: number, at = 12): ReplayMadeUp => ({ id: `made-up-${from}`, at, length: 20 });
export const REPLAY_MADE_UP = cardMadeUp<ReplayMadeUp>("replaySample", {
  usual: always(({ from, presses }) => (presses.length === 0 ? replay(from) : replay(presses.at(-1)!, 0))),
  away: [
    { live: ({ from }) => replay(from), ms: 900 },
    { live: ({ from }) => ({ ...replay(from - 900), going: true }), ms: 500 },
    { live: () => null, ms: 1_200 },
    ...always<ReplayMadeUp>(({ from }) => replay(from)),
  ],
} satisfies LookStages<ReplayMadeUp>);
