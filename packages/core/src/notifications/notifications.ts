/**
 * Notifications (mock-up X-08): what happened that the streamer may want to know, routed by their
 * preferences (Studio, App, Notifications) to a toast in the window, a Windows (or macOS)
 * notification, and a sound on this computer.
 *
 *   Stream problems           told by the warnings (D-45, S-42), which choose their own way: see `warn`
 *   Connection lost or back   Twitch's live events or OBS gone for longer than a short grace, and back
 *   Raids coming in           twitch.raid
 *   Donations                 every payment from a donor (donations, memberships, orders, commissions)
 *   Follows and subs          twitch.follow, sub, resub and gifts
 *   Alerts held for approval  an alert starts waiting for approval in the queues
 *   Update ready              the window process's own (the updater lives there); not made here
 *
 * Every notice goes out on `notifications.notice` with where it should go. A system notification
 * is sent from here (through the tray helper) only while no ShowSteward window is open; a window
 * process with its windows minimised sends its own. "Quiet while live" lets only stream problems
 * and connection changes through while the channel is live. Sample events (tests) never notify, nor
 * does a donation made while ShowSteward was closed (`quiet: "everything"`); one that only plays no
 * alert still does.
 *
 * A message about a problem goes from the system's list once the problem is over (decision 108): those sent from here by
 * the tray helper, those of a window process by itself (window/problem-notes.ts).
 */
import { randomUUID } from "node:crypto";
import {
  DONOR_EVENTS,
  donorDid,
  donorPayment,
  WISHLIST_EVENTS,
  wishlistGift,
  wishlistLine,
  routeNotice,
  type Notice,
  type NoticeEvent,
  type NotificationPrefs,
  type ObsWarning,
  type QueueState,
  type StreamEvent,
} from "@showsteward/protocol";
import { formatMoney, type EventBus } from "../engine/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { notificationsArea } from "./area.js";

/** How long Twitch or OBS may be gone before it counts as lost (Twitch moves the connection now and then). */
export const CONNECTION_GRACE_MS = 15_000;

/** A raid's alert has asked for its turn by then, so the notice can say what it is doing. */
export const RAID_NOTICE_AFTER_MS = 250;

/** Alerts that start waiting for approval within this of each other are told of together: each comes to the queue by itself. */
export const HELD_NOTICE_AFTER_MS = 250;

/** The events that notify, by bus event type. */
const BUS_EVENTS: Readonly<Record<string, NoticeEvent>> = {
  "twitch.raid": "raids",
  ...Object.fromEntries([...DONOR_EVENTS, ...WISHLIST_EVENTS].map((type) => [type, "donations" as const])),
  "twitch.follow": "follows-subs",
  "twitch.sub": "follows-subs",
  "twitch.resub": "follows-subs",
  "twitch.gift.batch": "follows-subs",
  "twitch.gift.single": "follows-subs",
};

export interface NotificationsDeps {
  /** Open, with notificationsArea registered. */
  settings: Settings;
  bus: Pick<EventBus, "subscribe">;
  /** The channel is live now. */
  live: () => boolean;
  /** Some ShowSteward window is open (the window process shows system notifications then). */
  windowOpen: () => boolean;
  /** The queues now, so a raid's notice says what its alert is doing. */
  queues?: () => QueueState;
  /** Sends every notice to the windows (`notifications.notice`). */
  publish: (notice: Notice) => void;
  /** A system notification, through the tray helper. */
  system: (notice: Notice) => void;
  /** Takes one with this title back from the system's list of notifications. */
  systemGone: (title: string) => void;
  clock: Clock;
  logger: Logger;
  newId?: () => string;
  /** Default setTimeout; tests pass their own. */
  schedule?: (run: () => void, ms: number) => { cancel(): void };
}

/** What the window process and the Core feed in, as they already know it. */
export interface ObsView {
  status: string;
  available?: boolean;
  warnings: readonly ObsWarning[];
}
export interface TwitchView {
  state: string;
}

export interface Notifications {
  start(): void;
  stop(): void;
  /** Each OBS state the windows get. */
  observeObs(state: ObsView): void;
  /** Each state of Twitch's live events. */
  observeTwitch(state: TwitchView): void;
  /** Each state of the queues. */
  observeQueues(state: QueueState): void;
  /**
   * A warning while live (D-45): a Windows (or macOS) message with its sound, even while a window is on screen, as
   * the streamer may be in a game. The Warnings page (S-42) chooses whether it is sent, not X-08's preferences.
   */
  warn(title: string, text: string, about?: string): Notice;
  /** The warnings on now, by what they are `about`: the message of any other one goes from the system's list (decision 108). */
  warningsOn(about: ReadonlySet<string>): void;
  /** Routes and sends one notice; null when its preferences send it nowhere. */
  notify(event: NoticeEvent, kind: Notice["kind"], title: string, text: string): Notice | null;
}

