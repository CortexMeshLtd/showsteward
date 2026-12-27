/**
 * Shield mode (mock-up D-34, decision record 40): the Shield button in the chat panel's header,
 * the panic button's "Turn on shield mode" step (../panic), and the rule and deck action "Shield mode on or
 * off" (S-17, S-22). One press turns it on at once, with no check first, because it is for
 * emergencies. What shield mode does is set on Twitch; ShowSteward only turns it on and off.
 *
 * Twitch's side, checked 2026-12-18:
 * - Get Shield Mode Status, GET /helix/moderation/shield_mode?broadcaster_id&moderator_id, and
 *   Update Shield Mode Status, PUT on the same path with {is_active}
 *   (https://dev.twitch.tv/docs/api/reference/#update-shield-mode-status). Both answer data[0] =
 *   {is_active, moderator_id, moderator_login, moderator_name, last_activated_at}. Scope
 *   moderator:manage:shield_mode; the broadcaster's own token works with moderator_id = the
 *   broadcaster.
 * - EventSub channel.shield_mode.begin and channel.shield_mode.end, version 1, condition
 *   broadcaster_user_id and moderator_user_id, scope moderator:read:shield_mode or
 *   moderator:manage:shield_mode. They say who turned it on or off and when, so the button and the
 *   bar follow a mod who turns it on on Twitch or in another app.
 *
 * Each change also leaves a grey line in the chat panel ("You turned on shield mode.").
 */
import {
  SHIELD_MODE_ACTION,
  SHIELD_MODE_UNKNOWN,
  type ShieldModeSetResult,
  type ShieldModeState,
  type ShieldModeTo,
  type TwitchFeature,
} from "@showsteward/protocol";
import type { ActionDefinition } from "../engine/index.js";
import type { EventSub, SubscriptionDeclaration, TwitchNotification } from "../eventsub/index.js";
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";

const SHIELD_SCOPES = ["moderator:read:shield_mode", "moderator:manage:shield_mode"];
const moderatorCondition = (id: string): Record<string, string> => ({ broadcaster_user_id: id, moderator_user_id: id });

/** Shield mode turning on and off, from here, on Twitch or by a mod (both need the "shield-mode" feature, or its read scope). */
export const SHIELD_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  { type: "channel.shield_mode.begin", version: "1", condition: moderatorCondition, feature: "shield-mode", scopes: SHIELD_SCOPES },
  { type: "channel.shield_mode.end", version: "1", condition: moderatorCondition, feature: "shield-mode", scopes: SHIELD_SCOPES },
];

const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";

export interface ShieldModeDeps {
  helix: Pick<HelixClient, "request">;
  auth: Pick<TwitchAuth, "state" | "subscribe">;
  eventSub: Pick<EventSub, "declare" | "onNotification" | "state" | "subscribe">;
  /** A grey line in the chat panel ("You turned on shield mode."). */
  notice: (key: string, text: string, at: number) => void;
  clock: Clock;
  logger: Logger;
}

export interface ShieldModeActionParams {
  to: ShieldModeTo;
}

