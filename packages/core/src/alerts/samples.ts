/**
 * Sample events for testing and previewing an alert (S-10 "Sample viewer", S-11 "Test"): the event
 * catalogue's example for the alert's first event, with the window's sample values put in, checked
 * against the catalogue so a test is always an event that could really arrive.
 */
import {
  DONATION_EVENTS,
  eventCatalogue,
  isDonorAlert,
  WISHLIST_ALERT_KEY,
  withoutEnds,
  type AlertSample,
  type AnyAlertKey,
  type StreamEvent,
} from "@showsteward/protocol";
import { AlertsError, typeInfo } from "./compile.js";

/** The `source` of every sample event, so logs and the activity view can tell it from a real one. */
export const ALERT_SAMPLE_SOURCE = "test";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** A Twitch-like login from a display name: "Mossy Owl" -> "mossy_owl". */
function loginOf(name: string): string {
  const login = withoutEnds(name.toLowerCase().replace(/[^a-z0-9_]+/g, "_"), "_").slice(0, 25);
  return login || "sample_viewer";
}

/** The sample values put into an example payload. Values an alert type has no use for are left out. */
function applySample(type: AnyAlertKey, payload: Obj, sample: AlertSample): void {
  const user = sample.user?.trim();
  if (user) {
    if (isDonorAlert(type)) payload.donorName = user.slice(0, 100);
    else if (isObj(payload.user)) payload.user = { ...payload.user, displayName: user.slice(0, 64), login: loginOf(user) };
  }
  const amount = sample.amount;
  if (amount !== undefined) {
    if (type === "cheer" || type === "power-up") payload.bits = Math.max(1, Math.round(amount));
    if (type === "gift") payload.count = Math.max(1, Math.round(amount));
    if (isDonorAlert(type) && isObj(payload.amount)) payload.amount = { ...payload.amount, value: Math.round(amount * 100) / 100 };
  }
  if (sample.currency && isDonorAlert(type) && isObj(payload.amount)) payload.amount = { ...payload.amount, currency: sample.currency };
  if (sample.message !== undefined) {
    if (type === "reward" || type === "twitch-reward") payload.input = sample.message.slice(0, 500);
    else if (type === "cheer" || type === "power-up" || type === "resub" || (isDonorAlert(type) && "message" in payload))
      payload.message = sample.message.slice(0, 1000);
  }
  // A cheer's raw text is its message with the cheermote in front, as Twitch would send it.
  if (type === "cheer" && typeof payload.message === "string" && typeof payload.bits === "number") {
    payload.rawMessage = `Cheer${payload.bits} ${payload.message}`.trim().slice(0, 500);
  }
  if (sample.level !== undefined && type === "hype-train") payload.level = sample.level;
  if (sample.months !== undefined && type === "resub") payload.months = sample.months;
  if (sample.tier !== undefined && (type === "subscription" || type === "resub" || type === "gift")) payload.tier = sample.tier;
  if (sample.viewers !== undefined && type === "raid") payload.viewers = sample.viewers;
  if (sample.reward && (type === "reward" || type === "twitch-reward") && isObj(payload.reward))
    payload.reward = { ...payload.reward, title: sample.reward.slice(0, 45) };
  // Decision record 38's alerts (S-10-streak "Sample viewer").
  if (sample.message !== undefined && (type === "watch-streak" || type === "bits-badge")) payload.message = sample.message.slice(0, 500);
  if (sample.streak !== undefined && type === "watch-streak") payload.streak = sample.streak;
  if (sample.badge !== undefined && type === "bits-badge") payload.badge = sample.badge;
  if (sample.months !== undefined && type === "mod-anniversary") payload.months = sample.months;
  if (type === "sub-upgrade") {
    if (sample.kind) payload.kind = sample.kind;
    if (sample.tier !== undefined) payload.tier = sample.tier;
    if (payload.kind === "prime") payload.gifter = null;
  }
  // Decision record 51's alerts.
  if (sample.tierName !== undefined && type === "membership") payload.tier = sample.tierName.slice(0, 100);
  if (sample.items !== undefined && type === "shop-order") payload.items = sample.items;
  // Decision record 65: how many gifts were bought for chat.
  if (sample.items !== undefined && type === "chat-gift") payload.count = sample.items;
  // Decision record 60's big wins (S-10-wins "Sample heist"): no Coins move, it is only an event.
  if (type === "slots-jackpot" || type === "big-heist") {
    const whole = (n: number, min: number): number => Math.max(min, Math.round(n));
    if (sample.won !== undefined) payload.won = whole(sample.won, 0);
    if (sample.points?.trim()) payload.currency = sample.points.trim().slice(0, 30);
    if (type === "slots-jackpot" && sample.bet !== undefined) payload.bet = whole(sample.bet, 0);
    if (type === "big-heist") {
      if (sample.crew !== undefined) payload.crew = whole(sample.crew, 1);
      if (sample.winners !== undefined) payload.winners = sample.winners.slice(0, 500);
    }
  }
  const gifter = sample.gifter?.trim();
  if (gifter && (type === "pay-it-forward" || (type === "sub-upgrade" && payload.kind === "gift"))) {
    payload.gifter = { id: "5678", login: loginOf(gifter), displayName: gifter.slice(0, 64) };
  }
}

