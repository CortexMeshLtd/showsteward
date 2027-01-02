/**
 * Decisions 72 and 76: the streamer's own HTML for alerts (S-O62 to S-O71, O-35). The looks themselves are kept with every
 * other (../widget-looks), and which one an alert has is the theme's in use; this knows the alerts, tells the page as one
 * plays, and says what happened when a look couldn't show it.
 *
 * - The page is told what the card says with the play itself, and the look if it has one (`cardFor`), and which looks to have
 *   ready before that (`withReady`).
 * - Whatever the look does, the page plays the theme's card underneath, so all there is to do here when one fails is to say
 *   so. Who an alert was for is kept in memory only, for the last plays.
 */
import {
  ALERT_LOOK_KINDS,
  alertCardValues,
  animationHasCard,
  LOOK_LIMITS,
  withLive,
  type AlertCardFault,
  type AlertCardReport,
  type AlertLookAlert,
  type AlertLookNow,
  type AlertLookState,
  type AlertLookVariation,
  type AnimationPlayCard,
  type AnyAlertKey,
  type LookFrame,
  type PlayerState,
  type StreamEvent,
} from "@showsteward/protocol";
import { alertTypeOf, rangeWords, readAlert, settleAlert, stepEntry, typeInfo, type AlertCatalogue } from "../alerts/index.js";
import type { Rule, RuleStore } from "../engine/index.js";
import { overlayThemeArea, ownThemesArea, type CardAsked } from "../overlay/index.js";
import type { Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { widgetLooksArea, type AlertsWithLooks, type LookPage, type WidgetLooks } from "../widget-looks/index.js";
import { faultWords } from "./fault-words.js";
import { usedByWords } from "./words.js";

export interface AlertLooksDeps {
  settings: Settings;
  /** Only asked once the Core runs: the two know each other. */
  looks: () => Pick<WidgetLooks, "get" | "alertFrame" | "alertLook" | "everyAlert" | "theme" | "subscribe" | "retell">;
  rules: Pick<RuleStore, "list" | "get" | "subscribe">;
  catalogue: AlertCatalogue;
  /** Sends the pages their state again. */
  republish: () => void;
  now: () => number;
  logger: Logger;
}

export interface AlertLooks {
  state(): AlertLookState;
  /** S-O71: the last alert a viewer sent whose look couldn't show all of it, until it has been read. Null when there is none. Too many at once is nobody's fault. */
  news(): string | null;
  subscribe(listener: (state: AlertLookState) => void): () => void;
  /** S-O71's news about one play has been read. */
  seen(play: string): void;
  /** For the action that plays an alert: what its card says, and the look it is drawn with, if any. Null for one with no card. */
  cardFor(asked: CardAsked): AnimationPlayCard | null;
  /** The state as the pages are sent it: which looks to have ready. The same state when there are none. */
  withReady(state: PlayerState): PlayerState;
  /** How the looks are doing, from every overlay page connected. */
  heard(pages: readonly LookPage[]): void;
  /** For the looks themselves (WidgetLooksDeps.alerts). */
  forLooks: AlertsWithLooks;
  start(): () => void;
}

const FAULTS_KEPT = 20;
const PLAYS_KEPT = 60;

/** An alert as it was played. */
interface Played {
  readonly alert: string;
  readonly type: AnyAlertKey;
  readonly who: string | null;
  readonly variation: number | null;
  readonly look: string;
  readonly hash: string;
  readonly test: boolean;
}

/** Who the event was for, when it names somebody. */
function whoOf({ payload }: Pick<StreamEvent, "payload">): string | null {
  const { user, donorName } = (typeof payload === "object" && payload !== null ? payload : {}) as { user?: unknown; donorName?: unknown };
  const named = typeof user === "object" && user !== null ? (user as { displayName?: unknown }).displayName : donorName;
  return typeof named === "string" && named.trim() !== "" ? named.trim().slice(0, 60) : null;
}

export function createAlertLooks(deps: AlertLooksDeps): AlertLooks {
  const { settings, rules, catalogue } = deps;
  const log = deps.logger.child("alert-looks");
  const listeners = new Set<(state: AlertLookState) => void>();
  const played = new Map<string, Played>();
  let faults: (Omit<AlertCardFault, "lookIs" | "text" | "home"> & { readonly hash: string })[] = [];
  /** Plays told of already, also those that have been read: a page goes on reporting its last few. */
  const heardOf = new Set<string>();
  /** Since when a page has had a look ready, by look and version. */
  const readyAt = new Map<string, number>();
  const readyKey = ({ look, hash }: { readonly look: string; readonly hash: string }): string => `${look}/${hash}`;

  // ---------------------------------------------------------------- which look

  /** Whether what plays for the alert, or for a variation of it, has a card for a look to take the place of. */
  function hasCardFor(rule: Rule): (variation: number | null) => boolean {
    const { steps } = settleAlert(rule);
    return (variation) => {
      const step = steps.find((s) => s.variation === variation);
      const entry = step && stepEntry(step, catalogue);
      return entry !== undefined && animationHasCard(entry);
    };
  }

  let kept: { readonly rules: readonly Rule[]; readonly areas: readonly unknown[]; readonly alerts: readonly AlertLookAlert[] } | null = null;
  const alike = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
  /** Every alert with the look each has. Worked out again only when a rule, a look or the theme changed. */
  function alertsNow(): readonly AlertLookAlert[] {
    const list = rules.list("alert");
    const areas = [settings.get(widgetLooksArea), settings.get(overlayThemeArea), settings.get(ownThemesArea)];
    if (kept && alike(kept.areas, areas) && alike(kept.rules, list)) return kept.alerts;
    const read = list.flatMap((rule) => {
      const alert = readAlert(rule, catalogue);
      return alert ? [{ ...alert, cardFor: hasCardFor(rule) }] : [];
    });
    const lookOf = (alert: string, variation: number | null): AlertLookNow => deps.looks().alertLook(alert, variation);
    const alerts = read.map((alert): AlertLookAlert => {
      const { label } = ALERT_LOOK_KINDS[alert.type];
      const basis = typeInfo(alert.type).variationBy ?? "bits";
      return {
        id: alert.id,
        type: alert.type,
        name: alert.name,
        // Two alerts of a kind go by the names the streamer gave them.
        label: read.filter((r) => r.type === alert.type).length > 1 ? alert.name : label,
        enabled: alert.enabled,
        editable: alert.editable,
        now: lookOf(alert.id, null),
        hasCard: alert.cardFor(null),
        variations: alert.variations.map((v, i): AlertLookVariation => ({
          number: v.number ?? i + 1,
          words: rangeWords(basis, v, alert.currency),
          now: lookOf(alert.id, v.number ?? i + 1),
          hasCard: alert.cardFor(v.number ?? i + 1),
        })),
      };
    });
    kept = { rules: [...list], areas, alerts };
    return alerts;
  }

  /** The looks to have ready, the ones most alerts have first. Only of alerts that are on, and that have a card. */
  function inUse(): LookFrame[] {
    const uses = new Map<string, number>();
    for (const alert of alertsNow())
      if (alert.enabled)
        for (const { hasCard, now } of [alert, ...alert.variations]) if (hasCard && now.look !== null) uses.set(now.look, (uses.get(now.look) ?? 0) + 1);
    return [...uses]
      .sort((a, b) => b[1] - a[1])
      .flatMap(([id]) => deps.looks().alertFrame(id) ?? [])
      .slice(0, LOOK_LIMITS.alerts.ready);
  }

  // ---------------------------------------------------------------- what windows see

  function faultNow({ hash, ...fault }: (typeof faults)[number]): AlertCardFault {
    const look = deps.looks().get(fault.look);
    const ready = readyAt.get(readyKey({ look: fault.look, hash: look?.hash ?? hash }));
    const lookIs: AlertCardFault["lookIs"] =
      !look || look.held || !look.passes || look.fault?.kind === "slow" || look.fault?.kind === "stuck"
        ? { state: "off" }
        : ready === undefined
          ? { state: "getting-ready" }
          : { state: "ready", since: ready };
    return { ...fault, home: look?.home ?? null, lookIs, text: faultWords.next(fault, lookIs, look?.hash === hash) };
  }

  function state(): AlertLookState {
    const { id, name } = deps.looks().theme();
    return {
      theme: { id, name, look: deps.looks().everyAlert() },
      alerts: [...alertsNow()],
      faults: faults.map(faultNow),
    };
  }

  let lastSaid = "";
  let lastReady = "[]";
  const tell = (): void => {
    if (JSON.stringify(inUse()) !== lastReady) deps.republish();
    const next = state();
    const said = JSON.stringify(next);
    if (said === lastSaid) return;
    lastSaid = said;
    for (const listener of [...listeners]) listener(next);
  };

  // ---------------------------------------------------------------- when one couldn't be shown

  function take(card: AlertCardReport, at: number): void {
    const play = played.get(card.play);
    if (!play || heardOf.has(card.play)) return;
    heardOf.add(card.play);
    for (const old of [...heardOf].slice(0, -PLAYS_KEPT * 2)) heardOf.delete(old);
    const look = deps.looks().get(play.look);
    const fault: (typeof faults)[number] = {
      id: card.play,
      alert: play.alert,
      variation: play.variation,
      look: play.look,
      hash: play.hash,
      how: card.how,
      at,
      untilMs: Math.min(card.until, card.length),
      lengthMs: card.length,
      fps: card.fps ?? null,
      smooth: card.smooth ?? null,
      counts: card.counts ?? [],
      likely: card.how === "slow" ? (look?.check.problems.find((p) => p.speed) ?? null) : null,
      test: play.test,
      title: faultWords.title(play, card.how),
      cause: faultWords.cause(card),
    };
    // One for each alert: the newest says how it is.
    faults = [fault, ...faults.filter((f) => f.alert !== play.alert)].slice(0, FAULTS_KEPT);
    log.warn("an alert's own look didn't show all of it, so its built-in card did", {
      alert: play.alert,
      look: play.look,
      how: card.how,
      untilMs: fault.untilMs,
    });
  }

  return {
    state,

    news() {
      const last = faults.find((f) => !f.test && f.how !== "crowded");
      return last ? `${last.title}.` : null;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    seen(play) {
      faults = faults.filter((f) => f.id !== play);
      tell();
    },

    cardFor({ id, ctx, variation, hasCard, variables }) {
      if (ctx.rule.kind !== "alert" || !hasCard) return null;
      const rule = rules.get(ctx.rule.id);
      const type = rule && alertTypeOf(rule);
      if (!rule || !type) return null;
      const { look } = deps.looks().alertLook(rule.id, variation ?? null);
      const frame = look === null ? null : deps.looks().alertFrame(look);
      const card = { alert: type, variation: variation ?? null, values: alertCardValues(type, variables) };
      if (!frame) return card;
      if (!played.has(id)) {
        const { look: drawn, hash } = frame;
        const who = whoOf(ctx.event);
        played.set(id, {
          alert: rule.id,
          type,
          who,
          variation: variation ?? null,
          look: drawn,
          hash,
          test: ctx.test,
        });
        for (const old of [...played.keys()].slice(0, -PLAYS_KEPT)) played.delete(old);
      }
      return { ...card, look: frame };
    },

    withReady(now) {
      const ready = inUse();
      lastReady = JSON.stringify(ready);
      if (ready.length === 0) return now;
      return withLive(now, "animation-stage", (w) => ((w.props.lane ?? "alerts") === "alerts" ? { cardLooks: ready } : null));
    },

    heard(pages) {
      const at = deps.now();
      const ready = new Set(pages.flatMap((p) => (p.lastStatus?.alertLooks?.looks ?? []).flatMap((l) => (l.state === "ready" ? [readyKey(l)] : []))));
      for (const key of ready) if (!readyAt.has(key)) readyAt.set(key, at);
      for (const key of [...readyAt.keys()]) if (!ready.has(key)) readyAt.delete(key);
      // What viewers saw is what OBS shows. The streamer's own browser tab counts only when there is nothing else.
      const inObs = pages.filter((p) => p.obs);
      for (const page of inObs.length > 0 ? inObs : pages) for (const card of page.lastStatus?.alertLooks?.cards ?? []) take(card, at);
      tell();
    },

    forLooks: {
      usedBy: (id) => usedByWords(id, alertsNow()),
      sizes: () =>
        alertsNow().flatMap(({ id, type, variations }) =>
          variations.flatMap(({ number, hasCard }) =>
            hasCard ? [{ kind: type, alert: id, variation: number, byTier: typeInfo(type).variationBy === "tier" }] : [],
          ),
        ),
      nameOf(alert, variation) {
        const found = alertsNow().find((a) => a.id === alert);
        if (!found) return null;
        const line = found.variations.find((v) => v.number === variation);
        // One changed in the rule editor doesn't say which variations it has.
        if (variation === null || (!line && !found.editable)) return found.name;
        return line ? `${found.name}, ${line.words}` : null;
      },
    },

    start() {
      lastSaid = JSON.stringify(state());
      const changed = (): void => {
        // First the looks' own list, which says what uses each.
        deps.looks().retell();
        tell();
      };
      const stops = [
        deps.looks().subscribe(tell),
        rules.subscribe(changed),
        settings.subscribe(widgetLooksArea, changed),
        settings.subscribe(overlayThemeArea, changed),
        settings.subscribe(ownThemesArea, changed),
      ];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}
