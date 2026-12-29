/** Celebrations (S-A01, S-10): full-screen effects with a name in the middle, in the catalogue's order. */
import { balloonRise } from "./balloon-rise.js";
import { confettiBurst } from "./confetti-burst.js";
import { fireworks } from "./fireworks.js";
import { goldRain } from "./gold-rain.js";
import { grandFinale } from "./grand-finale.js";
import { heartFlood } from "./heart-flood.js";
import { heartShower } from "./heart-shower.js";
import { spotlightSweep } from "./spotlight-sweep.js";
import { streamerCannons } from "./streamer-cannons.js";

export const CELEBRATIONS = {
  "confetti-burst": confettiBurst,
  fireworks,
  "balloon-rise": balloonRise,
  "spotlight-sweep": spotlightSweep,
  "streamer-cannons": streamerCannons,
  "gold-rain": goldRain,
  "heart-flood": heartFlood,
  "grand-finale": grandFinale,
  "heart-shower": heartShower,
};
