/**
 * Rules as data (architecture section 4, decision record 4, roadmap 5.1 to 5.5): "when any of
 * these happens, only if these checks pass, do these actions". Alerts, chat commands, channel
 * point rewards, timed messages and the streamer's own automations are all rules; `kind` lets each
 * screen list its own. These schemas are the one definition of a rule: the Core's rule store, its
 * settings file, rule files that are exported and imported, and the `rules.*` methods all use them.
 *
 * The parsed value is the rule's normal form: defaults filled in, unknown keys dropped, command
 * names lower case without "!", repeated triggers and aliases removed. Parsing a normal-form rule
 * again gives the same rule, so a rule read back from disk or from an import is exactly what was
 * saved, and a simple-form screen can tell whether its form still describes a rule by building the
 * rule again and comparing.
 *
 * The rule editor (S-17) reads left to right:
 * - Triggers: with more than one, any of them starts the rule.
 * - Checks (conditions): all must pass. An "any" check holds when one of its checks does.
 * - Actions: run top to bottom; a wait holds everything below it. On-stream actions (an animation,
 *   a sound, a chat message) are each placed in a scheduler lane by the action itself (S-10, S-13,
 *   S-17 show the lane on the action), and one that "carries on without waiting" lets the next
 *   action start at once.
 * - Running: what happens when the rule is started again while it is still running, and, for a
 *   rule on an alert's event, whether the normal alert also plays.
 */
import { z } from "zod";
import { DONATION_EVENTS, DONATION_PROVIDERS, isDonorEvent, isSupporterEvent, isWishlistEvent, type DonationProviderId } from "./donation-services.js";
import { TWITCH_BUILTIN_REWARDS, TWITCH_POWER_UPS, type TwitchBuiltinReward, type TwitchPowerUp } from "./twitch-builtin-events.js";
import { TWITCH_GOAL_CHOICES, type TwitchGoalChoice } from "./twitch-more-events.js";

export const RULE_KINDS = ["alert", "command", "reward", "timer", "custom"] as const;
export const ruleKindSchema = z.enum(RULE_KINDS);
export type RuleKind = z.output<typeof ruleKindSchema>;

/** Rule schema version 2: several triggers (`triggers`), `whileRunning` and `alsoPlayAlert`. Version 1 had one `trigger` with `also`. */
export const RULES_SCHEMA_VERSION = 2;

export const RULE_LIMITS = {
  maxRules: 1000,
  /** S-17 "Add a trigger". */
  maxTriggers: 8,
  maxConditions: 20,
  maxConditionDepth: 6,
  maxActionDepth: 8,
  maxActionNodes: 200,
  /** Longest wait one step may ask for. */
  maxWaitMs: 60 * 60 * 1000,
  maxCooldownSeconds: 24 * 60 * 60,
  maxParamsBytes: 16 * 1024,
  maxAliases: 20,
  maxNameLength: 100,
} as const;

/** "If it's triggered again while it is still running" (S-17): wait its turn, run alongside, or ignore the new one. */
export const WHILE_RUNNING = ["queue", "parallel", "ignore"] as const;
export const whileRunningSchema = z.enum(WHILE_RUNNING);
export type WhileRunning = z.output<typeof whileRunningSchema>;

/** Roles a check can ask about: the four chat badges, plus following (often unknown on an event). */
export const RULE_ROLE_NAMES = ["broadcaster", "moderator", "vip", "subscriber", "follower"] as const;
export type RuleRoleName = (typeof RULE_ROLE_NAMES)[number];

/**
 * Numbers a check can compare: bits, months, count, viewers, tier, amount (money), cost (reward),
 * (decision record 38) streak (a watch streak) and badge (a bits badge), and (decision record 60) won
 * and bet (a slots jackpot or a big heist: what was won, and what was bet).
 */
export const AMOUNT_FIELDS = ["bits", "months", "count", "viewers", "tier", "amount", "cost", "streak", "badge", "won", "bet"] as const;
export type AmountField = (typeof AMOUNT_FIELDS)[number];

/** message: what was said (chat, cheer, resub or donation message); args: words after a command; input: reward text. */
export const TEXT_FIELDS = ["message", "args", "input"] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

export const TEXT_MATCH_MODES = ["exact", "startsWith", "contains", "word", "pattern"] as const;
export type TextMatchMode = (typeof TEXT_MATCH_MODES)[number];

const RULE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const COMMAND_NAME = /^[a-z0-9_]{1,50}$/;
const VARIABLE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const ACTION_NAME = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;
const FIELD_PATH = /^[A-Za-z][A-Za-z0-9_]{0,31}(\.[A-Za-z][A-Za-z0-9_]{0,31}){0,3}$/;
const CURRENCY = /^[A-Z]{3}$/;
const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const ruleIdSchema = z.string().regex(RULE_ID, "must be 1 to 64 letters, digits, - or _");
const ruleEventTypeSchema = z.string("must be text").max(64, 'must look like "area.name"').regex(EVENT_TYPE, 'must look like "area.name"');

const bool = (fallback: boolean) => z.boolean("must be true or false").default(fallback);
const whole = (min: number, max: number) =>
  z
    .number()
    .int(`must be a whole number from ${min} to ${max}`)
    .min(min, `must be a whole number from ${min} to ${max}`)
    .max(max, `must be a whole number from ${min} to ${max}`);
const nonNegative = (max: number) => z.number().min(0, `must be a number from 0 to ${max}`).max(max, `must be a number from 0 to ${max}`);
const text = (max: number, min = 0) =>
  z
    .string("must be text")
    .min(min, min === 1 ? "must not be empty" : `must be at least ${min} characters`)
    .max(max, `must be at most ${max} characters`);

