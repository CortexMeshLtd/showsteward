/**
 * Alerts (mock-ups S-09, S-10, S-11; decision record 4): the alert rules in the rule store, read and
 * written through S-10's form (compile.ts), with tests and previews from sample events.
 *
 * Every alert is an ordinary rule of kind "alert". The rule editor still sees and runs it; this
 * module only refuses to save a form over a rule that was changed there in a way the form cannot
 * show (it is listed as not editable, and Reset to built-in makes it a plain alert again).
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
  ALERT_SETS,
  ALERT_TYPES,
  ALERTS_LIMITS,
  alertCardValues,
  alertLengthMs,
  alertVariableWords,
  ANIMATION_PLAY_LIMITS,
  bigSample,
  BUILT_IN_ANIMATIONS,
  BUILT_IN_SOUNDS,
  setAnimationFor,
  ALERT_SET_BORROWS,
  isSetAlert,
  borrowedVariant,
  LONG_SAMPLE,
  readingExtraMs,
  type AlertSampleAsk,
  type AlertSetSlot,
  type Alert,
  type AlertInput,
  type AlertPreview,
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
import { ANIMATION_ACTION_NAME, buildAnimationPlay, parseAnimationParams } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import {
  ALERT_TAG,
  alertRuleInput,
  alertRuleParts,
  alertSteps,
  animationEntry,
  AlertsError,
  alertTypeOf,
  builtInCatalogue,
  checkAlert,
  DEFAULT_ALERT_CURRENCY,
  defaultAlert,
  firstAnimationIn,
  readAlert,
  sameData,
  typeInfo,
  withVariationNumbers,
  type AlertCatalogue,
} from "./compile.js";
import { alertSampleEvent } from "./samples.js";

export interface AlertTestResult {
  played: { ruleId: string; name: string }[];
  skipped: { ruleId: string; name: string; reason: string }[];
  /** One plain sentence for the window. */
  message: string;
}

export interface UseSetResult {
  changed: number;
  skipped: { id: string; reason: string }[];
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
   * The streamer's own alert sets (animation-sets.ts): one by id, for "Use whole set" and S-09's
   * "Alert set" line. Default: none.
   */
  ownSets?: OwnAlertSets;
  /** The streamer's currency (S-06 "Your currency"), which money variations are in. Default: GBP. */
  currency?: () => string;
  /**
   * The name of the viewer points a big win is in (decision record 60): the slots' or the heist's
   * currency, for a test's {currency}. Default, or undefined: the sample's own, Coins.
   */
  pointsName?: (type: "slots-jackpot" | "big-heist") => string | undefined;
}

/** The streamer's own alert sets, as alerts need them. */
export interface OwnAlertSets {
  get(id: string): { readonly id: string; readonly name: string; readonly members: Readonly<Partial<Record<string, string>>> } | undefined;
  /** The own set an animation of the streamer's own is a member of (the first, oldest), if any. */
  setOf(animation: string): string | null;
}

