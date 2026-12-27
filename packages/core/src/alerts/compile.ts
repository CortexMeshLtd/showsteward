/**
 * An alert (S-10's form) as a rule, and back (decision record 4: every alert is a rule of kind
 * "alert").
 *
 * The rule an alert makes:
 *   trigger:    its type's events (Gift subs: a gift of several and a single gift; Hype Train: begin,
 *               level up and end)
 *   conditions: Subscription leaves gifted subs to the Gift subs alert (isGift is false); Membership is
 *               for new members only (first is true, decision record 51); Big heist plays only for its
 *               "Only for" amount and over (an amount check on `won`, decision record 60)
 *   actions:    one "overlay.animation" step on the alerts lane, or, with variations (S-11), a
 *               "first" step: the first variation whose amount range the event fits plays its
 *               animation, and if none fits the main one plays. With S-10's Read aloud (decision
 *               record 40), a sequence of that and a "read-aloud" step, which reads after the
 *               animation and before the next alert (its "Only for" is the step's minAmount)
 *               Each variation's own number is in its step, so it goes where the rule goes: a theme's HTML for one
 *               variation is kept by it (decision 76)
 *   meta:       group "Alerts", tags "alert" and "alert:<type>"
 *
 * Reading a rule back makes the form from it, then makes the rule from that form again: only when
 * the two are the same is the alert editable here. A rule changed in the rule editor in a way the
 * form cannot show is listed but not editable (S-10 "Advanced").
 */
import {
  READ_ALOUD_ACTION,
  readAloudParamsSchema,
  ALERT_TYPES,
  ALERTS_LIMITS,
  builtInAnimation,
  builtInSound,
  variationNumberSchema,
  type Alert,
  type AlertTypeInfo,
  type AnyAlertKey,
  type AlertVariation,
  type BuiltInAnimation,
  type BuiltInSound,
  type VariationBasis,
} from "@showsteward/protocol";
import { parseTrigger, type ActionNode, type AmountField, type Condition, type Rule, type RuleInput } from "../engine/index.js";
import { ANIMATION_ACTION_NAME, findAnimation, parseAnimationParams, type AnimationActionParams, type AnimationLookups } from "../overlay/index.js";

export const ALERTS_GROUP = "Alerts";
export const ALERT_TAG = "alert";
const TYPE_TAG_PREFIX = "alert:";
export const alertTypeTag = (type: AnyAlertKey): string => `${TYPE_TAG_PREFIX}${type}`;

/** The volume an alert's sound starts at (S-10 shows 70%). */
export const DEFAULT_ALERT_VOLUME = 0.7;
/** Donation variations compare money in this currency until the streamer picks another (S-06 "Your currency"). */
export const DEFAULT_ALERT_CURRENCY = "GBP";

/** The ids of the alerts ShowSteward sets up, one per type. */
export const BUILT_IN_ALERT_IDS: Readonly<Record<AnyAlertKey, string>> = {
  follow: "alert-follow",
  subscription: "alert-subscription",
  resub: "alert-resub",
  gift: "alert-gift",
  cheer: "alert-cheer",
  raid: "alert-raid",
  donation: "alert-donation",
  membership: "alert-membership",
  "shop-order": "alert-shop-order",
  commission: "alert-commission",
  "chat-gift": "alert-chat-gift",
  reward: "alert-reward",
  "hype-train": "alert-hype-train",
  "catch-up": "alert-catch-up",
  "watch-streak": "alert-watch-streak",
  "sub-upgrade": "alert-sub-upgrade",
  "pay-it-forward": "alert-pay-it-forward",
  "bits-badge": "alert-bits-badge",
  "mod-anniversary": "alert-mod-anniversary",
  "twitch-reward": "alert-twitch-reward",
  "power-up": "alert-power-up",
  "slots-jackpot": "alert-slots-jackpot",
  "big-heist": "alert-big-heist",
};

/** The event number each variation basis compares. */
export const VARIATION_FIELDS: Readonly<Record<Exclude<VariationBasis, "per-reward">, AmountField>> = {
  bits: "bits",
  gifts: "count",
  tier: "tier",
  months: "months",
  money: "amount",
  streak: "streak",
};

export class AlertsError extends Error {
  readonly code: "not-found" | "invalid" | "not-editable" | "write-failed";
  constructor(code: AlertsError["code"], message: string) {
    super(message);
    this.name = "AlertsError";
    this.code = code;
  }
}