// ---- Triggers ----

/** "!Party" -> "party". */
export const commandNameSchema = z
  .string("must be text")
  .max(51, "must be 1 to 50 letters, digits or _ (without spaces)")
  .transform((s) => s.toLowerCase().replace(/^!/, ""))
  .pipe(z.string().regex(COMMAND_NAME, "must be 1 to 50 letters, digits or _ (without spaces)"));

export interface CommandTrigger {
  /** Lower case, without the "!": "party". */
  name: string;
  /** Other names that start it ("Also works as", S-13). */
  aliases: string[];
}

export interface RewardTrigger {
  /** The Twitch reward id; null for any reward. */
  id: string | null;
}

export interface TimerTrigger {
  /** "Every": how often. Kept while another way is chosen, so switching back finds it. */
  intervalSeconds: number;
  /** Also run when the stream starts ("Every" only). */
  atStreamStart: boolean;
  /** How long after the stream starts, in seconds. */
  startDelaySeconds: number;
  /**
   * How it runs (S-17-timers "Runs", gap fixes 2026-12-22): absent for "Every" (the interval); "daily" at
   * `time` on `days`; "once" at `date` and `time`. Times are this PC's clock.
   */
  mode?: TimerMode;
  /** "HH:MM" on the 24-hour clock, with "daily" and "once". */
  time?: string;
  /** "daily": the days it runs, 0 for Sunday to 6 for Saturday, in order. */
  days?: number[];
  /** "once": the day, "YYYY-MM-DD". */
  date?: string;
}

export const TIMER_MODES = ["daily", "once"] as const;
export type TimerMode = (typeof TIMER_MODES)[number];
/** Every day of the week, as a daily timer starts. */
export const EVERY_DAY: readonly number[] = [0, 1, 2, 3, 4, 5, 6];
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether "YYYY-MM-DD" is a real day. */
export function isCalendarDate(text: string): boolean {
  const m = CALENDAR_DATE.exec(text);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(y, mo - 1, d);
  return at.getFullYear() === y && at.getMonth() === mo - 1 && at.getDate() === d;
}

/**
 * One trigger: an event type plus that type's options. Only the option that belongs to the type is
 * kept (`command` with chat.command, `reward` with twitch.reward.redeemed and, when it names a reward,
 * twitch.reward.updated, `timer` with timer.fired).
 */
export interface Trigger {
  event: string;
  command?: CommandTrigger;
  reward?: RewardTrigger;
  timer?: TimerTrigger;
  /** "The title or category changes" (S-17 "Watch"): only the title, or only the category. Absent: either. */
  watch?: ChannelWatch;
  /** "A Twitch goal starts / moves on / ends" (S-17 "Goal"): one kind of goal. Absent: any goal. */
  goal?: TwitchGoalChoice;
  /** "Someone upgrades a gifted or Prime sub" (S-17 "From"): one kind. Absent: either. */
  upgrade?: SubUpgradeKind;
  /** "An ad break is about to start" (S-17 "Warn me"): how many seconds before it. Always there with that event. */
  before?: number;
  /** "A donation arrives" and the other payments, and what supporters do (S-17 "From"): one service's. Absent: any service. */
  from?: DonationProviderId;
  /** "Someone uses one of Twitch's own rewards" (S-17-builtin "Which"): one reward. Absent: any of them. */
  builtin?: TwitchBuiltinReward;
  /** "Someone uses a Power-up" (S-17-builtin "Which"): one Power-up. Absent: any of them. */
  powerUp?: TwitchPowerUp;
  /**
   * "Someone joins or renews a membership" (S-17-triggers "Which payments", decision record 65): "new" only the
   * payment that starts it, "again" only renewals ("Someone pays again for a membership"). Absent: either.
   */
  paid?: MembershipPaid;
  /**
   * "The show starts / A part of the show starts / The show ends" (S-17 "Which show", decision record 55): one show
   * of the running order, by id. Absent: any show.
   */
  show?: string;
  /** "A part of the show starts" (S-17 "Which part"): one part of that show, by id. Only with `show`. Absent: any part. */
  part?: string;
}

/**
 * The running order's own events (decision record 55, stage 5 of 2026-12-23): rules can start when a show starts,
 * when one of its parts starts and when it ends. The running order publishes them; nothing else does.
 */
export const SHOW_EVENTS = { started: "show.started", partStarted: "show.part_started", ended: "show.ended" } as const;
export const SHOW_EVENT_TYPES: readonly string[] = Object.values(SHOW_EVENTS);
/** Whether an event type is one of the running order's own. */
export function isShowEvent(type: string): boolean {
  return SHOW_EVENT_TYPES.includes(type);
}
/** A show's and a part's id, as the running order writes them (shows.ts holds the same; rules.ts can't import it). */
const SHOW_ID = /^sh-[a-z0-9]{6,20}$/;
const SHOW_PART_ID = /^pt-[a-z0-9]{6,20}$/;

/** Twitch's own rewards and Power-ups as triggers (gap fixes 2026-12-22). */
export const BUILTIN_REWARD_EVENT = "twitch.reward.builtin";
export const POWER_UP_EVENT = "twitch.power_up";

export const MEMBERSHIP_PAID = ["new", "again"] as const;
export type MembershipPaid = (typeof MEMBERSHIP_PAID)[number];

/** The event whose trigger has `before` (decision record 48). */
export const AD_BREAK_SOON_EVENT = "twitch.ad_break.soon";
/** How long before an ad a rule can start, in seconds, and what it is until changed. */
export const AD_WARNING_SECONDS = { min: 10, max: 600, start: 60 } as const;

