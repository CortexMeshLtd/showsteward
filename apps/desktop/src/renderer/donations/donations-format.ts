/**
 * Words and choices for the donation screens (decision record 51): S-06 Integrations, S-07 the charity
 * services, S-07-streamelements, S-08 Ko-fi, S-08-throne, S-08-bmac, and S-08-patreon and S-08-fourthwall (decision record 65). Pure, so it is tested on its own.
 */
import {
  BMAC_WHILE_RELAY_AWAY,
  DONATION_LIMITS,
  DONATION_PROVIDER_WORDS,
  DONATION_PROVIDERS,
  donationConnected,
  HIDDEN_PATRON,
  isSupporterProvider,
  RELAY_URL,
  SUPPORTER_ROLE_NAMES,
  THRONE_WHILE_RELAY_AWAY,
  ALERT_WORDINGS,
  isWishlistKind,
  WISHLIST_WORDINGS,
  wishlistItem,
  wishlistLine,
  wordingLines,
  type AlertWordings,
  type DonationCampaign,
  type DonationKind,
  type DonationNeeds,
  type DonationProviderId,
  type DonationRecord,
  type DonationService,
  type DonationsState,
  type Money,
  type SupporterNote,
  type SupporterProviderId,
  type WishlistWording,
} from "@showsteward/protocol";
import type { IconName, Tone } from "@showsteward/ui";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

export type ServiceOf<P extends DonationProviderId> = Extract<DonationService, { provider: P }>;
/** The services a link of ShowSteward's is pasted into (link-parts.tsx). */
export type PastedId = "kofi" | "throne" | "bmac";
export type PastedService = ServiceOf<PastedId>;
/** The services that follow a campaign. */
export type CharityService = Extract<DonationService, { provider: "tiltify" | "donordrive" | "twitch-charity" }>;
/** Patreon and Fourthwall (decision record 65): signed in through the relay, with supporters to link to viewers. */
export type SupporterService = Extract<DonationService, { provider: SupporterProviderId }>;
export const isSupporterService = (service: DonationService): service is SupporterService => isSupporterProvider(service.provider);

// ---------------------------------------------------------------- routes

export const INTEGRATIONS_ROUTE = "#integrations";
export const serviceRoute = (provider: DonationProviderId): string => `${INTEGRATIONS_ROUTE}/${provider}`;
/** The service a route is about; null for the list (S-06), and for an address that names nothing. */
export const serviceOf = (hash: string): DonationProviderId | null => {
  const [page, id] = hash.split("/");
  return page === INTEGRATIONS_ROUTE ? (DONATION_PROVIDERS.find((p) => p === id) ?? null) : null;
};

/** Ko-fi's page for webhooks (docs/v2/archive/research/15-spike-kofi.md). */
export const KOFI_API_PAGE = "https://ko-fi.com/manage/webhooks";
/** Buy Me a Coffee's page where a webhook is made with the link (S-08-bmac). */
export const BMAC_INTEGRATIONS_PAGE = "https://studio.buymeacoffee.com/integrations";
/** Throne's page where the link goes, in its Webhook setting (S-08-throne). */
export const THRONE_INTEGRATIONS_PAGE = "https://throne.com/profile/integrations";
/** StreamElements' own site, where the streamer signs in to their dashboard to copy the JWT. */
export const STREAMELEMENTS_SITE = "https://streamelements.com/";
/** Twitch's creator dashboard, where a charity campaign is started. */
export const TWITCH_DASHBOARD = "https://dashboard.twitch.tv/";

/** Tiltify's sign-in starts on ShowSteward's relay. Nothing else is opened, whatever the window was told. */
export const isTiltifySignIn = (url: string): boolean => isRelaySignIn(url, "tiltify");
/** So does Streamlabs' (decision record 65). */
export const isStreamlabsSignIn = (url: string): boolean => isRelaySignIn(url, "streamlabs");

