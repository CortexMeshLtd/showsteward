/**
 * Channel point rewards (mock-ups S-14, S-15, X-12; roadmap 2.7): list, make, change, switch,
 * delete and recreate rewards on Twitch, keep each reward's rule in step with S-15's "What
 * happens", and list, accept or refund the redemptions that wait in the queue.
 *
 * Twitch's Channel Points reference, https://dev.twitch.tv/docs/api/reference/channel-points:
 *
 * - Get Custom Reward (GET channel_points/custom_rewards): channel:read:redemptions or
 *   channel:manage:redemptions; every custom reward, or with only_manageable_rewards=true those
 *   "the app may manage". 403 when "the broadcaster is not a partner or affiliate".
 * - Create Custom Rewards (POST): channel:manage:redemptions; title (at most 45 characters, unique
 *   ignoring case) and cost (1 to 1,000,000,000) required; at most 50 rewards a channel. There is no
 *   is_paused on create, so a paused new reward is paused with a second call.
 * - Update Custom Reward (PATCH ?id=): only "the app used to create the reward". Each limit is a
 *   pair (is_max_per_stream_enabled with max_per_stream, ...): "If you specify one field of a pair,
 *   also specify the other; the field you omit is set to false or 0." An empty prompt leaves the
 *   current prompt as it is.
 * - Delete Custom Reward (DELETE ?id=): only the app that made it; Twitch then marks its UNFULFILLED
 *   redemptions as FULFILLED, so their points are not returned.
 * - Get Custom Reward Redemption (GET .../redemptions): reward_id and status required; at most 50 a
 *   page; only for rewards this app made.
 * - Update Redemption Status (PATCH .../redemptions): up to 50 ids, FULFILLED or CANCELED, only on
 *   UNFULFILLED redemptions of rewards this app made. The answer leaves out any that were not
 *   waiting.
 *
 * What a reward does in ShowSteward is its rule (kind "reward", rules-ipc rewardRuleFor). S-15 sets
 * it in a simple form: an animation and a chat message, played when the reward is redeemed (with
 * Twitch marking it done at once: should_redemptions_skip_request_queue) or, for "I'll approve each
 * one", when the redemption is accepted (EventSub's redemption update with status "fulfilled", on
 * the dashboard or in Twitch's own queue). With an animation of its own the rule replaces the
 * Channel reward alert for that reward (alsoPlayAlert off, the alert list's "Set per reward").
 */
import {
  REWARD_LIMITS,
  withoutDirection,
  type ActionNode,
  type AppMethodHandlers,
  type Condition,
  type EventPayloads,
  type Reward,
  type RewardFields,
  type RewardHappensInput,
  type RewardRequest,
  type RewardsPage,
  type StreamEvent,
  type Trigger,
} from "@showsteward/protocol";
import type { EventBus, Rule, RuleInput, RuleStatsStore, RuleStore } from "../engine/index.js";
import { TwitchApiError, UNSURE_MESSAGE, type HelixClient } from "../helix/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { ANIMATION_ACTION_NAME, findAnimation, type AnimationLookups } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { newAnimationStep, rewardRuleFor, rulesIpcError } from "../rules-ipc/index.js";
import type { RewardOrder } from "./reward-order.js";

export const REWARDS_PATH = "channel_points/custom_rewards";
export const REDEMPTIONS_PATH = "channel_points/custom_rewards/redemptions";
const REDEEMED = "twitch.reward.redeemed";
const UPDATED = "twitch.reward.updated";
const CHAT_ACTION = "chat.send";
/** The check an "I'll approve each one" rule plays behind: the redemption was accepted. */
const ACCEPTED: Condition = { kind: "field", field: "status", equals: "fulfilled" };

export type RewardsMethod =
  "rewards.list" | "rewards.save" | "rewards.setEnabled" | "rewards.remove" | "rewards.recreate" | "rewards.move" | "rewards.requests" | "rewards.resolve";

export interface RewardsDeps {
  helix: Pick<HelixClient, "request">;
  /** The signed-in channel's Twitch user id, or null. */
  broadcasterId: () => string | null;
  rules: Pick<RuleStore, "list" | "get" | "add" | "update" | "remove">;
  stats?: Pick<RuleStatsStore, "get">;
  /** The streamer's own order of them (reward-order.ts). */
  order: RewardOrder;
  /** Where animations are found, for their names. */
  lookups: AnimationLookups;
  /** Decision 66: the sound a reward plays, when it is a sound's own (S-57); its name and cost are changed there. */
  soundFor?: (rewardId: string) => { id: string; name: string } | null;
  clock: Clock;
  logger: Logger;
}

