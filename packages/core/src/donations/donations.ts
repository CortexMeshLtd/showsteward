/**
 * What every donation service shares (milestone M10, decision record 51). An adapter (types.ts) hands
 * over each donation it hears of; here it is decided, the same way for all of them:
 *
 * - One already handled is dropped, by the service's own id for it, also after a restart.
 * - One made while ShowSteward was closed follows S-18's "Donations that arrive while ShowSteward is
 *   closed": listed, or kept for the next stream and played in it. A kept one is done only when its
 *   alert has played, or the streamer took it out (decision 105): still in the queue when the stream
 *   ends or ShowSteward closes, or there so long that it was dropped, it goes back to waiting for the
 *   next stream. One that only came late, because the relay or the network was down while
 *   ShowSteward was open, is counted and listed at once, and its alert plays.
 * - The alerts of those that waited, and of those that came late, are let in a few at a time, and none
 *   while the alerts are paused or the panic button is on.
 * - With "Play the alert" off, or under the smallest amount, it is listed and counted and its alert
 *   does not play.
 *
 * Each is written down before it is published, and published once: a crash in between leaves it in the
 * list, and the service may hand it over again without it playing twice. `receive` resolves once it is
 * on disk, because the relay deletes it after that.
 *
 * To add a service: build a DonationAdapter, and add it to `adapters` in app/core.ts. "When it was
 * connected" is the time it first said "on" since it last said "off" or followed something else
 * (`connectedTo`).
 */
import { createHash, randomUUID } from "node:crypto";
import {
  DONATION_EVENTS,
  DONATION_LIMITS,
  DONATION_PROVIDER_WORDS,
  DONATION_PROVIDERS,
  eventCatalogue,
  isWishlistKind,
  oneLine,
  PRIVATE_DONOR,
  wishlistPaysStreamer,
  type AppMethodHandlers,
  type DonationKind,
  type DonationOutcome,
  type DonationProviderId,
  type DonationService,
  type DonationsState,
  type Money,
  type StreamEvent,
} from "@showsteward/protocol";
import { formatMoney, type EventBus, type Quiet } from "../engine/index.js";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { schedulerArea } from "../scheduler/index.js";
import type { Settings } from "../settings/index.js";
import { SAME_START_MS, type StreamStatus } from "../stream-status/index.js";
import { donationLogArea, donationsArea, MOST_NOTES, type DonationChoices, type DonationLog, type KeptDonation, type ServiceLog } from "./area.js";
import type { GiftPictures } from "./gift-pictures.js";
import { OFF_STATE, type DonationAdapter, type DonationSink, type IncomingDonation, type IncomingNote } from "./types.js";

/** Patreon's renewals are listed and run the "paid again" rules; the Membership alert is for new members (decision record 65). */
const RENEWAL = "No alert for renewals";
/** At most this many alerts wait in the Alerts lane before another donation that waited or came late is let in: all at once, most would wait too long and be dropped. */
const MOST_AHEAD = 2;
/** One handed over this long after it was made came late: many may come at once. */
const LATE_MS = 60_000;
/** An alert takes a moment to reach its lane after its event. */
const BETWEEN_MS = 250;
/** Nothing could be written: the waiting donations are not played until it can, or they might play again. */
const NOT_SAVED_AGAIN_MS = 60_000;
/** A window hears of changes at most this often. */
const TELL_EVERY_MS = 250;
const MAX_KEY = 500;

export interface AlertEnded {
  eventId: string;
  reason: string | null;
  ifUnknown?: boolean;
  noTurn?: boolean;
}

/** What donations need from the alerts (alert-desk.ts). */
export interface DonationAlerts {
  /** Why no alert is set to play for this event ("Your Donation alert is switched off."); null when one is. */
  missing(event: StreamEvent): string | null;
  /** Plays the alerts of an event that was published with `quiet: "later"`. */
  play(event: StreamEvent, options?: { test?: boolean; quiet?: "alerts" }): void;
  /** Runs `publish`, which publishes the event or plays its alerts, and says why no alert started for it; null when one did. */
  during(event: StreamEvent, publish: () => void): string | null;
  /** Why an alert could not be seen on stream now; null when it could. */
  notOnStream(): string | null;
  /** Plays the event's alert again, as the real thing, and nothing else. */
  again(event: StreamEvent): DonationOutcome;
  /** How many alerts are waiting their turn. */
  waiting(): number;
  /** No alert has a turn now: they are paused, or the panic button holds them. */
  stopped(): boolean;
  /** The events whose alerts the queue keeps for the next stream (S-18 "Keep it for next time"). */
  keptForStream(): string[];
  onChange(listener: () => void): () => void;
  /**
   * How each alert of a real or test event ended. `reason` is null when it was seen. `ifUnknown`: its
   * rule is over and no alert was heard of, so it counts only when nothing better is known. `noTurn`:
   * it left the queue without a turn, and nobody chose that: the stream ended or dropped, it waited too
   * long, or nobody approved it in time.
   */
  onEnded(listener: (ended: AlertEnded) => void): () => void;
  /** An event's alert has its turn: it is on stream. May be told more than once. */
  onStarted(listener: (eventId: string) => void): () => void;
}