/** A sign-in that starts on ShowSteward's relay, for this service only (Tiltify, Streamlabs; Patreon and Fourthwall, decision record 65). */
export function isRelaySignIn(url: string, service: "tiltify" | "streamlabs" | SupporterProviderId): boolean {
  try {
    const { origin, pathname } = new URL(url);
    return origin === RELAY_URL && pathname.startsWith(`/oauth/${service}/`);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- each service

export interface ServiceLook {
  name: string;
  icon: IconName;
  /** Its picture's colour: the drawings' "a3"; "" is the plain one. */
  tone: string;
  /** S-06: what it is, while it is not connected. */
  offer: string;
  /** Under its name on its own page. */
  about: string;
}

export const SERVICE_LOOK: Readonly<Record<DonationProviderId, ServiceLook>> = {
  kofi: {
    name: DONATION_PROVIDER_WORDS.kofi,
    icon: "dollar",
    tone: "a3",
    offer: "Donations, memberships, shop orders and commissions. You paste one link into Ko-fi.",
    about: "Ko-fi tells ShowSteward about a donation by sending it to a link. You give Ko-fi that link once.",
  },
  tiltify: {
    name: DONATION_PROVIDER_WORDS.tiltify,
    icon: "heart",
    tone: "a4",
    offer: "Donations to your Tiltify campaign. You sign in and pick the campaign.",
    about: "Donations to your Tiltify campaign play your Donation alert.",
  },
  donordrive: {
    name: DONATION_PROVIDER_WORDS.donordrive,
    icon: "heart",
    tone: "a6",
    offer: "Charity events such as Extra Life. You paste your fundraising page address.",
    about: "Donations to your DonorDrive page play your Donation alert.",
  },
  "twitch-charity": {
    name: DONATION_PROVIDER_WORDS["twitch-charity"],
    icon: "tv",
    tone: "",
    offer: "Donations made through Twitch's own charity tool. Uses your Twitch sign-in.",
    about: "Donations made through Twitch's own charity tool play your Donation alert.",
  },
  streamelements: {
    name: DONATION_PROVIDER_WORDS.streamelements,
    icon: "dollar",
    tone: "a2",
    offer: "Tips made through StreamElements. You paste one token from your StreamElements dashboard.",
    about: "Tips made through StreamElements play your Donation alert.",
  },
  streamlabs: {
    name: DONATION_PROVIDER_WORDS.streamlabs,
    icon: "dollar",
    tone: "a2",
    offer: "Donations made to you on Streamlabs. You sign in with Streamlabs.",
    about: "Donations made to you on Streamlabs play your Donation alert.",
  },
  patreon: {
    name: DONATION_PROVIDER_WORDS.patreon,
    icon: "users",
    tone: "a4",
    offer: "New patrons, upgrades and renewals. You sign in with Patreon.",
    about: "New paid patrons play your Membership alert. Upgrades, downgrades, renewals and cancels are listed in Activity, and rules can use them.",
  },
  fourthwall: {
    name: DONATION_PROVIDER_WORDS.fourthwall,
    icon: "package",
    tone: "a6",
    offer: "Donations, memberships, shop orders and gifts to chat. You sign in with Fourthwall.",
    about:
      "Donations, new members, shop orders and gifts to chat play their alerts. Membership changes and gift draws are listed in Activity, and rules can use them.",
  },
  throne: {
    name: DONATION_PROVIDER_WORDS.throne,
    icon: "gift",
    tone: "a5",
    offer: "Gifts from your wishlist. You paste one link into Throne.",
    about: "When a viewer buys you something from your Throne wishlist, your Wishlist gift alert plays.",
  },
  bmac: {
    name: DONATION_PROVIDER_WORDS.bmac,
    icon: "heart",
    tone: "a3",
    offer: "Coffees, memberships, shop purchases, commissions and wishlist payments. You paste one link into Buy Me a Coffee.",
    about: "Coffees, memberships, shop purchases, commissions and wishlist payments play their alerts.",
  },
};

/** What comes through a service: "donations", from Throne "gifts", which are no donations (decision 110), and from Buy Me a Coffee "payments". */
export const thingsFrom = (provider: DonationProviderId): "donations" | "gifts" | "payments" =>
  provider === "throne" ? "gifts" : provider === "bmac" ? "payments" : "donations";

/** The line under the name: DonorDrive says who uses it until it is connected. */
export const aboutService = (service: DonationService): string =>
  service.provider === "donordrive" && service.campaign === null ? "Used by charity events such as Extra Life." : SERVICE_LOOK[service.provider].about;

/** S-06 "Later": what is planned. Nothing here can be pressed. */
export const PLANNED_SERVICES: readonly { name: string; icon: IconName; text: string }[] = [];

export const isConnected = donationConnected;

export interface StatusChip {
  tone: Extract<Tone, "neutral" | "good" | "warn">;
  icon?: IconName;
  text: string;
}

export function statusChip(service: DonationService): StatusChip {
  switch (service.status) {
    case "off":
      return { tone: "neutral", text: "Not connected" };
    case "connecting":
      if (service.provider === "kofi") return { tone: "warn", text: "Waiting for Ko-fi" };
      if (service.provider === "throne") return { tone: "warn", text: "Waiting for your first gift" };
      if (service.provider === "bmac") return { tone: "warn", text: "Waiting for Buy Me a Coffee" };
      if (service.provider === "streamlabs" && service.signingIn) return { tone: "warn", text: "Waiting for Streamlabs" };
      if (isSupporterService(service)) return service.signingIn ? { tone: "warn", text: "Waiting for you" } : { tone: "neutral", text: "Setting up" };
      return service.provider === "tiltify" ? { tone: "warn", text: "One more step" } : { tone: "neutral", text: "Connecting" };
    case "on":
      return { tone: "good", icon: "check", text: "Connected" };
    case "trouble":
      return { tone: "warn", text: "Trying again" };
    case "needs-you":
      return { tone: "warn", text: "Needs you" };
  }
}

/** The banner for "Needs you": the Core's words say what happened, and this what to do about it. */
export const NEEDS_WORDS: Readonly<Record<DonationNeeds, { title: (name: string) => string; button: string }>> = {
  "sign-in": { title: (name) => `Sign in to ${name === DONATION_PROVIDER_WORDS["twitch-charity"] ? "Twitch" : name} again`, button: "Sign in again" },
  allow: { title: () => "Allow it on Twitch again", button: "Allow it on Twitch" },
  campaign: { title: () => "Choose another campaign", button: "Choose a campaign" },
  page: { title: () => "Follow another page", button: "Change page" },
  "new-link": { title: (name) => `Make a new ${name} link`, button: "Make a new link" },
  "connect-again": { title: (name) => `Connect ${name} again`, button: "Connect again" },
  update: { title: () => "Update ShowSteward", button: "Open General" },
  token: { title: () => "Paste your StreamElements JWT again", button: "Paste it again" },
};

// ---------------------------------------------------------------- money

/** "£5.00", "US$5.00": as the list, the alerts and the Core's own words write it. */
export function moneyWords(money: Money | null): string {
  // A wishlist gift may have none to say (decision 110).
  if (money === null) return "";
  const { value, currency } = money;
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

/** What was typed in an amount box, with or without its sign: "£1.00", "1", "1,50". null when it is not an amount. */
export function readMoney(typed: string): number | null {
  let text = typed.replace(/[^\d.,-]/g, "");
  // A comma is the decimal point where it can only be that ("1,50", "1.234,50"); otherwise it sets thousands apart.
  text = /^[\d.]+,\d{1,2}$/.test(text) ? text.replaceAll(".", "").replace(",", ".") : text.replaceAll(",", "");
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(text)) return null;
  const value = Math.round(Number(text) * 100) / 100;
  return value <= DONATION_LIMITS.maxAmount ? value : null;
}

const CURRENCY_WORDS: readonly { value: string; label: string }[] = [
  { value: "GBP", label: "Pounds (£)" },
  { value: "USD", label: "US dollars ($)" },
  { value: "EUR", label: "Euros (€)" },
  { value: "CAD", label: "Canadian dollars (CA$)" },
  { value: "AUD", label: "Australian dollars (A$)" },
];
/** The currencies offered, and the one in use when it came from somewhere else. */
export const currencyChoices = (current: string): readonly { value: string; label: string }[] =>
  CURRENCY_WORDS.some((c) => c.value === current) ? CURRENCY_WORDS : [...CURRENCY_WORDS, { value: current, label: current }];

/** What the list calls a currency: "£ Pounds"; its code when it is not one of those offered. */
export const currencyName = (currency: string): string => CURRENCY_WORDS.find((c) => c.value === currency)?.label ?? currency;

// ---------------------------------------------------------------- time

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "8 seconds ago", "9 minutes ago", "3 hours ago", then the day. */
export function agoWords(at: number, now: number): string {
  const ago = Math.max(0, now - at);
  if (ago < 2 * SECOND) return "just now";
  if (ago < MINUTE) return `${count(Math.floor(ago / SECOND), "second")} ago`;
  if (ago < HOUR) return `${count(Math.floor(ago / MINUTE), "minute")} ago`;
  if (ago < 24 * HOUR) return `${count(Math.floor(ago / HOUR), "hour")} ago`;
  return momentWords(at, now);
}

const dayStart = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
const dateWords = (at: number): string => new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "long" });

