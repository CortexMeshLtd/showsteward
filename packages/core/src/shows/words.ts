/** What the running order says about the things a part does: when one didn't work (D-42), and what "Try this part" did (S-38). */
import type { ActionFailure, ActionNode } from "../engine/index.js";
import { leavesOf, type ActionLeaf } from "./kinds.js";

const FAILED: Readonly<Record<string, string>> = {
  "obs.switch-scene": "The scene didn't change.",
  "obs.recording": "The recording didn't change.",
  "chat.send": "The chat message wasn't sent.",
  "chat.command-reply": "The chat message wasn't sent.",
  "twitch.set-title": "The title didn't change.",
  "twitch.set-category": "The category didn't change.",
  "music.play": "The music didn't start.",
  "music.control": "The music didn't change.",
  "overlay.animation": "The animation didn't play.",
  "sound.play": "The sound didn't play.",
  "read-aloud": "It wasn't read aloud.",
  "rule.run": "The rule didn't run.",
  "twitch.poll.start": "The poll didn't start.",
  "twitch.prediction.start": "The prediction didn't start.",
  "twitch.clip": "The clip wasn't made.",
  "twitch.shoutout": "The shout-out wasn't sent.",
  "web.request": "The web request didn't work.",
  "program.run": "The program didn't run.",
  "discord.post": "The Discord post wasn't sent.",
};

const text = (value: unknown, max = 80): string => {
  const s = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** "The scene didn't change." `label`: the action's name in the rule editor. */
export function failedTitle(action: string, label: string | undefined, together: boolean): string {
  if (together) return "The title and category didn't change.";
  return FAILED[action] ?? (label ? `This didn't work: ${label}.` : "This didn't work.").slice(0, 200);
}

export interface Names {
  label(action: string): string | undefined;
  rule(id: string): string | undefined;
  playlist(id: string): string | undefined;
}

function leafWords({ action, params }: ActionLeaf, names: Names): string {
  switch (action) {
    case "obs.switch-scene":
      return `Switch OBS to "${text(params.scene)}"`;
    case "chat.send":
      return `Send in chat: "${text(params.text, 160)}"`;
    case "twitch.set-title":
      return `Change the title to "${text(params.title, 140)}"${params.category === undefined ? "" : ` and the category to ${text(params.category)}`}`;
    case "twitch.set-category":
      return `Change the category to ${text(params.category)}`;
    case "music.play": {
      const name = typeof params.playlist === "string" ? names.playlist(params.playlist) : undefined;
      return name ? `Play "${text(name)}"` : "Play music";
    }
    case "rule.run": {
      const name = typeof params.rule === "string" ? names.rule(params.rule) : undefined;
      return name ? `Run "${text(name)}"` : "Run a rule";
    }
    default:
      return names.label(action) ?? action;
  }
}

/** One thing a part does, in words: 'Switch OBS to "Gameplay"'. */
export function thingWords(tree: ActionNode, names: Names): string {
  const words = leavesOf(tree).map(({ node }) => leafWords(node, names));
  if (words.length > 0) return words.join(". ").slice(0, 300);
  return tree.type === "wait" ? "Wait a moment" : "Nothing";
}

/** Why an action failed, for a part: the actions are the rule engine's, and so are their words. What "Run another rule" says is about that rule. */
export const forAPart = ({ action, reason }: Pick<ActionFailure, "action" | "reason">): string =>
  action === "rule.run" ? reason : reason.replace(/\b(this|the) rule\b/g, "this part");
