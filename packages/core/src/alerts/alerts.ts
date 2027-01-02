/**
 * Alerts (mock-ups S-09, S-10, S-11; decision record 4): the alert rules in the rule store, read and
 * written through S-10's form (compile.ts), with tests and previews from sample events.
 *
 * Every alert is an ordinary rule of kind "alert". The rule editor still sees and runs it; this
 * module only refuses to save a form over a rule that was changed there in a way the form cannot
 * show (it is listed as not editable, and Reset to built-in makes it a plain alert again).
 *
 * Which animation an alert plays is the theme's (decision 92): previews and samples find it with playingNow, as a real play
 * does, and `steps` is every alert and variation a theme has one for (../theme-alerts).
 *
 * Tests go through the engine like a real event, as test runs (task 5.5): the overlay shows them
 * with their "Test" tag, and nothing reaches Twitch or OBS, because in a test run the actions that
 * reach outside ShowSteward only say what they would have done (a chat line goes to the chat log as
 * a test entry). The sample is never published on the bus, so no other rule sees it.
 */
import { randomUUID } from "node:crypto";
import {
  ALERT_PICKER_GROUPS,
  amountFitting,
  amountSample,
  ALERT_TYPES,
  ALERT_WORDINGS,
  ALERTS_LIMITS,
  alertCardValues,
  alertLengthMs,
  alertVariableWords,
  ANIMATION_PLAY_LIMITS,
  bigSample,
  BUILT_IN_ANIMATIONS,
  BUILT_IN_SOUNDS,
  LONG_SAMPLE,
  onlyFromWords,
  readingExtraMs,
  themeSlotRef,
  WISHLIST_WORDINGS,
  type AlertSampleAsk,
  type Alert,
  type AlertInput,
  type AlertPreview,
  lowerFirst,
  type AlertRow,
  type AlertSample,
  type AlertsCatalogue,
  type AlertsList,
  type AnyAlertKey,
  type AlertVariation,
  type AmountBasis,
  type BuiltInAnimation,
  type CardSample,
  type StreamEvent,
  type StreamSafety,
  type VariationBasis,
} from "@showsteward/protocol";
import {
  eventVariables,
  firstCase,
  formatMoney,
  renderTemplate,
  RuleStoreError,
  type ActionNode,
  type Engine,
  type Rule,
  type RuleStore,
} from "../engine/index.js";
import { ANIMATION_ACTION_NAME, buildAnimationPlay, findAnimation, parseAnimationParams, playingNow, type AnimationActionParams } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import {
  ALERT_TAG,
  alertRuleInput,
  alertRuleParts,
  alertSteps,
  ownStep,
  AlertsError,
  alertTypeOf,
  builtInCatalogue,
  checkAlert,
  DEFAULT_ALERT_CURRENCY,
  defaultAlert,
  readAlert,
  settleAlert,
  stepEntry,
  onlyFromIn,
  typeInfo,
  type AlertCatalogue,
  type AlertPlayStep,
} from "./compile.js";
import { alertSampleEvent } from "./samples.js";

export interface AlertTestResult {
  played: { ruleId: string; name: string }[];
  skipped: { ruleId: string; name: string; reason: string }[];
  /** One plain sentence for the window. */
  message: string;
}

/** An alert, or one variation of one, as a theme's list shows it (S-O84). */
export type AlertWords = Pick<AlertInput, "mainLine" | "secondLine" | "wordings" | "showMessage">;

export interface AlertInThemes extends AlertPlayStep {
  readonly alert: string;
  readonly type: AnyAlertKey;
  /** "Raid", or "Cheer, 1,000 bits or more". */
  readonly label: string;
  readonly enabled: boolean;
  /** The alert's own sound and set time; null for one changed in the rule editor in a way the form can't show. */
  readonly form: Pick<Alert, "sound" | "duration"> | null;
}