/** "today 20:41", "yesterday 19:22", "Tuesday 20:05", "2 December 18:14". */
export function momentWords(at: number, now: number): string {
  const days = Math.round((dayStart(now) - dayStart(at)) / (24 * HOUR));
  const day = days <= 0 ? "today" : days === 1 ? "yesterday" : days < 7 ? new Date(at).toLocaleDateString(dateLocale(), { weekday: "long" }) : dateWords(at);
  return `${day} ${timeOfDay(at)}`;
}
/** "Since 20:47", with the day when that was not today. */
const sinceWords = (at: number, now: number): string => (dayStart(at) === dayStart(now) ? timeOfDay(at) : momentWords(at, now));
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

// ---------------------------------------------------------------- the list

const KIND_ICON: Readonly<Record<DonationKind, IconName>> = {
  donation: "heart",
  membership: "star",
  "shop-order": "package",
  commission: "edit",
  "chat-gift": "gift",
  "wishlist-gift": "gift",
  "wishlist-chip-in": "gift",
  "wishlist-funded": "gift",
};

/** "DeeDeeBricks donated £5.00", "Rookwood became a member, £4.00". */
export function recordTitle(record: DonationRecord): string {
  const money = moneyWords(record.amount);
  if (record.test) return [`Test from ${DONATION_PROVIDER_WORDS[record.provider]}`, money].filter(Boolean).join(", ");
  const { donorName } = record;
  switch (record.kind) {
    case "donation":
      return `${donorName} donated ${money}`;
    case "membership":
      if (record.first === false)
        return isSupporterProvider(record.provider) ? `${donorName} paid again, ${money}` : `${donorName} renewed their membership, ${money}`;
      return `${donorName} became a member, ${money}`;
    case "shop-order":
      return `${donorName} bought ${count(record.items ?? 1, "thing")}, ${money}`;
    case "commission":
      return `${donorName} commissioned you, ${money}`;
    case "wishlist-gift":
      return wishWords(record, record.surprise ? "surprise" : "gift");
    case "wishlist-chip-in":
      return wishWords(record, "chip-in");
    case "wishlist-funded":
      return wishWords(record, "funded");
    case "chat-gift":
      return `${donorName} gifted ${giftWords(record.items ?? 1)} to chat, ${money}`;
  }
}
/** "Kettle_Kat bought you Microphone arm, £40.00", "Camera is fully funded". */
function wishWords({ donorName, item = "", surprise = false, amount }: DonationRecord, wording: WishlistWording): string {
  const { who, did } = wishlistLine({ wording, donorName, surprise, item: wishlistItem(item, surprise) }, moneyWords(amount));
  return `${who} ${did}`;
}
/** "a gift", "5 gifts". */
const giftWords = (n: number): string => (n === 1 ? "a gift" : `${n} gifts`);
/** Why a donor's name is not shown: Patreon's own "hide who I am", or the donor asked the service. */
const privateWords = (record: DonationRecord): string => (record.provider === "patreon" ? "Hides who they are on Patreon" : "Asked to stay private");

/** "3 coffees", "1 coffee": a donation on Buy Me a Coffee. */
export const coffeesInWords = (coffees: number): string => count(coffees, "coffee");
/** What they wrote. Buy Me a Coffee's hidden note is for the streamer alone, and says so. */
export const noteInWords = ({ message, messageHidden }: Pick<DonationRecord, "message" | "messageHidden">, quote = ""): string =>
  message ? `${quote}${message}${quote}${messageHidden ? " (hidden note)" : ""}` : "";

/** The line under it: why it was only listed, or what came with it, and when. `saidAbove`: its reason is said once above the list (UX-150). */
export function recordDetail(record: DonationRecord, now: number, saidAbove?: ReadonlySet<string>): string {
  const said = noteInWords(record, '"');
  const coffees = record.coffees === undefined ? "" : coffeesInWords(record.coffees);
  // Patreon and Fourthwall keep the tier beside the reason: "Gold · No alert for renewals".
  const tier = isSupporterProvider(record.provider) ? (record.tier ?? "") : "";
  const gift = record.kind === "chat-gift" ? [record.item ?? "", "Fourthwall runs the draw"] : [];
  const about =
    record.reason !== null && saidAbove?.has(record.reason)
      ? [tier]
      : record.reason !== null
        ? [tier, record.reason]
        : [record.anonymous ? privateWords(record) : "", record.tier ?? "", ...gift, coffees, said, !said && record.charity ? `For ${record.charity}` : ""];
  const parts = record.test && record.reason === null ? [] : about.filter((p) => p !== "");
  return capital([...parts, momentWords(record.at, now)].join(" · "));
}

/**
 * UX-150: a reason that two or more of the events shown share, said once above the list ("4 donations didn't show on
 * stream") with Replay them, so the rows keep to one line. Newest reason first; one shared by one event stays on its row.
 */
export interface SharedReason {
  reason: string;
  title: string;
  text: string;
  /** The ones of them that can be played again from here. */
  replay: string[];
}
export function sharedReasons(records: readonly DonationRecord[]): SharedReason[] {
  const by = new Map<string, DonationRecord[]>();
  for (const record of records) if (record.reason !== null) by.set(record.reason, [...(by.get(record.reason) ?? []), record]);
  return [...by.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([reason, list]) => {
      const noun = list.every((r) => r.kind === "donation") ? "donations" : "events";
      const cut = /^It did not show on stream: (.+)$/s.exec(reason);
      return {
        reason,
        title: cut ? `${list.length} ${noun} didn't show on stream` : `${list.length} ${noun} were only listed`,
        text: capital(cut ? cut[1]! : reason),
        replay: list.filter((r) => recordLook(r).replay).map((r) => r.id),
      };
    });
}

