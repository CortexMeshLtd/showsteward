/**
 * "Does this viewer follow the channel?", for every command only followers may use (S-13) and all that asks alike. Twitch
 * answers one viewer at a time, so an answer is kept for a minute and asks for the same viewer made meanwhile share one:
 * a viewer typing the same command over and over costs one request, not one each time.
 */
import type { FollowerCheck } from "../engine/index.js";
import { steadyNow, type Clock } from "../ports/index.js";

export const FOLLOWER_ANSWER_MS = 60_000;
/** Viewers remembered, the newest kept. */
const MAX_ANSWERS = 2_000;

/** `ask` resolves undefined when it can't tell: that is never kept. `channel`: whose followers, so another account starts afresh. */
export function createFollowerCheck(deps: { ask: FollowerCheck; channel: () => string | null; clock: Clock }): FollowerCheck {
  const steady = steadyNow(deps.clock);
  const answers = new Map<string, { until: number; answer: Promise<boolean | undefined> }>();
  return (userId) => {
    const key = `${deps.channel() ?? ""}:${userId}`;
    const kept = answers.get(key);
    if (kept && steady() < kept.until) return kept.answer;
    answers.delete(key);
    const entry = { until: Infinity, answer: deps.ask(userId) };
    answers.set(key, entry);
    if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value as string);
    const forget = (): void => {
      if (answers.get(key) === entry) answers.delete(key);
    };
    entry.answer.then((follows) => (follows === undefined ? forget() : void (entry.until = steady() + FOLLOWER_ANSWER_MS)), forget);
    return entry.answer;
  };
}
