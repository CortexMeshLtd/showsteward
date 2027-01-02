/**
 * Gift de-duplication. Twitch announces gifted subs twice: one `channel.subscription.gift` (gifter,
 * tier, count, no recipients) and one `channel.subscribe` with `is_gift` per recipient (recipient,
 * tier, no gifter). Twitch does not promise the order, and neither of the two says which belongs to
 * which. The `sub_gift` chat notice does (gifter, recipient, and whether it is part of a larger
 * gift); it needs the chat-read permission, so it is used when it comes and never waited on for long.
 * One sub for whoever is lucky is a "larger gift" of one to Twitch: its notice says it is part of a community gift too, and the
 * docs give `total` no least number. So such a notice belongs first to the gift its own gifter has here, of one or of several.
 * V1 raised one alert per gift message and hid gifted subscribes for 15 seconds after it, so a
 * gift of five raised one alert, not six.
 *
 * Here, matched by the chat notice, else by tier in arrival order, whichever comes first:
 * - A gift of 2 or more publishes `twitch.gift.batch` at once and then absorbs up to that many
 *   gifted subscribes, held ones included. It stays open for the window after its last recipient,
 *   so a long gift bomb and Twitch's matched-gift promotions (which can add recipients) are
 *   absorbed too.
 * - A gift of 1 waits for its recipient and publishes `twitch.gift.single` with both names. With no
 *   recipient within SINGLE_GIFT_WAIT_MS it publishes `twitch.gift.batch` with a count of 1 (V1's
 *   alert, which V1 raised at once), and absorbs a recipient that comes later within the window, as
 *   V1's 15-second suppression did. So a lone gift is never more than that wait behind V1's alert.
 * - With a gift of several open and someone's gift of one waiting in the same tier, or two gifters'
 *   gifts of one, a recipient could be either's: it waits LINK_WAIT_MS for its notice. Without one it
 *   goes to the open gift of several, so a wrong name is never announced for one of its recipients.
 * - A gifted subscribe that no gift claims within the window publishes `twitch.gift.single` with
 *   an unknown (null) gifter: V1 also alerted for it ("<recipient>, sub received").
 * The recipients' own `twitch.sub` (isGift: true) events are published by the mapper regardless;
 * they are not alerts.
 */
import type { Schedule } from "../ports/index.js";
import type { GiftedSubSignal, GiftNotice, GiftSignal, MappedEvent } from "./map.js";

/**
 * How long a gift and its recipients may be apart: 15 seconds, V1's value. EventSub usually
 * delivers the pair well within a second; the window covers a slow network and Twitch working
 * through a large gift bomb, while still being short enough that two separate gifts a minute apart
 * are never confused. A single gift whose recipient never arrives is late by at most this long.
 */
export const GIFT_MATCH_WINDOW_MS = 15_000;

/**
 * How long a gift of one waits for its recipient before its alert plays without the recipient's
 * name. V1 played it at once; waiting buys the {recipient} name and one alert in either order, and
 * this bound keeps the alert close to V1's timing when the recipient is slow or never comes.
 */
export const SINGLE_GIFT_WAIT_MS = 2_000;

/** How long a recipient that could belong to two gifts waits for the chat notice that says whose it is. */
export const LINK_WAIT_MS = 1_000;

export interface GiftMatcherDeps {
  schedule: Schedule;
  emit(event: MappedEvent): void;
  windowMs?: number;
  singleWaitMs?: number;
}

export interface GiftMatcher {
  gift(signal: GiftSignal): void;
  giftedSub(signal: GiftedSubSignal): void;
  /** Twitch's chat says who gave whom. */
  notice(signal: GiftNotice): void;
  /** Forgets everything waiting, without publishing it. */
  clear(): void;
  /** Gifts and recipients still waiting for their partner. */
  pending(): number;
}

interface Waiting<T> {
  value: T;
  cancel: () => void;
}

interface Batch {
  tier: GiftSignal["tier"];
  gifter: GiftSignal["gifter"];
  remaining: number;
  /** A gift of one that has played without its recipient's name. */
  one?: true;
}