const invalid = (message: string): never => {
  throw new AlertsError("invalid", message);
};

/** Where alerts look up animations and sounds; `soundFiles` (the media library) is optional. */
export interface AlertCatalogue extends AnimationLookups {
  animations: (id: string) => BuiltInAnimation | undefined;
  sounds: (id: string) => BuiltInSound | undefined;
}

export const builtInCatalogue: AlertCatalogue = { animations: builtInAnimation, sounds: builtInSound };

/** An animation by id: a built-in, or one of the streamer's own (the catalogue's `userAnimations`). */
export function animationEntry(catalogue: AlertCatalogue, id: string): BuiltInAnimation | undefined {
  return findAnimation(id, catalogue)?.entry;
}

export function typeInfo(type: AnyAlertKey): AlertTypeInfo {
  const info = ALERT_TYPES.find((t) => t.key === type);
  if (!info) throw new AlertsError("invalid", `"${type}" is not a kind of alert.`);
  return info;
}

/** The form for a type as ShowSteward sets it up: its Marquee animation with that animation's words. */
export function defaultAlert(type: AnyAlertKey, id: string, catalogue: AlertCatalogue = builtInCatalogue): Alert {
  const info = typeInfo(type);
  const entry = catalogue.animations(info.animation);
  return {
    id,
    type,
    name: `${info.label} alert`,
    enabled: info.startsOn,
    builtIn: id === BUILT_IN_ALERT_IDS[type],
    editable: true,
    problem: info.problem,
    animation: info.animation,
    // Decision record 38's alerts play another alert's animation, so they bring their own words.
    mainLine: info.lines?.main ?? entry?.lines.main?.text ?? "",
    secondLine: info.lines?.second ?? entry?.lines.second?.text ?? "",
    showMessage: true, // as the approved editor (S-10) shows it
    sound: { source: "animation" },
    volume: DEFAULT_ALERT_VOLUME,
    duration: { mode: "animation" },
    currency: info.variationBy === "money" ? DEFAULT_ALERT_CURRENCY : null,
    variations: [],
    readAloud: null,
    // S-10-wins: Big heist starts at 5,000 Coins taken home.
    onlyFor: info.onlyFor?.start ?? null,
  };
}

/** The event number S-10's "Only for at least N" compares: bits, gifts or money. Null for alerts with no amount. */
export function readAloudAmountField(type: AnyAlertKey): AmountField | null {
  const basis = typeInfo(type).variationBy;
  return basis === "bits" || basis === "gifts" || basis === "money" ? VARIATION_FIELDS[basis] : null;
}

function readNode(alert: Alert): ActionNode | null {
  const r = alert.readAloud;
  if (!r) return null;
  const field = readAloudAmountField(alert.type);
  const minAmount = field && r.minAmount !== null ? { field, min: r.minAmount } : null;
  return { type: "action", action: READ_ALOUD_ACTION, params: { voice: r.voice, speed: r.speed, volume: r.volume, read: r.read, text: r.text, minAmount } };
}

// ---- Form to rule ----

/** A variation's step holds its own number. The alert's own step remembers the highest number given. */
interface StepNumbers {
  readonly variation?: number | undefined;
  readonly variationsMade?: number | undefined;
}

function playNode(alert: Alert, animation: string, own: StepNumbers): ActionNode {
  const sound = alert.sound;
  // O-22: a membership's big line is its tier, whichever of the cards plays.
  const title = typeInfo(alert.type).lines?.title;
  const params: Record<string, unknown> = {
    animation,
    lane: "alerts",
    durationMs: alert.duration.mode === "fixed" ? alert.duration.ms : null,
    // "Show what the viewer wrote" off: their words are left blank, and a line of only them is hidden.
    variables: alert.showMessage ? {} : { message: "", input: "" },
    lines: { main: alert.mainLine, second: alert.secondLine, ...(title ? { title } : {}) },
    sound:
      sound.source === "library"
        ? { source: "library", id: sound.id, volume: alert.volume }
        : sound.source === "file"
          ? { source: "file", asset: sound.asset, volume: alert.volume }
          : { source: sound.source, volume: alert.volume },
    // Only where there is one: an alert without variations is the rule it always was.
    ...(own.variation === undefined ? {} : { variation: own.variation }),
    ...(own.variationsMade ? { variationsMade: own.variationsMade } : {}),
  };
  return { type: "action", action: ANIMATION_ACTION_NAME, params };
}

