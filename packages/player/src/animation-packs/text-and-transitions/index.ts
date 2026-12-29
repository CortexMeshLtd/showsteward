/** Text and transitions (S-A01, S-10, decision record 49), in the catalogue's order. */
import { adPlaying, adStarting } from "./ad-breaks.js";
import { bigHeadline } from "./big-headline.js";
import { curtainWipe } from "./curtain-wipe.js";
import { lowerThird } from "./lower-third.js";
import { namePop } from "./name-pop.js";
import { stinger } from "./stinger.js";
import { ticker } from "./ticker.js";
import { wipe } from "./wipe.js";

export const TEXT_AND_TRANSITIONS = {
  "name-pop": namePop,
  ticker,
  wipe,
  stinger,
  "lower-third": lowerThird,
  "big-headline": bigHeadline,
  "curtain-wipe": curtainWipe,
  "ad-starting": adStarting,
  "ad-playing": adPlaying,
};