export function createGiftMatcher(deps: GiftMatcherDeps): GiftMatcher {
  const windowMs = deps.windowMs ?? GIFT_MATCH_WINDOW_MS;
  const singleWaitMs = Math.min(deps.singleWaitMs ?? SINGLE_GIFT_WAIT_MS, windowMs);
  const batches: Waiting<Batch>[] = [];
  const singles: Waiting<GiftSignal>[] = [];
  const held: Waiting<GiftedSubSignal>[] = [];
  /** Notices whose recipient has not been matched yet. */
  const notices: Waiting<GiftNotice>[] = [];

  /** Adds to a list with a timer that removes it again and then runs `expire`. */
  function wait<T>(list: Waiting<T>[], value: T, expire: (value: T) => void, ms = windowMs): Waiting<T> {
    const item: Waiting<T> = { value, cancel: () => {} };
    item.cancel = deps.schedule(() => {
      const index = list.indexOf(item);
      if (index === -1) return;
      list.splice(index, 1);
      expire(value);
    }, ms);
    list.push(item);
    return item;
  }

  function take<T>(list: Waiting<T>[], match: (value: T) => boolean): T | null {
    const index = list.findIndex((item) => match(item.value));
    if (index === -1) return null;
    const [item] = list.splice(index, 1);
    item?.cancel();
    return item ? item.value : null;
  }

  const single = (gifter: GiftSignal["gifter"], recipient: GiftedSubSignal) =>
    deps.emit({ type: "twitch.gift.single", payload: { user: gifter, recipient: recipient.recipient, tier: recipient.tier } });

  const batch = (gift: GiftSignal, count: number) =>
    deps.emit({ type: "twitch.gift.batch", payload: { user: gift.gifter, tier: gift.tier, count, cumulativeTotal: gift.cumulativeTotal } });

  /** (Re)starts a batch's window: it closes this long after its latest recipient. */
  function keepOpen(value: Batch): void {
    take(batches, (b) => b === value);
    wait(batches, value, () => {});
  }

  const noticeFor = (r: GiftedSubSignal): GiftNotice | null => notices.find((n) => n.value.recipientId === r.recipient.id)?.value ?? null;
  const sameGifter = (a: GiftSignal["gifter"], b: GiftSignal["gifter"]): boolean => (a?.id ?? null) === (b?.id ?? null);

  function absorb(open: Batch): true {
    open.remaining--;
    keepOpen(open);
    return true;
  }

  const openBatch = (tier: GiftSignal["tier"], match: (b: Batch) => boolean = () => true): Batch | undefined =>
    batches.find((b) => b.value.tier === tier && b.value.remaining > 0 && match(b.value))?.value;

  /** Gives a recipient to the gift its notice names. False when that gift is not here (yet). */
  function place(r: GiftedSubSignal, notice: GiftNotice): boolean {
    const done = (): true => {
      take(notices, (n) => n === notice);
      return true;
    };
    const several = notice.inBatch ? openBatch(r.tier, (b) => !b.one && sameGifter(b.gifter, notice.gifter)) : undefined;
    if (several) return absorb(several) && done();
    const gift = take(singles, (g) => g.tier === r.tier && sameGifter(g.gifter, notice.gifter));
    if (gift) {
      single(gift.gifter, r);
      return done();
    }
    const played = openBatch(r.tier, (b) => b.one === true && sameGifter(b.gifter, notice.gifter));
    // Twitch's matched gifts add subs to somebody else's.
    const open = played ?? (notice.inBatch ? openBatch(r.tier, (b) => !b.one) : undefined);
    return open ? absorb(open) && done() : false;
  }

  /**
   * Gives a recipient with no notice to a gift of its tier: one of several first, then a gift of one in arrival order.
   * `nameless`: a gift of several was open as it came, so whose it is can't be known, and the gift of one names nobody.
   */
  function guess(r: GiftedSubSignal, nameless = false): boolean {
    const open = openBatch(r.tier);
    if (open) return absorb(open);
    const gift = take(singles, (g) => g.tier === r.tier);
    if (gift && nameless) batch(gift, 1);
    else if (gift) single(gift.gifter, r);
    return gift !== null;
  }

  /** It could belong to more than one gift. */
  function unclear(r: GiftedSubSignal): boolean {
    const ones = singles.filter((s) => s.value.tier === r.tier);
    return ones.length > 0 && (openBatch(r.tier) !== undefined || ones.some((s) => !sameGifter(s.value.gifter, ones[0]!.value.gifter)));
  }

  /**
   * Held, so another gifter's single gift arriving after its recipient still finds it. Once it
   * expires it is taken as one more of a batch of its tier that is still open (Twitch's matched
   * gifts add recipients), or else as a gifted sub of its own.
   */
  function hold(recipient: GiftedSubSignal): void {
    wait(held, recipient, (r) => {
      const notice = noticeFor(r);
      if (notice && !notice.inBatch) single(notice.gifter, r);
      else if (!batches.some((b) => b.value.tier === r.tier)) single(null, r);
    });
    // A claimed batch of this tier stays open at least until then (its timer starts after the hold's).
    const claimed = batches.find((b) => b.value.tier === recipient.tier);
    if (claimed) keepOpen(claimed.value);
  }

  function match(recipient: GiftedSubSignal): void {
    const notice = noticeFor(recipient);
    if (notice) {
      if (!place(recipient, notice)) hold(recipient);
    } else if (unclear(recipient)) {
      const nameless = openBatch(recipient.tier) !== undefined;
      wait(
        held,
        recipient,
        (r) => {
          if (!guess(r, nameless)) hold(r);
        },
        LINK_WAIT_MS,
      );
    } else if (!guess(recipient)) hold(recipient);
  }

  /** A held recipient with no notice saying it belongs to another kind of gift. */
  const free = (tier: GiftSignal["tier"], r: GiftedSubSignal): boolean => r.tier === tier && noticeFor(r) === null;

  return {
    gift(gift) {
      if (gift.total === 1) {
        const named = take(held, (r) => {
          const notice = r.tier === gift.tier ? noticeFor(r) : null;
          return notice !== null && sameGifter(notice.gifter, gift.gifter);
        });
        const waiting = held.filter((h) => free(gift.tier, h.value)).map((h) => h.value);
        const recipient = named ?? (waiting.length === 1 && !openBatch(gift.tier) ? take(held, (r) => r === waiting[0]) : null);
        if (recipient) {
          take(notices, (n) => n.recipientId === recipient.recipient.id);
          single(gift.gifter, recipient);
          return;
        }
        // No recipient yet: play as V1 did once the short wait is over, and absorb a late recipient.
        wait(
          singles,
          gift,
          (g) => {
            batch(g, 1);
            keepOpen({ tier: g.tier, gifter: g.gifter, remaining: 1, one: true });
          },
          singleWaitMs,
        );
        // Several it could be for: their notices decide, or arrival order a moment later.
        const nameless = openBatch(gift.tier) !== undefined;
        for (const r of waiting) {
          take(held, (h) => h === r);
          wait(
            held,
            r,
            (v) => {
              if (!guess(v, nameless)) hold(v);
            },
            LINK_WAIT_MS,
          );
        }
        return;
      }
      batch(gift, gift.total);
      let remaining = gift.total;
      const claim = (match: (r: GiftedSubSignal) => boolean): void => {
        for (let r = remaining > 0 ? take(held, match) : null; r; r = remaining > 0 ? take(held, match) : null) {
          const { id } = r.recipient;
          take(notices, (n) => n.recipientId === id);
          remaining--;
        }
      };
      const inBatch = (r: GiftedSubSignal): GiftNotice | null => {
        const notice = r.tier === gift.tier ? noticeFor(r) : null;
        return notice?.inBatch ? notice : null;
      };
      claim((r) => sameGifter(inBatch(r)?.gifter ?? null, gift.gifter) && inBatch(r) !== null);
      claim((r) => inBatch(r) !== null);
      claim((r) => free(gift.tier, r));
      keepOpen({ tier: gift.tier, gifter: gift.gifter, remaining });
    },

    giftedSub: match,

    notice(notice) {
      // Said twice, or kept from an earlier gift to the same viewer: the newest counts.
      take(notices, (n) => n.recipientId === notice.recipientId);
      wait(notices, notice, () => {});
      const recipient = take(held, (r) => r.recipient.id === notice.recipientId);
      if (recipient) match(recipient);
    },

    clear() {
      for (const list of [batches, singles, held, notices] as Waiting<unknown>[][]) {
        for (const item of list) item.cancel();
        list.length = 0;
      }
    },

    pending: () => singles.length + held.length,
  };
}
