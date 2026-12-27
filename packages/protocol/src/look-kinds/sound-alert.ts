/**
 * What the small alert of a sound a viewer played gives HTML of its own (decisions 66 and 72; O-30). It plays from the top
 * each time, as an alert does, so its moments and times have the names an alert's have.
 */
import type { LookKind } from "../widget-look-rules.js";

export const SOUND_ALERT_LOOK = {
  texts: {
    name: "Who played it",
    sound: "The sound's name with its #, such as #airhorn",
    line: "The whole line, as you worded it for the sound",
  },
  vars: {
    "--alert-length": "How long it shows, in seconds: 4s",
    "--alert-in": "How long it takes to come in, in seconds",
    "--alert-out": "How long before its end .going-out comes on, in seconds",
  },
  classes: {
    "coming-in": "While it comes in, for the first 0.3 seconds",
    "on-show": "Between coming in and going out",
    "going-out": "For the last 0.3 seconds. The built-in one doesn't use it",
    "at-bottom": "When it shows at the bottom of the stream. It is put in its corner by itself",
    test: "While it is only a test",
  },
  lists: {
    piece: {
      texts: { words: "A piece of the line, in the order they are read" },
      vars: {},
      classes: { name: "On the viewer's name", sound: "On the sound's name" },
    },
  },
} as const satisfies LookKind;

/** Its way in and out, ms: the built-in one takes as long to come in, and then is gone at once. */
export const SOUND_ALERT_WAY = { inMs: 300, outMs: 300 } as const;
/**
 * The box its HTML is drawn in, px: as wide as the built-in one may be on a 1920 px stream (46%), with 46 px round it for a
 * glow, and room for two lines. player.css puts it in its corner (.ss-sound-look).
 */
export const SOUND_ALERT_BOX = { width: 975, height: 300 } as const;