function variationCondition(alert: Alert, basis: Exclude<VariationBasis, "per-reward">, v: AlertVariation): Condition {
  return {
    kind: "amount",
    field: VARIATION_FIELDS[basis],
    min: v.min,
    max: v.max,
    currency: basis === "money" ? (alert.currency ?? DEFAULT_ALERT_CURRENCY) : null,
  };
}

/** An alert rule's actions: the alert's own play, and the reading after it when Read aloud is on. */
export function alertSteps(actions: ActionNode): { alert: ActionNode; read: Extract<ActionNode, { type: "action" }> | null } {
  if (actions.type === "sequence" && actions.steps.length === 2) {
    const [alert, read] = actions.steps;
    if (alert && read?.type === "action" && read.action === READ_ALOUD_ACTION) return { alert, read };
  }
  return { alert: actions, read: null };
}

// ---- A variation's own number (decision 72) ----

/**
 * A number for each variation, in the order given: one that has one keeps it, and one without (or with one that is taken)
 * gets the next that was never used. `made`: the highest given so far.
 */
export function numberVariations(given: readonly (number | undefined)[], made = 0): { numbers: number[]; made: number } {
  const taken = new Set<number>();
  const kept = given.map((n) => (n !== undefined && !taken.has(n) ? (taken.add(n), n) : undefined));
  let top = Math.max(made, ...taken);
  const numbers = kept.map((n) => n ?? ++top);
  return { numbers, made: top };
}

const stepNumber = (node: ActionNode, name: "variation" | "variationsMade"): number | undefined => {
  const value = node.type === "action" && node.action === ANIMATION_ACTION_NAME ? node.params[name] : undefined;
  return variationNumberSchema.safeParse(value).data;
};

/** An alert's actions with a number for every variation that had none, as those saved before there were any. Null when none is missing. */
export function withVariationNumbers(actions: ActionNode): ActionNode | null {
  const { alert, read } = alertSteps(actions);
  if (alert.type !== "first" || !alert.otherwise) return null;
  const isPlay = (node: ActionNode): boolean => node.type === "action" && node.action === ANIMATION_ACTION_NAME;
  if (!isPlay(alert.otherwise) || !alert.cases.every((c) => isPlay(c.action))) return null;
  const given = alert.cases.map((c) => stepNumber(c.action, "variation"));
  const had = stepNumber(alert.otherwise, "variationsMade");
  const { numbers, made } = numberVariations(given, had);
  if (made === had && numbers.every((n, i) => n === given[i])) return null;
  const set = (node: ActionNode, params: Record<string, unknown>): ActionNode =>
    node.type === "action" ? { ...node, params: { ...node.params, ...params } } : node;
  const numbered: ActionNode = {
    ...alert,
    cases: alert.cases.map((c, i) => ({ ...c, action: set(c.action, { variation: numbers[i] }) })),
    otherwise: set(alert.otherwise, { variationsMade: made }),
  };
  return read && actions.type === "sequence" ? { ...actions, steps: [numbered, read] } : numbered;
}

/** The rule's triggers, conditions, actions and "while running" for a form. The form must already be checked. */
export function alertRuleParts(alert: Alert): Pick<Rule, "triggers" | "conditions" | "actions" | "whileRunning"> {
  const info = typeInfo(alert.type);
  const main = playNode(alert, alert.animation, { variationsMade: alert.variationsMade });
  const basis = info.variationBy;
  let actions: ActionNode = main;
  if (alert.variations.length > 0 && basis && basis !== "per-reward") {
    actions = {
      type: "first",
      cases: alert.variations.map((v) => ({
        when: [variationCondition(alert, basis, v)],
        action: playNode(alert, v.animation, { variation: v.number }),
      })),
      otherwise: main,
    };
  }
  const read = readNode(alert);
  if (read) actions = { type: "sequence", steps: [actions, read], stopOnError: false };
  return {
    // In the engine's normal form (a reward trigger gains `reward: { id: null }`, any reward).
    triggers: info.events.map((event) => parseTrigger({ event })),
    conditions:
      alert.type === "subscription"
        ? [{ kind: "field", field: "isGift", equals: false }]
        : alert.type === "membership"
          ? [{ kind: "field", field: "first", equals: true }]
          : // O-16: a watch streak plays from 5 streams, so the small ones don't crowd the queue.
            info.minAmount !== undefined && basis && basis !== "per-reward"
            ? [{ kind: "amount", field: VARIATION_FIELDS[basis], min: info.minAmount, max: null, currency: null }]
            : // S-10-wins: Big heist's "Only for", so a smaller heist (or a rule's own event) plays no alert.
              info.onlyFor && typeof alert.onlyFor === "number"
              ? [{ kind: "amount", field: info.onlyFor.field, min: alert.onlyFor, max: null, currency: null }]
              : [],
    actions,
    // Each start runs alongside: the Alerts lane keeps the alerts themselves in order (S-18), and
    // only there can a burst of follows be bundled, a long wait be noticed, or the queue be seen.
    whileRunning: "parallel",
  };
}