export const CHANNEL_WATCH = ["title", "category"] as const;
export type ChannelWatch = (typeof CHANNEL_WATCH)[number];
export const SUB_UPGRADE_KINDS = ["gift", "prime"] as const;
export type SubUpgradeKind = (typeof SUB_UPGRADE_KINDS)[number];
/** The goal events, whose trigger may name a kind of goal. */
const GOAL_TRIGGER_EVENTS: readonly string[] = ["twitch.goal.begin", "twitch.goal.progress", "twitch.goal.end"];

const commandTriggerSchema = z.object({
  name: commandNameSchema,
  aliases: z.array(commandNameSchema).max(RULE_LIMITS.maxAliases, `may hold at most ${RULE_LIMITS.maxAliases} names`).default([]),
});

const timerTriggerSchema = z
  .object({
    intervalSeconds: whole(60, 24 * 60 * 60),
    atStreamStart: bool(false),
    startDelaySeconds: whole(0, 3600).default(0),
    mode: z.enum(TIMER_MODES, "must be daily or once").nullable().optional(),
    time: z.string().regex(CLOCK_TIME, "must be a time such as 19:30").nullable().optional(),
    days: z
      .array(whole(0, 6))
      .max(7)
      .nullable()
      .optional()
      .transform((days) => (days ? [...new Set(days)].sort((a, b) => a - b) : days)),
    date: z.string().refine(isCalendarDate, "must be a day such as 2026-12-31").nullable().optional(),
  })
  .superRefine((t, ctx) => {
    if (t.mode && !t.time) ctx.addIssue({ code: "custom", path: ["time"], message: "must say what time it runs" });
    if (t.mode === "daily" && t.days && t.days.length === 0) ctx.addIssue({ code: "custom", path: ["days"], message: "must run on at least one day" });
    if (t.mode === "once" && !t.date) ctx.addIssue({ code: "custom", path: ["date"], message: "must say which day it runs" });
  })
  .transform((t): TimerTrigger => {
    const base = { intervalSeconds: t.intervalSeconds, startDelaySeconds: t.startDelaySeconds };
    if (t.mode === "daily") return { ...base, atStreamStart: false, mode: "daily", time: t.time!, days: t.days ?? [...EVERY_DAY] };
    if (t.mode === "once") return { ...base, atStreamStart: false, mode: "once", time: t.time!, date: t.date! };
    return { ...base, atStreamStart: t.atStreamStart };
  });

export const triggerSchema: z.ZodType<Trigger> = z
  .object({
    event: ruleEventTypeSchema,
    command: commandTriggerSchema.optional(),
    reward: z
      .object({ id: z.string().max(64).nullable().default(null) })
      .nullable()
      .optional(),
    timer: timerTriggerSchema.optional(),
    watch: z.enum(CHANNEL_WATCH, "must be title or category").nullable().optional(),
    goal: z
      .enum(TWITCH_GOAL_CHOICES, `must be one of ${TWITCH_GOAL_CHOICES.join(", ")}`)
      .nullable()
      .optional(),
    upgrade: z.enum(SUB_UPGRADE_KINDS, "must be gift or prime").nullable().optional(),
    before: whole(AD_WARNING_SECONDS.min, AD_WARNING_SECONDS.max).nullable().optional(),
    from: z
      .enum(DONATION_PROVIDERS, `must be one of ${DONATION_PROVIDERS.join(", ")}`)
      .nullable()
      .optional(),
    builtin: z
      .enum(TWITCH_BUILTIN_REWARDS, `must be one of ${TWITCH_BUILTIN_REWARDS.join(", ")}`)
      .nullable()
      .optional(),
    powerUp: z
      .enum(TWITCH_POWER_UPS, `must be one of ${TWITCH_POWER_UPS.join(", ")}`)
      .nullable()
      .optional(),
    paid: z.enum(MEMBERSHIP_PAID, "must be new or again").nullable().optional(),
    show: z.string().regex(SHOW_ID, "must be one of your shows").nullable().optional(),
    part: z.string().regex(SHOW_PART_ID, "must be one of the show's parts").nullable().optional(),
  })
  .superRefine((t, ctx) => {
    if (t.event === "chat.command" && !t.command) ctx.addIssue({ code: "custom", path: ["command"], message: "must say which command starts it" });
    if (t.event === "timer.fired" && !t.timer) ctx.addIssue({ code: "custom", path: ["timer"], message: "must say how often it runs" });
  })
  .transform((t): Trigger => {
    if (t.event === "chat.command" && t.command) {
      const name = t.command.name;
      return { event: t.event, command: { name, aliases: [...new Set(t.command.aliases)].filter((a) => a !== name) } };
    }
    if (t.event === "twitch.reward.redeemed") return { event: t.event, reward: { id: t.reward?.id ?? null } };
    // A redemption accepted or refunded: one reward's, when it names one (S-15 "I'll approve each one").
    if (t.event === "twitch.reward.updated") return t.reward?.id ? { event: t.event, reward: { id: t.reward.id } } : { event: t.event };
    if (t.event === "timer.fired" && t.timer) return { event: t.event, timer: { ...t.timer } };
    // Decision record 38: the options of the new Twitch triggers; none means any.
    if (t.event === "twitch.channel.updated" && t.watch) return { event: t.event, watch: t.watch };
    if (GOAL_TRIGGER_EVENTS.includes(t.event) && t.goal) return { event: t.event, goal: t.goal };
    if (t.event === "twitch.sub.upgraded" && t.upgrade) return { event: t.event, upgrade: t.upgrade };
    if (t.event === DONATION_EVENTS.membership && (t.from || t.paid))
      return { event: t.event, ...(t.from ? { from: t.from } : {}), ...(t.paid ? { paid: t.paid } : {}) };
    if ((isDonorEvent(t.event) || isWishlistEvent(t.event) || isSupporterEvent(t.event)) && t.from) return { event: t.event, from: t.from };
    if (t.event === AD_BREAK_SOON_EVENT) return { event: t.event, before: t.before ?? AD_WARNING_SECONDS.start };
    if (t.event === BUILTIN_REWARD_EVENT && t.builtin) return { event: t.event, builtin: t.builtin };
    if (t.event === POWER_UP_EVENT && t.powerUp) return { event: t.event, powerUp: t.powerUp };
    // The running order's events: one show, and with "A part of the show starts" one part of it (decision record 55).
    if (isShowEvent(t.event) && t.show) return { event: t.event, show: t.show, ...(t.event === SHOW_EVENTS.partStarted && t.part ? { part: t.part } : {}) };
    return { event: t.event };
  });

