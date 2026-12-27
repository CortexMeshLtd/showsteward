import { END_CREDITS_SAMPLE, endCreditsSeconds, endCreditsSettings, type EndCreditsOnStream } from "../end-credits.js";
import { lastStep, LONG_NAME, type LookMadeUp } from "../look-steps.js";
import { NEXT_STREAM_MADE_UP } from "./times.js";

const FIRST = ["mossy", "quiet", "tin", "paper", "copper", "sleepy", "marble", "windy", "amber", "tiny"];
const SECOND = ["owl", "harbour", "kettle", "lantern", "badger", "teapot", "otter", "meadow", "biscuit", "acorn", "ferry", "puffin"];
const crowd = (count: number, from: number): { name: string; detail: string }[] =>
  Array.from({ length: count }, (_, i) => ({ name: `${FIRST[(from + i) % FIRST.length]!}_${SECOND[(from + i * 7) % SECOND.length]!}${from + i}`, detail: "" }));

const MANY: EndCreditsOnStream = {
  ...END_CREDITS_SAMPLE,
  followers: crowd(60, 1),
  subscribers: crowd(40, 100).map((s, i) => ({ ...s, detail: `${i + 1} months` })),
  chatters: crowd(120, 200),
};
const LONG: EndCreditsOnStream = {
  ...END_CREDITS_SAMPLE,
  followers: [{ name: LONG_NAME, detail: "" }, ...END_CREDITS_SAMPLE.followers],
  music: [{ name: "The Night We Lost the Map and Found the Better Way Home", detail: "Hold Music Heroes with the Northern Arcade Brass Band" }],
};

export const END_CREDITS_MADE_UP: LookMadeUp = {
  viewers: true,
  live(at) {
    const { props, steps } = at;
    const people = lastStep(steps, "many", "long")?.id;
    const credits = people === "many" ? MANY : people === "long" ? LONG : END_CREDITS_SAMPLE;
    const seconds = endCreditsSeconds(credits, endCreditsSettings(props));
    const step = steps.at(-1);
    return {
      credits,
      ...NEXT_STREAM_MADE_UP.live({ ...at, steps: [] }),
      run: step?.n ?? 0,
      // With some names on show already, but for "From the top"; or all gone by.
      from: step?.id === "start" ? 0 : step?.id === "over" ? seconds : Math.round(seconds * 0.35),
    };
  },
};
