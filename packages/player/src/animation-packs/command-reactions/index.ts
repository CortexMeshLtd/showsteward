/** Command reactions (S-A01, O-05, O-06, S-14, S-16): short ones for chat commands and rewards, in the catalogue's order. */
import { clap } from "./clap.js";
import { fail } from "./fail.js";
import { ggStamp } from "./gg-stamp.js";
import { hypeBurst } from "./hype-burst.js";
import { lurk } from "./lurk.js";
import { standUp } from "./stand-up.js";
import { waterBreak } from "./water-break.js";
import { wave } from "./wave.js";

export const COMMAND_REACTIONS = {
  "hype-burst": hypeBurst,
  "gg-stamp": ggStamp,
  lurk,
  "water-break": waterBreak,
  fail,
  clap,
  "stand-up": standUp,
  wave,
};