export interface AlertsDeps {
  rules: Pick<RuleStore, "list" | "get" | "add" | "update" | "updateMany" | "remove" | "setEnabled">;
  engine: Pick<Engine, "runRule">;
  clock: Clock;
  logger: Logger;
  /** Sample event ids. Default: random UUIDs. */
  newId?: () => string;
  /** Default: the protocol's built-in animations and sounds. */
  catalogue?: AlertCatalogue;
  /** The streamer's own sound files (the media library). Without it S-10's "Choose a file…" is unavailable. */
  soundFiles?: AlertSoundFiles;
  /**
   * The streamer's own animations as catalogue entries (S-10's picker "Mine" tab). They are found
   * by id through the catalogue's `userAnimations`; this only lists them. Default: none.
   */
  mine?: () => readonly BuiltInAnimation[];
  /**
   * Told, before a rule from before decision 92 is written over, which animations it names, so that they are kept as the
   * theme's picks. Default: they are left behind.
   */
  keepNamed?: (steps: readonly AlertPlayStep[]) => Promise<void>;
  /** The streamer's currency (S-06 "Your currency"), which money variations are in. Default: GBP. */
  currency?: () => string;
  /**
   * The name of the viewer points a big win is in (decision record 60): the slots' or the heist's
   * currency, for a test's {currency}. Default, or undefined: the sample's own, Coins.
   */
  pointsName?: (type: "slots-jackpot" | "big-heist") => string | undefined;
}

/** "Try an amount" for an amount that cannot arrive. Money may be any amount. */
const WHOLE_WORDS: Readonly<Record<AmountBasis, string | null>> = {
  bits: "Bits are whole numbers from 1.",
  gifts: "Gifts are whole numbers from 1.",
  tier: "Sub tiers are 1, 2 and 3.",
  months: "Months are whole numbers from 1.",
  streak: "Streaks are whole numbers from 1.",
  money: null,
};

/** The media library's sound files, as alerts need them. */
export interface AlertSoundFiles {
  list(): readonly { asset: string; name: string; durationMs: number | null; streamSafety: StreamSafety }[];
  get(asset: string): { readonly asset: string; readonly name: string } | undefined;
}

export interface Alerts {
  /** S-09: every alert rule this screen knows, in rule order. */
  list(): AlertsList;
  get(id: string): Alert;
  /**
   * S-10. No id adds an alert of `type`; an id changes that alert. Fields left out keep their saved
   * value. `readAt` is the `updated` of the version the change was made from: a newer one is not written over.
   */
  save(input: AlertInput, readAt?: number): Promise<Alert>;
  setEnabled(id: string, enabled: boolean): Promise<Alert>;
  /** S-11: the whole ordered list. */
  saveVariations(id: string, variations: NonNullable<AlertInput["variations"]>, readAt?: number): Promise<Alert>;
  /** S-10 "Reset to built-in": the type's defaults, on or off as it is. */
  reset(id: string): Promise<Alert>;
  remove(id: string): Promise<void>;
  /** Everything a theme has an animation for: each alert in rule order, followed by its variations. */
  steps(): AlertInThemes[];
  /**
   * For the points engine (decision record 60): the least a heist crew must take home for a Big heist
   * alert to play: the smallest "Only for" of the Big heist alerts that are switched on (their rule's
   * amount check on `won`); null when none is on, so the engine need not send the event for an alert.
   */
  bigHeistOnlyFor(): number | null;
  /** S-11 "Try an amount". */
  tryAmount(id: string, amount: number): { variation: number | null; message: string };
  /** S-10 "Play": the play the alert would send for a sample, with `words` in place of the saved ones while they are typed. */
  preview(id: string, sample?: AlertSample, words?: AlertWords): AlertPreview;
  /**
   * S-O67: the play of a made-up alert for trying a look on, of one there is or of any kind. `length`: the layout's "How long
   * they show". Throws AlertsError when there is no such alert, variation or animation.
   */
  sampleCard(ask: Omit<AlertSampleAsk, "at" | "playing" | "turn">, length: number | null): Omit<CardSample, "look" | "at" | "playing" | "turn">;
  /** S-09, S-10 "Test in OBS", S-11 "Test": plays the alert on the overlay as a test. */
  test(id: string, sample?: AlertSample): AlertTestResult;
  catalogue(): AlertsCatalogue;
  /** "Test first": the play the alert would send with `animation` instead (main, or that variation), before it is picked. */
  previewUse(id: string, animation: string, variation?: number): AlertPreview;
  /**
   * Once at start (decision record 40): a Hype Train alert saved before level-ups moved to the hype
   * train bar stops playing on each new level, and its old words ("Level {level}") become the
   * start and end words. Returns how many alerts changed.
   */
  dropHypeTrainLevelUps(): Promise<number>;
  /**
   * At start and whenever "Your currency" changes: an alert's money (its variations and its "Only from") is compared in it from now on.
   * The numbers stay as typed, as the smallest donation's does. Alerts changed in the rule editor
   * are left as they are. Returns how many alerts changed.
   */
  useCurrency(): Promise<number>;
}

