/** The made-up giveaway of the Studio's previews (O-32, O-33), with a draw of its own: no real one is ever near a preview. */
import { GIVEAWAY_DRAW_MS, type GiveawayOnStream } from "../giveaways.js";
import { always, goesAndComesBack, type LookScenes, type LookStages, type LookSceneTimes } from "./scenes.js";

type Card = NonNullable<GiveawayOnStream>;
type Phase<P extends Card["phase"]> = Extract<Card, { phase: P }>;

const NAMES = ["Peat_and_Moss", "DeeDeeBricks", "new_neighbour", "mossy_owl", "tin_can_tom", "alexplays", "Rookwood", "Kettle_Kat", "brick_by_brick"];
const WINNER = "mossy_owl";
const RUN = { id: "made-up-giveaway", prize: "Elden Ring key (Steam)", test: false } as const;
const COUNT = 214;

const open = ({ from, presses }: LookSceneTimes, over: Partial<Phase<"open">> = {}): Card => {
  const entered = presses.map((at, i) => ({ name: NAMES[(i + 3) % NAMES.length]!, at }));
  return {
    ...RUN,
    phase: "open",
    openedAt: from - 108_000,
    endsAt: from + 192_000,
    count: COUNT + presses.length,
    last: [
      ...entered.toReversed(),
      { name: NAMES[0]!, at: from - 2_000 },
      { name: NAMES[1]!, at: from - 6_000 },
      { name: NAMES[2]!, at: from - 11_000 },
      { name: NAMES[7]!, at: from - 19_000 },
      { name: NAMES[8]!, at: from - 34_000 },
    ].slice(0, 5),
    enter: { command: "!join", reward: "Enter the giveaway", word: null },
    who: "Followers only",
    ...over,
  };
};
const winner = (from: number): Phase<"winner"> => ({ ...RUN, phase: "winner", winner: WINNER, claimUntil: from + 60_000, place: 1, of: 1 });
const drawing = (from: number, onWheel: boolean): Phase<"drawing"> => ({
  ...{ ...RUN, phase: "drawing", count: COUNT, shuffle: NAMES, winner: WINNER, startedAt: from },
  onWheel,
});
const running: LookScenes<Card> = always((at) => open(at), 170_000);

export const GIVEAWAY_CARD_STAGES = {
  usual: running,
  last: always((at) => open(at, { openedAt: at.from - 291_000, endsAt: at.from + 9_000 }), 8_000),
  draw: [
    { live: () => ({ ...RUN, phase: "closed", count: COUNT }), ms: 1_500 },
    { live: ({ from }) => drawing(from, false), ms: GIVEAWAY_DRAW_MS },
    { live: ({ from }) => winner(from), ms: 50_000 },
  ],
  wheel: always(({ from }) => drawing(from, true)),
  accepted: always(({ from }) => ({ ...RUN, phase: "accepted", winner: WINNER, place: 1, of: 1, showUntil: from + 3_600_000 }), 3_500_000),
  long: always(
    (at) =>
      open(at, {
        id: "made-up-long-giveaway",
        prize: "A signed copy of the big book of bridges that nearly held up",
        last: [
          { name: "the_one_who_builds_bridge", at: at.from - 1_000 },
          { name: "somebody_with_a_long_name", at: at.from - 8_000 },
        ],
      }),
    170_000,
  ),
  away: goesAndComesBack(running),
} satisfies LookStages<Card>;