// ---- Conditions ("Checks") ----

export type Condition =
  /**
   * Who may trigger it. "everyone" lets anyone through; the broadcaster always passes. `ownRoles` (decision record
   * 63, S-13 and S-17 "Or anyone with"): the streamer's own roles, by id, that also let somebody through. They widen
   * who passes, never narrow it; left out when there are none.
   */
  | { kind: "role"; anyOf: (RuleRoleName | "everyone")[]; minTier: number | null; ifFollowerUnknown: "allow" | "deny"; ownRoles?: string[] }
  /** Per rule (or per shared `key`) or per viewer. `bypass` roles skip it (V1: mods skip) but still start it. */
  | { kind: "cooldown"; per: "rule" | "user"; seconds: number; key: string | null; bypass: RuleRoleName[] }
  /** A number on the event within a range. `currency` limits money to one currency (no conversion). */
  | { kind: "amount"; field: AmountField; min: number | null; max: number | null; currency: string | null }
  | { kind: "live"; when: "live" | "offline" }
  /** "Not into an empty chat": at least N messages in the last M minutes, or since the rule last ran. */
  | { kind: "chatActivity"; minMessages: number; withinMinutes: number | null }
  | { kind: "text"; field: TextField; mode: TextMatchMode; value: string; caseSensitive: boolean }
  /** A payload value equals a constant, e.g. `isGift` is false. */
  | { kind: "field"; field: string; equals: string | number | boolean | null }
  /**
   * The time on this PC, from `from` up to (not including) `to`, both "HH:MM" on the 24-hour clock.
   * A span that ends earlier than it starts runs past midnight ("22:00" to "02:00").
   */
  | { kind: "timeOfDay"; from: string; to: string }
  /** The scene on air in OBS (its program scene) is one of these (`is` true) or none of them (`is` false). */
  | { kind: "obsScene"; scenes: string[]; is: boolean }
  /**
   * The viewer's first chat message this stream (since the stream went live, or since ShowSteward
   * started if that was later). Twitch's chat events do not say whether a viewer has chatted
   * before, so ShowSteward counts it.
   */
  | { kind: "firstChat" }
  /**
   * The first time ShowSteward has seen the viewer in the streamer's chat, ever. Twitch's chat
   * events do not say whether a viewer has chatted before, so ShowSteward keeps its own list of the
   * Twitch user ids it has seen in the channel, starting when the streamer first connects. The
   * streamer and chat bots never count.
   */
  | { kind: "firstTimeChatter" }
  /**
   * Viewer points (decision record 60; S-13 "Costs points"): the viewer has at least `amount` of the currency
   * (S-17 "Has 100 Coins"). When it is what stops the rule, `short` is said in chat ("" says nothing). With
   * viewer points off, or nobody behind the event (a hotkey, a deck button, the dashboard), it holds.
   */
  | { kind: "points"; currency: string; amount: number; short: string }
  | { kind: "all"; conditions: Condition[] }
  | { kind: "any"; conditions: Condition[] }
  | { kind: "not"; condition: Condition };

export type ConditionKind = Condition["kind"];

