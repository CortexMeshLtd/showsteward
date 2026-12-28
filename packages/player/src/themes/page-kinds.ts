/**
 * What the kinds only ShowSteward draws (PAGE_KINDS) tell their HTML, for whoever writes a theme: LOOK_KINDS has the rest.
 * `slots`: where the theme puts what the widget itself draws, `<slot name="picture">`. `gives`: the CSS variables that
 * reads, which the theme sets on anything the slot is in.
 */
import type { LookFields } from "@showsteward/protocol";
import type { PageKind } from "./theme-html.js";

export interface PageKindWords extends LookFields {
  readonly slots: Readonly<Record<string, string>>;
  readonly gives: Readonly<Record<`--${string}`, string>>;
}

export const PAGE_KIND_WORDS = {
  /** O-07. */
  image: {
    texts: { label: "The words under the picture. Often empty" },
    vars: {},
    classes: { framed: "While it is set to be on a card. Without it, the picture is alone" },
    slots: { picture: "The picture, of any shape: keep it inside with max-width, max-height and object-fit" },
    gives: {},
  },
  /** O-25. Its slot is as big as what it is in, so that is what has to be round. */
  wheel: {
    texts: {
      label: '"alexplays spun", the wheel\'s name, or "Giveaway winner"',
      result: "What it landed on. Empty until it has",
      test: '"Test" when it is one',
    },
    vars: {},
    classes: {
      coming: "From the moment it comes in. Not on a page that loads while it turns",
      spinning: "While it turns",
      landed: "Once it has landed, and while it goes after that",
      going: "For the 0.4 seconds it takes to go",
    },
    slots: { wheel: "The wheel that turns, with the choices on it, and none of what stands still over it: the pointer, the hub" },
    gives: {
      "--wheel-first": "Every other slice has one of three colours, turn about",
      "--wheel-second": "The second of them",
      "--wheel-third": "The third",
      "--wheel-between": "The slices between those",
      "--wheel-on-first": "The words on each of the four",
      "--wheel-on-second": "",
      "--wheel-on-third": "",
      "--wheel-on-between": "",
    },
  },
  /** O-12: the burst in the middle of the emote wall, when several people send the same one. */
  "emote-combo": {
    texts: { name: "The emote's name", times: '"×8"', people: '"8 people at once"' },
    vars: { "--people": "How many people have sent it" },
    classes: { "no-label": "While the words under it are switched off", going: "For the 0.5 seconds it takes to go" },
    slots: { emote: "The emote" },
    gives: { "--ss-ewall-size": "How wide and high the emote is", "--tile": "The colour behind its name, where its picture won't load" },
  },
  /** O-31. */
  sounds: {
    texts: { name: "The sound's name with its #", by: "Who played it", still: "In place of the video in the Studio's previews. Empty on stream" },
    vars: {
      "--length": "How long the video is, in seconds",
      "--share": "How far in it starts, from 0 to 1",
      "--at": "The same in seconds, for the animation of .playing",
    },
    classes: {
      framed: "While it is set to be on a card. Without it, the video is alone",
      fill: "While the video is to fill the box, cropped",
      "no-caption": "While the words under it are switched off",
      playing: "From the moment it plays",
      sample: "In the Studio's previews, where nothing plays",
    },
    slots: { video: "The video: object-fit contain, or cover with .fill. Never stretched" },
    gives: {},
  },
  /** O-05 and O-06. Its page is the corner it is in: it goes at the bottom left, with 46px round it for a glow. */
  "name-tag": {
    texts: { name: "Who it was", verb: '"used" or "redeemed"', what: "The command, such as !hype, or the reward's name" },
    vars: {},
    classes: { command: "For a command", reward: "For a reward" },
    slots: {},
    gives: {},
  },
  /** O-14. Its page is the whole stage. */
  replay: {
    texts: { at: 'How far it has got: "0:12"', length: 'How long it is: "0:20"' },
    vars: { "--share": "How far it has got, from 0 to 1", "--wipe": "How long it takes to come in, and to go, in seconds" },
    classes: { "coming-in": "While it comes in", "on-show": "Between the two", "going-out": "While it goes" },
    slots: { video: "The clip, to cover the whole stage" },
    gives: {},
  },
} as const satisfies Record<PageKind, PageKindWords>;
