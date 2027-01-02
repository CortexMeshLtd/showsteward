/**
 * What donations ask of the alerts (`DonationAlerts` in donations.ts), from the rule engine, the rules
 * and the alert queue: is an alert set to play for this, why did none play, and play it once more.
 */
import { DONATION_EVENTS, DONATION_KINDS, type DonationKind, type DonationOutcome, type StreamEvent } from "@showsteward/protocol";
import { evaluateConditions, triggerMatches, type Engine, type Rule, type RuleSource } from "../engine/index.js";
import type { Clock } from "../ports/index.js";
import type { Scheduler } from "../scheduler/index.js";
import { eventConditions, showsAlert } from "../starter-rules/index.js";
import type { DonationAlerts } from "./donations.js";

const KIND_WORDS = {
  donation: "donations",
  membership: "memberships",
  "shop-order": "shop orders",
  commission: "commissions",
  "chat-gift": "gifts to chat",
  "wishlist-gift": "wishlist gifts",
  "wishlist-chip-in": "wishlist gifts",
  "wishlist-funded": "wishlist gifts",
} as const satisfies Record<DonationKind, string>;
const wordsFor = (type: string): string => KIND_WORDS[DONATION_KINDS.find((kind) => DONATION_EVENTS[kind] === type) ?? "donation"];

/** As its page has it: ShowSteward's own are kept as "Donation alert". */
const calledBy = ({ name }: Rule): string => name.replace(/ alert$/i, "").slice(0, 80);

const DID_NOT_PLAY = "Its alert did not play.";

export interface AlertDeskDeps {
  rules: RuleSource;
  engine: Pick<Engine, "runRule" | "subscribe" | "handleAlerts">;
  scheduler: Pick<Scheduler, "state" | "subscribe" | "onOutcome">;
  /** Why an alert could not be seen on stream now (decision record 47); null when it could. */
  notOnStream: () => string | null;
  clock: Clock;
}

export function createAlertDesk(deps: AlertDeskDeps): DonationAlerts {
  const alertsFor = (event: StreamEvent): Rule[] => deps.rules.list().filter((rule) => showsAlert(rule) && triggerMatches(rule, event));
  const lane = () => deps.scheduler.state().lanes.find((l) => l.id === "alerts");
  /** Another alert of this event has its turn, or still waits for it. */
  const inLane = (eventId: string): boolean => {
    const id = eventId.slice(0, 64);
    return [...(lane()?.queued ?? []), ...(lane()?.running ?? [])].some((play) => play.eventId === id);
  };
  const isAlert = (ruleId: string): boolean => deps.rules.list().some((r) => r.id === ruleId && showsAlert(r));

  function missing(event: StreamEvent): string | null {
    const alerts = alertsFor(event);
    const first = alerts[0];
    if (!first) return `There is no alert for ${wordsFor(event.type)}.`;
    if (alerts.some((rule) => rule.enabled)) return null;
    return alerts.length === 1 ? `Your "${calledBy(first)}" alert is switched off.` : `Your alerts for ${wordsFor(event.type)} are switched off.`;
  }

  return {
    missing,
    notOnStream: deps.notOnStream,

    during(event, publish) {
      let started = false;
      let reason: string | null = null;
      const unsubscribe = deps.engine.subscribe((run) => {
        if (run.eventId !== event.id || (run.type !== "fired" && run.type !== "skipped")) return;
        if (!isAlert(run.rule.id)) return;
        if (run.type === "fired") started = true;
        else reason ??= run.reason;
      });
      try {
        publish();
      } finally {
        unsubscribe();
      }
      return started ? null : (missing(event) ?? reason);
    },

    play: (event, options) => void deps.engine.handleAlerts(event, options),

    again(event): DonationOutcome {
      const at = deps.clock.now().getTime();
      let reason = missing(event);
      let started = false;
      for (const rule of alertsFor(event)) {
        if (!rule.enabled) continue;
        // Only what the donation itself decides (how much, who): a cooldown or "only while live" is about the first time.
        const check = evaluateConditions(eventConditions(rule.conditions), {
          event,
          ruleId: rule.id,
          now: at,
          state: { live: null, chatTimes: [], cooldowns: new Map(), lastRunAt: null, startedAt: at },
        });
        const outcome = check.pass ? deps.engine.runRule(rule.id, event, { replay: true, now: true }) : { fired: false as const, reason: check.reason };
        if (outcome.fired) started = true;
        else reason ??= outcome.reason;
      }
      return started ? { ok: true } : { ok: false, message: (reason ?? "There is nothing to play for it.").slice(0, 400) };
    },

    waiting: () => lane()?.queued.length ?? 0,
    stopped: () => lane()?.paused === true || lane()?.heldBy === "panic",
    keptForStream: () => (lane()?.queued ?? []).filter((play) => play.keptForNextStream).map((play) => play.eventId),
    onChange: (listener) => deps.scheduler.subscribe(() => listener()),
    onStarted: (listener) =>
      deps.scheduler.subscribe(({ lanes }) => {
        // One played again from a list has the same event, and says nothing of the donation's own turn.
        for (const play of lanes.find((l) => l.id === "alerts")?.running ?? []) if (!play.replay) listener(play.eventId);
      }),
    onEnded(listener) {
      const outcomes = deps.scheduler.onOutcome(({ lane: where, eventId, outcome, ran, offline }) => {
        if (where !== "alerts") return;
        const noTurn = offline === true || (outcome === "timed-out" && !ran);
        // The donation's other alert says how it went.
        if (noTurn && inLane(eventId)) return;
        // Once it has had its turn with a page open it was seen, however it ended. Counted in a catch-up alert, it was too.
        const seen = (ran && outcome !== "not-shown") || outcome === "played" || outcome === "bundled" || outcome === "caught-up";
        const reason = seen ? null : (lane()?.recent.find((r) => r.eventId === eventId.slice(0, 64))?.reason ?? DID_NOT_PLAY);
        listener({ eventId, reason, ...(noTurn ? { noTurn } : {}) });
      });
      // A rule can end without its alert ever asking for a turn: one that failed first, or picked another step.
      const runs = deps.engine.subscribe((run) => {
        if ((run.type !== "finished" && run.type !== "dropped") || !isAlert(run.rule.id)) return;
        if (inLane(run.eventId)) return;
        const reason = run.type === "dropped" ? run.reason : run.report.failures[0]?.reason;
        listener({ eventId: run.eventId, reason: reason ?? DID_NOT_PLAY, ifUnknown: true });
      });
      return () => {
        outcomes();
        runs();
      };
    },
  };
}