const roleList = z.array(z.enum(RULE_ROLE_NAMES, `must be one of ${RULE_ROLE_NAMES.join(", ")}`)).max(RULE_ROLE_NAMES.length);
/** The streamer's own roles' ids (regulars.ts `viewerRoleIdSchema`), and how many a check can pick (REGULARS_LIMITS.roles). */
const OWN_ROLE_ID = /^[a-z0-9-]{1,40}$/;
const OWN_ROLES_MAX = 50;

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.discriminatedUnion(
    "kind",
    [
      z
        .object({
          kind: z.literal("role"),
          anyOf: z
            .array(z.enum([...RULE_ROLE_NAMES, "everyone"], `must be one of ${[...RULE_ROLE_NAMES, "everyone"].join(", ")}`))
            .max(RULE_ROLE_NAMES.length + 1)
            .transform((roles) => [...new Set(roles)]),
          minTier: whole(1, 3).nullable().default(null),
          ifFollowerUnknown: z.enum(["allow", "deny"], "must be allow or deny").default("deny"),
          ownRoles: z
            .array(z.string().regex(OWN_ROLE_ID, "must be one of your roles"))
            .max(OWN_ROLES_MAX)
            .optional()
            .transform((roles) => (roles && roles.length > 0 ? [...new Set(roles)] : undefined)),
        })
        .superRefine((c, ctx) => {
          if (c.anyOf.length === 0 && (c.ownRoles?.length ?? 0) === 0)
            ctx.addIssue({ code: "custom", path: ["anyOf"], message: "must name at least one role" });
        }),
      z.object({
        kind: z.literal("cooldown"),
        per: z.enum(["rule", "user"], "must be rule or user"),
        seconds: whole(0, RULE_LIMITS.maxCooldownSeconds),
        key: z.string().regex(RULE_ID, "must be letters, digits, - or _").nullable().default(null),
        bypass: roleList.default([]).transform((roles) => [...new Set(roles)]),
      }),
      z
        .object({
          kind: z.literal("amount"),
          field: z.enum(AMOUNT_FIELDS, `must be one of ${AMOUNT_FIELDS.join(", ")}`),
          min: nonNegative(1e9).nullable().default(null),
          max: nonNegative(1e9).nullable().default(null),
          currency: z.string().regex(CURRENCY, "must be a three-letter code such as GBP").nullable().default(null),
        })
        .superRefine((c, ctx) => {
          if (c.min === null && c.max === null) ctx.addIssue({ code: "custom", message: "needs a minimum, a maximum or both" });
          if (c.min !== null && c.max !== null && c.min > c.max) ctx.addIssue({ code: "custom", message: "minimum is above the maximum" });
        }),
      z.object({ kind: z.literal("live"), when: z.enum(["live", "offline"], "must be live or offline") }),
      z.object({ kind: z.literal("chatActivity"), minMessages: whole(0, 10_000), withinMinutes: whole(1, 240).nullable().default(null) }),
      z.object({
        kind: z.literal("text"),
        field: z.enum(TEXT_FIELDS, `must be one of ${TEXT_FIELDS.join(", ")}`).default("message"),
        mode: z.enum(TEXT_MATCH_MODES, `must be one of ${TEXT_MATCH_MODES.join(", ")}`),
        value: text(500, 1),
        caseSensitive: bool(false),
      }),
      z.object({
        kind: z.literal("field"),
        field: z.string().max(131).regex(FIELD_PATH, "must be a payload field name such as isGift"),
        equals: z.union(
          [z.null(), z.boolean(), z.number(), z.string().max(200, "must be at most 200 characters")],
          "must be text, a number, true, false or null",
        ),
      }),
      z
        .object({
          kind: z.literal("timeOfDay"),
          from: z.string("must be text").regex(CLOCK_TIME, 'must be a time such as "18:30"'),
          to: z.string("must be text").regex(CLOCK_TIME, 'must be a time such as "22:00"'),
        })
        .refine((c) => c.from !== c.to, { message: "must start and end at different times", path: ["to"] }),
      z.object({
        kind: z.literal("obsScene"),
        scenes: z
          .array(text(256, 1))
          .min(1, "must name at least one scene")
          .max(RULE_LIMITS.maxConditions, `may hold at most ${RULE_LIMITS.maxConditions} scenes`)
          .transform((list) => [...new Set(list)]),
        is: bool(true),
      }),
      z.object({ kind: z.literal("firstChat") }),
      z.object({ kind: z.literal("firstTimeChatter") }),
      z.object({
        kind: z.literal("points"),
        currency: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, "must name one of your currencies"),
        amount: whole(1, 1_000_000_000_000),
        short: text(400).default(""),
      }),
      z.object({ kind: z.literal("all"), conditions: z.array(conditionSchema).max(RULE_LIMITS.maxConditions) }),
      z.object({ kind: z.literal("any"), conditions: z.array(conditionSchema).max(RULE_LIMITS.maxConditions) }),
      z.object({ kind: z.literal("not"), condition: conditionSchema }),
    ],
    "is not a known condition",
  ),
);

/** What the checks that depend on the moment are called, in messages. */
export const MOMENT_WORDS: Readonly<Record<string, string>> = {
  live: "stream is live",
  cooldown: "cooldown",
  chatActivity: "chat activity",
  timeOfDay: "time of day",
  obsScene: "OBS scene",
  firstChat: "first message",
  firstTimeChatter: "first time in your chat",
  points: "viewer points",
};

/** Conditions that depend on the moment, not the event: a "first" case may not use them. Returns the first kind found. */
export function momentCondition(c: Condition): string | null {
  switch (c.kind) {
    case "live":
    case "cooldown":
    case "chatActivity":
    case "timeOfDay":
    case "obsScene":
    case "firstChat":
    case "firstTimeChatter":
    case "points":
      return c.kind;
    case "all":
    case "any":
      return c.conditions.map(momentCondition).find((k) => k !== null) ?? null;
    case "not":
      return momentCondition(c.condition);
    default:
      return null;
  }
}

function conditionDepth(c: Condition): number {
  if (c.kind === "all" || c.kind === "any") return 1 + Math.max(0, ...c.conditions.map(conditionDepth));
  if (c.kind === "not") return 1 + conditionDepth(c.condition);
  return 0;
}

export const conditionListSchema = z
  .array(conditionSchema)
  .max(RULE_LIMITS.maxConditions, `may hold at most ${RULE_LIMITS.maxConditions} items`)
  .superRefine((list, ctx) => {
    list.forEach((c, i) => {
      if (conditionDepth(c) > RULE_LIMITS.maxConditionDepth)
        ctx.addIssue({ code: "custom", path: [i], message: `conditions may be nested at most ${RULE_LIMITS.maxConditionDepth} deep` });
    });
  });

// ---- Actions ----

export type ActionNode =
  | { type: "sequence"; steps: ActionNode[]; stopOnError: boolean }
  | { type: "parallel"; branches: ActionNode[] }
  | { type: "random"; choices: { weight: number; action: ActionNode }[] }
  | { type: "wait"; ms: number }
  /** Sets a text variable for later steps from a template: name "greeting", template "Welcome {user}". */
  | { type: "set"; name: string; template: string }
  /** A concrete action from the Core's registry: animation, chat message, OBS, another rule, ... */
  | { type: "action"; action: string; params: Record<string, unknown> }
  /**
   * The first case whose conditions the event meets runs, and no other; if none does, `otherwise`
   * runs (when there is one). An alert's variations (S-11). Cases are judged by the event alone,
   * so they may not use conditions that depend on the moment (live, cooldown, chat activity).
   */
  | { type: "first"; cases: { when: Condition[]; action: ActionNode }[]; otherwise: ActionNode | null };