/** The whole rule input for a form (everything the rule store needs to add or update it). */
export function alertRuleInput(alert: Alert): RuleInput & { kind: "alert" } {
  const info = typeInfo(alert.type);
  return {
    name: alert.name,
    kind: "alert",
    enabled: alert.enabled,
    ...alertRuleParts(alert),
    meta: { description: info.plays, group: ALERTS_GROUP, tags: [ALERT_TAG, alertTypeTag(alert.type)] },
  };
}

// ---- Checking a form ----

const LINE_NAMES = { mainLine: "main line", secondLine: "second line" } as const;

/** Whole numbers, except money, which may have pennies. */
function amountOk(basis: VariationBasis, value: number): boolean {
  if (!Number.isFinite(value) || value < 0 || value > ALERTS_LIMITS.maxAmount) return false;
  return basis === "money" ? Math.abs(Math.round(value * 100) - value * 100) < 1e-6 : Number.isInteger(value);
}

const BASIS_WORDS: Readonly<Record<Exclude<VariationBasis, "per-reward">, string>> = {
  bits: "bits",
  gifts: "subs gifted",
  tier: "the sub tier (1 to 3)",
  months: "months",
  money: "the amount of money",
  streak: "streams in a row",
};

/**
 * Checks a whole form and returns it in normal form. Throws AlertsError("invalid") with one
 * sentence a streamer can read.
 */
