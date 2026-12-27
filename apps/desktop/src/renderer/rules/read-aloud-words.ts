/**
 * The rule editor's words for Read aloud (decision record 40, S-17 "Read aloud", marked New):
 * reading a message aloud with a voice on this PC, and skipping what is being read. Kept apart from
 * rule-words.ts, which asks here first for these actions.
 */
import { defaultReadAloudStep, READ_ALOUD_ACTION, READ_ALOUD_SKIP_ACTION, type ActionNode, type ReadAloudStep } from "@showsteward/protocol";

type ActionStep = Extract<ActionNode, { type: "action" }>;

export const READ_ALOUD_ACTIONS: readonly string[] = [READ_ALOUD_ACTION, READ_ALOUD_SKIP_ACTION];

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A step's params as the card edits them; missing fields take the defaults, as the Core reads them. */
export function readAloudStepOf(params: Record<string, unknown>): ReadAloudStep {
  const base = defaultReadAloudStep();
  return {
    voice: typeof params.voice === "string" ? params.voice : null,
    speed: typeof params.speed === "number" ? params.speed : base.speed,
    volume: typeof params.volume === "number" ? params.volume : base.volume,
    read: params.read === "words" ? "words" : "message",
    text: typeof params.text === "string" ? params.text : "",
  };
}

/** "Read their message aloud", `Read "Thanks, {user}!" aloud`, "Skip what is being read aloud". Null for other actions. */
export function readAloudStepTitle(node: ActionStep): string | null {
  if (node.action === READ_ALOUD_SKIP_ACTION) return "Skip what is being read aloud";
  if (node.action !== READ_ALOUD_ACTION) return null;
  const step = readAloudStepOf(node.params);
  return step.read === "words" && step.text.trim() ? `Read "${clip(step.text.trim(), 60)}" aloud` : "Read their message aloud";
}

/** The small line under a step's title. Undefined for other actions. */
export function readAloudStepDetail(node: ActionStep): string | null | undefined {
  if (node.action === READ_ALOUD_SKIP_ACTION) return "Readings waiting for their turn still play";
  if (node.action !== READ_ALOUD_ACTION) return undefined;
  return "Waits for any alert in front of it, then reads";
}

/** What a new step starts with: the usual voice and speed, full volume, their message. Undefined for other actions. */
export function readAloudNewParams(action: string, usualSpeed: number): Record<string, unknown> | undefined {
  if (action === READ_ALOUD_SKIP_ACTION) return {};
  if (action !== READ_ALOUD_ACTION) return undefined;
  return { ...defaultReadAloudStep({ usualSpeed }), minAmount: null };
}

/** What is plainly not finished in one of these steps, or null. */
export function readAloudActionGap(node: ActionStep): string | null {
  if (node.action !== READ_ALOUD_ACTION) return null;
  const step = readAloudStepOf(node.params);
  return step.read === "words" && !step.text.trim() ? "Type the words to read aloud." : null;
}

/** S-17 "Add an action", On stream: both marked New. */
export const READ_ALOUD_MENU = [
  { action: READ_ALOUD_ACTION, label: "Read aloud", isNew: true },
  { action: READ_ALOUD_SKIP_ACTION, label: "Skip what is being read aloud", isNew: true },
] as const;
