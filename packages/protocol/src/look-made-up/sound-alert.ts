/** The made-up plays of the Studio's previews of a sound alert's look (O-30): the streamer's own words, never a viewer's name. */
import type { SoundAlertPlace } from "../sounds.js";
import { SOUNDS_LIMITS } from "../sounds.js";
import { LONG_NAME, type LookMadeUp, type MadeUpAt } from "../look-steps.js";
import { cardMadeUp, always, goesAndComesBack, type LookScenes, type LookStages } from "./scenes.js";

/** An alerts stage's `soundSample` (packages/player/src/sounds/small-alert.ts). */
export interface SoundAlertMadeUp {
  /** Another one is another play. */
  readonly id: string;
  readonly user: string;
  readonly text: string;
  readonly name: string;
  readonly place: SoundAlertPlace;
}
type Played = Pick<SoundAlertMadeUp, "id" | "user" | "name">;

/** Each in its turn, for "Another sound". */
const PLAYED: readonly (readonly [string, string])[] = [
  ["tin_can_tom", "#airhorn"],
  ["mossy_owl", "#bonk"],
  ["DeeDeeBricks", "#tada"],
  ["Rookwood", "#drumroll"],
];
const usual: LookScenes<Played> = always(({ from, presses }) => {
  const [user, name] = PLAYED[presses.length % PLAYED.length]!;
  return { id: `made-up-${from}-${presses.length}`, user, name };
});
const STAGES = {
  usual,
  long: always(({ from }) => ({ id: `made-up-long-${from}`, user: LONG_NAME, name: `#${"the-longest-name-there-is".slice(0, SOUNDS_LIMITS.name)}` })),
  away: goesAndComesBack(usual),
} satisfies LookStages<Played>;

const played = cardMadeUp("soundSample", STAGES);
/** S-58's own words, where the sounds' settings aren't known. */
const WORDS = "{user} played {sound}";

export const SOUND_ALERT_MADE_UP: LookMadeUp = {
  ...played,
  live(at: MadeUpAt) {
    const now = (played.live(at) as { soundSample: Played | null }).soundSample;
    if (!now) return { soundSample: null };
    const { text = "", name = now.name, place = "top-left" } = at.sound ?? {};
    const filled = (text.trim() || WORDS).replace(/\{(user|sound|count)\}/g, (_all, word: string) =>
      word === "user" ? now.user : word === "sound" ? name : "12",
    );
    return { soundSample: { ...now, name, text: filled.trim(), place } satisfies SoundAlertMadeUp };
  },
};
