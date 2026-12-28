import type { LookKind } from "../widget-look-rules.js";

/** End credits (O-26). A group's names are lines inside its {names} (LookItem.lines), as there can be thousands. */
export const END_CREDITS_LOOK = {
  texts: {
    first: "The big line at the top",
    last: "The big line of the last card",
    time: "The small line of the last card, with the next stream's time. Empty when there is none",
  },
  vars: {
    "--length": "How many seconds the names take to roll, from the speed you chose",
    "--passed": "How many of those had gone when this HTML came on. Start the roll there with a delay of calc(var(--passed) * -1s)",
    "--names": "How many names there are",
    "--share": "How much of its time has gone while it is .still, from 0 to 1, told once a second: for a boxful at a time",
  },
  classes: {
    rolling: "On the widget while the names roll",
    still: "On the widget as well while they roll, when this PC is set to show less movement",
    over: "On the widget once they have all gone by, for the last card",
  },
  lists: {
    group: {
      texts: { label: 'The group\'s heading: "New followers"', names: "Everybody in it, each on a line of their own" },
      vars: {},
      classes: {
        followers: "On the new followers",
        subscribers: "On the subscribers",
        gifted: "On those who gifted subs",
        supporters: "On those who donated or cheered",
        raids: "On the raids",
        mods: "On your mods",
        music: "On the tracks that played",
        chatters: "On everybody who chatted",
      },
    },
  },
} as const satisfies LookKind;
