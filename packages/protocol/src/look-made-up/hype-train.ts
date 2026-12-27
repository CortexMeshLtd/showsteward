/** The made-up Hype Train of the Studio's previews (O-19). */
import type { HypeTrainOnStream } from "../polls.js";
import { always, goesAndComesBack, type LookScenes, type LookStages, type LookSceneTimes } from "./scenes.js";

const train = ({ from, presses }: LookSceneTimes, over: Partial<HypeTrainOnStream> = {}): HypeTrainOnStream => ({
  id: "made-up-train",
  level: 3,
  // Never quite full: a new level is another button.
  progress: 1_240 + 90 * (presses.length % 8),
  goal: 2_000,
  endsAt: from + 222_000,
  topBits: "tin_can_tom",
  topSubs: "alexplays",
  sharedWith: [],
  kind: "regular",
  levelUpAt: null,
  ...over,
});
const running: LookScenes<HypeTrainOnStream> = always((at) => train(at), 200_000);

export const HYPE_TRAIN_STAGES = {
  usual: running,
  level: [
    { live: (at) => train(at, { progress: 1_960 }), ms: 600 },
    { live: (at) => train(at, { level: 4, progress: 120, goal: 2_600, levelUpAt: at.from }), ms: 200_000 },
  ],
  golden: always((at) => train(at, { id: "made-up-golden-train", kind: "golden_kappa" }), 200_000),
  shared: always((at) => train(at, { sharedWith: ["Rookwood", "DeeDeeBricks"] }), 200_000),
  away: goesAndComesBack(running),
} satisfies LookStages<HypeTrainOnStream>;