export interface DonationsDeps {
  adapters: readonly DonationAdapter[];
  settings: Settings;
  bus: Pick<EventBus, "publish" | "subscribe">;
  alerts: DonationAlerts;
  stream: Pick<StreamStatus, "state" | "subscribe">;
  /** The streamer's currency: what they chose, or their region's. */
  currency: () => string;
  /** Wishlist gifts: the items' pictures. Left out: none. */
  pictures?: Pick<GiftPictures, "fetch" | "pathOf" | "stop">;
  /** Writes a line in Activity of what is no event (IncomingNote.inActivity). */
  noteInActivity?: (line: { id: string; at: number; who: string; text: string }) => void;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  newId?: () => string;
  /** Decision 65: the services that show "Coming soon" (SERVICE_READY, or what a test copy was told). Left out: none. */
  comingSoon?: readonly DonationProviderId[];
}

type DonationMethods = Pick<
  AppMethodHandlers,
  | "donations.get"
  | "donations.recent"
  | "donations.set"
  | "donations.setCurrency"
  | "donations.test"
  | "donations.replay"
  | "donations.retry"
  | "donations.disconnect"
>;

export interface Donations {
  /** Settings must be open, and everything that listens to donations started. Never waits for the network. */
  start(): Promise<void>;
  /** Refuses what still arrives (it is handed over again at the next start), and waits for what is being written. */
  stop(): Promise<void>;
  state(): DonationsState;
  subscribe(listener: (state: DonationsState) => void): () => void;
  readonly handlers: DonationMethods;
}

// ---------------------------------------------------------------- words and shapes

/** Text typed by somebody outside, on one line, cut to what may be kept. */
function clean(value: string, max: number): string {
  const one = oneLine(value.slice(0, max * 4))
    .replace(/\s+/g, " ")
    .trim();
  const cut = one.length > max ? one.slice(0, max) : one;
  // Never half an emoji.
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
}

const shortKey = (key: string): string => createHash("sha256").update(key.slice(0, MAX_KEY)).digest("base64url").slice(0, 22);
const monthOf = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** `picture`: the path of its picture on the overlay's address, if there is one now. */
function payloadOf(d: KeptDonation, picture: string): Record<string, unknown> {
  const surprise = d.surprise === true;
  const wish = { provider: d.provider, item: surprise ? "" : (d.item ?? ""), picture };
  // What was written for the streamer alone is in no event: nothing that hears of it could show it, say it or read it out.
  const message = d.messageHidden ? "" : d.message;
  const shared = { provider: d.provider, donorName: d.donorName, amount: d.amount, message };
  switch (d.kind) {
    case "donation":
      return { ...shared, ...(d.charity ? { charity: d.charity } : {}), ...(d.coffees ? { coffees: d.coffees } : {}) };
    case "membership":
      return { ...shared, tier: d.tier ?? "", first: d.first ?? true };
    case "shop-order":
      return { ...shared, items: d.items ?? 1 };
    case "chat-gift":
      return { ...shared, count: d.items ?? 1, item: d.item ?? "" };
    case "commission":
      return shared;
    case "wishlist-gift":
      return { ...wish, wording: surprise ? "surprise" : "gift", donorName: d.donorName, amount: d.amount, message };
    case "wishlist-chip-in":
      return { ...wish, wording: "chip-in", surprise, donorName: d.donorName, amount: d.amount, message };
    case "wishlist-funded":
      return { ...wish, wording: "funded", surprise };
  }
}

const CLOSED = "Arrived while ShowSteward was closed";
const CLOSED_FIRST = "ShowSteward closed before its alert played";
/** What goes back to waiting for the next stream: everything but its alert has heard of it. */
const WAITS_AGAIN = { outcome: "waiting", reason: null, counted: true, forStream: false } as const;

/** Patreon's and Fourthwall's state before their adapter has said anything. */
const offSupporter = () => ({
  ...OFF_STATE,
  relay: "idle" as const,
  relayReady: false,
  page: "",
  signingIn: false,
  linked: 0,
  notes: [],
});

const offService = (provider: DonationProviderId, choices: DonationChoices) => {
  switch (provider) {
    case "patreon":
      return { provider, ...offSupporter(), unpausedAt: null };
    case "fourthwall":
      return { provider, ...offSupporter(), noteSeen: choices.noteSeen };
    case "kofi":
    case "throne":
      return { provider, ...OFF_STATE, relay: "idle" as const, relayReady: false, heardFrom: false };
    case "bmac":
      return { provider, ...OFF_STATE, relay: "idle" as const, relayReady: false, heardFrom: false, notes: [] };
    case "tiltify":
      return { provider, ...OFF_STATE, relayReady: false, campaigns: null, campaign: null };
    case "donordrive":
      return { provider, ...OFF_STATE, campaign: null };
    case "twitch-charity":
      return { provider, ...OFF_STATE, allowed: false, campaign: null };
    case "streamelements":
      return { provider, ...OFF_STATE, held: 0 };
    case "streamlabs":
      return { provider, ...OFF_STATE, relayReady: false, signedIn: false, signingIn: false };
  }
};

// ---------------------------------------------------------------- the module

