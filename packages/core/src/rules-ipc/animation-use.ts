/**
 * Choosing what plays an animation (mock-up S-A11), for the rules that have no form of their own
 * here, and the screen's "Test first".
 *
 * - `rules.useAnimation`: a channel point reward, a timed message or a rule of the streamer's own
 *   plays an animation. Every "overlay.animation" step in its actions plays the new one; a rule
 *   with none gets one as its first step, which carries on without waiting (as a command's does), on
 *   the Full-screen effects lane for a reward, else the Alerts lane. Null takes every animation step out. Alerts and commands are refused here: an
 *   alert's is a theme's pick (`themeAlerts.pick`), and a command's is in its form (`commands.save`), which keeps
 *   the reply right. Given a Twitch reward instead of a rule (S-A11 lists rewards made on
 *   Twitch or by another app too), its reward rule changes, or, when it has none, one is added:
 *   named after the reward, triggered when it is redeemed, playing the animation.
 * - `rules.testAnimation`: plays an animation once on the overlay, marked as a test, at once, as a
 *   rule would play it: an alert's lines and sound (with the animation as if it
 *   were picked), or another rule's animation step with its sample event's words.
 *   Without a rule, the animation's own sample words. Nothing is saved; nothing reaches Twitch or OBS.
 *   One that stays until hidden (S-A02 Lower third) holds like the real thing, until it is hidden
 *   (`animations.hide`) or for an hour (holdTestPlay).
 */
import {
  ANIMATION_FEED_EVENTS,
  COUNTDOWN_VARIABLE,
  samplesOf,
  withoutAnimationSound,
  type ActionNode,
  type AnimationPlayPayload,
  type AnimationPlayTag,
  type AppMethodHandlers,
  type RuleKind,
  type RuleTestAnimationResult,
  type RuleUseAnimationResult,
  type StreamEvent,
} from "@showsteward/protocol";
import { alertSampleEvent, type Alerts } from "../alerts/index.js";
import { alertsIpcError } from "../alerts-ipc/index.js";
import { eventVariables, renderTemplate, RuleStoreError, type Rule, type RuleStore } from "../engine/index.js";
import { IpcMethodError } from "../ipc/index.js";
import {
  ANIMATION_ACTION_NAME,
  buildAnimationPlay,
  countdownTo,
  findAnimation,
  holdTestPlay,
  parseAnimationParams,
  playTag,
  publishOrThrow,
  widgetEvent,
  type AnimationLookups,
  type FoundAnimation,
  type HeldPlays,
} from "../overlay/index.js";
import type { Clock, Schedule } from "../ports/index.js";
import { rulesIpcError } from "./rules-ipc.js";
import { ruleSampleEvent, type SampleCatalogue } from "./sample.js";

export type AnimationUseMethod = "rules.useAnimation" | "rules.testAnimation";

/**
 * A new animation step, with its own sound, not holding up the rule's next step. A command's or a
 * reward's goes on the Full-screen effects lane ("Big command and reward animations", S-18; O-06:
 * reward effects share the commands' track, with the name tag); the rest on the Alerts lane.
 */
export function newAnimationStep(animation: string, kind: RuleKind): ActionNode {
  return {
    type: "action",
    action: ANIMATION_ACTION_NAME,
    params: { animation, lane: kind === "command" || kind === "reward" ? "effects" : "alerts", sound: { source: "animation", volume: 1 }, wait: false },
  };
}

const isPlay = (node: ActionNode): node is Extract<ActionNode, { type: "action" }> => node.type === "action" && node.action === ANIMATION_ACTION_NAME;

