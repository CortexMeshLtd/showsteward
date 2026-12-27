import { oneOf, type LookMadeUp } from "../look-steps.js";

const WORDS = ["Back in five minutes", "Building a hat shop"] as const;
const LONG = "Tonight we are moving the whole village one block to the left, and nobody is allowed to ask why until it is done";

export const TEXT_MADE_UP: LookMadeUp = {
  viewers: false,
  live({ props, steps }) {
    const step = steps.at(-1);
    if (step) return { text: step.id === "long" ? LONG : oneOf(WORDS, step.n) };
    return props.text === undefined || props.text === null || props.text === "" ? { text: "Your words here" } : null;
  },
};
