/**
 * Firebot's "Text to speech" effect as a Read aloud step (decision record 40).
 * The Firebot importer (settings-import/firebot.ts) gives a command whose effects include Firebot's TTS
 * ("firebot:tts") this step, so a streamer's !tts carries over and reads with the usual voice
 * (Firebot's voices are Windows' and are not matched by name).
 *
 * "$arg[all]" or "$args" alone (what Firebot's own !tts uses) becomes "the message"; other text
 * becomes words, with the variables both apps have put in a command's form ({user}, and {input} for
 * the words after the command).
 * A Firebot variable ShowSteward has no match for is left out of the words, not read out as "$...".
 */
import { defaultReadAloudStep, READ_ALOUD_LIMITS, type ReadAloudStep } from "@showsteward/protocol";

/** The parts of Firebot's TTS effect that carry over. */
export interface FirebotTtsEffect {
  readonly type?: string;
  readonly text?: unknown;
}

const WHOLE_MESSAGE = /^\s*\$(?:arg\[all\]|args|arg\[1-\])\s*$/i;
const VARIABLES: readonly [RegExp, string][] = [
  [/\$(?:username|user|userDisplayName)\b/gi, "{user}"],
  [/\$(?:arg\[all\]|args|chatMessage)/gi, "{input}"],
];

export function firebotTtsToReadAloud(effect: FirebotTtsEffect): ReadAloudStep {
  const step = defaultReadAloudStep();
  const text = typeof effect.text === "string" ? effect.text : "";
  if (!text.trim() || WHOLE_MESSAGE.test(text)) return { ...step, read: "message", text: "" };
  let words = text;
  for (const [pattern, to] of VARIABLES) words = words.replace(pattern, to);
  words = words
    .replace(/\$[A-Za-z]+(?:\[[^\]]*\])?/g, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, READ_ALOUD_LIMITS.maxTextLength);
  return words ? { ...step, read: "words", text: words } : { ...step, read: "message", text: "" };
}