/** What a level-up of a Hype Train used to play before decision record 40. */
const OLD_HYPE_LEVEL_UP = "twitch.hype_train.level_up";
const OLD_HYPE_MAIN_LINE = "Level {level}";

const RANGE_UNITS: Readonly<Partial<Record<VariationBasis, string>>> = { bits: "bits", gifts: "subs", months: "months", streak: "streams" };

/** "1,000 bits or more", "100 to 999 bits", "Tier 2", "£5.00 or more": a variation in a list of alerts. */
function rangeInWords(basis: VariationBasis, v: AlertVariation, currency: string | null): string {
  const unit = RANGE_UNITS[basis];
  const words = rangeWords(basis, v, currency);
  if (!unit) return words;
  const one = v.max === 1 && v.min === 1 ? unit.replace(/s$/, "") : unit;
  return words.endsWith(" or more") ? words.replace(/ or more$/, ` ${one} or more`) : `${words} ${one}`;
}

const SOUND_FILE_REASON = "Sound files can be chosen once ShowSteward has a media library to keep them in.";

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function storeError(err: unknown): unknown {
  if (!(err instanceof RuleStoreError)) return err;
  if (err.code === "not-found") return new AlertsError("not-found", "That alert no longer exists.");
  if (err.code === "write-failed") return new AlertsError("write-failed", err.message);
  return new AlertsError("invalid", err.message);
}

/** "1,000", "£5.00", "Tier 2". */
function amountWords(basis: VariationBasis, value: number, currency: string | null): string {
  if (basis === "money") return formatMoney(value, currency ?? "GBP");
  if (basis === "tier") return `Tier ${value}`;
  return value.toLocaleString("en-GB");
}

/** S-11's words for a line's range: "100 to 999", "5 or more". */
export function rangeWords(basis: VariationBasis, v: AlertVariation, currency: string | null): string {
  const min = amountWords(basis, v.min, currency);
  if (v.max === null) return `${min} or more`;
  if (v.max === v.min) return min;
  return `${min} to ${amountWords(basis, v.max, currency)}`;
}

