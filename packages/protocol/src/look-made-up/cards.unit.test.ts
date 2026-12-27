import { describe, expect, it } from "vitest";
import { chatHighlightMessageSchema } from "../chat-highlight.js";
import { GIVEAWAY_LIMITS, giveawayOnStreamSchema } from "../giveaways.js";
import { LOOK_STEPS, type LookStepId, type MadeUpAt } from "../look-steps.js";
import { heistOnStreamSchema } from "../points-on-stream.js";
import { hypeTrainOnStreamSchema, POLL_LIMITS, pollOnStreamSchema, PREDICTION_LIMITS, predictionOnStreamSchema } from "../polls.js";
import { LOOK_TYPES } from "../widget-look-rules.js";
import { lookTestSchema } from "../widget-looks.js";
import { CARDS_MADE_UP } from "./cards.js";
import { isLookCardType, type LookCardType } from "./index.js";

const START = 1_000_000;
const SCHEMAS = {
  poll: pollOnStreamSchema.strict(),
  prediction: predictionOnStreamSchema.strict(),
  "hype-train": hypeTrainOnStreamSchema.strict(),
  "chat-highlight": chatHighlightMessageSchema,
  "giveaway-card": giveawayOnStreamSchema,
  "heist-card": heistOnStreamSchema,
};
const TYPES = LOOK_TYPES.filter(isLookCardType);
type Card = Record<string, unknown> | null;

/** The preview `now`, where it came at START and these were pressed since. */
const at = (now: number, ...pressed: [LookStepId, number][]): MadeUpAt => ({
  ...{ props: {}, now, began: START, since: pressed.at(-1)?.[1] ?? START, pressed: pressed.map((p) => p[1]) },
  steps: pressed.map(([id], i) => ({ n: i + 1, id })),
  card: { artwork: true, artist: true, requestText: "" },
});
const card = (type: LookCardType, when: MadeUpAt): Card => Object.values(CARDS_MADE_UP[type].live(when)!)[0] as Card;

/** Everything a step shows in `ms`, a scene at a time. */
function played(type: LookCardType, step: LookStepId | null, ms: number): { after: number; card: Card }[] {
  const seen = [];
  for (let now = START; now <= START + ms;) {
    const when = at(now, ...(step ? [[step, START] as [LookStepId, number]] : []));
    seen.push({ after: now - START, card: card(type, when) });
    const next = CARDS_MADE_UP[type].next!(when);
    if (next === null) break;
    expect(next).toBeGreaterThan(0);
    now += next;
  }
  return seen;
}

describe("the made-up data of the cards that come and go", () => {
  it("is what the Core sends each card, within Twitch's and ShowSteward's own limits, and never a test", () => {
    expect(TYPES.toSorted()).toEqual(Object.keys(SCHEMAS).toSorted());
    for (const type of TYPES)
      for (const step of [null, ...LOOK_STEPS])
        for (const { card: shown } of played(type, step, 600_000)) {
          if (shown === null) continue;
          expect(SCHEMAS[type].safeParse(shown).error, `${type} ${step}`).toBeUndefined();
          expect(shown.test ?? false, `${type} ${step}`).toBe(false);
        }
    const longest = (type: LookCardType, list: string): [number, number, number] => {
      const { question, prize, [list]: items } = card(type, at(START, ["long", START])) as Record<string, unknown>;
      const titles = (items as { title?: string; name?: string }[]).map((i) => (i.title ?? i.name)!.length);
      return [String(question ?? prize).length, titles.length, Math.max(...titles)];
    };
    const within = ([words, items, item]: [number, number, number], most: [number, number, number]) => {
      expect([words <= most[0], items <= most[1], item <= most[2]], JSON.stringify([words, items, item])).toEqual([true, true, true]);
      // Near enough to the most there can be to be worth trying.
      expect([words >= most[0] - 8, item >= most[2] - 1], JSON.stringify([words, item])).toEqual([true, true]);
    };
    within(longest("poll", "choices"), [POLL_LIMITS.question, POLL_LIMITS.maxChoices, POLL_LIMITS.choice]);
    within(longest("prediction", "outcomes"), [PREDICTION_LIMITS.question, PREDICTION_LIMITS.maxOutcomes, PREDICTION_LIMITS.outcome]);
    within(longest("giveaway-card", "last"), [GIVEAWAY_LIMITS.prize, 10, 25]);
  });

  it("plays the draw as the Core would: closed, the shuffle, and only then the winner", () => {
    const seen = played("giveaway-card", "draw", 20_000);
    expect(seen.map((s) => [s.after, s.card!.phase])).toEqual([
      [0, "closed"],
      [1_500, "drawing"],
      [6_500, "winner"],
    ]);
    expect(seen[1]!.card!.startedAt).toBe(START + 1_500);
    expect(Object.keys(seen[0]!.card!)).not.toContain("winner");
  });

  it("goes and comes back, and never leaves a clock at 0:00", () => {
    for (const type of TYPES) {
      expect(
        played(type, "away", 2_000).map((s) => s.card !== null),
        type,
      ).toEqual([true, false, true]);
      for (let now = START; now < START + 900_000; now += 1_000) {
        const { endsAt, locksAt } = card(type, at(now)) as { endsAt?: number; locksAt?: number };
        expect(endsAt ?? locksAt ?? Infinity, type).toBeGreaterThan(now + 9_000);
      }
    }
  });

  it("carries on from one press of the first button to the next, each with its own time, and starts again for another", () => {
    const one = at(START + 5_000, ["more", START + 5_000]);
    const two = at(START + 9_000, ["more", START + 5_000], ["more", START + 9_000]);
    expect(card("giveaway-card", two)).toMatchObject({ count: 216, endsAt: START + 192_000 });
    const last = (when: MadeUpAt): unknown[] => card("giveaway-card", when)!.last as unknown[];
    expect(last(two).slice(1, 3)).toEqual(last(one).slice(0, 2));
    const other = START + 20_000;
    expect(card("giveaway-card", at(other, ["more", START + 5_000], ["last", other]))).toMatchObject({ endsAt: other + 9_000 });
    expect(card("giveaway-card", at(other + 10, ["last", START], ["more", other], ["more", other + 10]))).toMatchObject({
      count: 216,
      endsAt: other + 192_000,
    });
    // The same button again plays it again.
    expect(card("giveaway-card", at(START + 7_000, ["draw", START], ["draw", START + 7_000]))!.phase).toBe("closed");
  });

  it("is asked for by name only, so a preview has no room for a viewer's words or a real draw", () => {
    const asked = (step: unknown): boolean => lookTestSchema.safeParse({ steps: [step] }).success;
    expect(asked({ id: "draw", n: 1 })).toBe(true);
    expect(asked({ id: "alexplays won", n: 1 })).toBe(false);
    expect(asked({ id: "draw", n: 1, winner: "alexplays" })).toBe(false);
    // One another kind has is this one's usual.
    expect(card("poll", at(START, ["golden", START]))).toEqual(card("poll", at(START)));
  });
});