export type ActionNodeType = ActionNode["type"];

/** Plain JSON data, at most RULE_LIMITS.maxParamsBytes, with no `__proto__` keys. */
const paramsSchema = z
  .record(z.string(), z.unknown(), "must be an object")
  .default({})
  .transform((params, ctx) => {
    let json: string;
    try {
      json = JSON.stringify(params);
    } catch {
      ctx.addIssue({ code: "custom", message: "must be plain data" });
      return z.NEVER;
    }
    if (json.length > RULE_LIMITS.maxParamsBytes) {
      ctx.addIssue({ code: "custom", message: `must be smaller than ${RULE_LIMITS.maxParamsBytes / 1024} KB` });
      return z.NEVER;
    }
    return JSON.parse(json, (key, v: unknown) => (key === "__proto__" ? undefined : v)) as Record<string, unknown>;
  });

export const actionNodeSchema: z.ZodType<ActionNode> = z.lazy(() =>
  z.discriminatedUnion(
    "type",
    [
      z.object({ type: z.literal("sequence"), steps: z.array(actionNodeSchema).max(50, "may hold at most 50 items"), stopOnError: bool(false) }),
      z.object({ type: z.literal("parallel"), branches: z.array(actionNodeSchema).max(20, "may hold at most 20 items") }),
      z.object({
        type: z.literal("random"),
        choices: z
          .array(z.object({ weight: nonNegative(1_000_000).default(1), action: actionNodeSchema }))
          .min(1, "needs at least one choice")
          .max(50, "may hold at most 50 items")
          .refine((choices) => choices.some((c) => c.weight > 0), "at least one choice needs a weight above 0"),
      }),
      z.object({ type: z.literal("wait"), ms: whole(0, RULE_LIMITS.maxWaitMs) }),
      z.object({
        type: z.literal("set"),
        name: z.string().max(32).regex(VARIABLE_NAME, "must start with a letter and use only letters, digits or _"),
        template: text(2000),
      }),
      z.object({
        type: z.literal("action"),
        action: z.string().max(64).regex(ACTION_NAME, 'must be a lower-case action name such as "chat.send"'),
        params: paramsSchema,
      }),
      z
        .object({
          type: z.literal("first"),
          cases: z.array(z.object({ when: conditionListSchema, action: actionNodeSchema })).max(50, "may hold at most 50 items"),
          otherwise: actionNodeSchema.nullable().default(null),
        })
        .superRefine((n, ctx) => {
          if (n.cases.length === 0 && n.otherwise === null)
            ctx.addIssue({ code: "custom", path: ["cases"], message: "needs at least one case or an otherwise" });
          n.cases.forEach((c, i) =>
            c.when.forEach((w, j) => {
              const moment = momentCondition(w);
              if (moment)
                ctx.addIssue({
                  code: "custom",
                  path: ["cases", i, "when", j],
                  message: `a choice is made from the event alone, so it cannot use a ${MOMENT_WORDS[moment] ?? moment} check`,
                });
            }),
          );
        }),
    ],
    "must be sequence, parallel, random, first, wait, set or action",
  ),
);

/** Children of a node, in order. */
export function actionChildren(node: ActionNode): ActionNode[] {
  switch (node.type) {
    case "sequence":
      return node.steps;
    case "parallel":
      return node.branches;
    case "random":
      return node.choices.map((c) => c.action);
    case "first":
      return [...node.cases.map((c) => c.action), ...(node.otherwise ? [node.otherwise] : [])];
    default:
      return [];
  }
}

/** The whole action tree of a rule, with its depth and size limits. */
export const actionTreeSchema = actionNodeSchema.superRefine((tree, ctx) => {
  let nodes = 0;
  let deep = false;
  const walk = (node: ActionNode, depth: number): void => {
    nodes++;
    if (depth > RULE_LIMITS.maxActionDepth) deep = true;
    for (const child of actionChildren(node)) walk(child, depth + 1);
  };
  walk(tree, 0);
  if (deep) ctx.addIssue({ code: "custom", message: `actions may be nested at most ${RULE_LIMITS.maxActionDepth} deep` });
  if (nodes > RULE_LIMITS.maxActionNodes) ctx.addIssue({ code: "custom", message: `a rule may have at most ${RULE_LIMITS.maxActionNodes} steps` });
});

/** Every concrete action name used in a tree, for "this rule needs X" checks. */
export function actionNamesIn(node: ActionNode): string[] {
  if (node.type === "action") return [node.action];
  return actionChildren(node).flatMap(actionNamesIn);
}

// ---- The rule ----

export interface RuleMeta {
  description: string;
  /** A folder-like group name for the screens ("Trade Bot", "Hype"), or null. */
  group: string | null;
  tags: string[];
  /** Milliseconds since the Unix epoch. */
  createdAt: number;
  updatedAt: number;
}

export interface Rule {
  id: string;
  name: string;
  kind: RuleKind;
  enabled: boolean;
  /** Any of them starts the rule (S-17). At least one. */
  triggers: Trigger[];
  /** All must hold. Use an "any" condition for either-or. No conditions means it always runs. */
  conditions: Condition[];
  actions: ActionNode;
  /** S-17 "If it's triggered again while it is still running". */
  whileRunning: WhileRunning;
  /**
   * S-17 "Also play the normal alert": off, a rule that runs for an event replaces the alert for
   * that event (only an alert rule's own run is left out). Means nothing for an alert rule.
   */
  alsoPlayAlert: boolean;
  meta: RuleMeta;
}

