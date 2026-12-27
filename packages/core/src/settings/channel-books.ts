/**
 * Something kept for each Twitch channel (lesson 41): the quote book and viewer points' balances. The area holds
 * the book of one channel where every reader already looks (`active`, owned by `channel`), and the other channels'
 * books aside (`elsewhere`). Signing in to another channel swaps them in one change, so what a reader sees is
 * always the signed-in channel's, and nothing is shared or thrown away.
 *
 * Books kept before they were per channel have no owner (`channel` null): the first channel signed in takes them
 * (`fromBefore` remembers which), so a streamer's quotes and balances stay with their channel.
 */

/** The channels' part of an area. */
export interface ChannelHeld<T> {
  /** The Twitch user id of the channel whose book is the active one; null for a book kept before books were per channel. */
  channel: string | null;
  /** The channel that took the book kept before books were per channel; null until one has. */
  fromBefore: string | null;
  /** The other channels' books, by Twitch user id: never two for one channel. */
  elsewhere: { channel: string; held: T }[];
}

/** A Twitch user id, as kept. */
export const CHANNEL_ID = /^[0-9A-Za-z_-]{1,64}$/;
/** The most channels kept aside. A book is never dropped to make room: past this, a file is refused when read. */
export const MAX_CHANNELS_ASIDE = 50;

/**
 * The area with `want`'s book active, or null when it already is. `active` is the active book as it is now
 * (a module may hold newer balances than the area); `isEmpty` leaves out empty books when they go aside.
 */
export function switchChannel<T>(
  kept: ChannelHeld<T>,
  active: T,
  want: string,
  empty: () => T,
  isEmpty: (held: T) => boolean,
): (ChannelHeld<T> & { active: T }) | null {
  if (kept.channel === want) return null;
  const waiting = kept.elsewhere.find((e) => e.channel === want);
  if (kept.channel === null && (!waiting || !isEmpty(active)))
    // A book from before books were per channel goes with the first channel signed in. (A book for this channel
    // aside as well can only come from a hand-made file; the one from before wins, and the other stays aside.)
    return { channel: want, fromBefore: kept.fromBefore ?? want, elsewhere: kept.elsewhere, active };
  const rest = kept.elsewhere.filter((e) => e.channel !== want && e.channel !== kept.channel);
  const aside = kept.channel !== null && !isEmpty(active) ? [...rest, { channel: kept.channel, held: active }] : rest;
  return { channel: want, fromBefore: kept.fromBefore, elsewhere: aside, active: waiting ? waiting.held : empty() };
}

/** Reads the channels' part of an area's data, leniently: an entry that can't be read is refused with the area. */
export function parseChannelHeld<T>(data: Record<string, unknown>, parseHeld: (raw: unknown) => T, what: string): ChannelHeld<T> {
  const channel = typeof data.channel === "string" && CHANNEL_ID.test(data.channel) ? data.channel : null;
  const fromBefore = typeof data.fromBefore === "string" && CHANNEL_ID.test(data.fromBefore) ? data.fromBefore : null;
  const raw = data.elsewhere === undefined || data.elsewhere === null ? [] : data.elsewhere;
  if (!Array.isArray(raw) || raw.length > MAX_CHANNELS_ASIDE) throw new Error(`${what} for other channels must be a list of at most ${MAX_CHANNELS_ASIDE}.`);
  const elsewhere: ChannelHeld<T>["elsewhere"] = [];
  for (const one of raw) {
    if (typeof one !== "object" || one === null || Array.isArray(one)) throw new Error(`${what} for another channel can't be read.`);
    const o = one as Record<string, unknown>;
    if (typeof o.channel !== "string" || !CHANNEL_ID.test(o.channel)) throw new Error(`${what} for another channel must name the channel.`);
    if (o.channel === channel || elsewhere.some((e) => e.channel === o.channel)) throw new Error(`${what} has two books for one channel.`);
    elsewhere.push({ channel: o.channel, held: parseHeld(o.held) });
  }
  return { channel, fromBefore, elsewhere };
}

/**
 * Who a book shown now belongs to, for the page's words: the signed-in channel's ("signed-in"), the channel signed
 * in to last ("last"), or one no channel has taken yet ("none").
 */
export function whoseBook(signedIn: string | null, owner: string | null): "signed-in" | "last" | "none" {
  if (signedIn !== null) return "signed-in";
  return owner === null ? "none" : "last";
}
