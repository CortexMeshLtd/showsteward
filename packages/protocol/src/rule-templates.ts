/**
 * Rule templates (S-16 "Start from a template"): starting rules the rule editor opens as a new,
 * unsaved rule for the streamer to finish (pick the reward, the scene, change the words). Each
 * uses only triggers, checks and actions the Core has; templates.unit.test.ts in the Core checks
 * that every one is a valid rule whose actions are all registered.
 *
 * A template may leave a blank for the streamer to fill (the scene to switch to): the editor shows
 * it as something to finish before the rule saves.
 */
import { AD_BREAK_SOON_EVENT, type ActionNode, type Condition, type Trigger, type WhileRunning } from "./rules.js";

export interface RuleTemplate {
  id: string;
  /** The menu entry, which is also the new rule's name. */
  label: string;
  /** The menu's icon name (S-16). */
  icon: "send" | "chat" | "play" | "dollar" | "obs" | "megaphone";
  triggers: Trigger[];
  conditions: Condition[];
  actions: ActionNode;
  whileRunning: WhileRunning;
}

/** An animation on the effects lane, so it never holds an alert up, without a sound. */
const fliesIn = (animation: string): ActionNode => ({ type: "action", action: "overlay.animation", params: { animation, lane: "effects", wait: false } });
const send = (text: string): ActionNode => ({ type: "action", action: "chat.send", params: { text } });
const steps = (...list: ActionNode[]): ActionNode => ({ type: "sequence", steps: list, stopOnError: false });

export const RULE_TEMPLATES: readonly RuleTemplate[] = [
  {
    id: "raid-shoutout",
    label: "Shout out whoever raids me",
    icon: "send",
    triggers: [{ event: "twitch.raid" }],
    // Twitch only allows shout-outs while the channel is live.
    conditions: [{ kind: "live", when: "live" }],
    actions: steps(send("{user} is raiding with {viewers} viewers. Thank you, and welcome in, raiders!"), {
      type: "action",
      action: "twitch.shoutout",
      params: { who: "viewer" },
    }),
    whileRunning: "queue",
  },
  {
    id: "first-chatter",
    label: "Welcome a first-time chatter",
    icon: "chat",
    triggers: [{ event: "chat.message" }],
    // The first time ShowSteward has ever seen them in the channel's chat, not their first line this stream.
    conditions: [{ kind: "firstTimeChatter" }, { kind: "live", when: "live" }],
    actions: steps(send("Welcome in, {user}! Good to see you.")),
    whileRunning: "queue",
  },
  {
    id: "go-live",
    label: "Post a message when I go live",
    icon: "play",
    triggers: [{ event: "stream.started" }],
    conditions: [],
    actions: steps(send("We're live! Grab a drink and come and say hello.")),
    whileRunning: "queue",
  },
  {
    id: "big-donation",
    label: "Celebrate a big donation",
    icon: "dollar",
    triggers: [{ event: "donation.received" }],
    conditions: [{ kind: "amount", field: "amount", min: 10, max: null, currency: null }],
    actions: steps(
      {
        type: "action",
        action: "overlay.animation",
        params: { animation: "grand-finale", lane: "effects", sound: { source: "animation", volume: 1 }, wait: false },
      },
      send("Thank you so much, {user}, for the {amount}!"),
    ),
    whileRunning: "queue",
  },
  {
    id: "obs-reward",
    label: "Change OBS scene on a reward",
    icon: "obs",
    // The streamer picks the reward (any reward until then) and the scene.
    triggers: [{ event: "twitch.reward.redeemed", reward: { id: null } }],
    conditions: [],
    actions: steps({ type: "action", action: "obs.switch-scene", params: { scene: "" } }),
    whileRunning: "queue",
  },
  // Decision record 49: each counts down and flies off by itself at zero.
  {
    id: "ad-starting",
    label: "Warn that an ad is starting",
    icon: "megaphone",
    triggers: [{ event: AD_BREAK_SOON_EVENT, before: 10 }],
    conditions: [],
    actions: steps(fliesIn("ad-starting")),
    whileRunning: "queue",
  },
  {
    id: "ad-playing",
    label: "Count down while an ad plays",
    icon: "megaphone",
    triggers: [{ event: "twitch.ad_break.started" }],
    conditions: [],
    // Twitch may start the ad a little before its time: the warning goes first, and takes this long to fly off.
    actions: steps(
      { type: "action", action: "overlay.animation.hide", params: { animation: "ad-starting" } },
      { type: "wait", ms: 600 },
      fliesIn("ad-playing"),
    ),
    whileRunning: "queue",
  },
];

export function ruleTemplate(id: string): RuleTemplate | undefined {
  return RULE_TEMPLATES.find((t) => t.id === id);
}