/** What callers give to add a rule: everything but the id and timestamps, with defaults for the rest. */
export type RuleInput = Partial<Omit<Rule, "id" | "meta">> &
  Pick<Rule, "name" | "triggers"> & { meta?: Partial<Pick<RuleMeta, "description" | "group" | "tags">> };

const epochMs = z.number().int("must be a whole number").min(0).max(Number.MAX_SAFE_INTEGER);

const metaSchema = z
  .object({
    description: text(1000).default(""),
    group: text(50).nullable().default(null),
    tags: z
      .array(text(30, 1))
      .max(20, "may hold at most 20 items")
      .default([])
      .transform((tags) => [...new Set(tags)]),
    createdAt: epochMs.default(0),
    updatedAt: epochMs.optional(),
  })
  .default({ description: "", group: null, tags: [], createdAt: 0 })
  .transform((m): RuleMeta => ({ ...m, updatedAt: m.updatedAt ?? m.createdAt }));

/** Plain data compared without caring for key order. */
export function sameRuleData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameRuleData(x, b[i]));
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => sameRuleData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * Rule schema version 1 to 2 for one rule: its one `trigger` (with `also`, more event types)
 * becomes the list `triggers`, and "while running" is "run alongside", as every version 1 rule
 * behaved. Anything else is left for the schema to check.
 */
export function upgradeRuleV1(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const rule = value as Record<string, unknown>;
  if (rule.triggers !== undefined || rule.trigger === undefined) return value;
  const { trigger, ...rest } = rule;
  // Version 1 had no "while running": every start ran, and the lanes kept the on-stream parts in order.
  const kept = { whileRunning: "parallel", ...rest };
  if (typeof trigger !== "object" || trigger === null || Array.isArray(trigger)) return { ...kept, triggers: [trigger] };
  const { also, ...first } = trigger as Record<string, unknown>;
  const more = Array.isArray(also) ? also.map((event: unknown) => ({ event })) : also === undefined ? [] : [{ event: also }];
  return { ...kept, triggers: [first, ...more] };
}

export const ruleSchema: z.ZodType<Rule> = z
  .object({
    id: ruleIdSchema,
    name: text(RULE_LIMITS.maxNameLength, 1)
      .transform((s) => s.trim())
      .pipe(z.string().min(1, "must not be blank")),
    kind: ruleKindSchema.default("custom"),
    enabled: bool(true),
    triggers: z
      .array(triggerSchema)
      .min(1, "needs at least one trigger")
      .max(RULE_LIMITS.maxTriggers, `may hold at most ${RULE_LIMITS.maxTriggers} triggers`)
      .transform((list) => list.filter((t, i) => list.findIndex((u) => sameRuleData(u, t)) === i))
      .superRefine((list, ctx) => {
        if (list.filter((t) => t.event === "timer.fired").length > 1) ctx.addIssue({ code: "custom", message: "a rule can have only one timer" });
      }),
    conditions: conditionListSchema.default([]),
    actions: actionTreeSchema.default({ type: "sequence", steps: [], stopOnError: false }),
    whileRunning: whileRunningSchema.default("queue"),
    alsoPlayAlert: bool(true),
    meta: metaSchema,
  })
  .transform((r): Rule => ({ ...r }));

export const RULE_SET_FORMAT = "showsteward-rules";

/** A rule set as exported: one JSON document that imports back unchanged. */
export interface RuleSetDocument {
  format: typeof RULE_SET_FORMAT;
  /** The rule schema version it was written with. */
  schemaVersion: number;
  exportedAt: string;
  rules: Rule[];
}

/** Turns a zod issue path into "triggers[0].command.name". */
export function rulePath(path: readonly PropertyKey[]): string {
  return path.map((p, i) => (typeof p === "number" ? `[${p}]` : `${i === 0 ? "" : "."}${String(p)}`)).join("");
}

// ---- Run reports (the rule editor's "Test this rule", S-17) ----

export const runStepSchema = z.object({
  /** Where in the tree: "actions.steps[1]". */
  path: z.string().max(400),
  type: z.enum(["action", "wait"]),
  /** The action's name ("chat.send"); null for a wait. */
  action: z.string().max(64).nullable(),
  /** Milliseconds from the start of the run. */
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative().nullable(),
  status: z.enum(["done", "failed", "cancelled", "running"]),
  /** What it did, in plain words, when the action said ("Chat: Thank you ..."). */
  note: z.string().max(600).nullable(),
  /** Why it failed. */
  reason: z.string().max(600).nullable(),
});
export type RunStep = z.output<typeof runStepSchema>;

export const runReportSchema = z.object({
  runId: z.string().max(64),
  test: z.boolean(),
  status: z.enum(["completed", "completed-with-failures", "cancelled"]),
  failures: z.array(z.object({ path: z.string().max(400), action: z.string().max(64), reason: z.string().max(600) })).max(RULE_LIMITS.maxActionNodes),
  actionsRun: z.number().int().nonnegative(),
  startedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative(),
  steps: z.array(runStepSchema).max(RULE_LIMITS.maxActionNodes * 2),
});

// ---- `rules.*` methods ----

