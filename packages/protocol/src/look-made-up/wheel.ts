/** Made-up spins (O-25) and a made-up emote wall (O-12) for the Studio's previews (decision 96). */
import { cardMadeUp, always, goesAndComesBack, type LookScenes, type LookStages } from "./scenes.js";
import type { LookMadeUp } from "../look-steps.js";
import { WHEEL_TIMES, type WheelOnStream } from "../wheels.js";

/** `stopped`: it stands where it landed for as long as it is there (packages/player/src/widgets/wheel.ts). */
interface MadeUpSpin {
  readonly spin: WheelOnStream;
  readonly stopped: boolean;
}
const CHOICES = ["Nether trip", "Hydrate", "Ten press-ups", "Sing a song", "Hard mode", "Swap hats"];
const NEVER = "Build the next house using only the blocks that chat picks, one block at a time";
const spin = (from: number, choices: readonly string[], more: Partial<WheelOnStream> = {}): WheelOnStream => ({
  id: `made-up-${from}-${choices.length}`,
  wheel: "What next",
  choices: choices.map((label, i) => ({ label, shares: i === 2 ? 2 : 1 })),
  landed: 1,
  spot: 0.4,
  turns: 5,
  by: "tin_can_tom",
  startedAt: from,
  test: false,
  ...more,
});
/** Each in its turn, for "Spin it again". */
const LANDS = [3, 0, 4, 2] as const;
const TURNING_MS = WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs;
const stopped = (choices: readonly string[]): LookScenes<MadeUpSpin> => always(({ from }) => ({ spin: spin(from, choices), stopped: true }));

const spins = cardMadeUp<MadeUpSpin>("made", {
  usual: always(({ from, presses }) =>
    presses.length === 0
      ? { spin: spin(from, CHOICES), stopped: true }
      : {
          spin: spin(presses.at(-1)!, CHOICES, { landed: LANDS[presses.length % LANDS.length]!, id: `made-up-${from}-again-${presses.length}` }),
          stopped: false,
        },
  ),
  many: stopped(Array.from({ length: 24 }, (_, i) => `Choice ${i + 1}`)),
  long: stopped([NEVER, NEVER, ...CHOICES.slice(2)]),
  // It comes back as one comes on stream: in, round, and then it stands.
  away: [
    { live: ({ from }) => ({ spin: spin(from, CHOICES), stopped: true }), ms: 300 },
    { live: () => null, ms: 1_600 },
    ...always<MadeUpSpin>(({ from }) => ({ spin: spin(from, CHOICES), stopped: false })),
  ],
} satisfies LookStages<MadeUpSpin>);

export const WHEEL_MADE_UP: LookMadeUp = {
  viewers: true,
  live(at) {
    const { made } = spins.live(at) as { made: MadeUpSpin | null };
    // It turns as it would on stream, and then stands where it landed until something else is pressed.
    return made ? { spin: made.spin, stopped: made.stopped || at.now >= made.spin.startedAt + TURNING_MS } : { spin: null };
  },
  next(at) {
    const { made } = spins.live(at) as { made: MadeUpSpin | null };
    const lands = made && !made.stopped ? made.spin.startedAt + TURNING_MS + 1 - at.now : 0;
    return lands > 0 ? lands : (spins.next?.(at) ?? null);
  },
};

/** An emote wall's `sample` (packages/player/src/widgets/emote-wall.ts): emotes go on floating, and with `combo` a combo of as many people is there too. */
interface MadeUpEmotes {
  readonly combo: number | null;
}
const floating: LookScenes<MadeUpEmotes> = always(({ presses }) => ({ combo: presses.length === 0 ? null : 2 + presses.length }));
export const EMOTE_WALL_MADE_UP = cardMadeUp<MadeUpEmotes>("sample", {
  usual: floating,
  away: [{ live: () => ({ combo: 4 }), ms: 1_500 }, ...goesAndComesBack(floating)],
} satisfies LookStages<MadeUpEmotes>);