export function createAlerts(deps: AlertsDeps): Alerts {
  const log = deps.logger.child("alerts");
  const soundFiles = deps.soundFiles;
  const catalogue: AlertCatalogue = {
    ...(deps.catalogue ?? builtInCatalogue),
    ...(soundFiles ? { soundFiles: (asset: string) => soundFiles.get(asset) } : {}),
  };
  const newId = deps.newId ?? randomUUID;
  const now = (): number => deps.clock.now().getTime();

  function ruleOf(id: string): Rule {
    const rule = deps.rules.get(id);
    if (!rule || rule.kind !== "alert") throw new AlertsError("not-found", "That alert no longer exists.");
    return rule;
  }

  function read(rule: Rule): Alert {
    const alert = readAlert(rule, catalogue);
    if (!alert) throw new AlertsError("not-found", "That rule is not one of the alerts on the Alerts screen.");
    // A rule with no amount to compare holds no currency: the next one given is in the streamer's.
    return holdsCurrency(alert) ? alert : inCurrency(alert);
  }

  const holdsCurrency = (alert: Alert): boolean => alert.variations.length > 0 || typeof alert.onlyFor === "number";
  function inCurrency(alert: Alert): Alert {
    return alert.currency === null ? alert : { ...alert, currency: deps.currency?.() ?? DEFAULT_ALERT_CURRENCY };
  }

  async function write(run: () => Promise<Rule>): Promise<Alert> {
    try {
      return read(await run());
    } catch (err) {
      throw storeError(err);
    }
  }

  /** Writes a checked form over its rule, keeping any tags of the streamer's own. */
  async function update(rule: Rule, alert: Alert, readAt?: number): Promise<Alert> {
    const named = settleAlert(rule).steps.filter((s) => s.named !== null);
    if (named.length > 0) await deps.keepNamed?.(named);
    const input = alertRuleInput(alert);
    const ownTags = rule.meta.tags.filter((t) => t !== ALERT_TAG && !t.startsWith("alert:"));
    return write(() => deps.rules.update(rule.id, { ...input, meta: { ...input.meta, tags: [...(input.meta?.tags ?? []), ...ownTags] } }, readAt));
  }

  function editable(id: string): { rule: Rule; alert: Alert } {
    const rule = ruleOf(id);
    const alert = read(rule);
    if (!alert.editable) {
      throw new AlertsError(
        "not-editable",
        "This alert was changed in the rule editor in a way this form cannot show. Change it there, or use Reset to built-in.",
      );
    }
    return { rule, alert };
  }

  function row(rule: Rule, alert: Alert): AlertRow {
    const info = typeInfo(alert.type);
    const own = settleAlert(rule).steps.find((s) => s.variation === null);
    const animation = own && stepEntry(own, catalogue);
    let soundName: string | null = null;
    if (alert.editable) {
      const soundId = alert.sound.source === "library" ? alert.sound.id : alert.sound.source === "animation" ? (animation?.sound ?? null) : null;
      soundName =
        alert.sound.source === "file" ? (catalogue.soundFiles?.(alert.sound.asset)?.name ?? null) : soundId ? (catalogue.sounds(soundId)?.name ?? null) : null;
    }
    return {
      id: alert.id,
      type: alert.type,
      name: alert.name,
      enabled: alert.enabled,
      builtIn: alert.builtIn,
      editable: alert.editable,
      problem: alert.problem,
      sound: soundName ? { name: soundName } : null,
      variations: { count: alert.variations.length, by: info.variationBy },
      // S-09: "A heist crew takes home 5,000 Coins or more".
      ...(info.onlyFor ? { onlyFor: alert.onlyFor ?? null, ...(alert.currency === null ? {} : { currency: alert.currency }) } : {}),
    };
  }

  /** A step's params with what plays now, or with `animation` in its place, for trying one. */
  function paramsNow(node: Extract<ActionNode, { type: "action" }>, rule: string, animation?: string): AnimationActionParams {
    const params = parseAnimationParams(node.params, catalogue);
    if (animation === undefined) return playingNow(params, rule, catalogue);
    if (!findAnimation(animation, catalogue)) throw new AlertsError("invalid", "That animation isn't there any more.");
    return playingNow({ ...params, animation: themeSlotRef("follow") }, rule, { ...catalogue, themeAnimation: () => animation });
  }

  function sampleFor(type: AnyAlertKey, sample: AlertSample = {}): StreamEvent {
    // A big win's test is in the game's own currency, unless the sample names one.
    if ((type === "slots-jackpot" || type === "big-heist") && sample.points === undefined) {
      const points = deps.pointsName?.(type);
      if (points) sample = { ...sample, points };
    }
    return alertSampleEvent(type, sample, { id: newId(), now: now() });
  }

  /**
   * The variations of a save, each with the number it had. A window sends each one's number back; what sends
   * none is matched by what the line says, and then by its place while the list is as long as it was. Anything else is a new
   * line, with a number no line of this alert ever had. A line sent twice is a copy, with a new number.
   */
  function linesOf(sent: NonNullable<AlertInput["variations"]>, current: readonly AlertVariation[]): AlertVariation[] {
    const left = new Set(current);
    const found = sent.map((v) => {
      const own = v.number === undefined ? undefined : current.find((c) => c.number === v.number);
      if (own) left.delete(own);
      return own;
    });
    const match = (fits: (c: AlertVariation, v: (typeof sent)[number], i: number) => boolean): void =>
      sent.forEach((v, i) => {
        if (found[i] !== undefined || v.number !== undefined) return;
        const own = [...left].find((c) => fits(c, v, i));
        if (!own) return;
        left.delete(own);
        found[i] = own;
      });
    match((c, v) => c.min === v.min && c.max === v.max);
    if (sent.length === current.length) match((c, _v, i) => current[i] === c);
    return sent.map(({ min, max }, i) => {
      const own = found[i];
      return { min, max, ...(own?.number === undefined ? {} : { number: own.number }) };
    });
  }

  async function save(input: AlertInput, readAt?: number): Promise<Alert> {
    const current = input.id ? editable(input.id) : null;
    const type = current?.alert.type ?? input.type;
    if (!type) throw new AlertsError("invalid", "Choose which kind of alert to add.");
    if (current && input.type && input.type !== current.alert.type)
      throw new AlertsError("invalid", "An alert's kind cannot be changed. Add a new alert instead.");
    const base = current?.alert ?? inCurrency(defaultAlert(type, "new-alert"));
    const merged: Alert = {
      ...base,
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.mainLine !== undefined ? { mainLine: input.mainLine } : {}),
      ...(input.secondLine !== undefined ? { secondLine: input.secondLine } : {}),
      ...(input.wordings !== undefined ? withWordings(base, input.wordings) : {}),
      ...(input.showMessage !== undefined ? { showMessage: input.showMessage } : {}),
      ...(input.sound !== undefined ? { sound: input.sound } : {}),
      ...(input.volume !== undefined ? { volume: input.volume } : {}),
      ...(input.duration !== undefined ? { duration: input.duration } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.variations !== undefined ? { variations: linesOf(input.variations, base.variations) } : {}),
      ...(input.readAloud !== undefined ? { readAloud: input.readAloud } : {}),
      ...(input.onlyFor !== undefined ? { onlyFor: input.onlyFor } : {}),
    };
    const checked = checkAlert(merged, catalogue);
    const saved = current ? await update(current.rule, checked, readAt) : await write(() => deps.rules.add(alertRuleInput(checked)));
    log.info(current ? "alert saved" : "alert added", { id: saved.id, type });
    return saved;
  }

  /** The wordings sent over those it has; nothing for an alert that has none. */
  function withWordings(alert: Alert, sent: NonNullable<AlertInput["wordings"]>): Partial<Alert> {
    const { wordings } = alert;
    return wordings ? { wordings: Object.fromEntries(WISHLIST_WORDINGS.map((one) => [one, sent[one] ?? wordings[one]])) as typeof wordings } : {};
  }

  /** Words as they are being typed, which may be longer than an alert can be saved with. */
  function typedWords(alert: Alert, { mainLine, secondLine, wordings, showMessage }: AlertWords): Partial<Alert> {
    const cut = (line: string): string => line.slice(0, ALERTS_LIMITS.maxLineLength);
    const typed = wordings && Object.fromEntries(Object.entries(wordings).map(([one, line]) => [one, cut(line)]));
    return {
      ...(mainLine === undefined ? {} : { mainLine: cut(mainLine) }),
      ...(secondLine === undefined ? {} : { secondLine: cut(secondLine) }),
      ...(typed === undefined ? {} : withWordings(alert, typed)),
      ...(showMessage === undefined ? {} : { showMessage }),
    };
  }

  /** What one play node of an alert would send, for previews. */
  function previewNode(
    alert: Pick<Alert, "id" | "type">,
    node: ActionNode | null,
    variables: Record<string, string>,
    variation: number | null,
    animation?: string,
  ): AlertPreview {
    if (!node) throw new AlertsError("invalid", "Nothing would play for this sample.");
    if (node.type !== "action" || node.action !== ANIMATION_ACTION_NAME) {
      throw new AlertsError("invalid", "This alert's rule was changed in the rule editor, so it cannot be previewed here. Use Test in OBS instead.");
    }
    let params;
    try {
      params = paramsNow(node, alert.id, animation);
    } catch (err) {
      if (err instanceof AlertsError) throw err;
      throw new AlertsError("invalid", `This alert cannot be previewed: ${messageOf(err)}.`);
    }
    const { play, lengthMs } = buildAnimationPlay(params, variables, (text) => renderTemplate(text, variables), catalogue);
    return {
      ...{ animation: play.animation, lane: play.lane, variables: play.variables, text: play.text, durationMs: lengthMs, sound: play.sound, variation },
      ...(play.silent ? { silent: true } : {}),
      card: { alert: alert.type, variation, values: alertCardValues(alert.type, { ...variables, ...play.variables }) },
    };
  }

  return {
    list() {
      const rows: AlertRow[] = [];
      for (const rule of deps.rules.list()) {
        if (rule.kind !== "alert") continue;
        const alert = readAlert(rule, catalogue);
        if (alert) rows.push(row(rule, alert));
      }
      return { alerts: rows, enabledCount: rows.filter((r) => r.enabled).length };
    },

    get: (id) => read(ruleOf(id)),

    save,

    async setEnabled(id, enabled) {
      ruleOf(id);
      return write(() => deps.rules.setEnabled(id, enabled));
    },

    saveVariations(id, variations, readAt) {
      return save({ id, variations }, readAt);
    },

    async reset(id) {
      const rule = ruleOf(id);
      const type = alertTypeOf(rule);
      if (!type) throw new AlertsError("not-found", "That rule is not one of the alerts on the Alerts screen.");
      const made = readAlert(rule, catalogue)?.variationsMade;
      const alert = { ...defaultAlert(type, id), enabled: rule.enabled, ...(made === undefined ? {} : { variationsMade: made }) };
      const saved = await update(rule, checkAlert(alert, catalogue));
      log.info("alert reset", { id, type });
      return saved;
    },

    async remove(id) {
      ruleOf(id);
      try {
        await deps.rules.remove(id);
      } catch (err) {
        throw storeError(err);
      }
      log.info("alert removed", { id });
    },

    bigHeistOnlyFor() {
      let least: number | null = null;
      for (const rule of deps.rules.list()) {
        if (rule.kind !== "alert" || !rule.enabled || alertTypeOf(rule) !== "big-heist") continue;
        // Its "Only from" check; one changed in the rule editor without one plays from the amount a new one starts at.
        const min = onlyFromIn(rule.conditions, "big-heist")?.min ?? typeInfo("big-heist").onlyFor?.start ?? 0;
        least = least === null ? min : Math.min(least, min);
      }
      return least;
    },

    steps() {
      return deps.rules.list().flatMap((rule): AlertInThemes[] => {
        const alert = readAlert(rule, catalogue);
        if (!alert) return [];
        const basis = typeInfo(alert.type).variationBy;
        const name = rule.name.replace(/ alert$/i, "").trim() || rule.name;
        const found = settleAlert(rule).steps.map((step) => {
          const at = step.variation === null ? -1 : alert.variations.findIndex((v) => v.number === step.variation);
          const v = alert.variations[at];
          const which = v && basis ? rangeInWords(basis, v, alert.currency) : step.variation === null ? null : `size ${step.variation}`;
          return {
            at,
            step: {
              ...step,
              alert: rule.id,
              type: alert.type,
              label: (which ? `${name}, ${which}` : name).slice(0, 160),
              enabled: rule.enabled,
              form: alert.editable ? { sound: alert.sound, duration: alert.duration } : null,
            },
          };
        });
        return found.sort((a, b) => a.at - b.at).map((f) => f.step);
      });
    },

    async dropHypeTrainLevelUps() {
      let changed = 0;
      for (const rule of deps.rules.list()) {
        if (rule.kind !== "alert" || !rule.triggers.some((t) => t.event === OLD_HYPE_LEVEL_UP)) continue;
        const triggers = rule.triggers.filter((t) => t.event !== OLD_HYPE_LEVEL_UP);
        if (triggers.length === 0) continue;
        try {
          const alert = readAlert({ ...rule, triggers }, catalogue);
          if (alert?.type === "hype-train" && alert.editable) {
            const fresh = defaultAlert("hype-train", rule.id);
            const oldWords = alert.mainLine === OLD_HYPE_MAIN_LINE && alert.secondLine === "";
            await update(rule, checkAlert(oldWords ? { ...alert, mainLine: fresh.mainLine, secondLine: fresh.secondLine } : alert, catalogue));
          } else {
            // Changed in the rule editor: only the level-up trigger goes.
            await deps.rules.update(rule.id, { triggers });
          }
          changed++;
        } catch (err) {
          log.warn("could not take the level-up off a Hype Train alert", { id: rule.id, error: err });
        }
      }
      if (changed > 0) log.info("Hype Train alerts no longer play on a new level", { changed });
      return changed;
    },

    async useCurrency() {
      let changed = 0;
      for (const { id } of deps.rules.list()) {
        const rule = deps.rules.get(id); // again: the streamer may have saved one meanwhile
        if (rule?.kind !== "alert") continue;
        const alert = readAlert(rule, catalogue);
        if (!alert?.editable || !holdsCurrency(alert)) continue;
        const next = inCurrency(alert);
        if (next.currency === alert.currency) continue;
        try {
          await update(rule, checkAlert(next, catalogue));
          changed++;
        } catch (err) {
          log.warn("could not change the currency of an alert's amounts", { id, error: err });
        }
      }
      if (changed > 0) log.info("alerts' amounts are in another currency", { changed });
      return changed;
    },

    tryAmount(id, amount) {
      const rule = ruleOf(id);
      const alert = read(rule);
      const info = typeInfo(alert.type);
      const basis = info.variationBy;
      const { alert: node } = alertSteps(rule.actions);
      if (!basis || basis === "per-reward") return { variation: null, message: `${info.label} alerts have no sizes by amount.` };
      const words = WHOLE_WORDS[basis];
      if (basis === "tier" ? amount !== 1 && amount !== 2 && amount !== 3 : words !== null && (!Number.isInteger(amount) || amount < 1))
        return { variation: null, message: words ?? "" };
      if (info.minAmount !== undefined && amount < info.minAmount)
        return { variation: null, message: `${info.label} alerts start at ${info.minAmount}, so nothing plays.` };
      if (info.onlyFor && typeof alert.onlyFor === "number" && amount < alert.onlyFor) {
        const from = onlyFromWords(info.onlyFor.field, alert.onlyFor, alert.currency ?? undefined);
        return { variation: null, message: `${info.label} alerts play only from ${from}, so nothing plays.` };
      }
      if (alert.variations.length === 0 || node.type !== "first") return { variation: null, message: "There are no sizes, so the main alert plays." };
      const sample: AlertSample = { ...amountSample(basis, amount), ...(basis === "money" ? { currency: alert.currency ?? "GBP" } : {}) };
      const index = firstCase(node, sampleFor(alert.type, sample), now());
      const v = index === null ? undefined : alert.variations[index];
      if (index === null || !v) return { variation: null, message: "Nothing fits, so the main alert plays." };
      return { variation: index + 1, message: `Uses line ${index + 1}: ${rangeWords(basis, v, alert.currency)}` };
    },

    preview(id, sample, words) {
      const rule = ruleOf(id);
      const alert = read(rule);
      const event = sampleFor(alert.type, sample);
      const variables = eventVariables(event);
      // A rule changed in the rule editor has no words here to type.
      const typed = words && alert.editable ? alertRuleParts({ ...alert, ...typedWords(alert, words) }).actions : rule.actions;
      let node: ActionNode | null = alertSteps(typed).alert;
      let variation: number | null = null;
      if (node.type === "first") {
        const index = firstCase(node, event, now());
        // The wordings aren't sizes.
        variation = index === null || typeInfo(alert.type).wordings ? null : index + 1;
        node = index === null ? node.otherwise : (node.cases[index]?.action ?? null);
      }
      return previewNode(alert, node, variables, variation);
    },

    sampleCard({ kind, id, variation, animation, big, longName, longMessage }, length) {
      const mine = (rule: Rule): Alert | null => readAlert(rule, catalogue);
      const rule = id === undefined ? deps.rules.list("alert").find((r) => mine(r)?.type === kind) : ruleOf(id);
      const alert = rule ? read(rule) : defaultAlert(kind, "sample");
      const steps = alertSteps(rule ? rule.actions : alertRuleParts(alert).actions).alert;
      const index = variation === undefined ? -1 : alert.variations.findIndex((v) => v.number === variation);
      const v = alert.variations[index];
      if (variation !== undefined && !v) throw new AlertsError("invalid", "That size isn't there any more.");
      const node = steps.type === "first" && v ? steps.cases[index]?.action : ownStep(alert.type, steps);
      if (node?.type !== "action" || node.action !== ANIMATION_ACTION_NAME)
        throw new AlertsError("invalid", "This alert's rule was changed in the rule editor, so HTML can't be tried on it here.");
      const params = paramsNow(node, alert.id, animation);
      const found = findAnimation(params.animation, catalogue)?.entry;
      if (!found) throw new AlertsError("invalid", "That animation isn't there any more.");
      const basis = typeInfo(alert.type).variationBy;
      const variables = eventVariables(
        sampleFor(alert.type, {
          ...(big ? bigSample(alert.type) : {}),
          // One it plays for.
          ...(v && basis && basis !== "per-reward" ? amountSample(basis, amountFitting(v)) : {}),
          ...(longName ? { user: LONG_SAMPLE.user } : {}),
          ...(longMessage ? { message: LONG_SAMPLE.message } : {}),
        }),
      );
      const { play, lengthMs } = buildAnimationPlay({ ...params, sound: null }, variables, (text) => renderTemplate(text, variables), catalogue);
      const set = alertLengthMs(params.durationMs, length, found);
      const reading = set === null && found.lengthAdjustable ? readingExtraMs(play.variables.message ?? play.variables.input ?? "") : 0;
      return {
        play: {
          ...play,
          id: "sample",
          durationMs: set ?? Math.min(ANIMATION_PLAY_LIMITS.maxDurationMs, lengthMs + reading),
          together: false,
          test: false,
          tag: null,
          // A picture of a countdown doesn't count.
          countdownTo: null,
        },
        alert: alert.type,
        values: alertCardValues(alert.type, { ...variables, ...play.variables }),
        variation: v?.number ?? null,
      };
    },

    previewUse(id, animation, variation) {
      const { alert } = editable(id);
      const v = variation === undefined ? undefined : alert.variations[variation - 1];
      if (variation !== undefined && !v) throw new AlertsError("invalid", `This alert has no size ${variation}.`);
      const actions = alertSteps(alertRuleParts(alert).actions).alert;
      const node = actions.type === "first" && variation !== undefined ? actions.cases[variation - 1]?.action : ownStep(alert.type, actions);
      const basis = typeInfo(alert.type).variationBy;
      // A variation's test uses an amount it fits.
      const sample: AlertSample = v && basis && basis !== "per-reward" ? amountSample(basis, amountFitting(v)) : {};
      return previewNode(alert, node ?? null, eventVariables(sampleFor(alert.type, sample)), variation ?? null, animation);
    },

    test(id, sample) {
      const rule = ruleOf(id);
      const alert = read(rule);
      const info = typeInfo(alert.type);
      const event = sampleFor(alert.type, sample);
      const skip = (reason: string): AlertTestResult => {
        log.info("test alert not played", { id, reason });
        return { played: [], skipped: [{ ruleId: rule.id, name: rule.name, reason }], message: `No test was played. ${reason}` };
      };
      // One that is off plays too, once, so it can be seen before it is switched on.
      const outcome = deps.engine.runRule(rule.id, event, { test: true, evenOff: true });
      if (!outcome.fired) return skip(outcome.reason);
      log.info("test alert", { id, type: alert.type, event: event.type });
      return {
        played: [{ ruleId: rule.id, name: rule.name }],
        skipped: [],
        message: `Test ${lowerFirst(info.label)} sent to your overlay. Nothing was sent to Twitch.${rule.enabled ? "" : " This alert is still switched off."}`,
      };
    },

    catalogue() {
      const option = (a: BuiltInAnimation, builtIn = true) => ({
        id: a.id,
        name: a.name,
        group: a.group,
        set: a.set,
        forAlert: a.forAlert,
        durationMs: a.durationMs,
        variables: [...a.variables],
        lines: { main: a.lines.main?.text ?? null, second: a.lines.second?.text ?? null },
        lengthAdjustable: a.lengthAdjustable,
        sound: a.sound ? { id: a.sound, name: catalogue.sounds(a.sound)?.name ?? a.sound } : null,
        builtIn,
      });
      return {
        types: ALERT_TYPES.map((t) => ({
          key: t.key,
          label: t.label,
          summary: t.summary,
          plays: t.plays,
          icon: t.icon,
          events: [...t.events],
          supported: t.supported,
          problem: t.problem,
          variationBy: t.variationBy,
          variables: t.variables.map((name) => ({ name, description: alertVariableWords(t.key, name) })),
          startsOn: t.startsOn,
          // Words and numbers, as its page's sample has them.
          sample: Object.fromEntries(Object.entries(t.sample).filter((one): one is [string, string | number] => typeof one[1] !== "boolean")),
          ...(t.wordings ? { wordings: WISHLIST_WORDINGS.map((key) => ({ key, label: ALERT_WORDINGS[key].label, words: ALERT_WORDINGS[key].words })) } : {}),
          ...(t.onlyFor ? { onlyFor: { ...t.onlyFor } } : {}),
        })),
        groups: ALERT_PICKER_GROUPS.map((g) => ({
          id: g.id,
          label: g.label,
          animations: [
            ...BUILT_IN_ANIMATIONS.filter((a) => a.group === g.id).map((a) => option(a)),
            ...(g.id === "mine" ? (deps.mine?.() ?? []).map((a) => ({ ...option(a, false), group: "mine" as const })) : []),
          ],
        })),
        sounds: BUILT_IN_SOUNDS.map((s) => ({ id: s.id, name: s.name })),
        soundFiles: (soundFiles?.list() ?? []).map((f) => ({ asset: f.asset, name: f.name, durationMs: f.durationMs, streamSafety: f.streamSafety })),
        soundFile: soundFiles ? { available: true, reason: null } : { available: false, reason: SOUND_FILE_REASON },
        limits: { ...ALERTS_LIMITS },
      };
    },
  };
}
