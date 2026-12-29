import type { LookKind } from "../widget-look-rules.js";

/**
 * The emote wall (O-12). Which emotes float, how many and for how long is ShowSteward's; the HTML is one floating emote and
 * the burst of a combo, so they can move in any way at all.
 */
export const EMOTE_WALL_LOOK = {
  texts: {},
  vars: { "--size": "How big the streamer has set an emote to be, in px" },
  classes: {},
  lists: {
    emote: {
      texts: {
        emote:
          "The emote, put in as an img with the class ss-picture. An emoji is words with .ss-picture and .ss-emoji, and one whose picture can't be had is its name with .ss-picture and .ss-tile",
      },
      vars: {
        "--left": "Where it comes up, from 0 to 92, in hundredths of the wall's width",
        "--drift": "How far it drifts to the side on its way, in px. Below 0 is to the left",
        "--seconds": "How long it is there, in seconds",
        "--passed": "How many of those had gone when this HTML came on. Start its way up there with a delay of calc(var(--passed) * -1s)",
        "--chance": "A number from 0 to 1, another for each emote, for anything that should differ from one to the next",
      },
      classes: { gathering: "For its last 0.5 seconds, when a combo of it starts and it goes into the burst" },
    },
    combo: {
      texts: {
        emote: "The emote several people sent at once, as in the list of emotes",
        name: "Its name",
        times: '"×8"',
        people: '"8 people at once"',
      },
      vars: { "--people": "How many people have sent it" },
      classes: { "no-label": "While the words under it are switched off", going: "For the 0.5 seconds it takes to go" },
    },
  },
} as const satisfies LookKind;
