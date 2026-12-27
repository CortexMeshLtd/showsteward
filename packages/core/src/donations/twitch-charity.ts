/**
 * Twitch's own charity tool (S-07, decision record 51): donations made to the channel's charity
 * campaign on Twitch, and its total.
 *
 * - There is nothing to connect but the permission (channel:read:charity). Once Twitch allows it, it
 *   is on, until the streamer disconnects it; `retry` turns it back on. While it is on, and only then,
 *   ShowSteward asks Twitch for the four charity events, so nobody else hears of a missing permission.
 * - A donation comes as `channel.charity_campaign.donate`. The chat says it too (`charity_donation`);
 *   that one is ignored everywhere, or each donation would play twice.
 * - The total comes from the progress event, and is read from Twitch when listening starts and now and
 *   then, because Twitch does not send again what nobody was listening to. Donations made meanwhile
 *   have no list to read them from, so only the total has them.
 * - Twitch sends no message with a donation, and no time. It only tells of them as they are made, so
 *   each was made now.
 */
import type { AppMethodHandlers, DonationCampaign, DonationNeeds, DonationStatus } from "@showsteward/protocol";
import { CHARITY_SUBSCRIPTIONS, onListening, type EventSub, type TwitchNotification } from "../eventsub/index.js";
import type { HelixClient } from "../helix/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";
import { charitiesArea, sameCampaign, type CharitiesSettings } from "./charities-area.js";
import { backoffMs, createPoller } from "./poller.js";
import { donorNameOf, httpsUrl, idOf, isRow, rowsOf, textOf, type Row } from "./service-http.js";
import type { AdapterState, DonationAdapter, DonationSink } from "./types.js";

type Campaign = DonationCampaign;
const TYPES = CHARITY_SUBSCRIPTIONS.map((s) => s.type);
/** The total is read again this often, in case an event went missing. */
const REFRESH_MS = 10 * 60_000;
const MAX_TOTAL = 1_000_000_000;
/** Campaigns that ended, so that a progress event arriving late does not bring one back. */
const ENDED_KEPT = 20;

const WORDS = {
  signIn: "Sign in to Twitch again. Charity donations don't come in until you do.",
  allow: "Twitch no longer lets ShowSteward read your charity campaign. Allow it again to carry on.",
  away: "ShowSteward can't reach Twitch just now. It keeps trying. Donations made meanwhile count towards the total, but their alerts don't play.",
  refused: "Twitch isn't sending charity donations just now. ShowSteward keeps asking.",
} as const;

/** {value: 10000, decimal_places: 2, currency: "USD"} is 100.00. null when it is not money. */
export function twitchMoney(v: unknown): Campaign["raised"] | null {
  if (!isRow(v)) return null;
  const { value, decimal_places: places, currency } = v;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  if (typeof places !== "number" || !Number.isInteger(places) || places < 0 || places > 6) return null;
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  return { value: Math.min(Math.round((value / 10 ** places) * 100) / 100, MAX_TOTAL), currency };
}

/** A campaign from Twitch's events or from its list: both give the same fields. null when it cannot be read. */
export function readTwitchCampaign(row: unknown, now: number): Campaign | null {
  if (!isRow(row)) return null;
  const id = idOf(row.id);
  const raised = twitchMoney(row.current_amount);
  if (id === "" || !raised) return null;
  const goal = twitchMoney(row.target_amount);
  const charity = textOf(row.charity_name, 300);
  return {
    id,
    // A campaign on Twitch has no name of its own.
    name: charity || "Twitch charity",
    charity,
    raised,
    goal: goal && goal.value > 0 ? goal : null,
    milestones: [],
    url: httpsUrl(row.charity_website),
    updatedAt: now,
  };
}

