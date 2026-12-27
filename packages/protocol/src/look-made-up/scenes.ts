/**
 * How the made-up stages of the cards that come and go are written down (./cards.ts). Each is played by the clock, a scene
 * at a time, so a draw is closed, then shuffles, and only then has a winner.
 */
import type { LookMadeUp, LookStepId, MadeUpAt } from "../look-steps.js";

/** When a scene began, and when each press of "more" was. */
export interface LookSceneTimes {
  readonly from: number;
  readonly presses: readonly number[];
}
export interface LookScene<T> {
  /** How long it lasts. The last scene plays again after it, so a clock never stands at 0:00; left out, it stays. */
  readonly ms?: number;
  /** What the card is told, as it would be on stream. Null: nothing to show, so the card goes. */
  readonly live: (at: LookSceneTimes) => T | null;
}
export type LookScenes<T> = readonly [LookScene<T>, ...LookScene<T>[]];
/** `usual`: before anything is tried, and carrying on with each press of "more". The others are steps by their names. */
export type LookStages<T> = Readonly<{ usual: LookScenes<T>; away: LookScenes<T> } & Partial<Record<Exclude<LookStepId, "more" | "away">, LookScenes<T>>>>;

/** The card, over and over. */
export const always = <T>(live: LookScene<T>["live"], ms?: number): LookScenes<T> => [ms === undefined ? { live } : { live, ms }];
/** It goes, and comes back as it was before anything was tried. */
export function goesAndComesBack<T>([{ live, ms }]: LookScenes<T>): LookScenes<T> {
  const usual: LookScene<T>["live"] = ({ from }) => live({ from, presses: [] });
  return [{ live: usual, ms: 300 }, { live: () => null, ms: 1_600 }, ...always(usual, ms)];
}

/** `prop`: the setting the Core puts this kind's card in. */
export function cardMadeUp<T>(prop: string, stages: LookStages<T>): LookMadeUp {
  /** The scene there is now, and how long it still has. */
  const sceneAt = ({ steps, since, now, began = since, pressed = [] }: MadeUpAt) => {
    const id = steps.at(-1)?.id;
    const others = steps.findLastIndex((s) => s.id !== "more") + 1;
    const presses = steps.slice(others).map((_, i) => pressed[others + i] ?? since);
    // One another kind has is this one's usual.
    const scenes = (id && id !== "more" && stages[id]) || stages.usual;
    let from = presses.length === 0 ? since : others === 0 ? began : presses[0]!;
    for (const [i, scene] of scenes.entries()) {
      if (scene.ms === undefined) return { scene, from, presses, left: null };
      if (i === scenes.length - 1) from += Math.max(0, Math.floor((now - from) / scene.ms)) * scene.ms;
      if (now < from + scene.ms) return { scene, from, presses, left: from + scene.ms - now };
      from += scene.ms;
    }
    throw new Error("The last scene plays again, or stays");
  };
  return {
    viewers: true,
    live(at) {
      const { scene, from, presses } = sceneAt(at);
      return { [prop]: scene.live({ from, presses }) };
    },
    next: (at) => sceneAt(at).left,
  };
}