/** Every animation id a tree plays, in order, once each. */
export function animationsIn(node: ActionNode): string[] {
  const out: string[] = [];
  const walk = (n: ActionNode): void => {
    if (isPlay(n)) {
      if (typeof n.params.animation === "string" && !out.includes(n.params.animation)) out.push(n.params.animation);
      return;
    }
    if (n.type === "sequence") n.steps.forEach(walk);
    else if (n.type === "parallel") n.branches.forEach(walk);
    else if (n.type === "random") n.choices.forEach((c) => walk(c.action));
    else if (n.type === "first") {
      n.cases.forEach((c) => walk(c.action));
      if (n.otherwise) walk(n.otherwise);
    }
  };
  walk(node);
  return out;
}

/** Every animation step plays `animation` instead. */
function replaceIn(node: ActionNode, animation: string): ActionNode {
  if (isPlay(node)) return { ...node, params: { ...node.params, animation } };
  switch (node.type) {
    case "sequence":
      return { ...node, steps: node.steps.map((s) => replaceIn(s, animation)) };
    case "parallel":
      return { ...node, branches: node.branches.map((b) => replaceIn(b, animation)) };
    case "random":
      return { ...node, choices: node.choices.map((c) => ({ ...c, action: replaceIn(c.action, animation) })) };
    case "first":
      return {
        ...node,
        cases: node.cases.map((c) => ({ ...c, action: replaceIn(c.action, animation) })),
        otherwise: node.otherwise ? replaceIn(node.otherwise, animation) : null,
      };
    default:
      return node;
  }
}

const EMPTY: ActionNode = { type: "sequence", steps: [], stopOnError: false };

/** The tree without its animation steps; null when nothing is left of a node. */
function withoutPlays(node: ActionNode): ActionNode | null {
  if (isPlay(node)) return null;
  switch (node.type) {
    case "sequence":
      return { ...node, steps: node.steps.map(withoutPlays).filter((s): s is ActionNode => s !== null) };
    case "parallel":
      return { ...node, branches: node.branches.map(withoutPlays).filter((b): b is ActionNode => b !== null) };
    case "random": {
      const choices = node.choices.flatMap((c) => {
        const action = withoutPlays(c.action);
        return action ? [{ ...c, action }] : [];
      });
      return choices.length > 0 ? { ...node, choices } : null;
    }
    case "first":
      // A case keeps its place (its conditions still decide that nothing else runs), now doing nothing.
      return {
        ...node,
        cases: node.cases.map((c) => ({ ...c, action: withoutPlays(c.action) ?? EMPTY })),
        otherwise: node.otherwise ? withoutPlays(node.otherwise) : null,
      };
    default:
      return node;
  }
}

/** A rule's actions playing `animation` (every animation step, or a new first step), or with no animation (null). */
export function withRuleAnimation(actions: ActionNode, animation: string | null, kind: RuleKind): ActionNode {
  if (animation === null) return withoutPlays(actions) ?? EMPTY;
  if (animationsIn(actions).length > 0) return replaceIn(actions, animation);
  const step = newAnimationStep(animation, kind);
  if (actions.type === "sequence") return { ...actions, steps: [step, ...actions.steps] };
  return { type: "sequence", steps: [step, actions], stopOnError: false };
}

/** The first animation step's params in a tree, if any. */
function firstPlayParams(node: ActionNode): Record<string, unknown> | null {
  if (isPlay(node)) return node.params;
  const children =
    node.type === "sequence"
      ? node.steps
      : node.type === "parallel"
        ? node.branches
        : node.type === "random"
          ? node.choices.map((c) => c.action)
          : node.type === "first"
            ? [...(node.otherwise ? [node.otherwise] : []), ...node.cases.map((c) => c.action)]
            : [];
  for (const child of children) {
    const found = firstPlayParams(child);
    if (found) return found;
  }
  return null;
}

/**
 * The reward rule a Twitch reward starts, if there is one: the first of kind "reward" triggered by
 * that reward alone, when it is redeemed or (S-15 "I'll approve each one") when it is accepted.
 */
