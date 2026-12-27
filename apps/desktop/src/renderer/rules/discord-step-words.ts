/**
 * The rule editor's words for the Post to Discord step (decision record 34, S-17-discord), in Add a step's group
 * "Lights and other apps", in rules and commands: its row folded, what a new one starts with, what isn't finished,
 * and why it is greyed. Kept apart from rule-words.ts, which asks here first for this action.
 */
import { DISCORD_ACTION, DISCORD_PING_WORDS, discordStepSchema, type ActionNode, type DiscordStep } from "@showsteward/protocol";

type ActionStep = Extract<ActionNode, { type: "action" }>;

export const DISCORD_STEP_TITLE = "Post to Discord";
/** Why the step is greyed in Add a step while Discord isn't connected (S-17-discord), as Hue's and Home Assistant's say it. */
export const DISCORD_NOT_CONNECTED = "Connect Discord first, in Integrations.";
/** S-17-discord: what the step does in a rehearsal and in Test this rule. */
export const DISCORD_STEP_LISTED = "In a rehearsal and in Test this rule it is only listed, not posted. Test posts it now, for real.";

/** The step's params, read leniently: what can't be read takes the default. */
export function discordStepOf(params: Record<string, unknown>): DiscordStep {
  const read = discordStepSchema.safeParse(params);
  if (read.success) return read.data;
  const parts = Object.fromEntries(Object.entries(params).filter(([key, value]) => discordStepSchema.safeParse({ [key]: value }).success));
  return discordStepSchema.parse(parts);
}

const clip = (text: string, max: number): string => {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
};

/** "pings nobody", "pings @everyone", "pings everyone online (@here)", "pings a role". */
export function pingWords(step: Pick<DiscordStep, "ping">): string {
  switch (step.ping) {
    case "nobody":
      return "pings nobody";
    case "everyone":
      return "pings @everyone";
    case "here":
      return "pings everyone online (@here)";
    case "role":
      return "pings a role";
  }
}

/** The Who gets pinged choices, as S-47 has them. */
export const DISCORD_STEP_PINGS = (Object.keys(DISCORD_PING_WORDS) as DiscordStep["ping"][]).map((value) => ({ value, label: DISCORD_PING_WORDS[value] }));

/** The folded line: "“Thanks {user}!” · pings nobody". */
export function discordStepLine(params: Record<string, unknown>): string {
  const s = discordStepOf(params);
  return s.words.trim() ? `“${clip(s.words, 80)}” · ${pingWords(s)}` : "No words yet";
}

export function discordStepTitle(node: ActionStep): string | null {
  return node.action === DISCORD_ACTION ? DISCORD_STEP_TITLE : null;
}

/** The step's line under its title; undefined for other actions. */
export function discordStepDetail(node: ActionStep): string | undefined {
  return node.action === DISCORD_ACTION ? discordStepLine(node.params) : undefined;
}

/** The step in "In plain words"; undefined for other actions. */
export function discordPlainWords(node: ActionNode): string | undefined {
  if (node.type !== "action" || node.action !== DISCORD_ACTION) return undefined;
  const s = discordStepOf(node.params);
  return s.words.trim() ? `post “${clip(s.words, 60)}” to Discord` : "post to Discord";
}

/** What a new step starts with: no words, pinging nobody. */
export function discordNewParams(action: string): Record<string, unknown> | undefined {
  return action === DISCORD_ACTION ? { ...discordStepSchema.parse({}) } : undefined;
}

/** What is missing before the step can run, or null. */
export function discordActionGap(node: ActionStep): string | null {
  if (node.action !== DISCORD_ACTION) return null;
  const s = discordStepOf(node.params);
  if (!s.words.trim()) return "Type the words to post.";
  if (s.ping === "role" && s.role === null) return "Paste the role's id, under Who gets pinged.";
  return null;
}

/** Add a step's item, greyed with its reason while Discord isn't connected (`why` null: it can be chosen). */
export function discordMenuItems(
  installed: ReadonlySet<string>,
  why: string | null,
): { action: string; label: string; isNew: boolean; unavailable?: string }[] {
  return installed.has(DISCORD_ACTION) ? [{ action: DISCORD_ACTION, label: DISCORD_STEP_TITLE, isNew: true, ...(why ? { unavailable: why } : {}) }] : [];
}