export interface RecordLook {
  icon: IconName;
  tone: "good" | "dim";
  chip: StatusChip;
  /** One that waits for its turn or for the next stream has not been decided yet, so it is not played from here. */
  replay: boolean;
}
export function recordLook(record: DonationRecord): RecordLook {
  const icon = record.kind === "donation" && record.provider === "kofi" ? "dollar" : KIND_ICON[record.kind];
  switch (record.outcome) {
    case "played":
      return { icon, tone: record.test ? "dim" : "good", chip: { tone: "good", text: "Alert played" }, replay: true };
    case "listed":
      return { icon, tone: "dim", chip: { tone: "neutral", text: "Listed only" }, replay: true };
    case "queued":
      return { icon, tone: "dim", chip: { tone: "neutral", text: "Waiting its turn" }, replay: false };
    case "waiting":
      return { icon, tone: "dim", chip: { tone: "neutral", text: "Plays when you go live" }, replay: false };
  }
}

export type RecentLine = { kind: "record"; record: DonationRecord } | { kind: "connected"; at: number } | { kind: "note"; note: SupporterNote };
/**
 * "Recent events", newest first, with when the service was connected in its place among them. `notes`: what Patreon,
 * Fourthwall and Buy Me a Coffee supporters did that is no payment (decision records 65 and 111), each in its place by time; while there are
 * more events than shown, only those no older than the last one shown.
 */
export function recentLines(
  events: readonly DonationRecord[],
  connectedAt: number | null,
  now: number,
  more: boolean,
  notes: readonly SupporterNote[] = [],
): RecentLine[] {
  const oldest = more ? (events.at(-1)?.at ?? now) : -Infinity;
  type Timed = { at: number; line: RecentLine };
  const timed: Timed[] = [
    ...events.map((record): Timed => ({ at: record.at, line: { kind: "record", record } })),
    ...notes.filter((n) => n.at >= oldest).map((note): Timed => ({ at: note.at, line: { kind: "note", note } })),
  ];
  // Stable: events with the same time keep the Core's order.
  const lines = timed.sort((a, b) => b.at - a.at).map((t) => t.line);
  if (connectedAt === null || now - connectedAt > DONATION_LIMITS.keptDays * 24 * HOUR) return lines;
  const at = timed.findIndex((t) => t.at < connectedAt);
  if (at === -1) return more ? lines : [...lines, { kind: "connected", at: connectedAt }];
  return [...lines.slice(0, at), { kind: "connected", at: connectedAt }, ...lines.slice(at)];
}

/** A supporter's note's icon in "Recent events". */
export const NOTE_ICON: Readonly<Record<SupporterNote["icon"], IconName>> = { up: "up", down: "down", x: "x", gift: "gift", flag: "flag", info: "info" };
/** "18 December 18:10", "Today 18:02". */
export const connectedWords = (at: number, now: number): string =>
  dayStart(at) === dayStart(now) ? `Today ${timeOfDay(at)}` : `${dateWords(at)} ${timeOfDay(at)}`;

// ---------------------------------------------------------------- Ko-fi, Throne and Buy Me a Coffee

/** What each of the pages with a pasted link says of its own (link-parts.tsx). */
export const PASTE_WORDS: Readonly<
  Record<PastedId, { Things: string; relay: string; away: string; checked: { icon: IconName; text: string }; link: string; newLink: string }>
> = {
  kofi: {
    Things: "Donations",
    relay:
      "Ko-fi can only send donations to an address on the internet, and your PC isn't one. So the link points at a small relay run by ShowSteward, which passes each donation straight on to this app. Ko-fi sends it more than an alert needs, such as email and postal addresses. The relay throws those away as they arrive and never stores them. It locks the rest so that only this app can read it: we can't. If ShowSteward is closed, the relay holds the donation for up to 72 hours and hands it over when you next open the app, then deletes it. The relay's backups go back 30 days, and what is in them stays locked.",
    away: "Donations still reach Ko-fi, and ShowSteward keeps trying by itself. Any the relay is holding arrive when it's back.",
    checked: { icon: "eyeoff", text: "Addresses thrown away" },
    link: "The one you pasted into Ko-fi. Treat it like a password.",
    newLink: "Do this if the link may have been seen by someone else. The old one stops working straight away, and you paste the new one into Ko-fi.",
  },
  throne: {
    Things: "Gifts",
    relay:
      "Throne can only send gifts to an address on the internet, and your PC isn't one. So the link points at a small relay run by ShowSteward, which passes each gift straight on to this app. The relay checks that Throne really sent it, keeps only what ShowSteward shows you, and locks that so that only this app can read it: we can't. If ShowSteward is closed, the relay holds the gift for up to 72 hours and hands it over when you next open the app, then deletes it. The relay's backups go back 30 days, and what is in them stays locked.",
    away: `ShowSteward keeps trying by itself. ${THRONE_WHILE_RELAY_AWAY}`,
    checked: { icon: "check", text: "Checked it came from Throne" },
    link: "The one you pasted into Throne.",
    newLink: "The old one stops working straight away, and you paste the new one into Throne.",
  },
  bmac: {
    Things: "Payments",
    relay:
      "Buy Me a Coffee can only send to an address on the internet, and your PC isn't one. So the link points at a small relay run by ShowSteward, which passes each payment straight on to this app. Buy Me a Coffee sends more than an alert needs, such as email and postal addresses. The relay throws those away as they arrive and never stores them. It locks the rest so that only this app can read it: we can't. If ShowSteward is closed, the relay holds the payment for up to 72 hours and hands it over when you next open the app, then deletes it. The relay's backups go back 30 days, and what is in them stays locked.",
    away: `ShowSteward keeps trying by itself. ${BMAC_WHILE_RELAY_AWAY}`,
    checked: { icon: "eyeoff", text: "Addresses thrown away" },
    link: "The one you pasted into Buy Me a Coffee. Treat it like a password.",
    newLink: "Do this if the link may have been seen by someone else. The old one stops working straight away, and you paste the new one into Buy Me a Coffee.",
  },
};