export function rewardRuleFor(rules: readonly Rule[], rewardId: string): Rule | undefined {
  return rules.find(
    (r) =>
      r.kind === "reward" && r.triggers.some((t) => (t.event === "twitch.reward.redeemed" || t.event === "twitch.reward.updated") && t.reward?.id === rewardId),
  );
}

export interface AnimationUseDeps {
  rules: Pick<RuleStore, "get" | "update" | "add" | "list">;
  alerts: Pick<Alerts, "previewUse">;
  /** Where animations (built-in and the streamer's own) and sounds are found. */
  lookups: AnimationLookups;
  /** The bus's catalogue, for rules' sample events. */
  catalogue: SampleCatalogue;
  /** Publishes to the overlay feed. A returned `{ ok: false, error }` counts as a failure. */
  publish: (event: StreamEvent) => unknown;
  newId: () => string;
  clock: Clock;
  /** The overlay's held plays, so a test of one that stays until hidden can be hidden. */
  held: HeldPlays;
  /** For the hour a held test may stay. Default: real timers. */
  schedule?: Schedule;
}

const bad = (message: string): IpcMethodError => new IpcMethodError("bad_request", message);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createAnimationUseHandlers(deps: AnimationUseDeps): Pick<AppMethodHandlers, AnimationUseMethod> {
  const now = (): number => deps.clock.now().getTime();
  const ruleOf = (id: string): Rule => {
    const rule = deps.rules.get(id);
    if (!rule) throw bad("That rule no longer exists.");
    return rule;
  };
  const found = (animation: string): FoundAnimation => {
    const animationFound = findAnimation(animation, deps.lookups);
    if (!animationFound) throw bad(`There is no animation called "${animation}" in this copy of ShowSteward.`);
    return animationFound;
  };

  /** A Twitch reward's rule id; or, when it has none and an animation is wanted, the rule made for it. */
  async function rewardRule(reward: { id: string; title: string }, animation: string | null): Promise<RuleUseAnimationResult | string> {
    const rule = rewardRuleFor(deps.rules.list(), reward.id);
    if (rule) return rule.id;
    if (animation === null) throw bad("Nothing plays for that reward, so there is nothing to take off.");
    found(animation);
    try {
      const saved = await deps.rules.add({
        name: reward.title,
        kind: "reward",
        triggers: [{ event: "twitch.reward.redeemed", reward: { id: reward.id } }],
        actions: { type: "sequence", steps: [newAnimationStep(animation, "reward")], stopOnError: false },
      });
      return { id: saved.id, name: saved.name.slice(0, 200), animations: animationsIn(saved.actions).slice(0, 100) };
    } catch (err) {
      throw rulesIpcError(err);
    }
  }

  async function useAnimation(id: string, animation: string | null): Promise<RuleUseAnimationResult> {
    const rule = ruleOf(id);
    if (rule.kind === "alert") throw bad("What an alert plays is picked in a theme's alerts, or with themeAlerts.pick.");
    if (rule.kind === "command") throw bad("Commands change their animation in the command editor.");
    if (animation !== null) found(animation);
    try {
      const saved = await deps.rules.update(id, { actions: withRuleAnimation(rule.actions, animation, rule.kind) });
      return { id: saved.id, name: saved.name.slice(0, 200), animations: animationsIn(saved.actions).slice(0, 100) };
    } catch (err) {
      throw rulesIpcError(err);
    }
  }

  function testAnimation(animation: string, id: string | undefined, variation: number | undefined): RuleTestAnimationResult {
    const { entry, document } = found(animation);
    const rule = id === undefined ? undefined : ruleOf(id);
    let play: Omit<AnimationPlayPayload, "id" | "test" | "first" | "together" | "tag" | "countdownTo">;
    // O-05 and O-06: a command's or reward's test shows the name tag, as the real thing would.
    let tag: AnimationPlayTag | null = null;
    let lengthMs: number;
    try {
      if (rule?.kind === "alert") {
        const preview = deps.alerts.previewUse(rule.id, animation, variation);
        play = {
          animation: preview.animation,
          // "No sound" is none of its own either, as on stream.
          document: document && preview.silent && !preview.sound ? withoutAnimationSound(document) : document,
          lane: preview.lane,
          variables: preview.variables,
          text: preview.text,
          durationMs: preview.durationMs === entry.durationMs ? null : preview.durationMs,
          sound: preview.sound,
          ...(preview.silent ? { silent: true } : {}),
        };
        lengthMs = preview.durationMs;
      } else {
        let variables: Record<string, string> = {};
        let sampleEvent: StreamEvent | null = null;
        if (rule) {
          const sample = ruleSampleEvent(rule, {}, deps.catalogue, { id: deps.newId(), now: now() });
          if (sample.ok) variables = eventVariables(sample.event);
          if (sample.ok) sampleEvent = sample.event;
        } else if (entry.forAlert) {
          variables = eventVariables(alertSampleEvent(entry.forAlert, {}, { id: deps.newId(), now: now() }));
        } else if (document) {
          variables = { ...samplesOf(document) };
        }
        // Decision record 49: one that counts down does so from its event's time, or from 30.
        if (entry.variables.includes(COUNTDOWN_VARIABLE)) variables = { [COUNTDOWN_VARIABLE]: "30", ...variables };
        const own = rule ? firstPlayParams(rule.actions) : null;
        const params = parseAnimationParams(
          own ? { ...own, animation, wait: true } : (newAnimationStep(animation, rule?.kind ?? "alert") as { params: Record<string, unknown> }).params,
          deps.lookups,
        );
        const built = buildAnimationPlay(params, variables, (text) => renderTemplate(text, variables), deps.lookups);
        play = built.play;
        lengthMs = built.lengthMs;
        if (sampleEvent) tag = playTag(play.lane, sampleEvent, play.document);
      }
    } catch (err) {
      if (err instanceof IpcMethodError) throw err;
      const ipc = alertsIpcError(err);
      if (ipc instanceof IpcMethodError) throw ipc;
      throw bad(`The test could not be made: ${messageOf(err)}`);
    }
    const payload: AnimationPlayPayload = {
      id: deps.newId(),
      ...play,
      countdownTo: countdownTo(play.variables, null, now()),
      first: true,
      together: false,
      test: true,
      tag,
    };
    try {
      publishOrThrow(deps.publish, widgetEvent(ANIMATION_FEED_EVENTS.play, payload, { newId: deps.newId, now }));
    } catch (err) {
      throw new IpcMethodError("unavailable", messageOf(err).replace("The alert could not", "The test could not"));
    }
    // Held like the real thing: it stays until it is hidden, or for an hour.
    const holds = entry.untilHidden === true && payload.durationMs === null;
    if (holds) holdTestPlay({ held: deps.held, publish: deps.publish, newId: deps.newId, now, ...(deps.schedule ? { schedule: deps.schedule } : {}) }, payload);
    const as = rule ? ` as ${rule.kind === "alert" ? rule.name.replace(/ alert$/, "").toLowerCase() : rule.name} would play it` : "";
    const stays = holds ? " It stays on screen until you hide it." : "";
    return { message: `Test of "${entry.name}" sent to your overlay${as}.${stays} Nothing was sent to Twitch.`.slice(0, 300), lengthMs, holds };
  }

  return {
    "rules.useAnimation": async ({ id, reward, animation }) => {
      if (id !== undefined) return useAnimation(id, animation);
      if (!reward) throw bad("Say which rule or reward should play it.");
      const made = await rewardRule(reward, animation);
      return typeof made === "string" ? useAnimation(made, animation) : made;
    },
    "rules.testAnimation": ({ animation, id, variation }) => {
      try {
        return testAnimation(animation, id, variation);
      } catch (err) {
        throw err instanceof RuleStoreError ? rulesIpcError(err) : err;
      }
    },
  };
}