export function createDonations(deps: DonationsDeps): Donations {
  const log = deps.logger.child("donations");
  const schedule = deps.schedule ?? systemSchedule;
  const newId = deps.newId ?? randomUUID;
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);
  const startedSteady = steady();
  /** When this run began, by the PC's clock as it is now: setting that clock moves it too. */
  const runStart = (): number => now() - (steady() - startedSteady);

  const adapters = new Map<DonationProviderId, DonationAdapter>(deps.adapters.map((a) => [a.provider, a]));
  /** Adapters whose start has finished, so "off" means off and not "not read yet". */
  const ready = new Set<DonationProviderId>();
  let phase: "idle" | "running" | "stopped" = "idle";
  const cleanups: (() => void)[] = [];
  const listeners = new Set<(state: DonationsState) => void>();
  /** Donations being written, and those that could not be, by service and key. */
  const writing = new Map<string, Promise<void>>();
  const unsaved = new Map<string, { provider: DonationProviderId; key: string; donation: KeptDonation }>();
  /** Published to play an alert: whether one has played yet. */
  const following = new Map<string, { provider: DonationProviderId; started: boolean; played: boolean }>();
  /** Those that came late, by the donation's id. On disk they are "waiting", so one left when ShowSteward closes is dealt with at the next start. */
  const late = new Set<string>();
  /** Those of them nothing has heard of yet, because they could not be written down. */
  const uncounted = new Set<string>();
  /** Waiting again after all their time in the queue, by id, and the start of the stream that was in: they wait for another. */
  const satOut = new Map<string, number>();
  /** Those the queue itself keeps for the next stream. */
  let keptInQueue: readonly string[] = [];
  /** How often each service's list has changed in this run (DonationService.changes). */
  const changes = new Map<DonationProviderId, number>();

  /** Its picture is the one there is as it is published: `fetchesPicture` comes first. */
  const eventOf = (d: KeptDonation): StreamEvent => ({
    id: d.id,
    type: DONATION_EVENTS[d.kind],
    timestamp: d.at,
    source: d.provider,
    payload: payloadOf(d, d.picture === undefined ? "" : (deps.pictures?.pathOf(d.picture) ?? "")),
  });
  /** Never throws, and never takes long (gift-pictures.ts). */
  const fetchesPicture = async (d: Pick<KeptDonation, "picture">): Promise<void> => {
    if (d.picture !== undefined) await deps.pictures?.fetch(d.picture);
  };

  const choices = () => deps.settings.get(donationsArea);
  const book = (): DonationLog => deps.settings.get(donationLogArea);

  // ---------------------------------------------------------------- the list

  const oldestKept = (): number => now() - DONATION_LIMITS.keptDays * 24 * 60 * 60_000;
  /** 30 days and 500 lines for each service. One that waits for a stream is never dropped, nor one let into the queue in it: it may have to wait again. */
  function trim(donations: readonly KeptDonation[]): KeptDonation[] {
    const oldest = oldestKept();
    const toPlay = (d: KeptDonation): boolean => d.outcome === "waiting" || (d.outcome === "queued" && d.forStream === true);
    let room = DONATION_LIMITS.keptEvents - donations.filter(toPlay).length;
    return donations.filter((d) => toPlay(d) || (d.at >= oldest && room-- > 0));
  }

  /** What supporters did that is no payment goes after the same 30 days: the page promises it of the whole list. */
  const trimNotes = (notes: ServiceLog["notes"]): ServiceLog["notes"] => notes.filter((n) => n.at >= oldestKept());

  function changeService(provider: DonationProviderId, change: (log: ServiceLog) => ServiceLog): Promise<void> {
    changes.set(provider, (changes.get(provider) ?? 0) + 1);
    return deps.settings.update(donationLogArea, (all) => {
      const next = change(all.services[provider]);
      return { ...all, services: { ...all.services, [provider]: { ...next, donations: trim(next.donations), notes: trimNotes(next.notes) } } };
    });
  }
  /** For what may be written again later without harm. */
  const quietly = (work: Promise<void>): void =>
    void work.catch((err: unknown) => log.warn("the list of donations could not be saved", { reason: String(err) }));

  const thisMonth = (log: ServiceLog): ServiceLog["month"] => (log.month.id === monthOf(now()) ? log.month : { id: monthOf(now()), count: 0, missed: 0 });

  function change(
    provider: DonationProviderId,
    id: string,
    what: Partial<Pick<KeptDonation, "outcome" | "reason" | "counted" | "forStream" | "onStream">>,
  ): Promise<void> {
    return changeService(provider, (l) => ({ ...l, donations: l.donations.map((d) => (d.id === id ? { ...d, ...what } : d)) }));
  }

  /** Writes it down, once however often it is asked. */
  function write(provider: DonationProviderId, key: string, donation: KeptDonation): Promise<void> {
    return changeService(provider, (l) => {
      if (l.seen.includes(key)) return l;
      const at = l.donations.findIndex((d) => d.at <= donation.at);
      const month = thisMonth(l);
      // The payment that made it so has been counted.
      const isSaidOfAPayment = donation.kind === "wishlist-funded" && wishlistPaysStreamer(provider);
      const counts = !donation.test && !isSaidOfAPayment && monthOf(donation.at) === month.id;
      return {
        ...l,
        donations: at === -1 ? [...l.donations, donation] : [...l.donations.slice(0, at), donation, ...l.donations.slice(at)],
        seen: [...l.seen, key].slice(-DONATION_LIMITS.seen),
        month: counts ? { ...month, count: month.count + 1 } : month,
      };
    });
  }

  /** Oldest first. The list is kept newest first, and two made at the same moment keep the order they came in. */
  const kept = (outcome: KeptDonation["outcome"]): KeptDonation[] =>
    DONATION_PROVIDERS.flatMap((p) =>
      book()
        .services[p].donations.filter((d) => d.outcome === outcome)
        .reverse(),
    ).sort((a, b) => a.at - b.at);
  /** For a stream. */
  const waiting = (): KeptDonation[] => kept("waiting").filter((d) => !late.has(d.id));
  const lateOnes = (): KeptDonation[] => kept("waiting").filter((d) => late.has(d.id));
  /** A line as a window sees it. */
  const shown = (d: KeptDonation): KeptDonation => {
    if (late.has(d.id) && d.outcome === "waiting") return { ...d, outcome: "queued" };
    return d.outcome === "queued" && keptInQueue.includes(d.id) ? { ...d, outcome: "waiting" } : d;
  };

  // ---------------------------------------------------------------- deciding

  /** Why its alert stays quiet; null when it may play. */
  function heldBack(d: Pick<KeptDonation, "provider" | "kind" | "amount">): string | null {
    const { services } = choices();
    const currency = deps.currency();
    const { playAlerts, smallest } = services[d.provider];
    if (!playAlerts) return `Alert switched off for ${DONATION_PROVIDER_WORDS[d.provider]}`;
    // A wishlist gift isn't money, so it is never too small (decision 110), but where its money reaches the streamer (111).
    if (d.amount === null || (isWishlistKind(d.kind) && !wishlistPaysStreamer(d.provider))) return null;
    // No money is converted, so one in another currency always plays.
    if (d.amount.currency === currency && d.amount.value < smallest) return `Under your ${formatMoney(smallest, currency)} minimum`;
    return null;
  }

  /** Everything that listens to donations hears of it. With `quiet` its alert does not play. */
  function publish(d: KeptDonation, quiet?: Quiet): void {
    const event = eventOf(d);
    const send = (): void => {
      const result = deps.bus.publish(event, { ...(d.test ? { test: true } : {}), ...(quiet ? { quiet } : {}) });
      if (!result.ok) log.warn("a donation could not be published", { provider: d.provider, kind: d.kind, reason: result.error });
    };
    if (quiet) return send();
    follow(d, event, send);
  }

  /** A late donation is heard of everywhere at once; its alert waits its turn. */
  function count(d: KeptDonation): void {
    if (uncounted.delete(d.id)) publish(d, "later");
  }

  /** The turn of a donation that has been counted. */
  function playAlert(d: KeptDonation): void {
    const event = eventOf(d);
    const options = { ...(d.test ? { test: true } : {}) };
    if (d.outcome === "listed") deps.alerts.play(event, { ...options, quiet: "alerts" });
    else follow(d, event, () => deps.alerts.play(event, options));
  }

  function follow(d: KeptDonation, event: StreamEvent, play: () => void): void {
    following.set(d.id, { provider: d.provider, started: false, played: false });
    if (following.size > DONATION_LIMITS.keptEvents) following.delete(following.keys().next().value as string);
    // Its alert may be switched off, or have conditions of its own: then the list says so.
    const reason = deps.alerts.during(event, play);
    if (reason !== null) onEnded({ eventId: d.id, reason });
  }

  async function receive(provider: DonationProviderId, incoming: IncomingDonation): Promise<void> {
    if (phase !== "running") throw new Error("ShowSteward is closing");
    const key = shortKey(incoming.key);
    const mine = `${provider}:${key}`;
    const busy = writing.get(mine);
    if (busy) return busy;
    const again = unsaved.get(mine);
    if (again) {
      // It has been dealt with; only the writing down is left, and what had to wait for that.
      await write(provider, key, again.donation);
      unsaved.delete(mine);
      count(again.donation);
      return;
    }
    const before = book().services[provider];
    if (before.seen.includes(key)) return;
    noteConnected(provider);
    const at = Math.min(Math.max(0, Math.trunc(incoming.at)), now());
    const value = incoming.amount;
    const needsAmount = incoming.kind !== "wishlist-gift" && incoming.kind !== "wishlist-funded";
    if (value === null ? needsAmount : !Number.isFinite(value) || value < 0 || value > DONATION_LIMITS.maxAmount) {
      log.warn("a donation with an amount that can't be right was left out", { provider });
      return;
    }
    const currency = incoming.currency && /^[A-Z]{3}$/.test(incoming.currency) ? incoming.currency : deps.currency();
    const hidden = incoming.donorName === null;
    // "Hide supporters' names" (decision record 65): the name is never kept, so nothing can show it.
    const unnamed = choices().services[provider].hideNames;
    const shownAs = incoming.nameHidden === undefined ? null : clean(incoming.nameHidden, 100) || "Someone";
    const counted = incoming.kind === "shop-order" || incoming.kind === "chat-gift";
    const isWish = isWishlistKind(incoming.kind);
    const surprise = isWish && incoming.surprise === true;
    const isFunded = incoming.kind === "wishlist-funded";
    const donation: KeptDonation = {
      id: newId(),
      provider,
      kind: incoming.kind,
      at,
      // A gift that is fully funded is from nobody in particular: never "Someone".
      donorName: isFunded ? "" : (shownAs ?? ((unnamed ? "" : clean(incoming.donorName ?? "", 100)) || "Someone")),
      amount: value === null || isFunded || (surprise && !needsAmount) ? null : { value, currency },
      // A supporter whose name is hidden keeps their message: they did not ask for it to be private.
      message: isFunded || (hidden && shownAs === null) ? "" : clean(incoming.message, 1000),
      outcome: "queued",
      reason: null,
      test: incoming.test,
      ...(incoming.messageHidden && incoming.message !== "" ? { messageHidden: true } : {}),
      ...(incoming.coffees && Number.isSafeInteger(incoming.coffees) && incoming.coffees > 0 ? { coffees: Math.min(incoming.coffees, 1_000_000) } : {}),
      ...(incoming.kind === "membership" ? { tier: clean(incoming.tier ?? "", 100), first: incoming.first ?? true } : {}),
      ...(counted ? { items: Math.min(Math.max(1, Math.trunc(incoming.items ?? 1) || 1), 100_000) } : {}),
      ...(incoming.kind === "chat-gift" ? { item: clean(incoming.item ?? "", 200) } : {}),
      ...(isWish
        ? { surprise, ...(surprise ? {} : { item: clean(incoming.item ?? "", 200), ...(incoming.picture ? { picture: incoming.picture } : {}) }) }
        : {}),
      ...(incoming.charity ? { charity: clean(incoming.charity, 300) } : {}),
      ...(!isFunded && (hidden || shownAs !== null) ? { anonymous: true } : {}),
    };
    const closed = at < runStart();
    const why = heldBack(donation);
    let quiet: Quiet | undefined;
    let decided: KeptDonation;
    if (incoming.listOnly !== undefined) {
      // Heard of only now, and not from the service's own message: everything lists it, nothing plays or runs.
      decided = { ...donation, outcome: "listed", reason: clean(incoming.listOnly, 200) };
      quiet = "everything";
    } else if (donation.kind === "membership" && donation.first === false && provider === "patreon") {
      // Its rules run (a membership trigger's "Paid again"), now or never: a renewal is not kept for the next stream.
      decided = { ...donation, outcome: "listed", reason: RENEWAL };
      quiet = closed ? "everything" : "alerts";
    } else if (why !== null) {
      decided = { ...donation, outcome: "listed", reason: why };
      quiet = closed ? "everything" : "alerts";
    } else if (!closed) {
      decided = donation;
      if (now() - at > LATE_MS) {
        decided = { ...donation, outcome: "waiting", counted: true };
        late.add(donation.id);
        uncounted.add(donation.id);
      }
    }
    // A service's test is for now: played at the next stream, it would only surprise.
    else if (donation.test || deps.settings.get(schedulerArea).closedDonations === "list") {
      decided = { ...donation, outcome: "listed", reason: CLOSED };
      quiet = "everything";
    } else decided = { ...donation, outcome: "waiting" };

    const work = (async () => {
      let failed: Error | null = null;
      // Before it is written down: one that closes here meanwhile is handed over again.
      if (decided.outcome !== "listed") await fetchesPicture(decided);
      if (phase !== "running") throw new Error("ShowSteward is closing");
      try {
        await write(provider, key, decided);
      } catch (err) {
        // A full disk costs nobody their alert. The service is not told it is kept, so it comes again.
        failed = err instanceof Error ? err : new Error(String(err));
        unsaved.set(mine, { provider, key, donation: decided });
      }
      log.info("a donation arrived", { provider, kind: decided.kind, outcome: decided.outcome, closed, late: late.has(decided.id), test: decided.test });
      if (decided.outcome !== "waiting") publish(decided, quiet);
      else {
        if (!failed) count(decided);
        pump();
      }
      changed();
      if (failed) throw failed;
    })();
    writing.set(mine, work);
    try {
      await work;
    } finally {
      writing.delete(mine);
    }
  }

  /** What a supporter did that is no payment (decision 111): listed once, with no alert, and heard of by Activity and the rules. */
  async function note(provider: DonationProviderId, incoming: IncomingNote): Promise<void> {
    if (phase !== "running") throw new Error("ShowSteward is closing");
    const key = shortKey(incoming.key);
    if (book().services[provider].seen.includes(key)) return;
    noteConnected(provider);
    const at = Math.min(Math.max(0, Math.trunc(incoming.at)), now());
    const who = (choices().services[provider].hideNames ? "" : clean(incoming.donorName ?? "", 100)) || PRIVATE_DONOR;
    const line = { id: newId(), at, icon: incoming.icon, text: clean(`${incoming.test ? "A test: " : ""}${incoming.says(who)}`, 300) };
    await changeService(provider, (l) => ({
      ...l,
      notes: [line, ...l.notes].sort((a, b) => b.at - a.at).slice(0, MOST_NOTES),
      seen: [...l.seen, key].slice(-DONATION_LIMITS.seen),
    }));
    if (incoming.inActivity && !incoming.test) deps.noteInActivity?.({ ...line, who });
    const event = incoming.test ? undefined : incoming.event?.(who);
    if (event) {
      // As a donation made while ShowSteward was closed: listed, and no rule runs of it now.
      const quiet = at < runStart() ? { quiet: "everything" as const } : {};
      const result = deps.bus.publish({ id: line.id, type: event.type, timestamp: at, source: provider, payload: event.payload }, quiet);
      if (!result.ok) log.warn("what a supporter did could not be published", { provider, type: event.type, reason: result.error });
    }
    changed();
  }

  // ---------------------------------------------------------------- waiting for the next stream, or behind others

  let pumpTimer: (() => void) | null = null;
  let pumping = false;

  function pumpIn(ms: number): void {
    pumpTimer?.();
    pumpTimer = schedule(() => {
      pumpTimer = null;
      pump();
    }, ms);
  }

  /**
   * The next to play: one that came late, or one whose stream has come. That is all that wait once the
   * stream that is running now has been heard to start, and before that the ones made during it.
   */
  function due(): KeptDonation | undefined {
    const [first] = lateOnes();
    if (first) return first;
    const stream = deps.stream.state();
    if (stream.state !== "live") return undefined;
    const { playingFor } = book();
    const isThis = (startedAt: number): boolean => Math.abs(startedAt - stream.startedAt) < SAME_START_MS;
    const all = playingFor !== null && isThis(playingFor);
    return waiting().find((d) => (all || d.at >= stream.startedAt) && !isThis(satOut.get(d.id) ?? -Infinity));
  }

  /** Lets in the next waiting donation, when there is room: the Alerts lane spaces them. */
  function pump(): void {
    if (phase !== "running" || pumping || pumpTimer) return;
    const next = due();
    // `onChange` asks again when there is room, and when the alerts go on.
    if (!next || deps.alerts.stopped() || deps.alerts.waiting() >= MOST_AHEAD) return;
    pumping = true;
    const why = heldBack(next);
    const forStream = !late.has(next.id);
    const decided: KeptDonation = { ...next, outcome: why === null ? "queued" : "listed", reason: why };
    const noted = change(next.provider, next.id, { outcome: decided.outcome, reason: decided.reason, forStream: forStream && why === null });
    Promise.all([noted, why === null ? fetchesPicture(next) : undefined]).then(
      () => {
        pumping = false;
        late.delete(next.id);
        satOut.delete(next.id);
        if (forStream && why === null && (phase !== "running" || deps.stream.state().state !== "live")) {
          // It ended while this was written down. Nothing has heard of the donation yet, unless it had before.
          quietly(change(next.provider, next.id, { outcome: "waiting", reason: null, forStream: false }));
          if (phase === "running") pumpIn(BETWEEN_MS);
          return;
        }
        if (decided.counted) {
          count(decided);
          playAlert(decided);
        } else publish(decided, why === null ? undefined : "alerts");
        changed();
        if (phase === "running") pumpIn(BETWEEN_MS);
      },
      () => {
        pumping = false;
        log.warn("the waiting donations are not played until the list can be saved");
        quietly(change(next.provider, next.id, { outcome: "waiting", reason: null, forStream: false }));
        if (phase === "running") pumpIn(NOT_SAVED_AGAIN_MS);
      },
    );
  }

  /** Noted also when nothing waits yet: a service may hand over last night's donations a moment after the stream is found. */
  function onStreamStarted(startedAt: number): void {
    if (book().playingFor !== startedAt) quietly(deps.settings.update(donationLogArea, (all) => ({ ...all, playingFor: startedAt })));
    // After everything else that starts afresh with a new stream has done so.
    if (!pumping) pumpIn(BETWEEN_MS);
  }

  /** Those waiting for a stream are only listed after all, with this reason. */
  function listWaiting(reason: string): void {
    const left = waiting();
    if (left.length === 0) return;
    const ids = new Set(left.map((d) => d.id));
    const listed = (d: KeptDonation): KeptDonation => (ids.has(d.id) ? { ...d, outcome: "listed", reason } : d);
    const saved = DONATION_PROVIDERS.filter((p) => left.some((d) => d.provider === p)).map((p) =>
      changeService(p, (l) => ({ ...l, donations: l.donations.map(listed) })),
    );
    Promise.all(saved).then(
      () => {
        for (const d of left) if (!d.counted) publish(listed(d), "everything");
        changed();
      },
      (err: unknown) => log.warn("the list of donations could not be saved", { reason: String(err) }),
    );
  }

  /**
   * What the last run left: alerts that were in the queue when it closed, and those that came late and had not had their
   * turn. One that was on stream then counts as played, and one kept for a stream waits for the next.
   */
  function tidyUp(): void {
    const list = deps.settings.get(schedulerArea).closedDonations === "list";
    const left = (d: KeptDonation): KeptDonation => {
      if (d.outcome !== "queued") return d;
      if (d.onStream) return { ...d, outcome: "played", reason: null };
      return d.forStream && !list ? { ...d, ...WAITS_AGAIN } : { ...d, outcome: "listed", reason: CLOSED_FIRST };
    };
    for (const provider of new Set(kept("queued").map((d) => d.provider)))
      quietly(changeService(provider, (l) => ({ ...l, donations: l.donations.map(left) })));
    if (list) listWaiting(CLOSED_FIRST);
  }

  // ---------------------------------------------------------------- how its alert went

  const lineOf = (provider: DonationProviderId, id: string): KeptDonation | undefined => book().services[provider].donations.find((d) => d.id === id);

  /** Written down at once: if ShowSteward closes now it has been on stream, and doesn't play again. */
  function onStarted(eventId: string): void {
    const followed = following.get(eventId);
    if (!followed || followed.started) return;
    followed.started = true;
    if (lineOf(followed.provider, eventId)?.outcome !== "queued") return;
    quietly(change(followed.provider, eventId, { onStream: true }));
  }

  function onEnded({ eventId, reason, ifUnknown = false, noTurn = false }: AlertEnded): void {
    const followed = following.get(eventId);
    if (!followed || followed.played) return;
    if (reason === null) followed.played = true;
    const at = lineOf(followed.provider, eventId);
    if (!at || (ifUnknown && at.outcome !== "queued")) return;
    if (noTurn) {
      // Another alert of the same donation is, or was, on stream.
      if (followed.started) return;
      if (at.outcome === "queued" && at.forStream && deps.settings.get(schedulerArea).closedDonations !== "list") {
        // The rule that is over now has nothing more to say of it.
        following.delete(eventId);
        const stream = deps.stream.state();
        if (stream.state === "live") satOut.set(eventId, stream.startedAt);
        quietly(change(followed.provider, eventId, WAITS_AGAIN));
        return changed();
      }
    }
    const now = reason === null ? { outcome: "played" as const, reason: null } : { outcome: "listed" as const, reason: clean(reason, 200) };
    if (at.outcome === now.outcome && at.reason === now.reason) return;
    quietly(change(followed.provider, eventId, now));
    changed();
  }

  /** The queue moved: there may be room, and what it keeps for the next stream reads differently in the list. */
  function onQueue(): void {
    const kept = deps.alerts.keptForStream();
    const moved = [...kept.filter((id) => !keptInQueue.includes(id)), ...keptInQueue.filter((id) => !kept.includes(id))];
    keptInQueue = kept;
    const providers = new Set(moved.flatMap((id) => following.get(id)?.provider ?? []));
    for (const provider of providers) changes.set(provider, (changes.get(provider) ?? 0) + 1);
    if (providers.size > 0) changed();
    pump();
  }

  // ---------------------------------------------------------------- state

  /** Keeps when each service was connected in step with what its adapter says. */
  function noteConnected(provider: DonationProviderId): void {
    const adapter = adapters.get(provider);
    const status = adapter?.state().status ?? "off";
    const { connectedAt, connectedTo } = book().services[provider];
    if (status === "on") {
      const to = (adapter?.connectedTo?.() ?? "").slice(0, 200);
      // One in the future was written while this PC's clock was wrong.
      const afresh = connectedAt === null || connectedAt > now() || (connectedTo !== "" && connectedTo !== to);
      if (afresh || connectedTo !== to) quietly(changeService(provider, (l) => ({ ...l, connectedAt: afresh ? now() : l.connectedAt, connectedTo: to })));
    } else if (status === "off" && connectedAt !== null && ready.has(provider))
      quietly(changeService(provider, (l) => ({ ...l, connectedAt: null, connectedTo: "" })));
  }

  function service(provider: DonationProviderId): DonationService {
    const kept = book().services[provider];
    const chosen = choices().services[provider];
    const { playAlerts, hideNames, smallest } = chosen;
    const month = thisMonth(kept);
    const [last] = kept.donations;
    return {
      ...(adapters.get(provider)?.state() ?? offService(provider, chosen)),
      ...(provider === "bmac" ? { notes: kept.notes } : {}),
      connectedAt: kept.connectedAt,
      playAlerts,
      hideNames,
      smallest,
      // The state goes to every window, and a hidden note only to the list of recent events.
      last: last ? shown(last.messageHidden ? { ...last, message: "" } : last) : null,
      changes: changes.get(provider) ?? 0,
      thisMonth: month.count,
      ...(month.missed > 0 ? { missedThisMonth: month.missed } : {}),
    };
  }

  const state = (): DonationsState => ({
    services: DONATION_PROVIDERS.map(service),
    currency: deps.currency(),
    waiting: waiting().length,
    comingSoon: [...(deps.comingSoon ?? [])],
  });

  let told = "";
  let tellTimer: (() => void) | null = null;
  function tell(): void {
    const next = state();
    const key = JSON.stringify(next);
    if (key === told) return;
    told = key;
    for (const listener of [...listeners]) listener(next);
  }
  /** Says so at once, then at most every TELL_EVERY_MS while more changes. */
  function changed(): void {
    if (phase !== "running" || tellTimer) return;
    tell();
    tellTimer = schedule(() => {
      tellTimer = null;
      if (phase === "running") tell();
    }, TELL_EVERY_MS);
  }

  const sinkFor = (provider: DonationProviderId): DonationSink => ({
    receive: (donation) => receive(provider, donation),
    note: (incoming) => note(provider, incoming),
    changed() {
      if (phase !== "running") return;
      noteConnected(provider);
      changed();
    },
    missed(count) {
      if (phase !== "running" || !Number.isSafeInteger(count) || count <= 0) return;
      quietly(
        changeService(provider, (l) => {
          const month = thisMonth(l);
          return { ...l, month: { ...month, missed: month.missed + count } };
        }),
      );
      changed();
    },
  });

  // ---------------------------------------------------------------- what windows ask for

  const find = (id: string): KeptDonation | undefined => DONATION_PROVIDERS.flatMap((p) => book().services[p].donations).find((d) => d.id === id);

  /** What is a test's own in its event. */
  function testOf(kind: DonationKind, amount: Money, surprise: boolean): Record<string, unknown> {
    if (kind === "wishlist-funded") return { surprise, ...(surprise ? { item: "" } : {}) };
    return kind === "wishlist-gift" && surprise ? { wording: "surprise", item: "", amount: null } : { amount };
  }

  /** "Send a test": the catalogue's made-up donation, from this service and with this amount. */
  function test(provider: DonationProviderId, kind: DonationKind, value: number, surprise: boolean): DonationOutcome {
    const type = DONATION_EVENTS[kind];
    const example = eventCatalogue.example(type);
    if (!example.ok) return { ok: false, message: "There is no made-up donation of that kind." };
    const amount = { value: Math.round(value * 100) / 100, currency: deps.currency() };
    const payload = { ...(example.value as Record<string, unknown>), provider, ...testOf(kind, amount, surprise) };
    const event = { id: newId(), type, timestamp: now(), source: provider, payload };
    const problem = deps.alerts.notOnStream() ?? deps.alerts.missing(event);
    if (problem) return { ok: false, message: `No test was played. ${problem}` };
    let sent = false;
    const reason = deps.alerts.during(event, () => void (sent = deps.bus.publish(event, { test: true }).ok));
    if (!sent) return { ok: false, message: "The test could not be played. Try again." };
    return reason === null ? { ok: true } : { ok: false, message: `No test was played. ${reason}`.slice(0, 400) };
  }

  const handlers: DonationMethods = {
    "donations.get": state,
    "donations.recent": ({ provider, limit }) => ({ events: book().services[provider].donations.slice(0, limit).map(shown) }),
    async "donations.set"({ provider, playAlerts, smallest, hideNames, noteSeen }) {
      await deps.settings.update(donationsArea, (s) => {
        const was = s.services[provider];
        const now: DonationChoices = {
          playAlerts: playAlerts ?? was.playAlerts,
          smallest: smallest ?? was.smallest,
          hideNames: hideNames ?? was.hideNames,
          noteSeen: noteSeen ?? was.noteSeen,
        };
        return { ...s, services: { ...s.services, [provider]: now } };
      });
      return null;
    },
    async "donations.setCurrency"({ currency }) {
      await deps.settings.update(donationsArea, (s) => ({ ...s, currency }));
      return null;
    },
    "donations.test": ({ provider, kind, amount, surprise }) => test(provider, kind, amount, surprise),
    async "donations.replay"({ id }) {
      const donation = find(id);
      if (!donation) return { ok: false, message: "That donation is no longer in the list, so its alert can't be played again." };
      await fetchesPicture(donation);
      const event = eventOf(donation);
      const problem = deps.alerts.notOnStream() ?? deps.alerts.missing(event);
      return problem ? { ok: false, message: problem } : deps.alerts.again(event);
    },
    "donations.retry"({ provider }) {
      adapters.get(provider)?.retry();
      return null;
    },
    async "donations.disconnect"({ provider }) {
      const outcome = (await adapters.get(provider)?.disconnect()) ?? { ok: true };
      noteConnected(provider);
      changed();
      return outcome;
    },
  };

  return {
    async start() {
      if (phase !== "idle") return;
      phase = "running";
      let closedDonations = deps.settings.get(schedulerArea).closedDonations;
      cleanups.push(
        deps.bus.subscribe(
          (_event, meta) => {
            const stream = deps.stream.state();
            if (!meta.test && stream.state === "live") onStreamStarted(stream.startedAt);
          },
          { types: ["stream.started"] },
        ),
        deps.stream.subscribe(pump),
        deps.alerts.onChange(onQueue),
        deps.alerts.onEnded(onEnded),
        deps.alerts.onStarted(onStarted),
        deps.settings.subscribe(donationsArea, changed),
        deps.settings.subscribe(schedulerArea, (next) => {
          if (next.closedDonations === closedDonations) return;
          closedDonations = next.closedDonations;
          if (closedDonations === "list") listWaiting(CLOSED);
        }),
      );
      // Day by day the list gets shorter, also when nothing arrives.
      const old = DONATION_PROVIDERS.filter((p) => {
        const { donations, notes } = book().services[p];
        return trim(donations).length < donations.length || trimNotes(notes).length < notes.length;
      });
      for (const provider of old) quietly(changeService(provider, (l) => l));
      tidyUp();
      for (const adapter of adapters.values()) {
        try {
          await adapter.start(sinkFor(adapter.provider));
        } catch (err) {
          log.error("a donation service did not start", { provider: adapter.provider, error: err });
        }
        ready.add(adapter.provider);
        noteConnected(adapter.provider);
      }
      pump();
      changed();
    },

    async stop() {
      if (phase !== "running") return;
      phase = "stopped";
      // The queue goes on meanwhile: an alert that has its turn before the rest closes is still written down.
      const stopStarted = deps.alerts.onStarted(onStarted);
      for (const cleanup of cleanups.splice(0)) cleanup();
      pumpTimer?.();
      tellTimer?.();
      deps.pictures?.stop();
      await Promise.allSettled([...writing.values()]);
      for (const adapter of adapters.values())
        await adapter.stop().catch((err: unknown) => log.warn("a donation service did not stop cleanly", { provider: adapter.provider, error: err }));
      stopStarted();
    },

    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    handlers,
  };
}