/** S-08's green banner, and S-08-bmac's, and S-08-throne's, which says "gift" and leaves out what one cost. */
export function kofiLast(service: PastedService, now: number): { title: string; text: string } {
  const { last, thisMonth, missedThisMonth: missed } = service;
  const thing = service.provider === "throne" ? "gift" : "event";
  const month = `${count(thisMonth, thing)} this month.`;
  const lost = missed ? ` ${missed === 1 ? "1 was lost" : `${missed} were lost`} before ShowSteward could collect ${missed === 1 ? "it" : "them"}.` : "";
  const { name } = SERVICE_LOOK[service.provider];
  if (!last) return { title: `${name} is connected`, text: `Nothing from ${name} in the last ${DONATION_LIMITS.keptDays} days. ${month}${lost}` };
  const what = isWishlistKind(last.kind)
    ? lastGift(last)
    : last.test
      ? `A test of ${moneyWords(last.amount)}`
      : [`${moneyWords(last.amount)} from ${last.donorName}`, last.coffees && coffeesInWords(last.coffees), noteInWords(last, '"')].filter(Boolean).join(", ");
  return { title: `Last ${thing} received ${agoWords(last.at, now)}`, text: `${what}. ${month}${lost}` };
}

/** The last gift in a line about it: its price is only in Recent events. */
const lastGift = (last: DonationRecord): string => (last.test ? "A test" : recordTitle(last.kind === "wishlist-gift" ? { ...last, amount: null } : last));

/** S-08 "The relay can't be reached", and S-08-throne's and S-08-bmac's. */
export const relayAwayWords = (checkedAt: number | null, now: number, provider: PastedId = "kofi"): string =>
  `${checkedAt === null ? "" : `Since ${sinceWords(checkedAt, now)}. `}If other sites work on this PC, the relay is down for now and there is nothing to fix on your side. ${PASTE_WORDS[provider].away}`;

/** One thing "Send a test" can play. `surprise`: the gift is one, which has no name, picture or price. */
export interface TestKind {
  value: DonationKind;
  label: string;
  surprise?: true;
}

export const KOFI_KINDS: readonly TestKind[] = [
  { value: "donation", label: "Donation" },
  { value: "membership", label: "Membership" },
  { value: "shop-order", label: "Shop order" },
  { value: "commission", label: "Commission" },
];

/** What "Send a test" can play for each service: the first is what it starts on, and one alone needs no choice. */
export const TEST_KINDS: Readonly<Record<DonationProviderId, readonly TestKind[]>> = {
  kofi: KOFI_KINDS,
  tiltify: [{ value: "donation", label: "Donation" }],
  donordrive: [{ value: "donation", label: "Donation" }],
  "twitch-charity": [{ value: "donation", label: "Donation" }],
  streamelements: [{ value: "donation", label: "Donation" }],
  streamlabs: [{ value: "donation", label: "Donation" }],
  patreon: [{ value: "membership", label: "Membership" }],
  fourthwall: [
    { value: "donation", label: "Donation" },
    { value: "membership", label: "Membership" },
    { value: "shop-order", label: "Shop order" },
    { value: "chat-gift", label: "Gift to chat" },
  ],
  throne: [
    { value: "wishlist-gift", label: ALERT_WORDINGS.gift.label },
    { value: "wishlist-gift", label: ALERT_WORDINGS.surprise.label, surprise: true },
    { value: "wishlist-chip-in", label: ALERT_WORDINGS["chip-in"].label },
    { value: "wishlist-funded", label: ALERT_WORDINGS.funded.label },
  ],
  bmac: [...KOFI_KINDS, { value: "wishlist-chip-in", label: "Wishlist gift" }],
};

/** S-08-throne's "What plays on stream": one wording as a card has it, said with a sample. Its words are `wordings`, the streamer's own. */
export function wordingSamples(
  wordings: AlertWordings,
  currency: string,
): { wording: WishlistWording; title: string; second: string; icon: IconName; tone: string }[] {
  const money = moneyWords({ value: 5, currency });
  return WISHLIST_WORDINGS.map((wording) => {
    const { user, item, icon, tone } = WORDING_SAMPLE[wording];
    const say = (line: string): string =>
      line.replaceAll("{user}", user).replaceAll("{item}", item).replaceAll("{amount}", money).replaceAll("{service}", "Throne");
    const { title, second } = wordingLines(wordings[wording], ALERT_WORDINGS[wording].lead);
    return { wording, title: say(title), second: say(second), icon, tone };
  });
}
const WORDING_SAMPLE: Readonly<Record<WishlistWording, { user: string; item: string; icon: IconName; tone: string }>> = {
  gift: { user: "Kettle_Kat", item: "Microphone arm", icon: "mic", tone: "a5" },
  surprise: { user: "Rookwood", item: "a surprise gift", icon: "gift", tone: "a3" },
  "chip-in": { user: "SubSam", item: "Camera", icon: "gift", tone: "a2" },
  funded: { user: "SubSam", item: "Camera", icon: "gift", tone: "a2" },
};

