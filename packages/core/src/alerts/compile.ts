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
 *               No step names an animation: it has the slot the theme on stream plays for it (decision 92,
 *               themeSlotRef), and a variation the slot its amount suits
 *               Each variation's own number is in its step, so it goes where the rule goes: a theme's pick and its HTML
 *               for one variation are kept by it (decision 76)
 *               Wishlist gift (decision 110) has a "first" step of its own: a case for each of its four wordings, by the event's
 *               `wording`, and nothing otherwise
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
  ALERT_WORDINGS,
  ALERTS_LIMITS,
  alertSlot,
  builtInAnimation,
  builtInSound,
  slotAnimation,
  themePickKey,
  themePickOf,
  themeSlotOf,
  themeSlotRef,
  variationNumberSchema,
  variationSlot,
  WISHLIST_WORDINGS,
  wordingLines,
  wordingOf,
  type Alert,
  type AlertSetSlot,
  type AlertTypeInfo,
  type AnyAlertKey,
  type AlertVariation,
  type AlertWordings,
  type BuiltInAnimation,
  type BuiltInSound,
  type ThemePickKey,
  type VariationBasis,
  type WishlistWording,
  unsetSound,
} from "@showsteward/protocol";
import { parseTrigger, type ActionNode, type AmountField, type Condition, type Rule, type RuleInput } from "../engine/index.js";
import { ANIMATION_ACTION_NAME, findAnimation, parseAnimationParams, playingNow, type AnimationActionParams, type AnimationLookups } from "../overlay/index.js";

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
  "wishlist-gift": "alert-wishlist-gift",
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

export function typeInfo(type: AnyAlertKey): AlertTypeInfo {
  const info = ALERT_TYPES.find((t) => t.key === type);
  if (!info) throw new AlertsError("invalid", `"${type}" is not a kind of alert.`);
  return info;
}

/** Something for each of the Wishlist gift's wordings. */
const eachWording = (words: (wording: WishlistWording) => string): AlertWordings =>
  Object.fromEntries(WISHLIST_WORDINGS.map((one) => [one, words(one)])) as AlertWordings;