/** How often a rule ran (S-16 "ran 4 times", S-17 "Ran 4 times. Last run: Tuesday at 21:14", S-13 "Used 1,204 times. Last used by tin_can_tom"). Test runs are not counted. */
export const ruleStatsSchema = z.object({
  runs: z.number().int().nonnegative(),
  /** Milliseconds since the Unix epoch, or null if it has never run. */
  lastRunAt: z.number().int().nonnegative().nullable(),
  /** Who started the last run (display name), when the event had a viewer. */
  lastBy: z.string().max(64).nullable(),
  /** How the last finished run went. */
  lastResult: z
    .object({
      status: z.enum(["completed", "completed-with-failures", "cancelled"]),
      actionsRun: z.number().int().nonnegative(),
      failures: z.number().int().nonnegative(),
    })
    .nullable(),
});

/** A rule as the rule editor sees it: the rule, how often it ran, and anything that would stop an action running. */
export const ruleViewSchema = z.object({
  rule: ruleSchema,
  stats: ruleStatsSchema,
  /** Unknown actions and bad action settings, with where they are. Empty when all is well. */
  problems: z.array(z.object({ path: z.string().max(400), action: z.string().max(64), reason: z.string().max(600) })).max(RULE_LIMITS.maxActionNodes),
});
export type RuleView = z.output<typeof ruleViewSchema>;

export const ruleTargetSchema = z.object({ id: ruleIdSchema });

/**
 * The version a save of a rule, alert, command or theme of one's own was made from: its `updated` stamp (a rule's
 * `meta.updatedAt`) as it was read. If it has changed since, the save is refused as bad_request with
 * plain words and nothing changes. Left out, the save replaces whatever is there.
 */
export const readAtSchema = z.number().int().nonnegative();

/**
 * The id a new rule, command or timed message is to have: made once by the form it is made in, and sent with each save
 * until one is answered. A save can be in use and still come back refused (a full disk: it is kept until ShowSteward
 * closes), so the next one from the same form changes what is there rather than adding a second. Not for assistants.
 */
export const asNewSchema = ruleIdSchema;

/**
 * `rules.save`: a whole rule (as the rule editor holds it). No id adds it; an id replaces that
 * rule. The Core checks it with `ruleSchema` and answers a problem in plain words, so the params
 * are checked for shape only here.
 */
export const ruleSaveParamsSchema = z.object({
  rule: z.record(z.string(), z.unknown()),
  readAt: readAtSchema.optional(),
  asNew: asNewSchema.optional(),
});

/** `rules.putBack`: rules as they were, each with the `readAt` of the one it replaces. */
export const rulesPutBackParamsSchema = z.object({
  rules: z
    .array(z.object({ rule: ruleSchema, readAt: readAtSchema }))
    .min(1)
    .max(RULE_LIMITS.maxRules),
});

/**
 * `rules.test` (S-17 "Test this rule"): sample values for the trigger's event, and whether to
 * pretend the stream is live. Nothing is sent to Twitch, OBS or another service: the overlay plays,
 * and chat lines go to Activity only.
 */
export const ruleSampleSchema = z.object({
  /** Which trigger's event to use (0 is the first). */
  trigger: z
    .number()
    .int()
    .min(0)
    .max(RULE_LIMITS.maxTriggers - 1)
    .optional(),
  user: z.string().max(64).optional(),
  amount: z.number().min(0).max(1_000_000).optional(),
  currency: z.string().regex(CURRENCY).optional(),
  message: z.string().max(500).optional(),
  /** The words after a command ({input}). */
  input: z.string().max(500).optional(),
  /** "Stream is: Live (pretend) / Offline (pretend)". Absent: as it really is. */
  live: z.boolean().optional(),
});
export type RuleSample = z.output<typeof ruleSampleSchema>;

export const ruleTestResultSchema = z.object({
  /** True when the actions ran. */
  fired: z.boolean(),
  /** Why not, when they did not. */
  reason: z.string().max(600).nullable(),
  /** The trigger's event type the sample was for. */
  eventType: z.string().max(64),
  /** Each top-level check, in order, with why it failed. Checks after a failed one are not looked at. */
  checks: z
    .array(z.object({ index: z.number().int().nonnegative(), pass: z.boolean(), reason: z.string().max(600).nullable() }))
    .max(RULE_LIMITS.maxConditions),
  /** The run, once it finished (or the longest the Core waits for it). */
  report: runReportSchema.nullable(),
  /** One plain sentence for the window. */
  message: z.string().max(600),
});
export type RuleTestResult = z.output<typeof ruleTestResultSchema>;

export const rulesCatalogueSchema = z.object({
  kinds: z.array(ruleKindSchema),
  /** Actions installed in this copy, for "Add an action". */
  actions: z.array(z.object({ name: z.string().max(64), label: z.string().max(200), outsideEffects: z.boolean() })).max(200),
  /** Event types a trigger can name, with their labels. */
  events: z.array(z.object({ type: z.string().max(64), label: z.string().max(200) })).max(500),
  limits: z.object({
    maxRules: z.number().int(),
    maxTriggers: z.number().int(),
    maxConditions: z.number().int(),
    maxActionNodes: z.number().int(),
    maxWaitMs: z.number().int(),
    maxCooldownSeconds: z.number().int(),
  }),
});
export type RulesCatalogue = z.output<typeof rulesCatalogueSchema>;

export const ruleImportParamsSchema = z.object({
  /** The exported file's text. */
  text: z.string().max(2 * 1024 * 1024),
  /** "replace" swaps the whole set; "add" appends, giving clashing ids new ones. Default "add". */
  mode: z.enum(["replace", "add"]).optional(),
});
export const ruleImportResultSchema = z.object({
  imported: z.number().int().nonnegative(),
  renamedIds: z.record(z.string(), z.string()),
});
export const ruleExportResultSchema = z.object({ text: z.string(), count: z.number().int().nonnegative() });