export interface ShieldMode {
  /** Declares the two events, follows them and the sign-in, and asks Twitch once signed in. Calling it again does nothing. */
  start(): void;
  stop(): void;
  state(): ShieldModeState;
  subscribe(listener: (state: ShieldModeState) => void): () => void;
  /** On or off, at once. Never throws: the result says what happened. */
  set(on: boolean): Promise<ShieldModeSetResult>;
  /** "Shield mode on or off" for rules, decks and hotkeys. */
  readonly action: ActionDefinition<ShieldModeActionParams>;
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const timeOf = (v: unknown): number | null => {
  const ms = Date.parse(str(v));
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
};

/** Plain words for a change Twitch refused. Completes the mock-up's "Couldn't turn on shield mode". */
export function shieldProblem(err: unknown, on: boolean): { reason: string; feature: TwitchFeature | null } {
  const verb = on ? "turn it on" : "turn it off";
  const plain = (reason: string): { reason: string; feature: null } => ({ reason, feature: null });
  const unsure = "Twitch didn't answer, so ShowSteward can't tell whether it changed. Check shield mode in Twitch's own chat before trying again.";
  if (!(err instanceof TwitchApiError)) return plain(unsure);
  switch (err.code) {
    case "not-signed-in":
      return plain(NOT_SIGNED_IN);
    case "missing-permission":
      return {
        reason: "ShowSteward does not have Twitch's permission to turn shield mode on and off yet. Choose Allow on Twitch, then try again.",
        feature: "shield-mode",
      };
    case "rate-limited":
      return plain("Twitch asked ShowSteward to slow down. Chat is as it was. Try again in a moment.");
    case "twitch-unavailable":
      if (err.unsure) return plain(unsure);
      return plain(`Twitch didn't answer. Chat is as it was. Try again, or ${verb} in Twitch's own chat.`);
    case "request-failed":
      break;
  }
  if (err.status === 403) return plain("Twitch says your account may not do that in your channel. Chat is as it was.");
  return plain(`Twitch would not do that. Chat is as it was. Try again, or ${verb} in Twitch's own chat.`);
}

interface ShieldAnswer {
  data?: { is_active?: unknown; moderator_id?: unknown; moderator_login?: unknown; moderator_name?: unknown; last_activated_at?: unknown }[];
}

export function createShieldMode(deps: ShieldModeDeps): ShieldMode {
  const { helix, auth, eventSub } = deps;
  const log = deps.logger.child("shield-mode");
  const listeners = new Set<(state: ShieldModeState) => void>();
  const cleanups: (() => void)[] = [];
  const now = (): number => deps.clock.now().getTime();
  let current: ShieldModeState = { ...SHIELD_MODE_UNKNOWN };
  let started = false;
  let channel: string | null = null;
  let generation = 0;
  let noticeCount = 0;
  // One change at a time, so two quick presses cannot leave the button wrong.
  let queue: Promise<unknown> = Promise.resolve();

  function me(): { id: string; name: string } | null {
    const s = auth.state();
    const b = s.broadcaster;
    return s.available && b.status === "signed-in" && b.account ? { id: b.account.userId, name: b.account.displayName || b.account.login } : null;
  }

  function setState(next: ShieldModeState): void {
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    for (const listener of [...listeners]) {
      try {
        listener({ ...current });
      } catch (err) {
        log.error("a shield mode listener failed", { error: err });
      }
    }
  }

  function notice(text: string, at: number): void {
    try {
      deps.notice(`n:shield:${at}:${++noticeCount}`, text, at);
    } catch (err) {
      log.warn("the chat panel could not be told about shield mode", { error: err });
    }
  }

  /** A change seen (from Twitch's answer or an event): the state, and a grey line when it is news. */
  function changed(active: boolean, who: { id: string; name: string } | null, at: number): void {
    const mine = me();
    const byYou = who !== null && mine !== null && who.id === mine.id;
    const was = current.active;
    setState({ active, by: who?.name ?? null, byYou, at, changing: null, failure: null });
    if (was === active) return;
    const name = byYou ? "You" : (who?.name ?? "A moderator");
    notice(`${name} turned ${active ? "on" : "off"} shield mode.`, at);
  }

  /** `keepFailure`: after a change that got no answer, which stays said while the state is read again. */
  function ask(keepFailure = false): void {
    const id = channel;
    if (!started || id === null) return;
    const gen = generation;
    helix
      .request<ShieldAnswer | null>("broadcaster", {
        path: "moderation/shield_mode",
        query: { broadcaster_id: id, moderator_id: id },
        feature: "shield-mode",
      })
      .then(
        ({ body }) => {
          if (gen !== generation) return;
          const row = body?.data?.[0];
          if (!row || typeof row.is_active !== "boolean") return;
          const mine = me();
          const whoId = str(row.moderator_id);
          // Twitch names who turned it on last; while it is off, when it went off is not known.
          const active = row.is_active;
          setState({
            active,
            by: active ? (str(row.moderator_name) || str(row.moderator_login)).slice(0, 64) || null : null,
            byYou: active && mine !== null && whoId === mine.id,
            at: active ? timeOf(row.last_activated_at) : null,
            changing: current.changing,
            failure: keepFailure ? current.failure : null,
          });
        },
        (err: unknown) => {
          if (gen !== generation) return;
          // A missing permission is expected until the streamer allows it (X-03); the button says so.
          if (!(err instanceof TwitchApiError && err.code === "missing-permission")) log.warn("could not ask Twitch whether shield mode is on", { error: err });
        },
      );
  }

  function onAuth(): void {
    const next = me()?.id ?? null;
    const granted = auth.state().broadcaster.granted.includes("shield-mode");
    const key = next && granted ? `${next}` : null;
    if (key === channel) return;
    channel = key;
    generation++;
    setState({ ...SHIELD_MODE_UNKNOWN });
    ask();
  }

  function onNotification(n: TwitchNotification): void {
    if (n.version !== "1" || (n.type !== "channel.shield_mode.begin" && n.type !== "channel.shield_mode.end")) return;
    const mine = me();
    const e = n.event;
    if (!isObj(e) || (mine && str(e.broadcaster_user_id) !== mine.id)) return;
    const whoId = str(e.moderator_user_id);
    const who = whoId ? { id: whoId, name: (str(e.moderator_user_name) || str(e.moderator_user_login)).slice(0, 64) || "A moderator" } : null;
    const begin = n.type === "channel.shield_mode.begin";
    changed(begin, who, timeOf(begin ? e.started_at : e.ended_at) ?? now());
  }

  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };

