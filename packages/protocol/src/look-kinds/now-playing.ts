import type { LookKind } from "../widget-look-rules.js";

/** Now playing (O-04). Its cover is a picture the overlay page hands over (LookPiece). */
export const NOW_PLAYING_LOOK = {
  texts: {
    title: "The track's name",
    artist: "Who it is by. Empty when that isn't known, or is off",
    requested: 'Who asked for it: "Requested by mossy_owl". Empty when nobody did',
    cover: "The track's picture. Nothing is there for a track without one",
  },
  vars: {},
  classes: {
    new: "On the widget for a second as a track comes in",
    leaving: "On the widget for the last 0.4 seconds, as the track tucks away",
    artwork: "On the widget while Show artwork is on",
    test: "On the widget for the sample track of Show it now",
    "at-left": "On the widget when it is at the left of the stream",
    "at-right": "On the widget when it is at the right of the stream",
    "at-top": "On the widget when it is in the top half of the stream",
  },
  lists: {},
} as const satisfies LookKind;
