/**
 * What the kinds that show a picture or a video of the streamer's own give their HTML (decision 96): the image (O-07), a
 * sound's video (O-31) and an instant replay (O-14). The HTML says where the picture or the video goes, and how it is cut and
 * framed; the file itself, and a video's playing and its sound, stay the app's.
 */
import type { LookKind } from "../widget-look-rules.js";

export const IMAGE_LOOK = {
  texts: {
    label: "The words under the picture. Often empty",
    picture: "The picture, put in as an img with the class ss-picture. It may be of any shape: keep it inside with max-width, max-height and object-fit",
  },
  vars: {},
  classes: { framed: "While it is set to be on a card. Without it, the picture is alone" },
  lists: {},
} as const satisfies LookKind;

export const SOUNDS_LOOK = {
  texts: {
    name: "The sound's name with its #",
    by: "Who played it",
    still: "Words in place of the video in the Studio's previews. Empty on stream",
    video: "The video, put in with the class ss-video: object-fit contain, or cover with .fill. ShowSteward plays it, sound and all",
  },
  vars: {
    "--length": "How long the video is, in seconds",
    "--share": "How far in it starts, from 0 to 1",
    "--at": "How far it had got when .playing came on, in seconds: a bar's delay is calc(var(--at) * -1s)",
  },
  classes: {
    framed: "While it is set to be on a card. Without it, the video is alone",
    fill: "While the video is set to fill the box, cropped",
    "no-caption": "While the words under it are switched off",
    playing: "From the moment it plays",
    sample: "In the Studio's previews, where nothing plays",
  },
  lists: {},
} as const satisfies LookKind;

export const REPLAY_LOOK = {
  texts: {
    at: 'How far it has got: "0:12"',
    length: 'How long it is: "0:20"',
    video: "The clip, put in with the class ss-video. Its box is the whole stream",
  },
  vars: {
    "--share": "How far it has got, from 0 to 1",
    "--wipe": "How long it takes to come in, and to go, in seconds",
  },
  classes: {
    "coming-in": "While it comes in, for the first 0.5 seconds",
    "on-show": "Between coming in and going",
    "going-out": "While it goes, for the last 0.5 seconds",
  },
  lists: {},
} as const satisfies LookKind;