/** The form for a type as ShowSteward sets it up, with Marquee's words. */
export function defaultAlert(type: AnyAlertKey, id: string): Alert {
  const info = typeInfo(type);
  const entry = slotAnimation("marquee", alertSlot(type));
  return {
    id,
    type,
    name: `${info.label} alert`,
    enabled: info.startsOn,
    builtIn: id === BUILT_IN_ALERT_IDS[type],
    editable: true,
    problem: info.problem,
    // Decision record 38's alerts play another alert's animation, so they bring their own words.
    mainLine: info.lines?.main ?? entry?.lines.main?.text ?? "",
    secondLine: info.lines?.second ?? entry?.lines.second?.text ?? "",
    ...(info.wordings ? { wordings: eachWording((one) => ALERT_WORDINGS[one].words) } : {}),
    showMessage: true, // as the approved editor (S-10) shows it
    sound: { source: "animation" },
    volume: DEFAULT_ALERT_VOLUME,
    duration: { mode: "animation" },
    currency: info.variationBy === "money" ? DEFAULT_ALERT_CURRENCY : null,
    variations: [],
    readAloud: null,
    // Big heist starts at 5,000 Coins taken home; the others at any amount.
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

function playNode(alert: Alert, slot: AlertSetSlot, own: StepNumbers, wording?: WishlistWording): ActionNode {
  const sound = alert.sound;
  const said = wording && alert.wordings ? wordingLines(alert.wordings[wording], ALERT_WORDINGS[wording].lead) : null;
  // O-22: a membership's big line is its tier, whichever of the cards plays.
  const title = said?.title ?? typeInfo(alert.type).lines?.title;
  const params: Record<string, unknown> = {
    animation: themeSlotRef(slot),
    lane: "alerts",
    durationMs: alert.duration.mode === "fixed" ? alert.duration.ms : null,
    // "Show what the viewer wrote" off: their words are left blank, and a line of only them is hidden.
    // What a gift cost is never told to viewers, not even to a look of the streamer's own.
    variables: { ...(alert.showMessage ? {} : { message: "", input: "" }), ...(wording === "gift" ? { amount: "" } : {}) },
    lines: { main: alert.mainLine, second: said?.second ?? alert.secondLine, ...(title === undefined ? {} : { title }) },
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

/**
 * "Only from" as the rule's own check, so an event under it plays nothing, variations included. Money is compared in the
 * alert's currency; a donation in another one can't be, so it plays.
 */
function onlyFromCheck(alert: Alert): Condition[] {
  const only = typeInfo(alert.type).onlyFor;
  if (!only || typeof alert.onlyFor !== "number") return [];
  const from = (min: number, currency: string | null): Condition => ({ kind: "amount", field: only.field, min, max: null, currency });
  if (only.field !== "amount") return [from(alert.onlyFor, null)];
  const currency = alert.currency ?? DEFAULT_ALERT_CURRENCY;
  return [{ kind: "any", conditions: [from(alert.onlyFor, currency), { kind: "not", condition: from(0, currency) }] }];
}

/** The check above, as a rule has it. */
export function onlyFromIn(conditions: readonly Condition[], type: AnyAlertKey): { min: number; currency: string | null } | null {
  const field = typeInfo(type).onlyFor?.field;
  for (const c of conditions.flatMap((c) => (c.kind === "any" ? c.conditions : [c])))
    if (c.kind === "amount" && c.field === field && c.min !== null) return { min: c.min, currency: c.currency };
  return null;
}

/** The steps of an alert that has wordings: one for each, by the event's own. */
const wordingsNode = (alert: Alert): ActionNode => ({
  type: "first",
  cases: WISHLIST_WORDINGS.map((wording) => ({
    when: [{ kind: "field", field: "wording", equals: wording }],
    action: playNode(alert, alertSlot(alert.type), {}, wording),
  })),
  otherwise: null,
});

/** The step an alert plays by itself, when none of its variations does; of one with wordings, the first. */
export function ownStep(type: AnyAlertKey, alert: ActionNode): ActionNode | null {
  if (alert.type !== "first") return alert;
  return typeInfo(type).wordings ? (alert.cases[0]?.action ?? null) : alert.otherwise;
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
  const main = playNode(alert, alertSlot(alert.type), { variationsMade: alert.variationsMade });
  const basis = info.variationBy;
  let actions: ActionNode = info.wordings ? wordingsNode(alert) : main;
  if (alert.variations.length > 0 && basis && basis !== "per-reward") {
    actions = {
      type: "first",
      cases: alert.variations.map((v) => ({
        when: [variationCondition(alert, basis, v)],
        action: playNode(alert, variationSlot(alert.type, v.min), { variation: v.number }),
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
            : onlyFromCheck(alert),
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

const ONLY_FROM_WORDS: Readonly<Partial<Record<AmountField, string>>> = {
  viewers: "a whole number of viewers",
  bits: "a whole number of bits",
  amount: "money, such as 5 or 2.50",
  won: "a whole number taken home",
};

const BASIS_WORDS: Readonly<Record<Exclude<VariationBasis, "per-reward">, string>> = {
  bits: "bits",
  gifts: "subs gifted",
  tier: "the sub tier (1 to 3)",
  months: "months",
  money: "the amount of money",
  streak: "streams in a row",
};

const tidyWording = (words: string, wording: WishlistWording): string => {
  const { lead } = ALERT_WORDINGS[wording];
  return wordingOf(wordingLines(words, lead), lead) ?? words.trim();
};

/**
 * Checks a whole form and returns it in normal form. Throws AlertsError("invalid") with one
 * sentence a streamer can read.
 */
export function checkAlert(alert: Alert, catalogue: AlertCatalogue = builtInCatalogue): Alert {
  const info = typeInfo(alert.type);
  const name = alert.name.trim();
  if (!name || name.length > 100) invalid("The alert's name must be 1 to 100 characters.");
  for (const key of ["mainLine", "secondLine"] as const) {
    if (alert[key].length > ALERTS_LIMITS.maxLineLength) invalid(`The ${LINE_NAMES[key]} can be at most ${ALERTS_LIMITS.maxLineLength} characters.`);
  }
  // As its lines give them back, so a save reads as it was written.
  const wordings = info.wordings && eachWording((one) => tidyWording(alert.wordings?.[one] ?? ALERT_WORDINGS[one].words, one));
  for (const one of WISHLIST_WORDINGS) {
    if (wordings && wordings[one].length > ALERTS_LIMITS.maxLineLength)
      invalid(`"${ALERT_WORDINGS[one].label}" can be at most ${ALERTS_LIMITS.maxLineLength} characters.`);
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
  }
  let currency: string | null = null;
  if (info.variationBy === "money") {
    currency = alert.currency ?? DEFAULT_ALERT_CURRENCY;
    if (!/^[A-Z]{3}$/.test(currency)) invalid("The currency must be a three-letter code such as GBP.");
  }
  const basis = info.variationBy;
  if (alert.variations.length > 0) {
    if (basis === null) invalid(`${info.label} alerts have no amount to choose by, so they cannot have sizes.`);
    if (basis === "per-reward") invalid("Channel reward alerts are set for each reward on the Rewards screen, not with sizes.");
  }
  if (alert.variations.length > ALERTS_LIMITS.maxVariations) invalid(`An alert can have at most ${ALERTS_LIMITS.maxVariations} sizes.`);
  const { numbers, made } = numberVariations(
    alert.variations.map((v) => v.number),
    alert.variationsMade,
  );
  const variations = alert.variations.map((v, i): AlertVariation => {
    const line = `Size ${i + 1}`;
    const b = basis as Exclude<VariationBasis, "per-reward">;
    if (!amountOk(b, v.min) || (v.max !== null && !amountOk(b, v.max))) {
      invalid(
        `${line}: ${b === "money" ? "amounts must be money, such as 5 or 2.50" : `${BASIS_WORDS[b]} must be whole numbers`}, from 0 up to ${ALERTS_LIMITS.maxAmount.toLocaleString("en-GB")}.`,
      );
    }
    if (b === "tier" && (v.min < 1 || v.min > 3 || (v.max !== null && v.max > 3))) invalid(`${line}: tiers are 1, 2 and 3.`);
    if (v.max !== null && v.min > v.max) invalid(`${line}: the lowest amount is above the highest.`);
    return { min: v.min, max: v.max, number: numbers[i] };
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
  // "Only from": a type without one has none, and Big heist's can't be empty.
  const onlyFor = info.onlyFor ? (alert.onlyFor ?? info.onlyFor.start) : null;
  if (info.onlyFor && onlyFor !== null) {
    const { field, min } = info.onlyFor;
    if (!amountOk(field === "amount" ? "money" : "bits", onlyFor) || onlyFor < min)
      invalid(
        `"Only from" must be ${ONLY_FROM_WORDS[field] ?? "a whole number"}, from ${min.toLocaleString("en-GB")} up to ${ALERTS_LIMITS.maxAmount.toLocaleString("en-GB")}${info.onlyFor.start === null ? ", or empty for any" : ""}.`,
      );
  } else if (!info.onlyFor && typeof alert.onlyFor === "number") {
    invalid(`${info.label} alerts have no "Only from" amount.`);
  }
  const { variationsMade: _made, wordings: _wordings, ...form } = alert;
  return {
    ...form,
    // It has wordings in place of a second line.
    ...(wordings ? { secondLine: "", wordings } : {}),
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

// ---- What a theme plays an alert with (decision 92) ----

/** One step of an alert that the theme on stream has an animation for: the alert's own, or a variation's. */
export interface AlertPlayStep {
  readonly key: ThemePickKey;
  /** The variation's own number; null for the alert itself. */
  readonly variation: number | null;
  readonly slot: AlertSetSlot;
  /** The animation it names by id, as every alert did before decision 92 and a step typed by hand may; null for the theme's. */
  readonly named: string | null;
}

/**
 * An alert's actions as they are now kept: its variations numbered, and in place of an animation's id the slot the theme
 * plays, the alert's own step and each variation's. A named animation is told in `steps`, for the theme's picks. Any other
 * animation the streamer added to the rule stays by its id. The same object back when nothing changes.
 */
export function settleAlert(rule: Rule): { readonly actions: ActionNode; readonly steps: readonly AlertPlayStep[] } {
  const type = alertTypeOf(rule);
  if (!type) return { actions: rule.actions, steps: [] };
  const numbered = withVariationNumbers(rule.actions) ?? rule.actions;
  const steps = new Map<ThemePickKey, AlertPlayStep>();
  const refs = new Set<ThemePickKey>();

  const visit = (node: ActionNode, min: number | null, play: (node: Extract<ActionNode, { type: "action" }>, min: number | null) => ActionNode): ActionNode => {
    const all = <T>(items: readonly T[], one: (item: T) => T): readonly T[] => {
      const next = items.map(one);
      return next.some((item, i) => item !== items[i]) ? next : items;
    };
    const within = <T extends { action: ActionNode }>(item: T, from: number | null): T => {
      const action = visit(item.action, from, play);
      return action === item.action ? item : { ...item, action };
    };
    switch (node.type) {
      case "action":
        return node.action === ANIMATION_ACTION_NAME && (node.params.lane ?? "alerts") === "alerts" ? play(node, min) : node;
      case "sequence": {
        const next = all(node.steps, (s) => visit(s, min, play));
        return next === node.steps ? node : { ...node, steps: [...next] };
      }
      case "parallel": {
        const next = all(node.branches, (b) => visit(b, min, play));
        return next === node.branches ? node : { ...node, branches: [...next] };
      }
      case "random": {
        const next = all(node.choices, (c) => within(c, min));
        return next === node.choices ? node : { ...node, choices: [...next] };
      }
      case "first": {
        // What plays when no variation fits is the alert's own, so it is looked at first.
        const otherwise = node.otherwise && visit(node.otherwise, null, play);
        const cases = all(node.cases, (c) => {
          const amount = c.when.find((w) => w.kind === "amount");
          return within(c, amount?.kind === "amount" ? (amount.min ?? 0) : null);
        });
        return otherwise === node.otherwise && cases === node.cases ? node : { ...node, cases: [...cases], otherwise };
      }
      default:
        return node;
    }
  };
  const keyOf = (node: ActionNode): { key: ThemePickKey; variation: number | null } => {
    const variation = stepNumber(node, "variation") ?? null;
    return { key: themePickKey(rule.id, variation), variation };
  };
  visit(numbered, null, (node) => {
    if (typeof node.params.animation === "string" && themeSlotOf(node.params.animation) !== null) refs.add(keyOf(node).key);
    return node;
  });
  const actions = visit(numbered, null, (node, min) => {
    const { animation } = node.params;
    if (typeof animation !== "string") return node;
    const { key, variation } = keyOf(node);
    const named = themeSlotOf(animation) === null ? animation : null;
    if (named !== null && (refs.has(key) || (steps.has(key) && steps.get(key)?.named !== named))) return node;
    const slot = variation !== null && min !== null ? variationSlot(type, min) : alertSlot(type);
    if (!steps.has(key)) steps.set(key, { key, variation, slot, named });
    const ref = themeSlotRef(slot);
    return animation === ref ? node : { ...node, params: { ...node.params, animation: ref } };
  });
  return { actions, steps: [...steps.values()] };
}

/** What plays for a step of an alert now, or undefined when it isn't there. */
export function stepEntry(step: AlertPlayStep, catalogue: AlertCatalogue): BuiltInAnimation | undefined {
  const { slot, named, variation } = step;
  const params = { animation: named ?? themeSlotRef(slot), durationMs: null, ...(variation === null ? {} : { variation }) };
  return findAnimation(playingNow(params, themePickOf(step.key).alert, catalogue).animation, catalogue)?.entry;
}

function formFromParams(base: Alert, params: AnimationActionParams, catalogue: AlertCatalogue): Alert {
  const s = params.sound;
  const sound: Alert["sound"] =
    s === null
      ? unsetSound(playingNow(params, base.id, catalogue).animation)
      : s.source === "library"
        ? { source: "library", id: s.id }
        : s.source === "file"
          ? { source: "file", asset: s.asset }
          : { source: s.source };
  const showMessage = !(params.variables.message === "" && params.variables.input === "");
  return {
    ...base,
    ...(params.variationsMade === undefined ? {} : { variationsMade: params.variationsMade }),
    mainLine: params.lines.main ?? "",
    secondLine: params.lines.second ?? "",
    showMessage,
    sound,
    volume: params.sound?.volume ?? DEFAULT_ALERT_VOLUME,
    duration: params.durationMs === null ? { mode: "animation" } : { mode: "fixed", ms: params.durationMs },
  };
}

/** The wordings of an alert that has them, from its steps; null when they aren't the ones its form makes. */
function wordingsIn(alert: ActionNode, catalogue: AlertCatalogue): AlertWordings | null {
  if (alert.type !== "first" || alert.cases.length !== WISHLIST_WORDINGS.length) return null;
  const said = WISHLIST_WORDINGS.map((wording, i) => {
    const lines = animationParams(alert.cases[i]!.action, catalogue)?.lines;
    return lines ? wordingOf({ title: lines.title ?? "", second: lines.second ?? "" }, ALERT_WORDINGS[wording].lead) : null;
  });
  return said.every((words) => words !== null) ? eachWording((one) => said[WISHLIST_WORDINGS.indexOf(one)]!) : null;
}

/**
 * The form for an alert rule, or null when the rule is not for one of S-09's alert types. When the
 * rule cannot be shown by the form, `editable` is false and the form holds the type's defaults
 * (with the rule's name and on/off state).
 */
export function readAlert(rule: Rule, catalogue: AlertCatalogue = builtInCatalogue): Alert | null {
  const type = alertTypeOf(rule);
  if (!type) return null;
  const info = typeInfo(type);
  const defaults = { ...defaultAlert(type, rule.id), name: rule.name, enabled: rule.enabled, updated: rule.meta.updatedAt };
  const notEditable = (): Alert => ({ ...defaults, editable: false });

  // One from before variations had numbers, or before a theme owned its alerts, is read as it will be saved.
  const { actions } = settleAlert(rule);
  // With Read aloud: the alert's own steps, then the reading.
  const { alert: top, read } = alertSteps(actions);
  let readAloud: Alert["readAloud"] = null;
  if (read) {
    const parsed = readAloudParamsSchema.safeParse(read.params);
    if (!parsed.success) return notEditable();
    const { minAmount, ...step } = parsed.data;
    readAloud = { ...step, minAmount: minAmount?.min ?? null };
  }
  const mainNode = ownStep(type, top);
  const mainParams = mainNode ? animationParams(mainNode, catalogue) : null;
  if (!mainParams) return notEditable();
  // "Only from" is the alert's one check of an amount; read back, checked again below.
  const only = info.onlyFor ? onlyFromIn(rule.conditions, type) : null;
  let alert = { ...formFromParams(defaults, mainParams, catalogue), readAloud, onlyFor: only?.min ?? defaults.onlyFor };
  if (only?.currency) alert.currency = only.currency;
  if (info.wordings) {
    const wordings = wordingsIn(top, catalogue);
    if (!wordings) return notEditable();
    alert = { ...alert, secondLine: "", wordings };
  } else if (top.type === "first") {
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