export interface TwitchCharityDeps {
  auth: Pick<TwitchAuth, "state" | "subscribe" | "hasFeature">;
  eventSub: Pick<EventSub, "declare" | "onNotification" | "state" | "subscribe" | "retryNow">;
  helix: Pick<HelixClient, "request">;
  settings: Settings;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export interface TwitchCharity extends DonationAdapter<"twitch-charity"> {
  /** None of its own: the permission is asked for with the Twitch sign-in, and `donations.retry` turns it back on. */
  readonly handlers: Pick<AppMethodHandlers, never>;
  /** The campaign running now. */
  campaign(): Campaign | null;
  /** The last one that ended on this channel, with its final total, for a goal bar that keeps it. */
  lastCampaign(): Campaign | null;
  subscribe(listener: () => void): () => void;
}

export function createTwitchCharity(deps: TwitchCharityDeps): TwitchCharity {
  const log = deps.logger.child("twitch-charity");
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<() => void>();
  let sink: DonationSink | null = null;
  let stops: (() => void)[] = [];
  /** The channel being listened to; null when it is not on. */
  let channel: string | null = null;
  let withdraw: (() => void)[] = [];
  /** Goes up when the channel changes and with every event: an answer asked for before is not put over it (lesson 18). */
  let epoch = 0;
  let failures = 0;
  let checkedAt: number | null = null;
  const ended = new Set<string>();
  let said = "";

  const saved = (): CharitiesSettings["twitch"] => deps.settings.get(charitiesArea).twitch;
  function save(change: Partial<CharitiesSettings["twitch"]>): Promise<void> {
    return deps.settings
      .update(charitiesArea, (s) => ({ ...s, twitch: { ...s.twitch, ...change } }))
      .catch((err: unknown) => log.warn("Could not save the Twitch charity campaign", { reason: String(err) }));
  }
  function changed(): void {
    said = JSON.stringify(standing());
    sink?.changed();
    for (const listener of [...listeners]) listener();
  }
  /** The connection says a lot that makes no difference here. */
  function changedIfNew(): void {
    if (JSON.stringify(standing()) !== said) changed();
  }

  const slot = () => deps.auth.state().broadcaster;
  /** The channel Twitch allows this for, whether or not it is on; null when it does not. */
  function allowedFor(): string | null {
    const { status, account } = slot();
    return status === "signed-in" && account && deps.auth.hasFeature("broadcaster", "charity") ? account.userId : null;
  }

  // ---------------------------------------------------------------- what Twitch says

  function take(next: Campaign, running: boolean): void {
    const before = saved();
    if (before.running === running && sameCampaign(before.campaign, next)) return;
    void save({ campaign: next, running });
    changed();
  }

  function over(id: string): void {
    ended.add(id);
    if (ended.size > ENDED_KEPT) for (const oldest of [...ended].slice(0, ended.size - ENDED_KEPT)) ended.delete(oldest);
  }

  async function onNotification(notification: TwitchNotification): Promise<void> {
    const { type, event } = notification;
    if (!TYPES.includes(type) || channel === null || idOf(event.broadcaster_user_id) !== channel) return;
    checkedAt = now();
    if (type === "channel.charity_campaign.donate") return donated(event);
    epoch++;
    const read = readTwitchCampaign(event, now());
    if (!read) return log.warn("A Twitch charity campaign event could not be read", { type });
    if (type === "channel.charity_campaign.stop") {
      over(read.id);
      const current = saved();
      // A campaign that started since is not ended by the one before it.
      if (!current.running || current.campaign?.id === read.id) take(read, false);
      return;
    }
    // Progress can come before the start, so either begins it.
    if (!ended.has(read.id)) take(read, true);
  }

  async function donated(event: Row): Promise<void> {
    const id = idOf(event.id);
    const amount = twitchMoney(event.amount);
    if (id === "" || !amount) return log.warn("A Twitch charity donation could not be read");
    const charity = textOf(event.charity_name, 300);
    await sink?.receive({
      key: id,
      kind: "donation",
      at: now(),
      donorName: donorNameOf(event.user_name) ?? donorNameOf(event.user_login),
      amount: amount.value,
      currency: amount.currency,
      message: "",
      ...(charity ? { charity } : {}),
      test: false,
    });
  }

  /** The campaign running now, from Twitch. Returns how long until it is read again. */
  async function refresh(): Promise<number> {
    const id = channel;
    if (id === null) return REFRESH_MS;
    const mine = epoch;
    try {
      const { body } = await deps.helix.request("broadcaster", { path: "charity/campaigns", query: { broadcaster_id: id }, feature: "charity" });
      // Something happened meanwhile: this answer may be from before it.
      if (mine !== epoch) return channel === id ? 1_000 : 0;
      const data = isRow(body) ? body.data : undefined;
      if (!Array.isArray(data)) throw new Error("not a list");
      const read = readTwitchCampaign(rowsOf(data)[0], now());
      if (data.length > 0 && !read) throw new Error("a campaign that could not be read");
      failures = 0;
      checkedAt = now();
      const before = saved();
      if (read) {
        ended.delete(read.id);
        take(read, true);
      } else if (before.running) {
        if (before.campaign) over(before.campaign.id);
        void save({ running: false });
      }
      changed();
      return REFRESH_MS;
    } catch (err) {
      if (mine !== epoch) return 1_000;
      failures++;
      log.info("Could not read the Twitch charity campaign", { failures, reason: err instanceof Error ? err.message : "unknown" });
      return backoffMs(failures);
    }
  }
  const poller = createPoller({
    clock: deps.clock,
    schedule: deps.schedule ?? systemSchedule,
    run: refresh,
    onWake: () => (failures = 0),
    onFault: (err) => log.warn("Reading the Twitch charity campaign broke off", { reason: err instanceof Error ? err.message : "unknown" }),
  });

  // ---------------------------------------------------------------- on and off

  /** Starts or stops listening, as the sign-in and the streamer say. */
  function follow(): void {
    const next = sink && !saved().off ? allowedFor() : null;
    if (next !== channel) {
      epoch++;
      channel = next;
      for (const stop of withdraw) stop();
      withdraw = [];
      poller.stop();
      failures = 0;
      checkedAt = null;
      if (next !== null) {
        if (saved().channel !== next) {
          ended.clear();
          void save({ channel: next, campaign: null, running: false });
        }
        withdraw = CHARITY_SUBSCRIPTIONS.map((s) => deps.eventSub.declare(s));
        poller.start();
      }
      changed();
    } else changedIfNew();
  }

  function standing(): { status: DonationStatus; problem: string | null; needs?: DonationNeeds } {
    const { off, channel: before } = saved();
    if (off) return { status: "off", problem: null };
    const { status, account } = slot();
    if (allowedFor() === null) {
      // It was on, and it was not the streamer who ended it here.
      if (before === null || account?.userId !== before) return { status: "off", problem: null };
      if (status === "needs-sign-in") return { status: "needs-you", problem: WORDS.signIn, needs: "sign-in" };
      return status === "signed-in" ? { status: "needs-you", problem: WORDS.allow, needs: "allow" } : { status: "off", problem: null };
    }
    const link = deps.eventSub.state();
    // Nothing for the streamer to finish: the connection to Twitch is being made.
    if (link.state === "connecting") return { status: "connecting", problem: null };
    if (link.state !== "connected") return { status: "trouble", problem: WORDS.away };
    if (link.skipped.some((k) => TYPES.includes(k.type))) return { status: "trouble", problem: WORDS.refused };
    return link.active.some((k) => k.type === "channel.charity_campaign.donate") ? { status: "on", problem: null } : { status: "connecting", problem: null };
  }

  const mine = (): CharitiesSettings["twitch"] | null => {
    const s = saved();
    return !s.off && s.channel !== null && slot().account?.userId === s.channel ? s : null;
  };
  const campaign = (): Campaign | null => (mine()?.running ? (mine()?.campaign ?? null) : null);

  return {
    provider: "twitch-charity",
    connectedTo: () => channel ?? "",
    state(): AdapterState<"twitch-charity"> {
      const { account } = slot();
      const now_ = standing();
      return {
        provider: "twitch-charity",
        ...now_,
        account: now_.status === "off" ? "" : (account?.displayName ?? ""),
        checkedAt,
        allowed: allowedFor() !== null,
        campaign: now_.status === "off" ? null : campaign(),
      };
    },
    start(to) {
      sink = to;
      stops = [
        deps.auth.subscribe(follow),
        deps.eventSub.subscribe(changedIfNew),
        deps.eventSub.onNotification((n) => {
          onNotification(n).catch((err: unknown) =>
            log.warn("A Twitch charity event could not be handled", { reason: err instanceof Error ? err.message : "unknown" }),
          );
        }),
        onListening(deps.eventSub, TYPES, () => poller.now()),
      ];
      follow();
      return Promise.resolve();
    },
    stop() {
      for (const stop of stops) stop();
      stops = [];
      sink = null;
      follow();
      return Promise.resolve();
    },
    retry() {
      if (saved().off) void save({ off: false });
      follow();
      deps.eventSub.retryNow();
      failures = 0;
      poller.now();
    },
    async disconnect() {
      ended.clear();
      await save({ off: true, channel: null, campaign: null, running: false });
      follow();
      return { ok: true };
    },
    handlers: {},
    campaign,
    lastCampaign: () => (mine()?.running ? null : (mine()?.campaign ?? null)),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