  async function doSet(on: boolean): Promise<ShieldModeSetResult> {
    const mine = me();
    if (!mine) return { ok: false, reason: NOT_SIGNED_IN, feature: null };
    const to = on ? "on" : "off";
    setState({ ...current, changing: to, failure: null });
    let body: ShieldAnswer | null;
    try {
      ({ body } = await helix.request<ShieldAnswer | null>("broadcaster", {
        method: "PUT",
        path: "moderation/shield_mode",
        query: { broadcaster_id: mine.id, moderator_id: mine.id },
        body: { is_active: on },
        feature: "shield-mode",
      }));
    } catch (err) {
      const problem = shieldProblem(err, on);
      if (problem.feature === null) log.warn("shield mode could not be changed", { to, status: err instanceof TwitchApiError ? err.status : null });
      setState({ ...current, changing: null, failure: { to, reason: problem.reason, feature: problem.feature } });
      // It may have changed all the same.
      if (err instanceof TwitchApiError && err.unsure) ask(true);
      return { ok: false, ...problem };
    }
    const row = body?.data?.[0];
    const active = typeof row?.is_active === "boolean" ? row.is_active : on;
    // Twitch also sends channel.shield_mode.begin or .end for this; the button changes now, without waiting for it.
    changed(active, mine, (active ? timeOf(row?.last_activated_at) : null) ?? now());
    log.info("shield mode changed", { to });
    return { ok: true, done: active ? "Shield mode is on" : "Shield mode is off" };
  }

  const action: ActionDefinition<ShieldModeActionParams> = {
    name: SHIELD_MODE_ACTION,
    label: "Turn shield mode on or off",
    outsideEffects: true,
    parse(params) {
      const to = params.to ?? "on";
      if (to !== "on" && to !== "off" && to !== "toggle") throw new Error('to must be "on", "off" or "toggle"');
      return { to };
    },
    async run({ to }, context) {
      const wanted = (): boolean => (to === "toggle" ? current.active !== true : to === "on");
      if (context.test) {
        context.note(`Test run: would turn shield mode ${wanted() ? "on" : "off"}`);
        return;
      }
      // Decided once any change before it is done, so two quick presses do two different things.
      const result = await serial(() => doSet(wanted()));
      if (!result.ok) throw new Error(result.reason);
      context.note(result.done);
    },
  };

  return {
    start() {
      if (started) return;
      started = true;
      try {
        for (const declaration of SHIELD_SUBSCRIPTIONS) cleanups.push(eventSub.declare(declaration));
        cleanups.push(eventSub.onNotification(onNotification));
        let connection = eventSub.state().state;
        cleanups.push(
          eventSub.subscribe((s) => {
            // Back after a gap: a change may have been missed meanwhile.
            if (s.state === "connected" && connection !== "connected") ask();
            connection = s.state;
          }),
        );
        cleanups.push(auth.subscribe(onAuth));
        onAuth();
      } catch (err) {
        log.error("shield mode could not start following Twitch", { error: err });
      }
    },

    stop() {
      started = false;
      generation++;
      channel = null;
      for (const cleanup of cleanups.splice(0)) cleanup();
    },

    state: () => ({ ...current }),

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    set: (on) => serial(() => doSet(on)),

    action,
  };
}