/** The settings card's words, which say what each service's alerts are. */
export interface SettingsWords {
  play: string;
  playText: string;
  smallest: string;
  testText: string;
}
export function settingsWords(provider: DonationProviderId): SettingsWords {
  const { name } = SERVICE_LOOK[provider];
  switch (provider) {
    case "kofi":
      return {
        play: "Play alerts for what Ko-fi sends",
        playText: "When off, donations are still listed in Activity and counted.",
        smallest: "Smallest amount that plays an alert",
        testText: "Plays your alert with a made-up payment. Nothing is sent to Ko-fi.",
      };
    case "tiltify":
    case "donordrive":
    case "twitch-charity":
    case "streamelements":
    case "streamlabs":
      return {
        play: "Play the Donation alert",
        playText: "When off, donations are still listed in Activity and counted.",
        smallest: "Smallest donation that plays an alert",
        testText: `Plays your alert with a made-up donation. Nothing is sent to ${provider === "twitch-charity" ? "Twitch" : name}.`,
      };
    case "patreon":
      return {
        play: "Play the Membership alert for new patrons",
        playText: "When off, new patrons are still listed in Activity and counted. Renewals never play it.",
        smallest: "Smallest amount that plays an alert",
        testText: "Plays your Membership alert with a made-up patron. Nothing is sent to Patreon.",
      };
    case "fourthwall":
      return {
        play: "Play alerts for what Fourthwall sends",
        playText: "When off, everything is still listed in Activity and counted.",
        smallest: "Smallest amount that plays an alert",
        testText: "Plays your alert with a made-up payment. Nothing is sent to Fourthwall.",
      };
    case "throne":
      return {
        play: "Play alerts for what Throne sends",
        playText: "When off, gifts are still listed in Activity.",
        // A gift is never too small for its alert (decision 110): there is no such setting.
        smallest: "",
        testText: "Plays your alert with a made-up gift. Nothing is sent to Throne.",
      };
    case "bmac":
      return {
        play: "Play alerts for what Buy Me a Coffee sends",
        playText: "When off, payments are still listed in Activity and counted.",
        smallest: "Smallest amount that plays an alert",
        testText: "Plays your alert with a made-up payment. Nothing is sent to Buy Me a Coffee.",
      };
  }
}

// ---------------------------------------------------------------- Patreon and Fourthwall

/** S-08-patreon and S-08-fourthwall: which page shows. */
export function supporterPage(service: SupporterService): "relay" | "sign-in" | "waiting" | "setting-up" | "connected" {
  if (service.status === "off") return service.relayReady ? "sign-in" : "relay";
  if (service.status === "connecting") return service.signingIn ? "waiting" : "setting-up";
  return "connected";
}

/** "Sign in with Patreon": what the service is asked for. */
export const SIGN_IN_WORDS: Readonly<Record<SupporterProviderId, { text: string; wait: string }>> = {
  patreon: {
    text: "Patreon opens in your browser and asks whether ShowSteward may see your campaign and its members, and make one webhook so that Patreon tells ShowSteward when something changes. ShowSteward can't see emails or addresses, change anything on Patreon, or touch the money.",
    wait: "Patreon is open in your browser. Press Allow there. This page changes by itself.",
  },
  fourthwall: {
    text: "Fourthwall opens your shop's admin in your browser and asks whether ShowSteward may read your donations and members, and make one webhook so that Fourthwall tells ShowSteward when something happens. ShowSteward can't change your shop or touch the money.",
    wait: "Fourthwall is open in your browser. Approve ShowSteward there. This page changes by itself.",
  },
};

/** "What the relay is" for Patreon and Fourthwall. */
export const SUPPORTER_RELAY_WORDS: Readonly<Record<SupporterProviderId, { text: string; dropped: string }>> = {
  patreon: {
    text: "Patreon sends ShowSteward's relay each change to a membership. The relay checks Patreon's signature, throws away anything an alert doesn't need, and passes the rest straight on to this app, locked so that only this app can read it: we can't. If ShowSteward is closed, the relay holds it for up to 72 hours and hands it over when you next open the app. Nothing is kept once it has been delivered.",
    dropped: "Emails and addresses thrown away",
  },
  fourthwall: {
    text: "Fourthwall sends ShowSteward's relay each donation, order, membership and gift. Fourthwall sends more than an alert needs, such as emails, postal addresses and telephone numbers. The relay checks Fourthwall's signature, throws those away as they arrive, and passes the rest straight on to this app, locked so that only this app can read it: we can't. If ShowSteward is closed, the relay holds it for up to 72 hours. Nothing is kept once it has been delivered.",
    dropped: "Addresses thrown away",
  },
};

/** "Hide supporters' names": what it does on each. */
export const HIDE_NAMES_WORDS: Readonly<Record<SupporterProviderId, string>> = {
  patreon: `Alerts, Activity and chat say Someone instead of their name. Patrons who hide who they are on Patreon always show as ${HIDDEN_PATRON}.`,
  fourthwall: "Alerts, Activity and chat say Someone instead of their name. Fourthwall doesn't let supporters hide their names, so this is the only way.",
};

/** The campaign's or shop's card: its name, and who is signed in. */
export function supporterPlace(service: SupporterService, now: number): { name: string; line: string } {
  const name = service.page || (service.provider === "patreon" ? "Your Patreon campaign" : "Your Fourthwall shop");
  const checked = service.checkedAt === null ? "" : `checked ${agoWords(service.checkedAt, now)}`;
  return { name, line: [service.account ? `Signed in as ${service.account}` : "Signed in", checked].filter(Boolean).join(" · ") };
}

/** The green banner once connected: the last event and this month's count. */
export function supporterLast(service: SupporterService, now: number): { title: string; text: string } {
  const { name } = SERVICE_LOOK[service.provider];
  const { last, thisMonth, missedThisMonth: missed } = service;
  const month = `${count(thisMonth, "event")} this month.`;
  const lost = missed ? ` ${missed === 1 ? "1 was lost" : `${missed} were lost`} before ShowSteward could collect ${missed === 1 ? "it" : "them"}.` : "";
  if (!last) return { title: `${name} is connected`, text: `Nothing from ${name} in the last ${DONATION_LIMITS.keptDays} days. ${month}${lost}` };
  return { title: `Last event received ${agoWords(last.at, now)}`, text: `${lastWords(last)}. ${month}${lost}` };
}

function lastWords(last: DonationRecord): string {
  const money = moneyWords(last.amount);
  if (last.test) return `A test of ${money}`;
  if (last.kind === "donation") return `${money} from ${last.donorName}${last.message ? `, "${last.message}"` : ""}`;
  if (last.kind === "membership" && last.first !== false && last.provider === "patreon")
    return `${last.donorName} became a ${last.tier ? `${last.tier} ` : ""}patron, ${money}`;
  return recordTitle(last);
}

/** "The relay can't be reached" for Patreon and Fourthwall. */
export function supporterRelayAway(service: SupporterService, now: number): string {
  const { checkedAt } = service;
  const still = service.provider === "patreon" ? "Patreon keeps trying to send" : "Fourthwall still takes the money";
  return `${checkedAt === null ? "" : `Since ${sinceWords(checkedAt, now)}. `}Check your internet connection. ${still}, and ShowSteward keeps trying by itself. Anything the relay is holding arrives when it's back.`;
}