export interface Rewards {
  handlers: Pick<AppMethodHandlers, RewardsMethod>;
  /** Tells `listener` whenever rewards or waiting redemptions change (for the `rewards.changed` topic); `redemption` when only redemptions did. */
  subscribe(listener: (change: { redemption?: true }) => void): () => void;
  /** Follows redemptions on the bus, and the streamer's order, so open windows hear of what is new. Returns a stop function. */
  watch(bus: Pick<EventBus, "subscribe">): () => void;
  /** Redemptions may have been missed (the connection to Twitch was away): the next ask reads them again. */
  reread(): void;
}

/** What Twitch said about the rewards is used again for this long, so a busy channel's redemptions do not each ask it. */
export const REWARDS_FRESH_MS = 3_000;
/**
 * The waiting redemptions are read from Twitch at most this often (one call, and one or more per
 * reward that waits for approval); in between, each redemption's own event adds or removes it.
 */
export const REQUESTS_FRESH_MS = 60_000;
/** After Twitch was too busy or away, the queue is not asked for again for this long. */
const REQUESTS_RETRY_MS = 5_000;
/** Twitch's most per page of redemptions, and the most shown (the contract's limit). */
const REDEMPTIONS_PAGE = 50;
const MAX_REQUESTS = 500;
/** Arrived and finished redemptions remembered, so an answer asked for before them is not put over them. */
const MAX_REMEMBERED = 1_000;

/** A reward as Twitch's Get Custom Reward gives it. Every field is checked before use. */
interface TwitchReward {
  id?: unknown;
  title?: unknown;
  prompt?: unknown;
  cost?: unknown;
  background_color?: unknown;
  is_enabled?: unknown;
  is_user_input_required?: unknown;
  is_paused?: unknown;
  is_in_stock?: unknown;
  should_redemptions_skip_request_queue?: unknown;
  image?: { url_1x?: unknown; url_2x?: unknown } | null;
  max_per_stream_setting?: { is_enabled?: unknown; max_per_stream?: unknown } | null;
  max_per_user_per_stream_setting?: { is_enabled?: unknown; max_per_user_per_stream?: unknown } | null;
  global_cooldown_setting?: { is_enabled?: unknown; global_cooldown_seconds?: unknown } | null;
}

interface TwitchRedemption {
  id?: unknown;
  user_id?: unknown;
  user_login?: unknown;
  user_name?: unknown;
  user_input?: unknown;
  redeemed_at?: unknown;
  reward?: { id?: unknown; title?: unknown; cost?: unknown } | null;
}

interface RedemptionsPage {
  data?: TwitchRedemption[];
  pagination?: { cursor?: unknown } | null;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const whole = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const bad = (message: string): IpcMethodError => new IpcMethodError("bad_request", message);

/** A limit pair from Twitch: the number when it is switched on, otherwise null. */
function pair(enabled: unknown, value: unknown): number | null {
  const n = whole(value);
  return enabled === true && n !== null && n > 0 ? n : null;
}

/** Twitch's https image address, if the streamer uploaded an icon. */
function imageOf(r: TwitchReward): string | null {
  const url = r.image?.url_2x ?? r.image?.url_1x;
  return typeof url === "string" && url.startsWith("https://") && url.length <= 500 ? url : null;
}

/** Plain words for why Twitch did not do what was asked. */
export function rewardsProblem(err: unknown, title?: string): string {
  if (!(err instanceof TwitchApiError)) return "ShowSteward could not reach Twitch just now. Try again in a moment.";
  const detail = (err.detail ?? err.message).toLowerCase();
  switch (err.code) {
    case "not-signed-in":
      return "Connect Twitch first: there is no channel signed in.";
    case "missing-permission":
      return "ShowSteward does not have Twitch's permission to manage your channel point rewards yet. Choose Allow on Twitch on the Channel rewards page.";
    case "rate-limited":
      return "Twitch asked ShowSteward to slow down, so nothing changed. Try again in a moment.";
    case "twitch-unavailable":
      return err.unsure ? UNSURE_MESSAGE : "Twitch could not be reached just now, so nothing changed. Try again in a moment.";
    case "request-failed":
      break;
  }
  if (err.status === 403) {
    if (detail.includes("partner") || detail.includes("affiliate")) return "Channel point rewards need Twitch Affiliate or Partner.";
    return "Twitch lets only the app that made a reward change it. This one was made on Twitch or by another app.";
  }
  if (err.status === 404) return "Twitch no longer has that reward or redemption. It may have been deleted or finished on Twitch.";
  if (err.status === 400) {
    if (detail.includes("duplicate") || detail.includes("unique"))
      return `You already have a reward called "${title ?? "that"}". Twitch needs each reward to have its own name.`;
    if (detail.includes("maximum number")) return `Your channel already has ${REWARD_LIMITS.maxRewards} rewards, Twitch's limit. Delete one first.`;
    if (detail.includes("automod")) return "Twitch's AutoMod turned down the name or description. Try other words.";
  }
  return `Twitch did not accept it${err.detail ? `: ${err.detail.slice(0, 200)}` : "."}`;
}

/** The bodies Create and Update Custom Reward take, from S-15's fields. Each limit goes as a pair. */
export function rewardBody(fields: RewardFields, forUpdate: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    title: fields.title,
    cost: fields.cost,
    prompt: fields.prompt,
    background_color: fields.colour,
    is_enabled: fields.enabled,
    is_user_input_required: fields.userInput,
    should_redemptions_skip_request_queue: fields.skipQueue,
    is_max_per_stream_enabled: fields.maxPerStream !== null,
    is_max_per_user_per_stream_enabled: fields.maxPerUserPerStream !== null,
    is_global_cooldown_enabled: fields.cooldownSeconds !== null,
  };
  if (fields.maxPerStream !== null) body.max_per_stream = fields.maxPerStream;
  if (fields.maxPerUserPerStream !== null) body.max_per_user_per_stream = fields.maxPerUserPerStream;
  if (fields.cooldownSeconds !== null) body.global_cooldown_seconds = fields.cooldownSeconds;
  if (forUpdate) body.is_paused = fields.paused;
  return body;
}

