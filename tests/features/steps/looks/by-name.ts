/** What the buttons of the looks area do, by the words on them. */
import { button } from "../../run/by-name.js";
import { stopsCountdown } from "../shared/countdowns.js";

button("Stop on …", (world, on) => stopsCountdown(world, on!));