/** Patreon turned its webhook back on within the last day: S-08-patreon's "Patreon is sending again". */
export const UNPAUSED_SHOWN_MS = 24 * HOUR;
export const recentlyUnpaused = (service: SupporterService, now: number): boolean =>
  service.provider === "patreon" && service.unpausedAt !== null && now - service.unpausedAt < UNPAUSED_SHOWN_MS;

/** "Linked viewers": how many, and what a link gives. */
export function linkedWords(service: SupporterService): string {
  const who = service.provider === "patreon" ? ["patron is", "patrons are"] : ["member is", "members are"];
  const role = SUPPORTER_ROLE_NAMES[service.provider];
  const n = service.linked;
  const linked =
    n === 0 ? `No ${who[1]!.split(" ")[0]} linked to viewers yet.` : `${n} ${n === 1 ? who[0] : who[1]} linked to ${n === 1 ? "a viewer" : "viewers"}.`;
  return `${linked} Link more from a viewer's card. A linked viewer has the ${role} role while they pay.`;
}

// ---------------------------------------------------------------- the charity services

/** "Trying again": since when, then the Core's words for why. */
export function troubleWords(service: DonationService, now: number): { title: string; text: string } {
  const { checkedAt } = service;
  return {
    title: `Trying ${SERVICE_LOOK[service.provider].name} again`,
    text: `${checkedAt === null ? "" : `Since ${sinceWords(checkedAt, now)}. `}${service.problem ?? ""}`,
  };
}

/** How full the bar is, 0 to 1; null when there is no goal to fill towards. */
export const campaignShare = ({ raised, goal }: DonationCampaign): number | null => (goal && goal.value > 0 ? Math.min(1, raised.value / goal.value) : null);

/** The line under the campaign's name. */
export function campaignLine(service: CharityService, now: number): string {
  if (service.provider === "twitch-charity") return "Running on your channel now";
  const { checkedAt } = service;
  const checked = checkedAt === null ? "" : `checked ${agoWords(checkedAt, now)}`;
  return service.provider === "donordrive" ? capital(checked) : [`Signed in as ${service.account}`, checked].filter(Boolean).join(" · ");
}

/** A campaign in the list to pick from: "£340.00 raised · running now · team". */
export const choiceLine = (c: NonNullable<ServiceOf<"tiltify">["campaigns"]>[number]): string =>
  [`${moneyWords(c.raised)} raised`, c.live ? "running now" : "finished", ...(c.team ? ["team"] : [])].join(" · ");

/** Which of S-07's Tiltify pages shows. `choosing`: the streamer pressed "Change campaign". */
export function tiltifyPage(service: ServiceOf<"tiltify">, choosing: boolean): "sign-in" | "again" | "pick" | "connected" {
  if (service.needs === "sign-in") return "again";
  if (service.account === "") return "sign-in";
  return choosing || service.campaign === null ? "pick" : "connected";
}

/** Which of S-07's Twitch charity pages shows. "connect": Twitch allows it already, and it was switched off here. */
export function twitchCharityPage(service: ServiceOf<"twitch-charity">): "allow" | "connect" | "connected" {
  if (service.status !== "off") return "connected";
  return service.allowed ? "connect" : "allow";
}

/** Disconnect: the line beside the button, and what is asked. */
export const DISCONNECT_WORDS: Readonly<Record<DonationProviderId, { line: string; body: string; done: string }>> = {
  kofi: {
    line: "Switches the link off. Remove it from Ko-fi's API page too.",
    body: "Your link is switched off, and anything the relay is holding is deleted. Your alerts and rules are kept. Remove the link from Ko-fi's API page too. Connecting again makes a new link.",
    done: "Ko-fi disconnected. The link no longer works.",
  },
  tiltify: {
    line: "Disconnecting stops donations arriving here. Nothing changes on Tiltify. Your alert and rules are kept.",
    body: "Donations will stop appearing in ShowSteward until you connect again. Your campaign carries on as normal.",
    done: "Tiltify disconnected",
  },
  donordrive: {
    line: "Disconnecting stops donations arriving here. Nothing changes on your page. Your alert and rules are kept.",
    body: "Donations will stop appearing in ShowSteward until you paste the address again. Your page carries on as normal.",
    done: "DonorDrive disconnected",
  },
  streamlabs: {
    line: "Disconnecting stops donations arriving here. Nothing changes on Streamlabs. Your alert and rules are kept.",
    body: "Donations will stop playing your alerts until you sign in again. They still reach Streamlabs, and nothing changes there. The saved sign-in is removed from this PC.",
    done: "Streamlabs disconnected",
  },
  "twitch-charity": {
    line: "Disconnecting stops charity donations playing alerts. Your Twitch sign-in stays. Your alert and rules are kept.",
    body: "Charity donations will stop playing alerts. You stay signed in to Twitch, and the campaign carries on.",
    done: "Twitch charity disconnected",
  },
  streamelements: {
    line: "Disconnecting deletes ShowSteward's copy of your JWT. Nothing changes on StreamElements. Your alert and rules are kept.",
    body: "Tips will stop playing alerts until you paste your JWT again. ShowSteward deletes its copy of it from this PC, and nothing changes on StreamElements.",
    done: "StreamElements disconnected",
  },
  patreon: {
    line: "Removes the webhook ShowSteward made on Patreon. Nothing else changes on Patreon.",
    body: `ShowSteward removes the webhook it made on Patreon and stops listening. Anything the relay is holding is deleted. Linked viewers lose the ${SUPPORTER_ROLE_NAMES.patreon} role. Your alerts and rules are kept, and your campaign carries on as normal.`,
    done: "Patreon disconnected",
  },
  fourthwall: {
    line: "Removes the webhook ShowSteward made in your shop. Nothing else changes on Fourthwall.",
    body: `ShowSteward removes the webhook it made in your shop and stops listening. Anything the relay is holding is deleted. Linked viewers lose the ${SUPPORTER_ROLE_NAMES.fourthwall} role. Your alerts and rules are kept, and your shop carries on as normal.`,
    done: "Fourthwall disconnected",
  },
  throne: {
    line: "Switches the link off. Remove it from Throne's integrations page too.",
    body: "Your link is switched off, and anything the relay is holding is deleted. Your alerts and rules are kept. Remove the link from Throne's integrations page too. Connecting again makes a new link.",
    done: "Throne disconnected. The link no longer works.",
  },
  bmac: {
    line: "Switches the link off. Delete the webhook on Buy Me a Coffee too.",
    body: "Your link is switched off, and anything the relay is holding is deleted. Your alerts and rules are kept. Delete the webhook on Buy Me a Coffee too. Connecting again makes a new link.",
    done: "Buy Me a Coffee disconnected. The link no longer works.",
  },
};

