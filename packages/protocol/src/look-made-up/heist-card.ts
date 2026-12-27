/** The made-up heist of the Studio's previews (O-28): its crew, and who gets away. */
import { POINTS_SAMPLE_PEOPLE as P } from "../points-overlay.js";
import type { HeistOnStream } from "../points-on-stream.js";
import { always, goesAndComesBack, type LookScenes, type LookStages, type LookSceneTimes } from "./scenes.js";

type Card = NonNullable<HeistOnStream>;

const HEIST = { id: "made-up-heist", currency: "Coins" } as const;
/** Who joins next, in turn; after them the crew stays as it is. */
const JOINING = [
  { user: P.rookwood, bet: 300 },
  { user: P.deedee, bet: 250 },
  { user: P.neighbour, bet: 50 },
  { user: P.kettle, bet: 400 },
  { user: P.peat, bet: 150 },
  { user: P.brick, bet: 1_200 },
];

const gathering = ({ from, presses }: LookSceneTimes, gone = 18_000): Card => ({
  ...HEIST,
  phase: "gathering",
  startedAt: from - gone,
  endsAt: from + 60_000 - gone,
  crew: [...JOINING.slice(0, presses.length).toReversed(), { user: P.mossy, bet: 200 }, { user: P.alexplays, bet: 1_000 }, { user: P.tom, bet: 500 }],
  joinLine: "!heist 100",
});
const running: LookScenes<Card> = always((at) => gathering(at), 30_000);

export const HEIST_CARD_STAGES = {
  usual: running,
  last: always((at) => gathering({ ...at, presses: [] }, 51_000), 8_000),
  ended: always(
    ({ from }) => ({
      ...HEIST,
      phase: "result",
      gotAway: [
        { user: P.alexplays, bet: 1_000, won: 2_000 },
        { user: P.rookwood, bet: 300, won: 600 },
        { user: P.mossy, bet: 200, won: 400 },
      ],
      caught: [
        { user: P.tom, bet: 500 },
        { user: P.deedee, bet: 250 },
        { user: P.neighbour, bet: 50 },
      ],
      showUntil: from + 3_600_000,
    }),
    3_500_000,
  ),
  nobody: always(
    ({ from }) => ({
      ...{ ...HEIST, phase: "result", gotAway: [] },
      caught: [
        { user: P.mossy, bet: 200 },
        { user: P.alexplays, bet: 1_000 },
        { user: P.tom, bet: 500 },
      ],
      showUntil: from + 3_600_000,
    }),
    3_500_000,
  ),
  away: goesAndComesBack(running),
} satisfies LookStages<Card>;