// ---------- the reward's rule in S-15's simple form ----------

interface Simple {
  animation: Extract<ActionNode, { type: "action" }> | null;
  chat: string | null;
}

/** The plays and chat message of a plain sequence, or null when it holds anything else. */
function simpleSteps(node: ActionNode): Simple | null {
  if (node.type !== "sequence") return null;
  const out: Simple = { animation: null, chat: null };
  for (const step of node.steps) {
    if (step.type !== "action") return null;
    if (step.action === ANIMATION_ACTION_NAME && !out.animation && typeof step.params.animation === "string") out.animation = step;
    else if (
      step.action === CHAT_ACTION &&
      out.chat === null &&
      typeof step.params.text === "string" &&
      // The rule editor allows longer messages than S-15 does: one of those belongs to the rule editor.
      step.params.text.length <= REWARD_LIMITS.maxChat &&
      step.params.replyToTrigger !== true
    )
      out.chat = step.params.text;
    else return null;
  }
  return out;
}

const isRewardTrigger = (t: Trigger, id: string, event: string): boolean => t.event === event && t.reward?.id === id;

/**
 * The rule in S-15's simple form, or null when the rule editor has made it into something S-15
 * cannot show: redeemed (and accepted, for "I'll approve each one") for this reward only, no checks,
 * at most one animation and one chat message.
 */
export function simpleRule(rule: Rule, rewardId: string): (Simple & { approve: boolean }) | null {
  if (rule.kind !== "reward" || rule.conditions.length > 0) return null;
  const redeemed = rule.triggers.some((t) => isRewardTrigger(t, rewardId, REDEEMED));
  if (!redeemed) return null;
  if (rule.triggers.length === 1) {
    const steps = simpleSteps(rule.actions);
    return steps && { ...steps, approve: false };
  }
  if (rule.triggers.length !== 2 || !rule.triggers.some((t) => isRewardTrigger(t, rewardId, UPDATED))) return null;
  const a = rule.actions;
  if (a.type !== "first" || a.otherwise !== null || a.cases.length !== 1) return null;
  const only = a.cases[0];
  if (!only || only.when.length !== 1 || JSON.stringify(only.when[0]) !== JSON.stringify(ACCEPTED)) return null;
  const steps = simpleSteps(only.action);
  return steps && { ...steps, approve: true };
}

/** The rule's parts for S-15's choices. The animation step keeps its own settings when it plays the same animation. */
export function ruleParts(
  rewardId: string,
  happens: RewardHappensInput,
  approve: boolean,
  keep: Extract<ActionNode, { type: "action" }> | null,
): Pick<Rule, "triggers" | "conditions" | "actions" | "alsoPlayAlert"> {
  const steps: ActionNode[] = [];
  if (happens.animation) steps.push(keep && keep.params.animation === happens.animation ? keep : newAnimationStep(happens.animation, "reward"));
  if (happens.chat) steps.push({ type: "action", action: CHAT_ACTION, params: { text: happens.chat, replyToTrigger: false } });
  const sequence: ActionNode = { type: "sequence", steps, stopOnError: false };
  return approve
    ? {
        triggers: [
          { event: REDEEMED, reward: { id: rewardId } },
          { event: UPDATED, reward: { id: rewardId } },
        ],
        conditions: [],
        actions: { type: "first", cases: [{ when: [ACCEPTED], action: sequence }], otherwise: null },
        // The Channel reward alert waits too: the rule runs (doing nothing yet) when it is redeemed.
        alsoPlayAlert: false,
      }
    : {
        triggers: [{ event: REDEEMED, reward: { id: rewardId } }],
        conditions: [],
        actions: sequence,
        // Its own animation replaces the Channel reward alert; without one, the alert plays.
        alsoPlayAlert: happens.animation === null,
      };
}