// ---------------------------------------------------------------- S-06

/** Under the name on a connected card: the campaign, or what comes through it. */
export function cardAbout(service: DonationService): string {
  if (service.provider === "kofi") return "Donations, memberships, shop orders, commissions";
  if (service.provider === "throne") return "Gifts from your wishlist";
  if (service.provider === "bmac") return "Coffees, memberships, shop purchases, commissions and wishlist payments";
  if (service.provider === "streamelements") return "Tips made through StreamElements";
  if (service.provider === "streamlabs") return service.account ? `Signed in as ${service.account}` : "Donations made to you on Streamlabs";
  if (isSupporterService(service)) return service.page || SERVICE_LOOK[service.provider].offer;
  if (service.campaign) return service.campaign.name;
  return service.provider === "twitch-charity" ? "No charity campaign is running on Twitch" : SERVICE_LOOK[service.provider].offer;
}

/** The card's last line: what it last heard and the total, or what is wrong. */
export function cardLine(service: DonationService, now: number): string {
  if (service.status === "needs-you" || service.status === "trouble") return service.problem ?? "";
  const { last } = service;
  if (service.provider === "throne")
    return last ? `Last gift received ${agoWords(last.at, now)} · ${lastGift(last)}` : `Nothing in the last ${DONATION_LIMITS.keptDays} days`;
  if (service.provider === "kofi" || service.provider === "bmac" || isSupporterService(service))
    return last
      ? `Last event received ${agoWords(last.at, now)} · ${isWishlistKind(last.kind) ? lastGift(last) : last.test ? `a test of ${moneyWords(last.amount)}` : `${moneyWords(last.amount)} from ${last.donorName}`}`
      : `Nothing in the last ${DONATION_LIMITS.keptDays} days`;
  if (service.provider === "streamelements") return seLastWords(service, now);
  if (service.provider === "streamlabs")
    return last
      ? `Last donation ${agoWords(last.at, now)} · ${last.test ? `a test of ${moneyWords(last.amount)}` : `${moneyWords(last.amount)} from ${last.donorName}`}`
      : `Nothing in the last ${DONATION_LIMITS.keptDays} days`;
  const { campaign } = service;
  const total = campaign ? `${moneyWords(campaign.raised)} raised${campaign.goal ? ` of ${moneyWords(campaign.goal)}` : ""}` : "";
  return capital([total, last ? `last donation ${agoWords(last.at, now)}` : ""].filter(Boolean).join(" · ") || "No donations yet");
}

// ---------------------------------------------------------------- answers

/** The Core's refusal as a heading and the rest: "That isn't a fundraising page" and what to do about it. */
export function refusalWords(message: string): { title: string; text: string } {
  const end = message.search(/[.!?] /);
  return end === -1 ? { title: message.replace(/\.$/, ""), text: "" } : { title: message.slice(0, end), text: message.slice(end + 2) };
}

// ---------------------------------------------------------------- StreamElements

/** S-07-streamelements: the last tip, or that there has been none. "Last tip 9 minutes ago · £5.00 from Styler". */
export function seLastWords(service: ServiceOf<"streamelements">, now: number): string {
  const { last } = service;
  if (!last) return `No tips in the last ${DONATION_LIMITS.keptDays} days`;
  return `Last tip ${agoWords(last.at, now)} · ${last.test ? `a test of ${moneyWords(last.amount)}` : `${moneyWords(last.amount)} from ${last.donorName}`}`;
}

/** S-07-streamelements's green banner. */
export function seListening(service: ServiceOf<"streamelements">, now: number): { title: string; text: string } {
  const month = `${count(service.thisMonth, "tip")} this month.`;
  const { last } = service;
  if (!last) return { title: "Listening for tips", text: `Nothing from StreamElements in the last ${DONATION_LIMITS.keptDays} days. ${month}` };
  const what = last.test
    ? `A test of ${moneyWords(last.amount)}`
    : `${moneyWords(last.amount)} from ${last.donorName}${last.message ? `, "${last.message}"` : ""}`;
  return { title: `Last tip received ${agoWords(last.at, now)}`, text: `${what}. ${month}` };
}

/** Tips StreamElements holds for the streamer to approve: null when there are none. */
export function seHeldWords(held: number): { title: string; text: string } | null {
  if (held <= 0) return null;
  return {
    title: held === 1 ? "1 tip is waiting for you on StreamElements" : `${held} tips are waiting for you on StreamElements`,
    text: `StreamElements is holding ${held === 1 ? "it" : "them"} for you to approve. ${held === 1 ? "It plays" : "They play"} here once you do.`,
  };
}

/** Ko-fi, Throne, Buy Me a Coffee, Tiltify, Streamlabs, Patreon and Fourthwall go through ShowSteward's relay: true while it isn't online, when they can't be connected (RELAY_ONLINE). */
export const waitsForRelay = (service: DonationService): boolean =>
  (service.provider === "kofi" ||
    service.provider === "throne" ||
    service.provider === "bmac" ||
    service.provider === "tiltify" ||
    service.provider === "streamlabs" ||
    isSupporterService(service)) &&
  !service.relayReady &&
  service.status === "off";

/** Decision 65: what a service that ships greyed says, in place of Connect and before the relay's words. */
export const COMING_SOON = "Coming soon";
/** Under a greyed Connect, and the Core's answer if a sign-in is asked for anyway. */
export const comingSoonWords = (name: string): string => `${name} is coming soon. It can't be connected yet.`;
/** Greyed with "Coming soon" (SERVICE_READY): nothing offers to connect it. */
export const isComingSoon = (state: Pick<DonationsState, "comingSoon">, provider: DonationProviderId): boolean => state.comingSoon.includes(provider);