export function checkAlert(alert: Alert, catalogue: AlertCatalogue = builtInCatalogue): Alert {
  const info = typeInfo(alert.type);
  const animationOf = (id: string, where: string): BuiltInAnimation =>
    animationEntry(catalogue, id) ?? invalid(`${where}: there is no animation called "${id.slice(0, 64)}" in this copy of ShowSteward.`);
  const main = animationOf(alert.animation, "Animation");
  const name = alert.name.trim();
  if (!name || name.length > 100) invalid("The alert's name must be 1 to 100 characters.");
  for (const key of ["mainLine", "secondLine"] as const) {
    if (alert[key].length > ALERTS_LIMITS.maxLineLength) invalid(`The ${LINE_NAMES[key]} can be at most ${ALERTS_LIMITS.maxLineLength} characters.`);
  }
  const sound = alert.sound;
  if (sound.source === "file") {
    if (!catalogue.soundFiles) invalid("Sound files cannot be used yet: ShowSteward has no media library to keep them in. Choose another sound or No sound.");
    if (!catalogue.soundFiles?.(sound.asset)) invalid("That sound file is no longer in your media library. Choose another sound, or No sound.");
  }
  if (sound.source === "library" && !catalogue.sounds(sound.id)) {
    invalid(`ShowSteward has no sound called "${sound.id.slice(0, 64)}". Choose another sound, or No sound.`);
  }
  if (!Number.isFinite(alert.volume) || alert.volume < 0 || alert.volume > 1) invalid("The volume must be from 0% to 100%.");
  const { minDurationMs, maxDurationMs } = ALERTS_LIMITS;
  if (alert.duration.mode === "fixed") {
    const ms = alert.duration.ms;
    if (!Number.isInteger(ms) || ms < minDurationMs || ms > maxDurationMs)
      invalid(`A set time must be from ${minDurationMs / 1000} to ${maxDurationMs / 1000} seconds.`);
    if (!main.lengthAdjustable) invalid(`"${main.name}" always plays for its own length, so it cannot be given a set time.`);
  }
  let currency: string | null = null;
  if (info.variationBy === "money") {
    currency = alert.currency ?? DEFAULT_ALERT_CURRENCY;
    if (!/^[A-Z]{3}$/.test(currency)) invalid("The currency must be a three-letter code such as GBP.");
  }
  const basis = info.variationBy;
  if (alert.variations.length > 0) {
    if (basis === null) invalid(`${info.label} alerts have no amount to choose by, so they cannot have variations.`);
    if (basis === "per-reward") invalid("Channel reward alerts are set for each reward on the Rewards screen, not with variations.");
  }
  if (alert.variations.length > ALERTS_LIMITS.maxVariations) invalid(`An alert can have at most ${ALERTS_LIMITS.maxVariations} variations.`);
  const { numbers, made } = numberVariations(
    alert.variations.map((v) => v.number),
    alert.variationsMade,
  );
  const variations = alert.variations.map((v, i): AlertVariation => {
    const line = `Variation ${i + 1}`;
    const b = basis as Exclude<VariationBasis, "per-reward">;
    if (!amountOk(b, v.min) || (v.max !== null && !amountOk(b, v.max))) {
      invalid(
        `${line}: ${b === "money" ? "amounts must be money, such as 5 or 2.50" : `${BASIS_WORDS[b]} must be whole numbers`}, from 0 up to ${ALERTS_LIMITS.maxAmount.toLocaleString("en-GB")}.`,
      );
    }
    if (b === "tier" && (v.min < 1 || v.min > 3 || (v.max !== null && v.max > 3))) invalid(`${line}: tiers are 1, 2 and 3.`);
    if (v.max !== null && v.min > v.max) invalid(`${line}: the lowest amount is above the highest.`);
    const animation = animationOf(v.animation, line);
    if (alert.duration.mode === "fixed" && !animation.lengthAdjustable)
      invalid(`${line}: "${animation.name}" always plays for its own length, so this alert cannot have a set time.`);
    return { min: v.min, max: v.max, animation: v.animation, number: numbers[i] };
  });
  let readAloud = alert.readAloud ?? null;
  if (readAloud) {
    if (alert.type === "catch-up") invalid("The catch-up names people rather than playing each alert, so it can't read aloud.");
    const text = readAloud.text.trim();
    if (readAloud.read === "words" && !text) invalid("Read aloud: the words to read cannot be empty.");
    if (readAloud.minAmount !== null) {
      if (!readAloudAmountField(alert.type)) invalid(`${info.label} alerts have no amount, so Read aloud can't be "Only for" some of them.`);
      if (!Number.isFinite(readAloud.minAmount) || readAloud.minAmount < 0 || readAloud.minAmount > ALERTS_LIMITS.maxAmount)
        invalid(`Read aloud's "Only for" must be from 0 up to ${ALERTS_LIMITS.maxAmount.toLocaleString("en-GB")}.`);
    }
    readAloud = { ...readAloud, text };
  }
  // S-10-wins "Only for": Big heist's own amount; every other alert has none.
  let onlyFor: number | null = null;
  if (info.onlyFor) {
    const value = alert.onlyFor ?? info.onlyFor.start;
    if (!Number.isInteger(value) || value < info.onlyFor.min || value > ALERTS_LIMITS.maxAmount)
      invalid(
        `"Only for" must be a whole number taken home, from ${info.onlyFor.min.toLocaleString("en-GB")} up to ${ALERTS_LIMITS.maxAmount.toLocaleString("en-GB")}.`,
      );
    onlyFor = value;
  } else if (alert.onlyFor !== undefined && alert.onlyFor !== null) {
    invalid(`${info.label} alerts have no "Only for" amount.`);
  }
  const { variationsMade: _made, ...form } = alert;
  return {
    ...form,
    name,
    problem: info.problem,
    currency,
    variations,
    readAloud,
    onlyFor,
    ...(made > 0 ? { variationsMade: made } : {}),
  };
}

// ---- Rule to form ----

/** The alert type a rule is for: its "alert:<type>" tag, or else the type whose first event triggers it. */
export function alertTypeOf(rule: Rule): AnyAlertKey | null {
  if (rule.kind !== "alert") return null;
  const tag = rule.meta.tags.find((t) => t.startsWith(TYPE_TAG_PREFIX));
  const tagged = tag ? ALERT_TYPES.find((t) => alertTypeTag(t.key) === tag) : undefined;
  if (tagged) return tagged.key;
  const first = rule.triggers[0]?.event;
  return ALERT_TYPES.find((t) => first !== undefined && t.events.includes(first))?.key ?? null;
}

