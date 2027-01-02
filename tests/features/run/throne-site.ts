/**
 * Throne in a scenario: what it sends to a link when a viewer buys something, signed with a key of its own (relay-half.ts), and its
 * picture server. Its shape is the one Throne publishes. Every viewer and every item is made up.
 */
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { askOnInternet, GIFT_PICTURES, type AskPicture } from "../../../packages/core/src/donations/gift-pictures.js";
import type { WishlistKind } from "../../../packages/protocol/src/index.js";
import type { Money } from "./donations-world.js";

/** My Throne account, and somebody else's. */
export const MY_THRONE = { creator_id: "creator-of-mine", creator_username: "kettletv" };
export const ANOTHER_THRONE = { creator_id: "creator-of-theirs", creator_username: "mossyowl" };

const TYPES: Record<WishlistKind, string> = {
  "wishlist-gift": "gift_purchased",
  "wishlist-chip-in": "contribution_purchased",
  "wishlist-funded": "gift_crowdfunded",
};
export interface ThroneGift {
  kind: WishlistKind;
  /** null: they hid it on Throne. */
  name: string | null;
  item: string;
  money: Money;
  isSurprise?: boolean;
  message?: string;
  /** What Throne knows of a viewer, and a streamer has no need of. */
  besides?: { email?: string; street?: string; phone?: string };
  account?: typeof MY_THRONE;
  /** Where its picture is, when that isn't Throne's own site as usual. */
  picture?: string;
}
/** What Throne posts, before it is written out and signed. */
export interface ThroneBody {
  event_type: unknown;
  data: Record<string, unknown>;
}

const SITE = "https://pictures.throne.example/";
export const pictureOf = (item: string): string => `${SITE}${encodeURIComponent(item)}.png`;

/** The body Throne posts. Each has an id of its own. */
export function throneSends({ kind, name, item, money, isSurprise = false, message, besides = {}, account = MY_THRONE, picture }: ThroneGift): ThroneBody {
  const hundredths = Math.round(money.value * 100);
  const isFunded = kind === "wishlist-funded";
  const body = {
    contract_version: "1",
    event_id: randomUUID(),
    event_type: TYPES[kind],
    data: {
      ...account,
      ...(isFunded ? {} : { gifter_username: name ?? "Anonymous" }),
      ...(message === undefined ? {} : { message }),
      item_name: item,
      item_thumbnail_url: picture ?? pictureOf(item),
      ...(kind === "wishlist-chip-in" ? { amount: hundredths } : { price: hundredths, is_surprise_gift: isSurprise }),
      currency: money.currency,
      ...(besides.email ? { gifter_email: besides.email } : {}),
      ...(besides.street ? { shipping_address: { street: besides.street, phone: besides.phone } } : {}),
    },
  };
  return body;
}

/** One see-through dot. What comes after its end is left alone by whatever draws it. */
const DOT = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** How a picture of each kind begins, and what that kind is called on the web. */
const KINDS = {
  PNGs: ["image/png", DOT],
  JPEGs: ["image/jpeg", Buffer.from("\xff\xd8\xff\xe0", "latin1")],
  GIFs: ["image/gif", Buffer.from("GIF89a", "latin1")],
  WebPs: ["image/webp", Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "latin1")],
  AVIFs: ["image/avif", Buffer.from("\0\0\0\x1cftypavif", "latin1")],
} as const;
const UNSAFE = SITE.replace("https", "http");
/** On my own network, behind a name like any other. */
const AT_HOME = "https://pictures.home.example/";
const MOVED = "moved/";

type Answer = { status: number; location: string | null; body: Buffer };
const picture = (url: string, kind: keyof typeof KINDS = "PNGs"): Answer => ({
  status: 200,
  location: null,
  body: Buffer.concat([KINDS[kind][1], Buffer.from(url)]),
});
const movedTo = (location: string): Answer => ({ status: 302, location, body: Buffer.alloc(0) });
const fileOf = (url: string): string => url.slice(url.lastIndexOf("/") + 1);
/** What Throne's picture site answers, by how a scenario says its pictures are. Where ShowSteward must not go, there is a picture, or nobody would notice that it went. */
const ANSWERS: Record<string, (url: string) => Answer> = {
  ...Object.fromEntries((Object.keys(KINDS) as (keyof typeof KINDS)[]).map((kind) => [kind, (url: string) => picture(url, kind)])),
  "at another address now": (url) => (url.includes(MOVED) ? picture(url) : movedTo(`/${MOVED}${fileOf(url)}`)),
  "at another address now, on a site that isn't secure": (url) => (url.startsWith(UNSAFE) ? picture(url) : movedTo(`${UNSAFE}${fileOf(url)}`)),
  "always at another address": (url) => movedTo(url),
  "on a site that isn't secure": (url) => picture(url),
  "on my own network": (url) => picture(url),
  "web pages": () => ({ status: 200, location: null, body: Buffer.from("<!doctype html><svg></svg>") }),
  "too big": (url) => ({ ...picture(url), body: Buffer.concat([picture(url).body, Buffer.alloc(GIFT_PICTURES.maxBytes)]) }),
  gone: () => ({ status: 404, location: null, body: DOT }),
};
export const PICTURES_ARE = Object.keys(ANSWERS);
const PLACES: Record<string, string> = { "on a site that isn't secure": UNSAFE, "on my own network": AT_HOME };

export class ThronePictures {
  /** No answer comes, however long ShowSteward waits. */
  away = false;
  are = "PNGs";
  /** Every address that was asked for. */
  readonly asked: string[] = [];
  addressOf = (item: string): string => pictureOf(item).replace(SITE, PLACES[this.are] ?? SITE);
  /** The app's own asking, with what the internet does made up: where a site is, and what it answers. */
  readonly ask: AskPicture = askOnInternet(
    (url) => Promise.resolve([{ address: url.startsWith(AT_HOME) ? "192.168.1.20" : "93.184.215.14", family: 4 }]),
    (url, _addresses, { signal }) => {
      this.asked.push(url);
      if (this.away) return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("It took too long"))));
      const { body, ...answer } = ANSWERS[this.are]!(url);
      return Promise.resolve({ ...answer, statusText: "", body: Readable.from([body]) });
    },
  );
}
/** Which item's picture these bytes are, and of what kind: each keeps its own address inside it. null: they are no picture of Throne's. */
export function itemOn(bytes: Buffer): { item: string; type: string } | null {
  const kind = Object.values(KINDS).find(([, begins]) => bytes.subarray(0, begins.length).equals(begins));
  if (!kind) return null;
  const address = bytes.subarray(kind[1].length).toString();
  return address.startsWith(SITE) ? { item: decodeURIComponent(fileOf(address).slice(0, -".png".length)), type: kind[0] } : null;
}