/** An alert that played an animation which is being deleted, and the animation it plays now. */
export interface ForgottenAnimationChange {
  id: string;
  name: string;
  now: string | null;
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
  /** At start, and as rules arrive: variations from before they had numbers get theirs, in the order they are in. Returns how many alerts changed. */
  numberVariations(): Promise<number>;
  /** S-10 "Reset to built-in": the type's defaults, on or off as it is. */
  reset(id: string): Promise<Alert>;
  remove(id: string): Promise<void>;
  /** S-09's set menu: each alert's main animation becomes the set's one for its type. */
  useSet(set: string): Promise<UseSetResult>;
  /**
   * For the points engine (decision record 60): the least a heist crew must take home for a Big heist
   * alert to play: the smallest "Only for" of the Big heist alerts that are switched on (their rule's
   * amount check on `won`); null when none is on, so the engine need not send the event for an alert.
   */
  bigHeistOnlyFor(): number | null;
  /** S-11 "Try an amount". */
  tryAmount(id: string, amount: number): { variation: number | null; message: string };
  /** S-10 "Play": the play the alert would send for a sample. */
  preview(id: string, sample?: AlertSample): AlertPreview;
  /**
   * S-O67: the play of a made-up alert for trying a look on, of one there is or of any kind. `length`: the layout's "How long
   * they show". Throws AlertsError when there is no such alert, variation or animation.
   */
  sampleCard(ask: Omit<AlertSampleAsk, "at" | "playing" | "turn">, length: number | null): Omit<CardSample, "look" | "at" | "playing" | "turn">;
  /** S-09, S-10 "Test in OBS", S-11 "Test": plays the alert on the overlay as a test. */
  test(id: string, sample?: AlertSample): AlertTestResult;
  catalogue(): AlertsCatalogue;
  /**
   * S-A11: this alert plays `animation` from now on, as its main animation or, with `variation`
   * (1 is the top line of S-11), as that variation's. Null puts back the one ShowSteward gave its
   * type (a variation goes back to the alert's main animation). Words the streamer left as the old
   * animation's own become the new one's own, as "Use one set" does.
   */
  useAnimation(id: string, animation: string | null, variation?: number): Promise<Alert>;
  /** S-A11 "Test first": the play the alert would send with `animation` instead (main, or that variation), before saving. */
  previewUse(id: string, animation: string, variation?: number): AlertPreview;
  /**
   * Before one of the streamer's own animations is deleted: every alert the form can show that
   * plays it goes back to the animation ShowSteward gave its type, and a variation that plays it
   * plays its alert's main animation. Alerts changed in the rule editor are left to the caller.
   */
  forgetAnimation(animation: string): Promise<ForgottenAnimationChange[]>;
  /**
   * Once at start (decision record 40): a Hype Train alert saved before level-ups moved to the hype
   * train bar stops playing on each new level, and its old words ("Level {level}") become the
   * start and end words. Returns how many alerts changed.
   */
  dropHypeTrainLevelUps(): Promise<number>;
  /**
   * At start and whenever "Your currency" changes: money variations are compared in it from now on.
   * The numbers stay as typed, as the smallest donation's does. Alerts changed in the rule editor
   * are left as they are. Returns how many alerts changed.
   */
  useCurrency(): Promise<number>;
}

/** What a level-up of a Hype Train used to play before decision record 40. */
const OLD_HYPE_LEVEL_UP = "twitch.hype_train.level_up";
const OLD_HYPE_MAIN_LINE = "Level {level}";

/**
 * The alert with another main animation: words it left as the old animation's own become the new
 * one's own, and a set time goes back to the animation's own length when the new one cannot change
 * its length.
 */
export function switchAnimation(alert: Alert, to: BuiltInAnimation, from: BuiltInAnimation | undefined): Alert {
  const words = (line: string, was: string | undefined, now: string | undefined): string => (was !== undefined && line === was ? (now ?? "") : line);
  return {
    ...alert,
    animation: to.id,
    mainLine: words(alert.mainLine, from?.lines.main?.text, to.lines.main?.text),
    secondLine: words(alert.secondLine, from?.lines.second?.text, to.lines.second?.text),
    duration: alert.duration.mode === "fixed" && !to.lengthAdjustable ? { mode: "animation" } : alert.duration,
  };
}

const SOUND_FILE_REASON = "Sound files can be chosen once ShowSteward has a media library to keep them in.";