/** Plain data compared without caring for key order. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameData(x, b[i]));
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

function animationParams(node: ActionNode, catalogue: AlertCatalogue): AnimationActionParams | null {
  if (node.type !== "action" || node.action !== ANIMATION_ACTION_NAME) return null;
  try {
    return parseAnimationParams(node.params, catalogue);
  } catch {
    return null;
  }
}

/** The first animation a tree plays, for S-09's column when the rule is not editable. */
export function firstAnimationIn(node: ActionNode, catalogue: AlertCatalogue = builtInCatalogue): string | null {
  const own = animationParams(node, catalogue);
  if (own) return own.animation;
  const children: ActionNode[] =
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
    const found = firstAnimationIn(child, catalogue);
    if (found) return found;
  }
  return null;
}

function formFromParams(base: Alert, params: AnimationActionParams): Alert {
  const s = params.sound;
  const sound: Alert["sound"] =
    s === null
      ? { source: "none" }
      : s.source === "library"
        ? { source: "library", id: s.id }
        : s.source === "file"
          ? { source: "file", asset: s.asset }
          : { source: s.source };
  const showMessage = !(params.variables.message === "" && params.variables.input === "");
  return {
    ...base,
    ...(params.variationsMade === undefined ? {} : { variationsMade: params.variationsMade }),
    animation: params.animation,
    mainLine: params.lines.main ?? "",
    secondLine: params.lines.second ?? "",
    showMessage,
    sound,
    volume: params.sound?.volume ?? DEFAULT_ALERT_VOLUME,
    duration: params.durationMs === null ? { mode: "animation" } : { mode: "fixed", ms: params.durationMs },
  };
}

/**
 * The form for an alert rule, or null when the rule is not for one of S-09's alert types. When the
 * rule cannot be shown by the form, `editable` is false and the form holds the type's defaults
 * (with the rule's name, on/off state and first animation).
 */
export function readAlert(rule: Rule, catalogue: AlertCatalogue = builtInCatalogue): Alert | null {
  const type = alertTypeOf(rule);
  if (!type) return null;
  const info = typeInfo(type);
  const defaults = { ...defaultAlert(type, rule.id, catalogue), name: rule.name, enabled: rule.enabled, updated: rule.meta.updatedAt };
  const notEditable = (): Alert => ({ ...defaults, editable: false, animation: firstAnimationIn(rule.actions, catalogue) ?? defaults.animation });

  // One saved before variations had numbers is read as if they had been given in the order they are in.
  const actions = withVariationNumbers(rule.actions) ?? rule.actions;
  // With Read aloud: the alert's own steps, then the reading.
  const { alert: top, read } = alertSteps(actions);
  let readAloud: Alert["readAloud"] = null;
  if (read) {
    const parsed = readAloudParamsSchema.safeParse(read.params);
    if (!parsed.success) return notEditable();
    const { minAmount, ...step } = parsed.data;
    readAloud = { ...step, minAmount: minAmount?.min ?? null };
  }
  const mainNode = top.type === "first" ? top.otherwise : top;
  const mainParams = mainNode ? animationParams(mainNode, catalogue) : null;
  if (!mainParams) return notEditable();
  // S-10-wins: Big heist's "Only for" is its one amount check; read back, checked again below.
  const only = info.onlyFor;
  const onlyCheck = only ? rule.conditions.find((c) => c.kind === "amount" && c.field === only.field) : undefined;
  const onlyFor = onlyCheck?.kind === "amount" && onlyCheck.min !== null ? onlyCheck.min : defaults.onlyFor;
  let alert = { ...formFromParams(defaults, mainParams), readAloud, onlyFor };
  if (top.type === "first") {
    const basis = info.variationBy;
    if (!basis || basis === "per-reward") return notEditable();
    const variations: AlertVariation[] = [];
    for (const c of top.cases) {
      const cond = c.when.length === 1 ? c.when[0] : undefined;
      const params = animationParams(c.action, catalogue);
      if (!cond || cond.kind !== "amount" || !params) return notEditable();
      variations.push({
        min: cond.min ?? 0,
        max: cond.max,
        animation: params.animation,
        ...(params.variation === undefined ? {} : { number: params.variation }),
      });
      if (basis === "money" && cond.currency) alert = { ...alert, currency: cond.currency };
    }
    alert = { ...alert, variations };
  }
  let checked: Alert;
  try {
    checked = checkAlert(alert, catalogue);
  } catch {
    return notEditable();
  }
  // Only a rule this form makes exactly is editable here.
  const again = alertRuleParts(checked);
  const same =
    sameData(again.triggers, rule.triggers) &&
    sameData(again.conditions, rule.conditions) &&
    sameData(again.actions, actions) &&
    again.whileRunning === rule.whileRunning;
  return same ? checked : notEditable();
}