/** Where a notice goes (from the protocol package: the window process routes its own "Update ready" notice the same way). */
export { routeNotice };

const NAMES: Readonly<Record<NonNullable<Notice["connection"]>, string>> = { obs: "OBS", twitch: "Twitch" };
const plural = (n: number, one: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : `${one}s`}`;

const nameOf = (payload: unknown): string => {
  const p = payload as { user?: { displayName?: unknown }; gifter?: { displayName?: unknown } } | null;
  const name = p?.user?.displayName ?? p?.gifter?.displayName;
  return typeof name === "string" && name ? name : "Someone";
};

/** What an event's alert is doing, for its notice; empty when it has none or it is over. Pure. */
export function alertWords(state: QueueState | undefined, eventId: string, what: string): string {
  const lane = state?.lanes.find((l) => l.id === "alerts");
  const id = eventId.slice(0, 64);
  if (!lane) return "";
  if (lane.running.some((r) => r.eventId === id)) return `${what} is playing now.`;
  const waiting = lane.queued.filter((q) => q.eventId === id);
  if (waiting.length === 0) return "";
  if (waiting.every((q) => q.awaitingApproval)) return `${what} is waiting for your approval.`;
  return lane.paused ? `${what} plays once you resume alerts.` : `${what} plays next.`;
}

/** A bus event in X-08's words. Pure. */
export function eventNotice(event: StreamEvent): { event: NoticeEvent; title: string; text: string } | null {
  const kind = BUS_EVENTS[event.type];
  if (!kind) return null;
  const payment = donorPayment(event);
  if (payment) {
    const money = formatMoney(payment.amount.value, payment.amount.currency);
    return { event: kind, title: `${payment.donorName} ${donorDid(payment, money)}`, text: payment.message.slice(0, 200) };
  }
  const gift = wishlistGift(event);
  if (gift) {
    const { who, did } = wishlistLine(gift, gift.amount ? formatMoney(gift.amount.value, gift.amount.currency) : "");
    return { event: kind, title: `${who} ${did}`, text: gift.message.slice(0, 200) };
  }
  const p = event.payload as Record<string, unknown>;
  const who = nameOf(p);
  switch (event.type) {
    case "twitch.raid": {
      const viewers = typeof p.viewers === "number" ? p.viewers : null;
      return {
        event: kind,
        title: viewers === null ? `${who} is raiding` : `${who} is raiding with ${plural(viewers, "viewer")}`,
        text: "",
      };
    }
    case "twitch.follow":
      return { event: kind, title: `${who} followed`, text: "" };
    case "twitch.sub":
      return { event: kind, title: `${who} subscribed`, text: "" };
    case "twitch.resub":
      return { event: kind, title: `${who} subscribed again`, text: typeof p.months === "number" ? plural(p.months, "month") : "" };
    default: {
      const count = event.type === "twitch.gift.single" ? 1 : typeof p.count === "number" ? p.count : null;
      if (count === 1) return { event: kind, title: `${who} gifted a sub`, text: "" };
      return { event: kind, title: `${who} gifted subs`, text: count === null ? "" : `${count.toLocaleString("en-GB")} gifted` };
    }
  }
}

export function createNotifications(deps: NotificationsDeps): Notifications {
  const log = deps.logger.child("notifications");
  const newId = deps.newId ?? randomUUID;
  const schedule =
    deps.schedule ??
    ((run: () => void, ms: number) => {
      const timer = setTimeout(run, ms);
      timer.unref?.();
      return { cancel: () => clearTimeout(timer) };
    });
  let unsubscribe: (() => void) | null = null;
  /** The titles of the messages about a problem that is still there, by what the problem is. */
  const inTheList = new Map<string, string>();
  const listed = (problem: string, title: string): void => {
    over(problem);
    inTheList.set(problem, title);
  };
  const over = (problem: string): void => {
    const title = inTheList.get(problem);
    if (title === undefined) return;
    inTheList.delete(problem);
    deps.systemGone(title);
  };
  let approvals = new Set<string>();
  /** Those that have started to wait and haven't been told of. */
  const untold = new Set<string>();

  /** One watched connection: lost only after the grace, and "back" only after a loss was told. */
  const watch = (connection: NonNullable<Notice["connection"]>) => {
    const name = NAMES[connection];
    let up: boolean | null = null;
    let told = false;
    let pending: { cancel(): void } | null = null;
    /** null: not wanted now (switched off, signed out), so there is nothing to lose. */
    return (connected: boolean | null): void => {
      if (connected === up) return;
      if (connected === null) {
        pending?.cancel();
        pending = null;
        up = null;
        told = false;
        over(name);
        return;
      }
      const was = up;
      up = connected;
      if (connected) {
        pending?.cancel();
        pending = null;
        over(name);
        if (told) notify("connection", "done", `${name} is connected again`, "", connection);
        told = false;
        return;
      }
      // Never connected yet (ShowSteward starting, OBS closed all along): nothing was lost.
      if (was !== true) return;
      pending = schedule(() => {
        pending = null;
        if (up !== false) return;
        told = true;
        notify(
          "connection",
          "problem",
          `Lost the connection to ${name}`,
          connection === "obs"
            ? "Alerts still play in OBS once it is back. ShowSteward keeps trying."
            : "Alerts and chat pause until it is back. ShowSteward keeps trying.",
          connection,
        );
      }, CONNECTION_GRACE_MS);
    };
  };
  const twitch = watch("twitch");
  const obs = watch("obs");

  function notify(event: NoticeEvent, kind: Notice["kind"], title: string, text: string, connection?: Notice["connection"], approval?: true): Notice | null {
    let prefs: NotificationPrefs;
    try {
      prefs = deps.settings.get(notificationsArea);
    } catch {
      return null;
    }
    const route = routeNotice(prefs, event, deps.live());
    if (!route) return null;
    const notice: Notice = {
      id: newId(),
      event,
      kind,
      title: title.slice(0, 200),
      text: text.slice(0, 500),
      ...(connection && { connection }),
      ...(approval && { approval }),
      ...route,
      at: deps.clock.now().getTime(),
    };
    deps.publish(notice);
    if (notice.system && !deps.windowOpen()) {
      try {
        deps.system(notice);
        if (connection && kind === "problem") listed(NAMES[connection], notice.title);
      } catch (err) {
        log.warn("system notification not sent", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    return notice;
  }

  return {
    start() {
      if (unsubscribe) return;
      unsubscribe = deps.bus.subscribe(
        (event, meta) => {
          if (meta.test || meta.quiet === "everything") return;
          const said = eventNotice(event);
          if (!said) return;
          const queues = deps.queues;
          if (event.type === "twitch.raid" && queues)
            schedule(() => unsubscribe && notify(said.event, "info", said.title, alertWords(queues(), event.id, "The raid alert")), RAID_NOTICE_AFTER_MS);
          else notify(said.event, "info", said.title, said.text);
        },
        { types: Object.keys(BUS_EVENTS) },
      );
    },
    stop() {
      unsubscribe?.();
      unsubscribe = null;
    },
    observeObs(state) {
      // OBS's warnings are told by the warnings (D-45), with the two it works out itself.
      obs(state.status === "off" ? null : state.status === "connected");
    },
    observeTwitch(state) {
      // "off" and "idle": not signed in, or nothing to receive. Only a running connection can be lost.
      twitch(state.state === "off" || state.state === "idle" ? null : state.state === "connected");
    },
    observeQueues(state) {
      const waiting = new Set<string>();
      for (const lane of state.lanes) for (const item of lane.queued) if (item.awaitingApproval) waiting.add(item.jobId);
      const fresh = [...waiting].filter((id) => !approvals.has(id));
      approvals = waiting;
      if (fresh.length === 0) return;
      const isFirst = untold.size === 0;
      for (const id of fresh) untold.add(id);
      if (!isFirst) return;
      schedule(() => {
        const still = [...untold].filter((id) => approvals.has(id)).length;
        untold.clear();
        if (still === 0) return;
        notify(
          "held",
          "warning",
          still === 1 ? "An alert is waiting for your approval" : `${still} alerts are waiting for your approval`,
          still === 1 ? "Approve or skip it on the dashboard." : "Approve or skip them on the dashboard.",
          undefined,
          true,
        );
      }, HELD_NOTICE_AFTER_MS);
    },
    notify,
    warn(title, text, about) {
      const notice: Notice = {
        ...(about ? { about: about.slice(0, 64) } : {}),
        id: newId(),
        event: "stream-problems",
        kind: "warning",
        title: title.slice(0, 200),
        text: text.slice(0, 500),
        app: false,
        system: true,
        sound: true,
        always: true,
        at: deps.clock.now().getTime(),
      };
      deps.publish(notice);
      if (!deps.windowOpen()) {
        deps.system(notice);
        if (about) listed(`warning ${about}`, notice.title);
      }
      return notice;
    },
    warningsOn(about) {
      for (const problem of [...inTheList.keys()]) if (problem.startsWith("warning ") && !about.has(problem.slice(8))) over(problem);
    },
  };
}
