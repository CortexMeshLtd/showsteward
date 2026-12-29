import type { LookKind } from "../widget-look-rules.js";

/** The name tag (O-05, O-06): who used a command or redeemed a reward, in the corner while its animation plays. */
export const NAME_TAG_LOOK = {
  texts: { name: "Who it was", verb: '"used" or "redeemed"', what: "The command, such as !hype, or the reward's name" },
  vars: {},
  classes: { command: "For a command", reward: "For a reward" },
  lists: {},
} as const satisfies LookKind;

/** The box it is drawn in on a 1920 x 1080 stream, px: the bottom left corner, with 46 px round it for a glow (player.css .ss-anim-tag). */
export const NAME_TAG_BOX = { width: 1244, height: 300 } as const;