export function createRewards(deps: RewardsDeps): Rewards {
  const log = deps.logger.child("rewards");
  const listeners = new Set<(change: { redemption?: true }) => void>();
  const changed = (redemption = false): void => {
    for (const listener of [...listeners]) {
      try {
        listener(redemption ? { redemption: true } : {});
      } catch (err) {
        log.warn("a rewards listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  };

  const now = (): number => deps.clock.now().getTime();

  // ---------- what Twitch last said, for the channel signed in ----------

  /** Goes up with every change made to a reward here, so an answer asked for before it is not used again. */
  let edits = 0;
  function edited(): void {
    edits++;
    page = null;
    queue = null;
    changed();
  }

  let page: { channel: string; all: TwitchReward[]; mine: Set<string>; at: number } | null = null;
  /** The redemptions waiting, by id; `approval` is the rewards whose redemptions wait. */
  let queue: { channel: string; approval: Set<string>; waiting: Map<string, RewardRequest>; more: boolean; at: number } | null = null;
  let queueProblem: { channel: string; reason: string; until: number } | null = null;
  const reading = new Map<string, Promise<string | null>>();
  let arrivals = 0;
  const arrived = new Map<string, { n: number; request: RewardRequest }>();
  /** Accepted or refunded: for good, as Twitch never puts one back in the queue. */
  const finished = new Set<string>();
  const trim = (kept: Map<string, unknown> | Set<string>): void => {
    while (kept.size > MAX_REMEMBERED) kept.delete(kept.keys().next().value!);
  };

  function finish(ids: readonly string[]): void {
    for (const id of ids) {
      finished.add(id);
      queue?.waiting.delete(id);
    }
    trim(finished);
    // The rest of a queue longer than was read.
    if (queue?.more && queue.waiting.size < REDEMPTIONS_PAGE) queue = null;
  }

  function onRedemption(event: StreamEvent): void {
    const p = event.payload as EventPayloads["twitch.reward.redeemed"];
    if (event.type === UPDATED) finish([p.redemptionId]);
    else if (!finished.has(p.redemptionId)) {
      const request: RewardRequest = {
        id: p.redemptionId,
        rewardId: p.reward.id,
        rewardTitle: p.reward.title,
        cost: p.reward.cost,
        user: { id: p.user.id, login: p.user.login, name: p.user.displayName || p.user.login },
        input: p.input,
        redeemedAt: event.timestamp,
      };
      arrived.set(request.id, { n: ++arrivals, request });
      trim(arrived);
      if (queue?.approval.has(request.rewardId) && !queue.waiting.has(request.id)) queue.waiting.set(request.id, request);
    }
    changed(true);
  }

  function channel(): string {
    const id = deps.broadcasterId();
    if (!id) throw bad("Connect Twitch first: there is no channel signed in.");
    return id;
  }

  async function ask(broadcasterId: string, onlyMine: boolean, id?: string): Promise<TwitchReward[]> {
    const { body } = await deps.helix.request<{ data?: unknown } | null>("broadcaster", {
      path: REWARDS_PATH,
      query: { broadcaster_id: broadcasterId, ...(onlyMine ? { only_manageable_rewards: "true" } : {}), ...(id ? { id } : {}) },
    });
    return Array.isArray(body?.data) ? (body.data as TwitchReward[]).filter((r) => typeof r === "object" && r !== null) : [];
  }

  const animationName = (id: string): string => findAnimation(id, deps.lookups)?.entry.name ?? id;

  /**
   * S-14's "What plays" says only what plays (UX-064): "Marquee · Reward, and a chat message". Whether
   * it is marked as done by itself or waits for the streamer is the list's own Done column (skipQueue).
   */
  function happensOf(rewardId: string): { rule: string | null; happens: Reward["happens"] } {
    const say = (words: string): string => words.slice(0, 300);
    const sound = deps.soundFor?.(rewardId) ?? null;
    if (sound) return { rule: null, happens: { editable: false, animation: null, chat: null, summary: say(`Plays the sound #${sound.name}`), sound } };
    const rule = rewardRuleFor(deps.rules.list(), rewardId);
    if (!rule) return { rule: null, happens: { editable: true, animation: null, chat: null, summary: say("The Channel reward alert") } };
    const named = `Your rule "${rule.name}"${rule.enabled ? "" : " is off"}`;
    const simple = simpleRule(rule, rewardId);
    if (!simple) return { rule: rule.id, happens: { editable: false, animation: null, chat: null, summary: say(named) } };
    const animation = simple.animation
      ? { id: String(simple.animation.params.animation), name: animationName(String(simple.animation.params.animation)) }
      : null;
    let what: string;
    if (animation && simple.chat !== null) what = `${animation.name}, and a chat message`;
    else if (animation) what = animation.name;
    else if (simple.chat !== null) what = simple.approve ? "A chat message" : "The Channel reward alert, and a chat message";
    else what = simple.approve ? "Nothing on screen" : "The Channel reward alert";
    return {
      rule: rule.id,
      happens: { editable: rule.enabled, animation, chat: simple.chat, summary: say(rule.enabled ? what : named) },
    };
  }

  function view(r: TwitchReward, madeHere: boolean): Reward | null {
    const id = str(r.id, 64);
    if (!id) return null;
    const skipQueue = r.should_redemptions_skip_request_queue === true;
    const { rule, happens } = happensOf(id);
    const stats = rule ? deps.stats?.get(rule) : undefined;
    const colour = str(r.background_color, 16);
    return {
      id,
      title: str(r.title, REWARD_LIMITS.maxTitle).trim() || "Unnamed reward",
      cost: whole(r.cost) ?? 0,
      prompt: str(r.prompt, 1000),
      colour: /^#[0-9A-Fa-f]{6}$/.test(colour) ? colour.toUpperCase() : "#9147FF",
      userInput: r.is_user_input_required === true,
      enabled: r.is_enabled !== false,
      paused: r.is_paused === true,
      inStock: r.is_in_stock !== false,
      cooldownSeconds: pair(r.global_cooldown_setting?.is_enabled, r.global_cooldown_setting?.global_cooldown_seconds),
      maxPerStream: pair(r.max_per_stream_setting?.is_enabled, r.max_per_stream_setting?.max_per_stream),
      maxPerUserPerStream: pair(r.max_per_user_per_stream_setting?.is_enabled, r.max_per_user_per_stream_setting?.max_per_user_per_stream),
      skipQueue,
      madeHere,
      image: imageOf(r),
      rule,
      happens,
      stats: stats ? { runs: stats.runs, lastRunAt: stats.lastRunAt, lastBy: stats.lastBy } : null,
    };
  }

  async function readPage(broadcasterId: string): Promise<NonNullable<typeof page>> {
    const asked = edits;
    const all = await ask(broadcasterId, false);
    const mine = new Set(all.length > 0 ? (await ask(broadcasterId, true)).map((r) => str(r.id, 64)) : []);
    const read = { channel: broadcasterId, all, mine, at: now() };
    if (asked === edits && deps.broadcasterId() === broadcasterId) page = read;
    return read;
  }

  async function list(fresh = false): Promise<RewardsPage> {
    const broadcasterId = deps.broadcasterId();
    let checkedAt = now();
    if (!broadcasterId) return { status: "not-signed-in", message: "Connect Twitch to see and make channel point rewards.", rewards: [], checkedAt };
    let all: TwitchReward[];
    let mine: Set<string>;
    try {
      const kept = !fresh && page?.channel === broadcasterId && Math.abs(checkedAt - page.at) < REWARDS_FRESH_MS ? page : await readPage(broadcasterId);
      ({ all, mine } = kept);
      checkedAt = kept.at;
    } catch (err) {
      log.info("could not list the channel's rewards", { error: err instanceof Error ? err.message : String(err) });
      if (err instanceof TwitchApiError && err.status === 403 && /partner|affiliate/i.test(err.detail ?? ""))
        return { status: "not-affiliate", message: "Channel point rewards need Twitch Affiliate or Partner.", rewards: [], checkedAt };
      if (err instanceof TwitchApiError && err.code === "not-signed-in")
        return { status: "not-signed-in", message: "Connect Twitch to see and make channel point rewards.", rewards: [], checkedAt };
      return { status: "unavailable", message: rewardsProblem(err), rewards: [], checkedAt };
    }
    const rewards = all
      .slice(0, 100)
      .map((r) => view(r, mine.has(str(r.id, 64))))
      .filter((r): r is Reward => r !== null);
    await deps.order.seen(rewards);
    return { status: "ready", message: null, rewards: arranged(rewards), checkedAt };
  }
  /** Made in ShowSteward first, then the rest, each in the streamer's order. */
  const arranged = (rewards: readonly Reward[]): Reward[] => deps.order.arrange(rewards).sort((a, b) => Number(b.madeHere) - Number(a.madeHere));

  async function mineById(broadcasterId: string, id: string): Promise<TwitchReward> {
    let found: TwitchReward | undefined;
    try {
      found = (await ask(broadcasterId, true, id)).find((r) => r.id === id);
    } catch (err) {
      if (!(err instanceof TwitchApiError && err.status === 404)) throw bad(rewardsProblem(err));
    }
    if (!found) throw bad("ShowSteward can change only the rewards it made. This one was made on Twitch or by another app, or has been deleted.");
    return found;
  }

  /** Sends one change to Twitch and answers the reward as Twitch now has it. */
  async function send(method: "POST" | "PATCH", broadcasterId: string, body: Record<string, unknown>, id?: string, title?: string): Promise<TwitchReward> {
    try {
      const { body: answer } = await deps.helix.request<{ data?: unknown[] } | null>("broadcaster", {
        method,
        path: REWARDS_PATH,
        query: { broadcaster_id: broadcasterId, ...(id ? { id } : {}) },
        body,
        feature: "rewards",
      });
      const reward = answer?.data?.[0];
      if (typeof reward !== "object" || reward === null) throw bad("Twitch did not say what it saved. Open the page again to see it.");
      return reward;
    } catch (err) {
      if (err instanceof IpcMethodError) throw err;
      throw bad(rewardsProblem(err, title));
    }
  }

  /** Makes the reward's rule match S-15's choices: added, changed or (when it would do nothing) removed. */
  async function applyHappens(rewardId: string, title: string, happens: RewardHappensInput, approve: boolean): Promise<void> {
    const rule = rewardRuleFor(deps.rules.list(), rewardId);
    const simple = rule ? simpleRule(rule, rewardId) : null;
    if (rule && !simple) throw bad(`What "${title}" does was changed in the rule editor. Open it as a rule to change it.`);
    try {
      if (!happens.animation && !happens.chat && !approve) {
        // Nothing of its own: the Channel reward alert plays, as for a reward with no rule.
        if (rule) await deps.rules.remove(rule.id);
        return;
      }
      const parts = ruleParts(rewardId, happens, approve, simple?.animation ?? null);
      if (rule) await deps.rules.update(rule.id, parts);
      else await deps.rules.add({ name: title, kind: "reward", ...parts } satisfies RuleInput);
    } catch (err) {
      throw rulesIpcError(err);
    }
  }

  /** Takes a deleted reward out of the rules: a rule only for it goes, others lose its triggers. */
  async function forget(rewardId: string): Promise<void> {
    for (const rule of deps.rules.list()) {
      if (!rule.triggers.some((t) => t.reward?.id === rewardId)) continue;
      const left = rule.triggers.filter((t) => t.reward?.id !== rewardId);
      try {
        if (left.length === 0) await deps.rules.remove(rule.id);
        else await deps.rules.update(rule.id, { triggers: left });
      } catch (err) {
        log.warn("could not take a deleted reward out of a rule", { rule: rule.id, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  /** `after`: a new one's place is straight after this one's, not the last. */
  async function save(id: string | undefined, fields: RewardFields, happens: RewardHappensInput | undefined, after?: string): Promise<Reward> {
    const broadcasterId = channel();
    let saved: TwitchReward;
    if (id === undefined) {
      const listed = await list(true);
      if (listed.status === "not-affiliate") throw bad("Channel point rewards need Twitch Affiliate or Partner.");
      if (listed.status === "ready") {
        if (listed.rewards.length >= REWARD_LIMITS.maxRewards)
          throw bad(`Your channel already has ${REWARD_LIMITS.maxRewards} rewards, Twitch's limit. Delete one before making another.`);
        const same = listed.rewards.find((r) => r.title.toLowerCase() === fields.title.toLowerCase());
        if (same) throw bad(`You already have a reward called "${same.title}". Twitch needs each reward to have its own name.`);
      }
      saved = await send("POST", broadcasterId, rewardBody(fields, false), undefined, fields.title);
      const newId = str(saved.id, 64);
      // Create Custom Rewards has no is_paused: a reward made paused is paused straight after.
      if (fields.paused && newId) saved = await send("PATCH", broadcasterId, { is_paused: true }, newId, fields.title);
    } else {
      await mineById(broadcasterId, id);
      saved = await send("PATCH", broadcasterId, rewardBody(fields, true), id, fields.title);
    }
    const savedId = str(saved.id, 64);
    if (!savedId) throw bad("Twitch did not say what it saved. Open the page again to see it.");
    if (id === undefined) await deps.order.add(savedId, after);
    if (happens) await applyHappens(savedId, fields.title, happens, !fields.skipQueue);
    else if (id !== undefined) await keepMode(savedId, !fields.skipQueue);
    edited();
    const result = view(saved, true);
    if (!result) throw bad("Twitch did not say what it saved. Open the page again to see it.");
    return result;
  }

  /** "When someone redeems it" changed but the rest of S-15 was left alone: the simple rule follows the new mode. */
  async function keepMode(rewardId: string, approve: boolean): Promise<void> {
    const rule = rewardRuleFor(deps.rules.list(), rewardId);
    const simple = rule ? simpleRule(rule, rewardId) : null;
    if (!rule || !simple || simple.approve === approve) return;
    const happens = { animation: simple.animation ? String(simple.animation.params.animation) : null, chat: simple.chat };
    try {
      await deps.rules.update(rule.id, ruleParts(rewardId, happens, approve, simple.animation));
    } catch (err) {
      throw rulesIpcError(err);
    }
  }

  async function setEnabled(id: string, enabled: boolean): Promise<Reward> {
    const broadcasterId = channel();
    await mineById(broadcasterId, id);
    const saved = await send("PATCH", broadcasterId, { is_enabled: enabled }, id);
    edited();
    const result = view(saved, true);
    if (!result) throw bad("Twitch did not say what it saved. Open the page again to see it.");
    return result;
  }

  async function remove(id: string): Promise<null> {
    const broadcasterId = channel();
    await mineById(broadcasterId, id);
    try {
      await deps.helix.request("broadcaster", { method: "DELETE", path: REWARDS_PATH, query: { broadcaster_id: broadcasterId, id }, feature: "rewards" });
    } catch (err) {
      throw bad(rewardsProblem(err));
    }
    await forget(id);
    await deps.order.drop(id);
    edited();
    return null;
  }

  async function recreate(id: string, title: string): Promise<Reward> {
    const broadcasterId = channel();
    let old: TwitchReward | undefined;
    try {
      old = (await ask(broadcasterId, false, id)).find((r) => r.id === id);
    } catch (err) {
      if (!(err instanceof TwitchApiError && err.status === 404)) throw bad(rewardsProblem(err));
    }
    if (!old) throw bad("Twitch no longer has that reward. It may have been deleted on Twitch.");
    const cooldown = pair(old.global_cooldown_setting?.is_enabled, old.global_cooldown_setting?.global_cooldown_seconds);
    const fields: RewardFields = {
      title,
      cost: Math.min(REWARD_LIMITS.maxCost, Math.max(REWARD_LIMITS.minCost, whole(old.cost) ?? REWARD_LIMITS.minCost)),
      prompt: str(old.prompt, REWARD_LIMITS.maxPrompt),
      colour: /^#[0-9A-Fa-f]{6}$/.test(str(old.background_color, 16)) ? str(old.background_color, 16).toUpperCase() : "#9147FF",
      userInput: old.is_user_input_required === true,
      enabled: old.is_enabled !== false,
      paused: old.is_paused === true,
      cooldownSeconds: cooldown === null ? null : Math.min(REWARD_LIMITS.maxCooldownSeconds, cooldown),
      maxPerStream: pair(old.max_per_stream_setting?.is_enabled, old.max_per_stream_setting?.max_per_stream),
      maxPerUserPerStream: pair(old.max_per_user_per_stream_setting?.is_enabled, old.max_per_user_per_stream_setting?.max_per_user_per_stream),
      skipQueue: old.should_redemptions_skip_request_queue === true,
    };
    const made = await save(undefined, fields, undefined, id);
    // What the old reward played plays for the copy too. In S-15's simple form it is the copy's own, to change on its page;
    // a rule of the streamer's own is for both.
    const rule = rewardRuleFor(deps.rules.list(), id);
    if (rule) {
      const extra = rule.triggers.filter((t) => t.reward?.id === id).map((t) => ({ ...t, reward: { id: made.id } }));
      try {
        if (simpleRule(rule, id)) {
          const { id: _id, meta: _meta, ...same } = rule;
          await deps.rules.add({ ...same, name: title, triggers: extra } satisfies RuleInput);
        } else await deps.rules.update(rule.id, { triggers: [...rule.triggers, ...extra] });
      } catch (err) {
        log.warn("the recreated reward was made, but its rule could not follow", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    edited();
    return { ...made, ...happensOf(made.id) };
  }

  /** A place of its own in the streamer's lists. Twitch isn't told: it has no order that an app can change. */
  async function move(id: string, before: string | null): Promise<null> {
    channel();
    await deps.order.move(id, before);
    return null;
  }

  /** Reads the waiting redemptions from Twitch. Resolves with why it could not, or null. */
  async function readQueue(broadcasterId: string): Promise<string | null> {
    const asked = edits;
    const before = arrivals;
    const waiting = new Map<string, RewardRequest>();
    const approval = new Set<string>();
    let more = false;
    try {
      const mine = (await ask(broadcasterId, true)).filter((r) => r.should_redemptions_skip_request_queue !== true);
      for (const reward of mine.slice(0, REWARD_LIMITS.maxRewards)) {
        const rewardId = str(reward.id, 64);
        if (!rewardId) continue;
        approval.add(rewardId);
        let after: string | null = null;
        do {
          const answer: { body: RedemptionsPage | null } = await deps.helix.request<RedemptionsPage | null>("broadcaster", {
            path: REDEMPTIONS_PATH,
            query: {
              broadcaster_id: broadcasterId,
              reward_id: rewardId,
              status: "UNFULFILLED",
              sort: "OLDEST",
              first: REDEMPTIONS_PAGE,
              ...(after ? { after } : {}),
            },
          });
          const rows: TwitchRedemption[] = Array.isArray(answer.body?.data) ? answer.body.data : [];
          for (const r of rows) {
            const id = str(r.id, 64);
            const at = typeof r.redeemed_at === "string" ? Date.parse(r.redeemed_at) : NaN;
            if (!id) continue;
            waiting.set(id, {
              id,
              rewardId,
              rewardTitle: str(r.reward?.title ?? reward.title, REWARD_LIMITS.maxTitle),
              cost: whole(r.reward?.cost ?? reward.cost) ?? 0,
              user: { id: str(r.user_id, 64), login: str(r.user_login, 64), name: str(r.user_name, 64) || str(r.user_login, 64) },
              input: withoutDirection(str(r.user_input, 500)),
              redeemedAt: Number.isFinite(at) && at >= 0 ? at : 0,
            });
          }
          after = rows.length === REDEMPTIONS_PAGE ? str(answer.body?.pagination?.cursor, 1000) || null : null;
          if (after && waiting.size >= MAX_REQUESTS) {
            more = true;
            after = null;
          }
        } while (after);
      }
    } catch (err) {
      log.info("could not list the waiting redemptions", { error: err instanceof Error ? err.message : String(err) });
      if (err instanceof TwitchApiError && err.status === 403 && /partner|affiliate/i.test(err.detail ?? ""))
        return "Channel point rewards need Twitch Affiliate or Partner.";
      const reason = rewardsProblem(err);
      if (err instanceof TwitchApiError && (err.code === "rate-limited" || err.code === "twitch-unavailable"))
        queueProblem = { channel: broadcasterId, reason, until: now() + REQUESTS_RETRY_MS };
      return reason;
    }
    // What came or was dealt with while Twitch answered.
    for (const { n, request } of arrived.values())
      if (n > before && approval.has(request.rewardId) && !waiting.has(request.id)) waiting.set(request.id, request);
    for (const id of finished) waiting.delete(id);
    if (asked === edits && deps.broadcasterId() === broadcasterId) queue = { channel: broadcasterId, approval, waiting, more, at: now() };
    return null;
  }

  async function requests(): Promise<{ requests: RewardRequest[]; unavailable: string | null }> {
    // Again when a reward was changed, or another channel signed in, while Twitch answered.
    for (let tries = 0; tries < 3; tries++) {
      const broadcasterId = deps.broadcasterId();
      if (!broadcasterId) return { requests: [], unavailable: "Connect Twitch to see reward requests." };
      if (queue?.channel === broadcasterId && Math.abs(now() - queue.at) < REQUESTS_FRESH_MS) {
        const waiting = [...queue.waiting.values()].sort((a, b) => a.redeemedAt - b.redeemedAt);
        return { requests: waiting.slice(0, MAX_REQUESTS), unavailable: null };
      }
      if (queueProblem?.channel === broadcasterId && now() < queueProblem.until) return { requests: [], unavailable: queueProblem.reason };
      queueProblem = null;
      // Windows asking at once share one read.
      const key = `${broadcasterId}:${edits}`;
      let read = reading.get(key);
      if (!read) {
        read = readQueue(broadcasterId).finally(() => reading.delete(key));
        reading.set(key, read);
      }
      const problem = await read;
      if (problem !== null && deps.broadcasterId() === broadcasterId) return { requests: [], unavailable: problem };
    }
    return { requests: [], unavailable: "Your rewards are changing. Try again in a moment." };
  }

  async function resolve(rewardId: string, ids: readonly string[], status: "fulfilled" | "canceled"): Promise<{ done: number; left: string[] }> {
    const broadcasterId = channel();
    try {
      const { body } = await deps.helix.request<RedemptionsPage | null>("broadcaster", {
        method: "PATCH",
        path: REDEMPTIONS_PATH,
        query: { id: [...new Set(ids)], broadcaster_id: broadcasterId, reward_id: rewardId },
        body: { status: status === "fulfilled" ? "FULFILLED" : "CANCELED" },
        feature: "rewards",
      });
      // Those Twitch's answer leaves out were no longer waiting either.
      finish(ids);
      changed(true);
      const all = new Set((Array.isArray(body?.data) ? body.data : []).map((r) => str(r.id, 64)));
      return { done: all.size, left: ids.filter((id) => !all.has(id)) };
    } catch (err) {
      if (err instanceof TwitchApiError && err.status === 404) {
        finish(ids);
        changed(true);
        return { done: 0, left: [...ids] };
      }
      if (err instanceof TwitchApiError && err.unsure) queue = null; // it may have happened: ask Twitch next time
      throw bad(rewardsProblem(err));
    }
  }

  return {
    handlers: {
      "rewards.list": () => list(),
      "rewards.save": ({ id, reward, happens }) => save(id, reward, happens),
      "rewards.setEnabled": ({ id, enabled }) => setEnabled(id, enabled),
      "rewards.remove": ({ id }) => remove(id),
      "rewards.recreate": ({ id, title }) => recreate(id, title),
      "rewards.move": ({ id, before }) => move(id, before),
      "rewards.requests": () => requests(),
      "rewards.resolve": ({ rewardId, ids, status }) => resolve(rewardId, ids, status),
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    watch(bus) {
      const stops = [
        bus.subscribe(
          (event, meta) => {
            if (!meta.test) onRedemption(event);
          },
          { types: [REDEEMED, UPDATED] },
        ),
        deps.order.subscribe(() => changed()),
      ];
      return () => stops.forEach((stop) => stop());
    },
    reread() {
      queue = null;
      changed(true);
    },
  };
}