/** The event each of the Wishlist gift's wordings is for (decision 110). Its picture is none of anybody's: nothing is fetched for a sample. */
function wishlistSampleOf(sample: AlertSample): string {
  if (sample.wording === "funded") return DONATION_EVENTS["wishlist-funded"];
  return DONATION_EVENTS[sample.wording === "chip-in" ? "wishlist-chip-in" : "wishlist-gift"];
}
function applyWishlistSample(payload: Obj, sample: AlertSample): void {
  const user = sample.user?.trim();
  if (user && "donorName" in payload) payload.donorName = user.slice(0, 100);
  if (sample.item?.trim()) payload.item = sample.item.trim().slice(0, 200);
  if (sample.wording === "chip-in" && isObj(payload.amount)) {
    const { amount, currency } = sample;
    payload.amount = { ...payload.amount, ...(amount === undefined ? {} : { value: Math.round(amount * 100) / 100 }), ...(currency ? { currency } : {}) };
  }
  if (sample.wording === "surprise") Object.assign(payload, { wording: "surprise", item: "", amount: null });
  if (sample.wording === "funded" && sample.surprise) Object.assign(payload, { surprise: true, item: "" });
}

/**
 * The sample event for an alert type, from its first event (Gift subs: a gift of `amount` subs). Throws
 * AlertsError("invalid") when the type has no sample or the values do not make an event that could
 * arrive. Hype Train: a train starting at the sample's level.
 * Wishlist gift: the event of the sample's wording, a gift without one.
 */
export function alertSampleEvent(type: AnyAlertKey, sample: AlertSample, ids: { id: string; now: number }): StreamEvent {
  const info = typeInfo(type);
  const merged: AlertSample = { ...info.sample, ...sample };
  const isWish = type === WISHLIST_ALERT_KEY;
  const eventType = isWish ? wishlistSampleOf(merged) : (info.events[0] ?? "");
  const example = eventCatalogue.example(eventType);
  if (!example.ok || !isObj(example.value)) {
    throw new AlertsError("invalid", `${info.label} alerts cannot be tested yet: ${info.problem ?? "there is no sample event for them."}`);
  }
  const payload: Obj = example.value;
  if (isWish) applyWishlistSample(payload, merged);
  else applySample(type, payload, merged);
  const checked = eventCatalogue.check(eventType, payload);
  if (!checked.ok) throw new AlertsError("invalid", "Those sample values do not make an event that could arrive. Check the numbers and try again.");
  return { id: ids.id, type: eventType, timestamp: ids.now, source: ALERT_SAMPLE_SOURCE, payload: checked.value };
}