const fail = (message: string): never => {
  throw new AlertsError("invalid", message);
};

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
    // A rule without variations holds no currency: the next one added is in the streamer's.
    return alert.variations.length === 0 ? inCurrency(alert) : alert;
  }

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
  function update(rule: Rule, alert: Alert, readAt?: number): Promise<Alert> {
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
    const animationId = alert.editable ? alert.animation : firstAnimationIn(rule.actions, catalogue);
    const animation = animationId ? animationEntry(catalogue, animationId) : undefined;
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
      animation: animation ? { id: animation.id, name: animation.name } : null,
      sound: soundName ? { name: soundName } : null,
      variations: { count: alert.variations.length, by: info.variationBy },
      // S-09: "A heist crew takes home 5,000 Coins or more".
      ...(info.onlyFor ? { onlyFor: alert.onlyFor ?? null } : {}),
    };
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
    match((c, v) => c.min === v.min && c.max === v.max && c.animation === v.animation);
    if (sent.length === current.length) match((c, _v, i) => current[i] === c);
    return sent.map(({ min, max, animation }, i) => {
      const own = found[i];
      return { min, max, animation, ...(own?.number === undefined ? {} : { number: own.number }) };
    });
  }

  async function save(input: AlertInput, readAt?: number): Promise<Alert> {
    const current = input.id ? editable(input.id) : null;
    const type = current?.alert.type ?? input.type;
    if (!type) throw new AlertsError("invalid", "Choose which kind of alert to add.");
    if (current && input.type && input.type !== current.alert.type)
      throw new AlertsError("invalid", "An alert's kind cannot be changed. Add a new alert instead.");
    const base = current?.alert ?? inCurrency(defaultAlert(type, "new-alert", catalogue));
    const merged: Alert = {
      ...base,
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.animation !== undefined ? { animation: input.animation } : {}),
      ...(input.mainLine !== undefined ? { mainLine: input.mainLine } : {}),
      ...(input.secondLine !== undefined ? { secondLine: input.secondLine } : {}),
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

  /** The form with `animation` as its main animation or one variation's (null: the type's own, or the main one). */
  function withAnimation(alert: Alert, animation: string | null, variation: number | undefined): Alert {
    const find = (id: string): BuiltInAnimation =>
      animationEntry(catalogue, id) ?? fail(`There is no animation called "${id.slice(0, 64)}" in this copy of ShowSteward.`);
    if (variation === undefined) {
      const to = find(animation ?? typeInfo(alert.type).animation);
      return alert.animation === to.id ? alert : switchAnimation(alert, to, animationEntry(catalogue, alert.animation));
    }
    if (!Number.isInteger(variation) || variation < 1 || variation > alert.variations.length) fail(`This alert has no variation ${variation}.`);
    const to = find(animation ?? alert.animation);
    return { ...alert, variations: alert.variations.map((v, i) => (i === variation - 1 ? { ...v, animation: to.id } : v)) };
  }

  /** What one play node of an alert would send, for previews. */
  function previewNode(type: AnyAlertKey, node: ActionNode | null, variables: Record<string, string>, variation: number | null): AlertPreview {
    if (!node) throw new AlertsError("invalid", "Nothing would play for this sample.");
    if (node.type !== "action" || node.action !== ANIMATION_ACTION_NAME) {
      throw new AlertsError("invalid", "This alert's rule was changed in the rule editor, so it cannot be previewed here. Use Test in OBS instead.");
    }
    let params;
    try {
      params = parseAnimationParams(node.params, catalogue);
    } catch (err) {
      throw new AlertsError("invalid", `This alert cannot be previewed: ${messageOf(err)}.`);
    }
    const { play, lengthMs } = buildAnimationPlay(params, variables, (text) => renderTemplate(text, variables), catalogue);
    return {
      ...{ animation: play.animation, lane: play.lane, variables: play.variables, text: play.text, durationMs: lengthMs, sound: play.sound, variation },
      card: { alert: type, variation, values: alertCardValues(type, variables) },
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
      // The set is the one the set's own alerts play; decision record 38's five borrow from it, and a
      // set of the streamer's own may have no Milestone for two of them.
      const sets = new Set(
        rows
          .filter((r) => isSetAlert(r.type))
          .map((r) => (r.animation ? (animationEntry(catalogue, r.animation.id)?.set ?? deps.ownSets?.setOf(r.animation.id) ?? null) : null)),
      );
      const [only] = [...sets];
      return { alerts: rows, set: sets.size === 1 && only ? only : null, enabledCount: rows.filter((r) => r.enabled).length };
    },

    get: (id) => read(ruleOf(id)),

    save,

    async setEnabled(id, enabled) {
      ruleOf(id);
      return write(() => deps.rules.setEnabled(id, enabled));
    },

    async numberVariations() {
      const missing = deps.rules.list().flatMap((rule) => {
        const actions = rule.kind === "alert" ? withVariationNumbers(rule.actions) : null;
        return actions ? [{ id: rule.id, actions }] : [];
      });
      if (missing.length > 0) {
        await deps.rules.updateMany(missing);
        log.info("alert variations were given their numbers", { alerts: missing.length });
      }
      return missing.length;
    },

    saveVariations(id, variations, readAt) {
      return save({ id, variations }, readAt);
    },

    async reset(id) {
      const rule = ruleOf(id);
      const type = alertTypeOf(rule);
      if (!type) throw new AlertsError("not-found", "That rule is not one of the alerts on the Alerts screen.");
      const made = readAlert(rule, catalogue)?.variationsMade;
      const alert = { ...defaultAlert(type, id, catalogue), enabled: rule.enabled, ...(made === undefined ? {} : { variationsMade: made }) };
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
        // Its "Only for" check; one changed in the rule editor without one plays from the amount a new one starts at.
        const only = typeInfo("big-heist").onlyFor;
        const check = rule.conditions.find((c) => c.kind === "amount" && c.field === only?.field);
        const min = check?.kind === "amount" && check.min !== null ? check.min : (only?.start ?? 0);
        least = least === null ? min : Math.min(least, min);
      }
      return least;
    },

    async useSet(set) {
      const own = ALERT_SETS.some((s) => s.id === set) ? undefined : deps.ownSets?.get(set);
      const named = own ?? ALERT_SETS.find((s) => s.id === set);
      if (!named) throw new AlertsError("invalid", `There is no alert set called "${set.slice(0, 32)}".`);
      if (own ? Object.keys(own.members).length === 0 : !BUILT_IN_ANIMATIONS.some((a) => a.set === set))
        throw new AlertsError("invalid", `The ${named.name} set has no animations ${own ? "yet" : "in this copy of ShowSteward yet"}.`);
      // A set of the streamer's own plays its member for each alert; a built-in set its own animation.
      const memberFor = (type: AnyAlertKey): BuiltInAnimation | undefined => {
        if (!own) return setAnimationFor(set, type);
        // Decision record 38's alerts borrow another alert's member, or the set's Milestone.
        const borrow = isSetAlert(type) ? null : ALERT_SET_BORROWS[type];
        // Decision record 60's two play the set's Big win.
        const slot: AlertSetSlot = borrow === null ? (type as AlertSetSlot) : "alert" in borrow ? borrow.alert : (borrowedVariant(borrow) as AlertSetSlot);
        const id = own.members[slot];
        return id ? animationEntry(catalogue, id) : undefined;
      };
      const result: UseSetResult = { changed: 0, skipped: [] };
      for (const rule of deps.rules.list()) {
        if (rule.kind !== "alert") continue;
        const alert = readAlert(rule, catalogue);
        if (!alert) continue;
        if (!alert.editable) {
          result.skipped.push({ id: alert.id, reason: "It was changed in the rule editor, so it was left as it is." });
          continue;
        }
        const entry = memberFor(alert.type);
        if (!entry) {
          result.skipped.push({ id: alert.id, reason: `The ${named.name} set has no animation for this alert yet.` });
          continue;
        }
        if (alert.animation === entry.id) continue;
        const next = switchAnimation(alert, entry, animationEntry(catalogue, alert.animation));
        try {
          await update(rule, checkAlert(next, catalogue));
          result.changed++;
        } catch (err) {
          result.skipped.push({ id: alert.id, reason: messageOf(err).slice(0, 300) });
        }
      }
      log.info("alert set used", { set, own: own !== undefined, changed: result.changed, skipped: result.skipped.length });
      return result;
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
            const fresh = defaultAlert("hype-train", rule.id, catalogue);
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
        if (!alert?.editable || alert.variations.length === 0) continue;
        const next = inCurrency(alert);
        if (next.currency === alert.currency) continue;
        try {
          await update(rule, checkAlert(next, catalogue));
          changed++;
        } catch (err) {
          log.warn("could not change the currency of an alert's variations", { id, error: err });
        }
      }
      if (changed > 0) log.info("alert variations are in another currency", { changed });
      return changed;
    },

    async forgetAnimation(animation) {
      const changed: ForgottenAnimationChange[] = [];
      for (const rule of deps.rules.list()) {
        if (rule.kind !== "alert") continue;
        const alert = readAlert(rule, catalogue);
        if (!alert?.editable) continue;
        if (alert.animation !== animation && !alert.variations.some((v) => v.animation === animation)) continue;
        const main = alert.animation === animation ? withAnimation(alert, null, undefined) : alert;
        const next = { ...main, variations: main.variations.map((v) => (v.animation === animation ? { ...v, animation: main.animation } : v)) };
        const saved = await update(rule, checkAlert(next, catalogue));
        log.info("alert moved off a deleted animation", { id: rule.id, animation });
        changed.push({ id: rule.id, name: rule.name, now: animationEntry(catalogue, saved.animation)?.name ?? null });
      }
      return changed;
    },

    tryAmount(id, amount) {
      const rule = ruleOf(id);
      const alert = read(rule);
      const info = typeInfo(alert.type);
      const basis = info.variationBy;
      const { alert: node } = alertSteps(rule.actions);
      if (!basis || basis === "per-reward") return { variation: null, message: `${info.label} alerts have no variations by amount.` };
      if (alert.variations.length === 0 || node.type !== "first") return { variation: null, message: "There are no variations, so the main alert plays." };
      const words = WHOLE_WORDS[basis];
      if (basis === "tier" ? amount !== 1 && amount !== 2 && amount !== 3 : words !== null && (!Number.isInteger(amount) || amount < 1))
        return { variation: null, message: words ?? "" };
      if (info.minAmount !== undefined && amount < info.minAmount)
        return { variation: null, message: `${info.label} alerts start at ${info.minAmount}, so nothing plays.` };
      const sample: AlertSample = { ...amountSample(basis, amount), ...(basis === "money" ? { currency: alert.currency ?? "GBP" } : {}) };
      const index = firstCase(node, sampleFor(alert.type, sample), now());
      const v = index === null ? undefined : alert.variations[index];
      if (index === null || !v) return { variation: null, message: "Nothing fits, so the main alert plays." };
      return { variation: index + 1, message: `Uses line ${index + 1}: ${rangeWords(basis, v, alert.currency)}` };
    },

    preview(id, sample) {
      const rule = ruleOf(id);
      const alert = read(rule);
      const event = sampleFor(alert.type, sample);
      const variables = eventVariables(event);
      let node: ActionNode | null = alertSteps(rule.actions).alert;
      let variation: number | null = null;
      if (node.type === "first") {
        const index = firstCase(node, event, now());
        variation = index === null ? null : index + 1;
        node = index === null ? node.otherwise : (node.cases[index]?.action ?? null);
      }
      return previewNode(alert.type, node, variables, variation);
    },

    sampleCard({ kind, id, variation, animation, big, longName, longMessage }, length) {
      const mine = (rule: Rule): Alert | null => readAlert(rule, catalogue);
      const rule = id === undefined ? deps.rules.list("alert").find((r) => mine(r)?.type === kind) : ruleOf(id);
      const alert = rule ? read(rule) : defaultAlert(kind, "sample", catalogue);
      const steps = alertSteps(rule ? rule.actions : alertRuleParts(alert).actions).alert;
      const index = variation === undefined ? -1 : alert.variations.findIndex((v) => v.number === variation);
      const v = alert.variations[index];
      if (variation !== undefined && !v) throw new AlertsError("invalid", "That variation isn't there any more.");
      const node = steps.type !== "first" ? steps : v ? steps.cases[index]?.action : steps.otherwise;
      if (node?.type !== "action" || node.action !== ANIMATION_ACTION_NAME)
        throw new AlertsError("invalid", "This alert's rule was changed in the rule editor, so HTML can't be tried on it here.");
      const own = parseAnimationParams(node.params, catalogue);
      const params = animation === undefined ? own : { ...own, animation };
      const found = animationEntry(catalogue, params.animation);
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

    async useAnimation(id, animation, variation) {
      const { rule, alert } = editable(id);
      const next = withAnimation(alert, animation, variation);
      if (sameData(next, alert)) return alert;
      const saved = await update(rule, checkAlert(next, catalogue));
      log.info("alert animation changed", { id, animation: animation ?? "built-in", variation: variation ?? null });
      return saved;
    },

    previewUse(id, animation, variation) {
      const { alert } = editable(id);
      const checked = checkAlert(withAnimation(alert, animation, variation), catalogue);
      const actions = alertSteps(alertRuleParts(checked).actions).alert;
      const node = actions.type === "first" ? (variation === undefined ? actions.otherwise : actions.cases[variation - 1]?.action) : actions;
      const v = variation === undefined ? undefined : checked.variations[variation - 1];
      const basis = typeInfo(alert.type).variationBy;
      // A variation's test uses an amount it fits.
      const sample: AlertSample = v && basis && basis !== "per-reward" ? amountSample(basis, amountFitting(v)) : {};
      return previewNode(alert.type, node ?? null, eventVariables(sampleFor(alert.type, sample)), variation ?? null);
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
      if (!rule.enabled) return skip("This alert is turned off. Turn it on to test it.");
      const outcome = deps.engine.runRule(rule.id, event, { test: true });
      if (!outcome.fired) return skip(outcome.reason);
      log.info("test alert", { id, type: alert.type, event: event.type });
      return {
        played: [{ ruleId: rule.id, name: rule.name }],
        skipped: [],
        message: `Test ${info.label.toLowerCase()} sent to your overlay. Nothing was sent to Twitch.`,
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
          animation: t.animation,
          sample: { ...t.sample },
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
        sets: ALERT_SETS.map((s) => ({ id: s.id, name: s.name, available: BUILT_IN_ANIMATIONS.some((a) => a.set === s.id) })),
        sounds: BUILT_IN_SOUNDS.map((s) => ({ id: s.id, name: s.name })),
        soundFiles: (soundFiles?.list() ?? []).map((f) => ({ asset: f.asset, name: f.name, durationMs: f.durationMs, streamSafety: f.streamSafety })),
        soundFile: soundFiles ? { available: true, reason: null } : { available: false, reason: SOUND_FILE_REASON },
        limits: { ...ALERTS_LIMITS },
      };
    },
  };
}
